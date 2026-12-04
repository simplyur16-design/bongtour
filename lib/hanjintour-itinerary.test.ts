// REGRESSION-FREEZE[hanjintour-itinerary-day-rows]: 한진 대기 상품도 ItineraryDay·일차 title/routeText 를 원문에서 채운다
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseHanjintourSchedule } from '@/lib/hanjintour-parse'
import { applyHanjintourPendingPlan, planHanjintourPendingEnqueue } from '@/lib/hanjintour-register'
import {
  hanjintourDayStops,
  hanjintourDayTitleRoute,
  hanjintourItineraryDayInputs,
  hanjintourScheduleHasPhotoOrKeyword,
  hanjintourScheduleRow,
  hanjintourScheduleTextIsPlaceholder,
  mergeHanjintourScheduleKeepingExisting,
  planHanjintourStoredScheduleBackfill,
  stripHanjintourSourceLineMarks,
} from '@/lib/hanjintour-itinerary'
import { backfillHanjintourPendingItinerary } from '@/lib/hanjintour-itinerary-backfill'

const FX = path.join(__dirname, '__fixtures__', 'hanjintour')
const fx = (name: string) => JSON.parse(fs.readFileSync(path.join(FX, name), 'utf8'))

describe('hanjintourDayTitleRoute — 원문 이름만', () => {
  it('방문지가 있으면 title=방문지 최대 3개, routeText=도시→방문지', () => {
    const r = hanjintourDayTitleRoute({
      cities: ['뮌헨'],
      spots: ['뮌헨 레지덴츠', '신시청사 & 마리엔 광장', '뮌헨 필하모닉 콘서트', '넷째'],
    })
    expect(r.title).toBe('뮌헨 레지덴츠 · 신시청사 & 마리엔 광장 · 뮌헨 필하모닉 콘서트')
    expect(r.routeText).toBe('뮌헨 - 뮌헨 레지덴츠 - 신시청사 & 마리엔 광장 - 뮌헨 필하모닉 콘서트 - 넷째')
  })

  it('방문지 없이 도시만 있으면 도시, 둘 다 없으면 null(만들어 넣지 않는다)', () => {
    expect(hanjintourDayTitleRoute({ cities: ['로텐부루크', '뮌헨'], spots: [] })).toEqual({
      title: '로텐부루크 · 뮌헨',
      routeText: '로텐부루크 - 뮌헨',
    })
    expect(hanjintourDayTitleRoute({ cities: [], spots: [] })).toEqual({ title: null, routeText: null })
    expect(hanjintourDayTitleRoute({})).toEqual({ title: null, routeText: null })
  })

  it('「추천일정」 표식은 떼고 이름만 쓰며, 일반 방문지가 있으면 title 은 일반 방문지', () => {
    const free = hanjintourDayTitleRoute({
      cities: ['뮌헨'],
      spots: ['📌[추천일정] 피나코테크 데르 모더네', '📌[추천일정] 칼스플라츠', '바이에른 방송교향악단(BRSO) 콘서트'],
    })
    expect(free.title).toBe('바이에른 방송교향악단(BRSO) 콘서트')
    expect(free.routeText).toBe('뮌헨 - 바이에른 방송교향악단(BRSO) 콘서트 - 피나코테크 데르 모더네 - 칼스플라츠')
    expect(free.routeText).not.toContain('추천일정')
    const onlyRec = hanjintourDayTitleRoute({ cities: [], spots: ['📌[추천일정] 독일 박물관'] })
    expect(onlyRec.title).toBe('독일 박물관')
  })

  it('방문지가 아닌 안내·서류 문구는 뺀다', () => {
    const r = hanjintourDayTitleRoute({ cities: ['인천', '런던'], spots: ['영국 ETA 발급 안내'] })
    expect(r.routeText).toBe('인천 - 런던')
    expect(hanjintourDayStops({ spots: ['태국 입국 조건 및 필요 서류'] }).spots).toEqual([])
  })

  it('이름 안의 「 - 」는 경로 구분자와 겹치지 않게 공백으로 푼다', () => {
    const r = hanjintourDayTitleRoute({ cities: ['뮌헨'], spots: ['베르디 - 오페라 《라 트라비아타》'] })
    expect(r.routeText).toBe('뮌헨 - 베르디 오페라 《라 트라비아타》')
    expect(r.routeText!.split(' - ')).toHaveLength(2)
  })

  it('보존용 원본 fixture: route 의 모든 이름이 원본 tripList 에 있다', () => {
    const raw = fx('schedule-OP202703210460.json') as { tripList: Array<{ trdstnNm?: string; cityKorNm?: string }> }
    const rawNames = new Set(raw.tripList.flatMap((t) => [t.trdstnNm, t.cityKorNm]).filter(Boolean) as string[])
    const { days } = parseHanjintourSchedule(raw)
    const rows = days.map((d) => hanjintourScheduleRow(d))
    expect(rows.filter((r) => r.routeText).length).toBeGreaterThanOrEqual(6)
    for (const r of rows) {
      for (const part of String(r.routeText ?? '').split(' - ').filter(Boolean)) {
        expect(rawNames.has(part), `${r.day}: ${part}`).toBe(true)
      }
    }
    const day2 = rows.find((r) => r.day === 2)!
    expect(String(day2.routeText)).toContain('위트레흐트')
    expect(String(day2.title)).toContain('위트레흐트')
  })
})

describe('hanjintourScheduleRow / ItineraryDay 입력', () => {
  const day = {
    day: 3,
    descriptions: ['호텔 조식 후', '_@@_뮌헨으로 이동 (약 2시간 30분 소요)'],
    cities: ['뮌헨'],
    spots: ['뮌헨 레지덴츠'],
    hotels: ['홀리데이 인 뮌헨'],
    meals: { breakfast: '호텔식', lunch: 'ML_TP_002', dinner: null },
  }

  it('식사 코드는 문구로 쓰지 않고, 줄머리 표식(_@@_)은 지운다', () => {
    const row = hanjintourScheduleRow(day)
    expect(row.description).toBe('호텔 조식 후\n뮌헨으로 이동 (약 2시간 30분 소요)')
    expect(row.hotelText).toBe('홀리데이 인 뮌헨')
    expect(row.breakfastText).toBe('호텔식')
    expect(row.lunchText).toBeUndefined()
    expect(row.dinnerText).toBeUndefined()
    // 원문 필드는 그대로
    expect(row.cities).toEqual(['뮌헨'])
    expect(row.spots).toEqual(['뮌헨 레지덴츠'])
    expect(row.meals).toEqual(day.meals)
    expect(stripHanjintourSourceLineMarks('_@@_a\n_@@_b')).toBe('a\nb')
  })

  it('일차마다 ItineraryDay 입력 1건(같은 일차 중복·번호 없는 일차 제외)', () => {
    const rows = [hanjintourScheduleRow(day), hanjintourScheduleRow({ ...day, day: 4 }), { ...hanjintourScheduleRow(day) }, { day: 0 }, { day: 'x' }]
    const inputs = hanjintourItineraryDayInputs(rows)
    expect(inputs.map((i) => i.day)).toEqual([3, 4])
    expect(inputs[0]).toMatchObject({ day: 3, city: '뮌헨', hotelText: '홀리데이 인 뮌헨', breakfastText: '호텔식', poiNamesRaw: '뮌헨 레지덴츠' })
    expect(inputs[0]?.summaryTextRaw).not.toContain('_@@_')
    expect(JSON.parse(inputs[0]!.rawBlock!)).toMatchObject({ title: '뮌헨 레지덴츠', routeText: '뮌헨 - 뮌헨 레지덴츠' })
  })
})

describe('수집 계획·적재', () => {
  const dep = { evtNo: 'OP1', date: '2027-03-21', rawDate: '20270321', status: '예약가능', adultPrice: 1990000 }
  const input = {
    gdsNo: 'KW42727',
    title: '독일 10일',
    categoryPaths: [['유럽', '독일']],
    existingRows: [],
    todayIso: '2026-11-15',
    departures: [dep],
    days: [
      { day: 1, cities: [], spots: [], descriptions: ['_@@_호텔로 이동'], hotels: ['호텔 A'], meals: { breakfast: null, lunch: '기내식', dinner: null } },
      { day: 2, cities: ['뮌헨'], spots: ['뮌헨 레지덴츠'], descriptions: ['시내 관광'], hotels: [], meals: { breakfast: '호텔식', lunch: null, dinner: null } },
    ],
  }

  it('계획: schedule 일차에 title/routeText, itineraryDays 일차 수만큼', () => {
    const plan = planHanjintourPendingEnqueue(input)
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    const rows = JSON.parse(plan.scheduleJson) as Array<Record<string, unknown>>
    expect(rows[0]).toMatchObject({ day: 1, title: null, routeText: null })
    expect(rows[1]).toMatchObject({ day: 2, title: '뮌헨 레지덴츠', routeText: '뮌헨 - 뮌헨 레지덴츠' })
    expect(plan.itineraryDays.map((d) => d.day)).toEqual([1, 2])
  })

  it('적재: 상품 쓰기 뒤 ItineraryDay 를 삭제 후 재적재하고, 실패해도 pending 적재는 성공', async () => {
    const plan = planHanjintourPendingEnqueue(input)
    if (!plan.ok) throw new Error('plan')
    const calls: string[] = []
    let created: Array<{ day: number; productId: string }> = []
    const mk = (itineraryDay: unknown) => ({
      brand: { upsert: async () => ({ id: 'b', brandKey: 'hanjintour', displayName: '한진관광' }) },
      product: { findUnique: async () => null, update: async () => ({ id: 'p1' }), create: async () => ({ id: 'p1' }) },
      productDeparture: { upsert: async () => ({}) },
      itineraryDay,
    })
    const ok = mk({
      deleteMany: async () => { calls.push('delete') },
      createMany: async ({ data }: { data: typeof created }) => { calls.push('create'); created = data },
    })
    expect(await applyHanjintourPendingPlan(ok as never, plan)).toMatchObject({ ok: true, productId: 'p1' })
    expect(calls).toEqual(['delete', 'create'])
    expect(created.map((c) => [c.productId, c.day])).toEqual([['p1', 1], ['p1', 2]])

    const bad = mk({ deleteMany: async () => { throw new Error('db') }, createMany: async () => ({}) })
    expect(await applyHanjintourPendingPlan(bad as never, plan)).toMatchObject({ ok: true, productId: 'p1' })
  })
})

describe('저장된 schedule 보강(재수집을 기다리지 않는 경로)', () => {
  const stored = JSON.stringify([
    { day: 1, description: '_@@_호텔로 이동', cities: [], spots: [], hotels: ['호텔 A'], meals: {} },
    { day: 2, description: 'x', cities: ['뮌헨'], spots: ['뮌헨 레지덴츠'], hotels: [], meals: {}, imageKeyword: 'Marienplatz Square Munich' },
    { day: 3, title: '기존 제목', routeText: null, description: 'y', cities: ['첼암제'], spots: [], hotels: [], meals: {}, imageUrl: 'https://x/y.webp' },
    { day: 4, title: null, routeText: null, description: 'z', cities: [], spots: [], hotels: [], meals: {} },
  ])

  it('비어 있는 title/routeText 만 채우고 기존 값·사진·키워드는 그대로, 원문 없는 일차는 사유로 남긴다', () => {
    const plan = planHanjintourStoredScheduleBackfill(stored)
    expect(plan.scheduleChanged).toBe(true)
    expect(plan.titleFilled).toBe(1)
    expect(plan.routeFilled).toBe(2)
    expect(plan.noSourceDays).toEqual([1, 4])
    const rows = JSON.parse(plan.schedule!) as Array<Record<string, unknown>>
    expect(rows[1]).toMatchObject({ title: '뮌헨 레지덴츠', routeText: '뮌헨 - 뮌헨 레지덴츠', imageKeyword: 'Marienplatz Square Munich' })
    expect(rows[2]).toMatchObject({ title: '기존 제목', routeText: '첼암제', imageUrl: 'https://x/y.webp' })
    expect(rows[0]!.title).toBeUndefined()
    expect(plan.itineraryDays.map((d) => d.day)).toEqual([1, 2, 3, 4])
  })

  it('원문 이름이 하나도 저장돼 있지 않으면 바꾸지 않는다', () => {
    const plan = planHanjintourStoredScheduleBackfill(JSON.stringify([{ day: 1, title: null, routeText: null, description: 'a' }]))
    expect(plan.scheduleChanged).toBe(false)
    expect(plan.noSourceDays).toEqual([1])
    expect(planHanjintourStoredScheduleBackfill(null).itineraryDays).toEqual([])
    expect(planHanjintourStoredScheduleBackfill('not json').scheduleChanged).toBe(false)
  })

  it('다시 돌려도 같은 결과(멱등)', () => {
    const first = planHanjintourStoredScheduleBackfill(stored)
    const second = planHanjintourStoredScheduleBackfill(first.schedule)
    expect(second.scheduleChanged).toBe(false)
    expect(second.schedule).toBe(first.schedule)
  })

  function fakePrisma(opts: { count: number }) {
    const log: string[] = []
    const db = {
      itineraryDay: {
        count: async () => opts.count,
        deleteMany: async () => { log.push('deleteMany') },
        createMany: async ({ data }: { data: unknown[] }) => { log.push(`createMany:${data.length}`) },
      },
      product: {},
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          product: {
            findUnique: async () => ({ id: 'p', registrationStatus: 'pending', schedule: stored, rawMeta: null }),
            updateMany: async () => { log.push('updateMany'); return { count: 1 } },
          },
        }),
    }
    return { db, log }
  }

  it('적재: pending 상품만, 행이 이미 있으면 ItineraryDay 를 다시 만들지 않음, registered·타 공급사는 무시', async () => {
    const a = fakePrisma({ count: 0 })
    const r = await backfillHanjintourPendingItinerary(a.db as never, { id: 'p', originSource: 'hanjintour', registrationStatus: 'pending', schedule: stored })
    expect(r).toMatchObject({ scheduleWritten: true, itineraryDaysCreated: 4, skipped: null })
    expect(a.log).toEqual(['updateMany', 'deleteMany', 'createMany:4'])

    const b = fakePrisma({ count: 3 })
    const r2 = await backfillHanjintourPendingItinerary(b.db as never, { id: 'p', originSource: 'hanjintour', registrationStatus: 'pre_photo_blocked', schedule: stored })
    expect(r2.itineraryDaysCreated).toBe(0)
    expect(b.log).toEqual(['updateMany'])

    const c = fakePrisma({ count: 0 })
    expect(await backfillHanjintourPendingItinerary(c.db as never, { id: 'p', originSource: 'hanjintour', registrationStatus: 'registered', schedule: stored })).toMatchObject({ skipped: 'status' })
    expect(await backfillHanjintourPendingItinerary(c.db as never, { id: 'p', originSource: 'hanatour', registrationStatus: 'pending', schedule: stored })).toMatchObject({ skipped: 'not_hanjintour' })
    expect(c.log).toEqual([])
  })

  it('dryRun 은 아무것도 쓰지 않는다', async () => {
    const d = fakePrisma({ count: 0 })
    const r = await backfillHanjintourPendingItinerary(d.db as never, { id: 'p', originSource: 'hanjintour', registrationStatus: 'pending', schedule: stored }, { dryRun: true })
    expect(r).toMatchObject({ scheduleWritten: false, itineraryDaysCreated: 4 })
    expect(d.log).toEqual([])
  })
})

describe('재수집·보강 시 사진 보존 / 공개 상품 미접촉', () => {
  const dep = { evtNo: 'OP1', date: '2027-03-21', rawDate: '20270321', status: '예약가능', adultPrice: 1990000 }
  const input = {
    gdsNo: 'KW42727',
    title: '독일 10일',
    categoryPaths: [['유럽', '독일']],
    existingRows: [],
    todayIso: '2026-11-15',
    departures: [dep],
    days: [
      { day: 1, cities: ['뮌헨'], spots: ['뮌헨 레지덴츠'], descriptions: ['_@@_새 설명'], hotels: ['호텔 A'], meals: { breakfast: '호텔식', lunch: null, dinner: null } },
      { day: 2, cities: ['첼암제'], spots: [], descriptions: ['둘째 날'], hotels: [], meals: { breakfast: null, lunch: null, dinner: null } },
      { day: 3, cities: ['로텐부르크'], spots: ['마르크트 광장'], descriptions: ['셋째 날'], hotels: [], meals: { breakfast: null, lunch: null, dinner: null } },
    ],
  }
  const healed = JSON.stringify([
    { day: 1, title: null, routeText: null, description: '힐이 쓴 설명', cities: [], spots: [], imageKeyword: 'Marienplatz Square', imageUrl: 'https://x/day1.webp', imageSource: { source: 'pixabay' }, imageManualSelected: false },
    { day: 2, title: '기존 제목', routeText: '기존 경로', description: '', cities: ['첼암제'], spots: [], imageKeyword: '', imageUrl: null },
  ])

  function fake(opts: { status: string; schedule: string | null; count: number; hero?: boolean; heroDays?: number[] }) {
    const log: string[] = []
    const updates: Array<Record<string, unknown>> = []
    let created: Array<{ day: number }> = []
    let deletedDays: number[] = []
    const db = {
      brand: { upsert: async () => ({ id: 'b', brandKey: 'hanjintour', displayName: '한진관광' }) },
      product: {
        findUnique: async () => ({ id: 'p1', registrationStatus: opts.status, schedule: opts.schedule }),
        update: async ({ data }: { data: Record<string, unknown> }) => { updates.push(data); return { id: 'p1' } },
        create: async () => { throw new Error('no create') },
      },
      productDeparture: { upsert: async () => ({}) },
      itineraryDay: {
        count: async () => opts.count,
        findMany: async () =>
          Array.from({ length: opts.count }, (_, i) => {
            const day = i + 1
            const hero = opts.heroDays ? opts.heroDays.includes(day) : !!opts.hero
            return { day, heroImageBundle: hero ? '{"picked":1}' : null }
          }),
        deleteMany: async ({ where }: { where?: { day?: { in?: number[] } } } = {}) => {
          log.push('deleteMany')
          deletedDays = where?.day?.in ?? []
        },
        createMany: async ({ data }: { data: typeof created }) => { log.push('createMany'); created = data },
      },
    }
    return { db, log, updates, created: () => created, deletedDays: () => deletedDays }
  }

  it('힐 사진·키워드가 있는 대기 상품: 일정을 덮어쓰지 않고 빈 칸만 채우며 ItineraryDay 는 지우지 않는다', async () => {
    const plan = planHanjintourPendingEnqueue(input)
    if (!plan.ok) throw new Error('plan')
    const f = fake({ status: 'pending', schedule: healed, count: 2 })
    expect(await applyHanjintourPendingPlan(f.db as never, plan)).toMatchObject({ ok: true })
    const sched = JSON.parse(String(f.updates[0]!.schedule)) as Array<Record<string, unknown>>
    // 사진·키워드·출처는 그대로
    expect(sched[0]).toMatchObject({ imageKeyword: 'Marienplatz Square', imageUrl: 'https://x/day1.webp', imageSource: { source: 'pixabay' }, imageManualSelected: false })
    // 기존 값(힐이 쓴 설명·제목·경로)은 덮어쓰지 않고, 빈 칸만 원문으로 채움
    expect(sched[0]).toMatchObject({ description: '힐이 쓴 설명', title: '뮌헨 레지덴츠', routeText: '뮌헨 - 뮌헨 레지덴츠', hotelText: '호텔 A' })
    expect(sched[0]!.cities).toEqual(['뮌헨'])
    expect(sched[1]).toMatchObject({ title: '기존 제목', routeText: '기존 경로', description: '둘째 날' })
    // 기존에 없던 일차는 덧붙임
    expect(sched.map((r) => r.day)).toEqual([1, 2, 3])
    expect(sched[2]).toMatchObject({ title: '마르크트 광장' })
    // 기존 ItineraryDay 는 삭제하지 않고, 없는 3일차만 추가
    expect(f.log).toEqual(['createMany'])
    expect(f.created().map((d) => d.day)).toEqual([3])
    // 대표 사진·상태 등 다른 열은 쓰지 않는다
    expect(Object.keys(f.updates[0]!).filter((k) => /^bgImage|registerPhotosReady/.test(k))).toEqual([])
  })

  it('보존 병합 상품이라도 ItineraryDay 가 0행이면 만든다(삭제 없이)', async () => {
    const plan = planHanjintourPendingEnqueue(input)
    if (!plan.ok) throw new Error('plan')
    const f = fake({ status: 'pre_photo_blocked', schedule: healed, count: 0 })
    await applyHanjintourPendingPlan(f.db as never, plan)
    expect(f.log).toEqual(['deleteMany', 'createMany'])
    expect(f.created().map((d) => d.day)).toEqual([1, 2, 3])
  })

  it('사진·키워드가 없는 대기 상품은 이전처럼 새 원문으로 교체하고 ItineraryDay 를 다시 만든다', async () => {
    const plan = planHanjintourPendingEnqueue(input)
    if (!plan.ok) throw new Error('plan')
    const bare = JSON.stringify([{ day: 1, title: null, routeText: null, description: 'old', imageKeyword: '', imageUrl: null }])
    const f = fake({ status: 'pending', schedule: bare, count: 5 })
    await applyHanjintourPendingPlan(f.db as never, plan)
    expect(f.updates[0]!.schedule).toBe(plan.scheduleJson)
    expect(f.log).toEqual(['deleteMany', 'createMany'])
  })

  it('사진·키워드가 schedule 에 없어도 ItineraryDay 에 heroImageBundle 이 있으면 행을 삭제하지 않고 빠진 일차만 추가한다', async () => {
    const plan = planHanjintourPendingEnqueue(input)
    if (!plan.ok) throw new Error('plan')
    const bare = JSON.stringify([{ day: 1, title: null, routeText: null, description: 'old', imageKeyword: '', imageUrl: null }])
    const f = fake({ status: 'pending', schedule: bare, count: 1, hero: true })
    await applyHanjintourPendingPlan(f.db as never, plan)
    expect(f.log).not.toContain('deleteMany')
    expect(f.created().every((d) => d.day !== 1)).toBe(true)
  })

  it('일차가 줄면 hero 없는 낡은 ItineraryDay 만 지우고, 번들 있는 행은 남긴다', async () => {
    const plan = planHanjintourPendingEnqueue(input)
    if (!plan.ok) throw new Error('plan')
    const bare = JSON.stringify([{ day: 1, title: null, routeText: null, description: 'old', imageKeyword: '', imageUrl: null }])
    const f = fake({ status: 'pending', schedule: bare, count: 5, heroDays: [1] })
    await applyHanjintourPendingPlan(f.db as never, plan)
    expect(f.log.filter((x) => x === 'deleteMany')).toEqual(['deleteMany'])
    expect(f.deletedDays()).toEqual([4, 5])
    expect(f.created().every((d) => d.day !== 1)).toBe(true)
  })

  it('공개(registered) 상품은 일정·ItineraryDay·대표 사진 어느 것도 쓰지 않는다', async () => {
    const plan = planHanjintourPendingEnqueue(input)
    if (!plan.ok) throw new Error('plan')
    const f = fake({ status: 'registered', schedule: healed, count: 0 })
    expect(await applyHanjintourPendingPlan(f.db as never, plan)).toEqual({ ok: false, reason: 'already_public' })
    expect(f.updates).toEqual([])
    expect(f.log).toEqual([])
  })

  it('저장본 보강: 사진·키워드·대표 사진 열은 쓰지 않고 schedule 열만, 일차 사진 필드는 그대로', async () => {
    const stored = JSON.stringify([
      { day: 1, title: null, routeText: null, description: 'd', cities: ['뮌헨'], spots: ['뮌헨 레지덴츠'], hotels: [], meals: {}, imageKeyword: 'Marienplatz Square', imageUrl: 'https://x/d1.webp', imageSource: { source: 'pixabay' } },
    ])
    const written: Array<Record<string, unknown>> = []
    const db = {
      itineraryDay: { count: async () => 1, deleteMany: async () => { throw new Error('no delete') }, createMany: async () => { throw new Error('no create') } },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          product: {
            findUnique: async () => ({ id: 'p', registrationStatus: 'pending', schedule: stored, rawMeta: null }),
            updateMany: async ({ data }: { data: Record<string, unknown> }) => { written.push(data); return { count: 1 } },
          },
        }),
    }
    const r = await backfillHanjintourPendingItinerary(db as never, { id: 'p', originSource: 'hanjintour', registrationStatus: 'pending', schedule: stored })
    expect(r.scheduleWritten).toBe(true)
    expect(Object.keys(written[0]!)).toEqual(['schedule'])
    const row = (JSON.parse(String(written[0]!.schedule)) as Array<Record<string, unknown>>)[0]!
    expect(row).toMatchObject({ imageKeyword: 'Marienplatz Square', imageUrl: 'https://x/d1.webp', imageSource: { source: 'pixabay' }, title: '뮌헨 레지덴츠' })
  })

  it('병합 함수: 사진 필드 검사·비어 있지 않은 값 보존·image* 키 무시', () => {
    expect(hanjintourScheduleHasPhotoOrKeyword(healed)).toBe(true)
    expect(hanjintourScheduleHasPhotoOrKeyword(JSON.stringify([{ day: 1, imageKeyword: '', imageUrl: null }]))).toBe(false)
    expect(hanjintourScheduleHasPhotoOrKeyword(null)).toBe(false)
    const m = mergeHanjintourScheduleKeepingExisting(healed, [{ day: 1, imageUrl: 'https://new/x.webp', imageKeyword: 'NEW', title: 'T' }])!
    expect(m.rows[0]).toMatchObject({ imageUrl: 'https://x/day1.webp', imageKeyword: 'Marienplatz Square', title: 'T' })
    expect(mergeHanjintourScheduleKeepingExisting('not json', [])).toBeNull()
  })

  it('상품명·숙박 없음(귀국) title/route 는 새 원문으로 바꾸고, 실제 방문지 문구는 유지한다', () => {
    expect(hanjintourScheduleTextIsPlaceholder('숙박 없음(귀국)')).toBe(true)
    expect(hanjintourScheduleTextIsPlaceholder('[좌석확보] 독일 9일 #베를린2박')).toBe(true)
    expect(hanjintourScheduleTextIsPlaceholder('뮌헨 - 뮌헨 레지덴츠')).toBe(false)
    const m = mergeHanjintourScheduleKeepingExisting(
      JSON.stringify([
        { day: 1, title: '[NEW] 스위스 9일 #골든패스', routeText: '[NEW] 스위스 9일 #골든패스', imageKeyword: 'X', imageUrl: null },
        { day: 2, title: '기존 제목', routeText: '기존 경로', imageKeyword: 'Y', imageUrl: null },
        { day: 9, title: '숙박 없음(귀국)', routeText: '숙박 없음(귀국)', imageKeyword: '', imageUrl: null },
      ]),
      [
        { day: 1, title: '취리히', routeText: '인천 - 취리히' },
        { day: 2, title: '루체른', routeText: '취리히 - 루체른' },
        { day: 9, title: '인천', routeText: '인천' },
      ],
    )!
    expect(m.rows[0]).toMatchObject({ title: '취리히', routeText: '인천 - 취리히', imageKeyword: 'X' })
    expect(m.rows[1]).toMatchObject({ title: '기존 제목', routeText: '기존 경로', imageKeyword: 'Y' })
    expect(m.rows[2]).toMatchObject({ title: '인천', routeText: '인천' })
  })

  it('새 원문에 없는 일자는 사진·키워드가 있을 때만 남기고, 없으면 버린다', () => {
    const m = mergeHanjintourScheduleKeepingExisting(
      JSON.stringify([
        { day: 1, title: '파리', imageUrl: 'https://x/1.webp', imageKeyword: 'Paris' },
        { day: 2, title: '오래된 일정', imageKeyword: '', imageUrl: null },
      ]),
      [{ day: 1, title: '파리 시내', routeText: '파리' }],
    )!
    expect(m.rows.map((r) => r.day)).toEqual([1])
    expect(m.rows[0]).toMatchObject({ title: '파리', imageUrl: 'https://x/1.webp', imageKeyword: 'Paris', routeText: '파리' })

    const kept = mergeHanjintourScheduleKeepingExisting(
      JSON.stringify([
        { day: 1, title: '파리', imageKeyword: 'Paris' },
        { day: 2, title: '오래된 일정', imageKeyword: 'Old Town', imageUrl: null },
      ]),
      [{ day: 1, title: '파리 시내' }],
    )!
    expect(kept.rows.map((r) => r.day)).toEqual([1, 2])
    expect(kept.rows[1]).toMatchObject({ title: '오래된 일정', imageKeyword: 'Old Town' })
  })
})
