/**
 * 공통 등록 기준 검사 하나 — 저장된 표본 파일(기존 12/7 이전 등록분 6개 + 한진 오늘 채움 2개의 칸 값)과
 * 한진 저장 화면 원문(screen-raw-KW41B17-trim.json)에 같은 검사를 돌린다. 공급사별 테스트는 두지 않는다.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkDayDisplayStandard, checkRegisterStandard, registerStandardKind, type RegisterStandardInput } from '@/lib/register-standard'
import { extractHanjintourContent } from '@/lib/parse2/hanjintour/content'
import { hanjintourContentRawFromScreen } from '@/lib/parse2/hanjintour/screen-content-compare'
import { val } from '@/lib/parse2/common/spec'
import { planHanjinContentFill } from '@/lib/parse2/hanjintour/content-fill-plan'

type Sample = { code: string; group: string; input: RegisterStandardInput }
const samples: Sample[] = JSON.parse(readFileSync('lib/__fixtures__/register-standard-samples.json', 'utf8'))

/**
 * 한진 오늘 채움 표본의 알려진 빠진 칸(2026-12-07 22:55 DB 기준). 한진 내용 칸을 채우면 이 목록을 비워야 테스트가 통과한다 —
 * 기준 미달을 조용히 두지 않으려는 장치.
 */
const HANJIN_KNOWN_GAPS_1207: Record<string, string[]> = {
  KW36252: ['includedText', 'excludedText', 'shopping', 'hotelSummary', 'duration', 'itineraryDays', 'itineraryDayHotel', 'itineraryDayMeal'],
  KW25349: ['includedText', 'excludedText', 'shopping', 'hotelSummary', 'duration', 'itineraryDays', 'itineraryDayHotel', 'itineraryDayMeal', 'recommendedItinerary'],
}

describe('공통 등록 기준 — 기존 12/7 이전 등록분은 통과, 어느 공급사든 같은 잣대', () => {
  it('기존 등록분 표본은 모두 기준을 통과한다(패키지·자유여행)', () => {
    for (const s of samples.filter((x) => x.group.startsWith('baseline'))) {
      const r = checkRegisterStandard(s.input)
      expect({ code: s.code, missing: r.missing, fmt: r.recommendedFormatIssues }).toEqual({ code: s.code, missing: [], fmt: [] })
    }
  })
  it('자유여행/패키지 판별은 listingKind·productType 로만 한다', () => {
    expect(registerStandardKind({ listingKind: 'air_hotel_free' })).toBe('free_travel')
    expect(registerStandardKind({ productType: 'airtel' })).toBe('free_travel')
    expect(registerStandardKind({ listingKind: 'travel', productType: 'travel' })).toBe('package')
  })
  it('한진 오늘 채움 표본: 빠진 칸이 알려진 목록과 정확히 같다(칸을 채우면 목록을 비워야 함)', () => {
    for (const s of samples.filter((x) => x.group.startsWith('hanjin'))) {
      expect({ code: s.code, missing: checkRegisterStandard(s.input).missing }).toEqual({ code: s.code, missing: HANJIN_KNOWN_GAPS_1207[s.code] })
    }
  })
  it('추천일정 형식: 문장 수·시각/가격·목록 기호가 있으면 기준 미달', () => {
    const base = samples.find((s) => s.code === 'EEF1032-261026KE00')!.input
    const bad = checkRegisterStandard({ ...base, recommendedDaySummaries: ['프라하 성에 가 보세요.', '- 카를교\n- 구시가지 광장 오후 세 시에 만나요. 입장료 무료예요.'] })
    expect(bad.ok).toBe(false)
    expect(bad.recommendedFormatIssues.map((x) => x.day)).toEqual([1, 2])
  })
})

describe('한진 저장 화면 원문 → 기준 칸(빈 칸만 채우는 계획, 쓰기 없음)', () => {
  const raw = JSON.parse(readFileSync('lib/parse2/hanjintour/__fixtures__/screen-raw-KW41B17-trim.json', 'utf8'))
  const content = extractHanjintourContent(hanjintourContentRawFromScreen(raw))
  it('비어 있는 한진 칸은 원문 값으로 계획에 올라가고, 이미 값이 있는 칸은 건드리지 않는다', () => {
    const plan = planHanjinContentFill({}, content)
    expect(Object.keys(plan.patch).sort()).toEqual(['excludedText', 'hotelSummaryRaw', 'includedText', 'shoppingCount'])
    // 축소 표본 원문에는 박·일 값이 없다 — 지어내지 않고 사유로 남긴다
    expect(plan.notInRaw.duration).toBeTruthy()
    const kept = planHanjinContentFill({ includedText: '기존 값', hotelSummaryRaw: '기존 호텔' }, content)
    expect(kept.patch.includedText).toBeUndefined()
    expect(kept.patch.hotelSummaryRaw).toBeUndefined()
    expect(kept.keptExisting).toEqual(expect.arrayContaining(['includedText', 'hotelSummaryRaw']))
  })
  it('박·일 값이 원문에 있으면 "N박 M일"로 채운다', () => {
    const withPeriod = { ...content, period: val({ days: 8, nights: 6 }, { raw: 'event-detail', path: 'trPrdNody' }) }
    expect(planHanjinContentFill({}, withPeriod).patch.duration).toBe('6박 8일')
  })
  it('계획을 적용한 한진 행은 내용 칸(포함·불포함·쇼핑·호텔)에서 기준을 통과한다', () => {
    const plan = planHanjinContentFill({}, content)
    const filled: RegisterStandardInput = {
      ...samples.find((s) => s.code === 'KW36252')!.input,
      includedText: String(plan.patch.includedText ?? ''),
      excludedText: String(plan.patch.excludedText ?? ''),
      shoppingCount: typeof plan.patch.shoppingCount === 'number' ? plan.patch.shoppingCount : null,
      hotelSummaryRaw: String(plan.patch.hotelSummaryRaw ?? ''),
    }
    const missing = checkRegisterStandard(filled).missing
    for (const k of ['includedText', 'excludedText', 'shopping', 'hotelSummary']) expect(missing).not.toContain(k)
  })
})

/* 일차 표시 기준 — 표본: 12/7 이전 기존 패키지(AYP261260825AKH)·자유여행(NHA204OZ6U), 한진 오늘 등록 패키지(KW41285)·에어텔(KW25349). DB 읽기 2026-12-07 23:1x KST */
type DaySample = {
  code: string
  group: string
  listingKind: string
  scheduleDays: import('@/lib/register-standard').DayDisplayScheduleDay[]
  fitDays: import('@/lib/register-standard').DayDisplayFitDay[]
}
const daySamples: DaySample[] = JSON.parse(readFileSync('lib/__fixtures__/register-standard-day-samples.json', 'utf8'))
const dayCheck = (s: DaySample) =>
  checkDayDisplayStandard(registerStandardKind({ listingKind: s.listingKind, productType: null }), s.scheduleDays, s.fitDays)
const cells = (r: ReturnType<typeof checkDayDisplayStandard>) => r.issues.map((x) => `${x.day}:${x.cell}`)

/** 알려진 일차 빠짐(DB 기준). 채우면 비워야 통과 — 조용히 두지 않는 장치 */
const DAY_KNOWN_GAPS_1207: Record<string, string[]> = {
  NHA204OZ6U: ['4:photo', '6:photo'],
  KW41285: ['1:detailItems', '1:hotel', '2:detailItems', '3:detailItems', '4:detailItems', '5:detailItems', '6:detailItems', '7:detailItems', '8:detailItems', '8:hotel', '9:detailItems'],
  KW25349: ['0:fitDays'],
}

describe('일차 표시 기준 — 패키지·자유여행(에어텔) 같은 배치, 공급사 무관', () => {
  it('기존 패키지 표본은 모든 일차가 제목·장소 줄·일정 요약·자세한 일정·숙소·식사를 갖는다', () => {
    const s = daySamples.find((x) => x.group === 'baseline-package')!
    expect(cells(dayCheck(s))).toEqual([])
  })
  it('표본별 빠진 일차 칸은 알려진 목록과 정확히 같다', () => {
    for (const s of daySamples) expect({ code: s.code, gaps: cells(dayCheck(s)) }).toEqual({ code: s.code, gaps: DAY_KNOWN_GAPS_1207[s.code] ?? [] })
  })
  it('에어텔(air_hotel_free)은 자유여행 배치로 검사한다 — Fit 일차가 없으면 미달', () => {
    expect(registerStandardKind({ listingKind: 'air_hotel_free', productType: null })).toBe('free_travel')
    expect(checkDayDisplayStandard('free_travel', [{ day: 1, title: 'a', hasImage: true }], []).issues).toEqual([{ day: 0, cell: 'fitDays' }])
  })
  it('패키지 자유일정 일차는 추천일정 형식(3~4문장, 시간표·가격 금지)을 지켜야 한다', () => {
    const base = { day: 1, title: '자유일', routeText: '방콕', detailItems: 1, hotelText: 'h', breakfastText: '호텔식', isFreeDay: true }
    const good = '방콕 시내에서는 왓아룬과 차이나타운을 천천히 걸어 보세요. 강변 노을이 특히 아름답습니다. 저녁에는 똠얌꿍과 팟타이를 맛보세요.'
    expect(checkDayDisplayStandard('package', [{ ...base, description: good }, { day: 2, title: 't', routeText: 'r', description: 'd', detailItems: 1, lunchText: 'x' }], null).ok).toBe(true)
    const bad = checkDayDisplayStandard('package', [{ ...base, description: '09:00 호텔 출발. 자유시간입니다.' }, { day: 2, title: 't', routeText: 'r', description: 'd', detailItems: 1, lunchText: 'x' }], null)
    expect(bad.issues.some((x) => x.cell.startsWith('freeDayFormat:'))).toBe(true)
  })
})

describe('일차 표시 기준 — 등록 경로 출력이 같은 배치로 나온다', () => {
  it('한진 일차 행(hanjintourScheduleRow)은 자세한 일정 원문(supplierOriginal)을 원문 그대로 담아 패키지 일차 기준을 통과한다', async () => {
    const { hanjintourScheduleRow } = await import('@/lib/hanjintour-itinerary')
    const mk = (day: number) =>
      hanjintourScheduleRow({
        day,
        cities: ['베른'],
        spots: ['베른 구시가지', '장미공원'],
        descriptions: ['베른 구시가지를 둘러봅니다.', '장미공원에서 시내 전망을 봅니다.'],
        hotels: day === 2 ? [] : ['노보텔 베른'],
        meals: { breakfast: '호텔식', lunch: '현지식', dinner: null },
      }) as Record<string, unknown>
    const rows = [mk(1), mk(2)]
    const so = rows[0].supplierOriginal as { source: string; items: Array<{ name: string | null; text: string | null }> }
    expect(so.source).toBe('hanjintour')
    expect(so.items.map((x) => x.name ?? x.text)).toEqual(['베른 구시가지', '장미공원', '베른 구시가지를 둘러봅니다.', '장미공원에서 시내 전망을 봅니다.'])
    const days = rows.map((r) => ({
      day: Number(r.day),
      title: r.title as string,
      routeText: r.routeText as string,
      description: r.description as string,
      detailItems: (r.supplierOriginal as { items: unknown[] }).items.length,
      hotelText: (r.hotelText as string) ?? null,
      breakfastText: (r.breakfastText as string) ?? null,
      lunchText: (r.lunchText as string) ?? null,
      dinnerText: (r.dinnerText as string) ?? null,
    }))
    expect(checkDayDisplayStandard('package', days, null)).toEqual({ ok: true, issues: [] })
  })
})

// ---- 일차 글(일정 요약·추천일정) — 사장님 23:27 「제미나이로 샘플들처럼되게」: 샘플 고정·대상 규칙·모의 Gemini 응답으로 모습 확인
import fewshotDayText from '@/lib/__fixtures__/register-day-text-fewshot-1207.json'
import {
  applyDayTextsToSchedule,
  buildDayTextPrompt,
  checkDayRecommendText,
  checkDaySummaryText,
  generateRegisterDayTexts,
  parseDays,
  planDayTextTargets,
  stripTimePriceForRecommendInput,
  type DayTextProduct,
} from '@/lib/register-day-text-gemini'
import { BONGTOUR_FREE_DAY_BANNED_WORDS } from '@/lib/bongtour-free-day-voice-block'
import { __resetRegisterDayTextForTest, fireRegisterDayTextsAfterRegister, registerDayTextStopped } from '@/lib/register-parse2-geo'

describe('일차 글 — 샘플(12/7 이전 등록 상품)과 같은 모습, 어느 공급사든 같은 함수', () => {
  const pkg = (): DayTextProduct => ({
    title: '방콕 파타야 5일',
    travelScope: 'overseas',
    isFreeTravel: false,
    countryLabel: '태국',
    cityLabel: '방콕',
    schedule: [
      { day: 1, title: '인천 · 방콕', routeText: '인천 - 방콕', description: '인천에서 출발해 방콕에서 도착합니다. 방콕에서 첫날 일정을 이어갑니다. 첫날 리듬을 맞추며 일정을 이어갑니다.', hotelText: 'A호텔', supplierOriginal: { items: [{ title: '인천 출발', description: '방콕 수완나품 공항 도착 후 호텔 이동' }] } },
      { day: 2, title: '왓아룬 · 딸랏너이', routeText: '방콕 - 왓아룬 - 딸랏너이', description: '아침에 왓아룬을 둘러봐요. 딸랏너이 골목에서 카페를 들르고 저녁은 현지식으로 드시면 됩니다.' },
      { day: 3, title: '방콕 전일 자유일정', routeText: '방콕 - 자유일정', description: '숙박: A호텔 식사: 조식 호텔식' },
    ],
  })

  it('샘플 파일은 12/7 이전 등록 상품(출처 productId)이고 샘플 글 자체가 기준을 통과한다', () => {
    const all = [...fewshotDayText.summary, ...fewshotDayText.recommend]
    expect(all.length).toBeGreaterThanOrEqual(3)
    for (const s of all) {
      expect(s.productId).toMatch(/^c[a-z0-9]{20,}$/)
      expect(new Date(s.createdAt).getTime()).toBeLessThan(new Date('2026-12-07T00:00:00+09:00').getTime())
    }
    for (const s of fewshotDayText.summary) expect(checkDaySummaryText(s.text)).toEqual([])
    for (const s of fewshotDayText.recommend) expect(checkDayRecommendText(s.text)).toEqual([])
  })

  it('대상: 일반 일차는 일정 요약(기준 미달만), 자유일정 일차만 추천일정, 국내는 0', () => {
    expect(planDayTextTargets(pkg()).map((t) => [t.day, t.kind])).toEqual([
      [1, 'summary'],
      [3, 'recommend'],
    ])
    expect(planDayTextTargets({ ...pkg(), travelScope: 'domestic' })).toEqual([])
    // 자유여행(에어텔)은 모든 일차가 추천일정
    expect(planDayTextTargets({ ...pkg(), isFreeTravel: true }).every((t) => t.kind === 'recommend')).toBe(true)
  })

  it('프롬프트에 고정 샘플이 들어가고 가격은 없다; 모의 응답 → 기준 통과 글만 description 에, 기본일정 칸은 그대로', async () => {
    const p = pkg()
    const prompt = buildDayTextPrompt(p, planDayTextTargets(p))
    for (const s of [...fewshotDayText.summary, ...fewshotDayText.recommend]) expect(prompt).toContain(s.text)
    let calls = 0
    const mock = async () => {
      calls++
      return JSON.stringify({
        days: [
          { day: 1, text: '인천에서 출발해 방콕 수완나품 공항에 도착해요. 호텔로 이동해 체크인한 뒤 편안하게 쉬시면 됩니다.' },
          { day: 3, text: '저라면 아침에 왕궁 주변을 천천히 걸으며 하루를 시작합니다. 점심에는 차이나타운 야오와랏 거리에서 쌀국수와 망고 찹쌀밥을 먹어 보세요. 오후에는 아이콘시암에서 강변 풍경을 즐기는 것이 좋아요. 해가 지면 강가 야시장에서 꼬치구이를 맛보며 마무리하시면 좋습니다.' },
        ],
      })
    }
    const out = await generateRegisterDayTexts(p, mock)
    expect(calls).toBe(1)
    expect(out.status).toBe('generated')
    if (out.status !== 'generated') return
    expect(out.results.every((r) => r.ok)).toBe(true)
    const { schedule, changedDays } = applyDayTextsToSchedule(p.schedule, out.results)
    expect(changedDays).toEqual([1, 3])
    expect(schedule[1]).toEqual(p.schedule[1])
    expect(schedule[0].title).toBe(p.schedule[0].title)
    expect(schedule[0].supplierOriginal).toEqual(p.schedule[0].supplierOriginal)
    expect(schedule[0].hotelText).toBe('A호텔')
  })

  it('가격이 들어간 응답·형식 미달은 저장하지 않고, 429 는 멈춤(재시도 0)', async () => {
    const p = pkg()
    const bad = await generateRegisterDayTexts(p, async () =>
      JSON.stringify({ days: [{ day: 1, text: '공항에 도착해요. 입장료 20,000원을 내고 호텔에 갑니다.' }, { day: 3, text: '자유롭게 쉬세요.' }] }),
    )
    expect(bad.status === 'generated' && bad.results.every((r) => !r.ok)).toBe(true)
    let n = 0
    const stop = await generateRegisterDayTexts(p, async () => {
      n++
      throw new Error('[429 Too Many Requests] Resource has been exhausted')
    })
    expect(stop.status).toBe('stopped')
    expect(n).toBe(1)
  })

  it('프롬프트가 사후 검사와 같은 조건을 적는다 — 숫자 0, 금지어 전부, 숙소 근처 금지(예전엔 빠져 있어 Gemini 가 어겨 실패)', () => {
    const p = pkg()
    const prompt = buildDayTextPrompt(p, planDayTextTargets(p))
    expect(prompt).toContain('아라비아 숫자(0~9)를 한 글자도 쓰지 않습니다')
    for (const w of BONGTOUR_FREE_DAY_BANNED_WORDS) expect(prompt).toContain(w)
    expect(prompt).toContain('숙소 근처')
    expect(prompt).toContain('"숙박:"')
  })

  it('추천일정 입력에는 원문 설명·항목(시각·금액·숙박: 표식)을 넣지 않고, 일정요약 입력은 그대로 둔다', () => {
    const p = pkg()
    p.schedule[2] = { ...p.schedule[2], title: '노르트케테 케이블카 (15:00~17:00) 1인 4만원', description: '숙박: A호텔 식사: 조식 15:00 케이블카 3,000원', supplierOriginal: { items: [{ title: '케이블카', description: '입장료 20,000원' }] } }
    const prompt = buildDayTextPrompt(p, planDayTextTargets(p))
    expect(prompt).not.toContain('15:00')
    expect(prompt).not.toContain('3,000원')
    expect(prompt).not.toContain('20,000원')
    expect(prompt).toContain('방콕 수완나품 공항 도착 후 호텔 이동')
    expect(stripTimePriceForRecommendInput('케이블카 (15:00~17:00) 21층 전망대 4만원')).toBe('케이블카 21층 전망대')
  })

  it('응답 읽기: 코드펜스·"1일차"·배열·단일 객체도 같은 일차 글로 읽는다(글은 바꾸지 않음)', () => {
    const t = '저라면 골목을 걸어요.'
    expect(parseDays('```json\n{"days":[{"day":"1일차","text":"' + t + '"}]}\n```').get(1)).toBe(t)
    expect(parseDays('[{"day":2,"text":"' + t + '"}]').get(2)).toBe(t)
    expect(parseDays('{"day":3,"text":"' + t + '"}').get(3)).toBe(t)
    expect(parseDays('설명 {"days":[{"day":4,"text":" ' + t + ' "}]} 끝').get(4)).toBe(t)
    expect(parseDays('not json').size).toBe(0)
  })

  it('실패한 일차는 이유 코드와 응답 글을 기록한다(저장은 0)', async () => {
    const { runRegisterDayTextsForProduct } = await import('@/lib/register-day-text-persist')
    const sched = [{ day: 1, title: '방콕 자유일정', routeText: '방콕 - 자유일정', description: '' }]
    const updates: unknown[] = []
    const db = {
      product: {
        findUnique: async () => ({ id: 'x', title: 't', travelScope: 'overseas', listingKind: 'travel', productType: 'travel', country: '태국', primaryDestination: '방콕', destination: '방콕', schedule: JSON.stringify(sched) }),
        update: async (a: unknown) => updates.push(a),
      },
      fitItineraryMaster: { findUnique: async () => null },
      fitItineraryDay: { findMany: async () => [], update: async () => undefined },
    } as never
    const r = await runRegisterDayTextsForProduct(db, 'x', async () => JSON.stringify({ days: [{ day: 1, text: '방콕에서 가장 유명한 곳을 3곳 가요.' }] }))
    expect(r.written).toEqual([])
    expect(updates).toEqual([])
    expect(r.failedDays).toEqual([1])
    expect(r.failures?.[0].issues).toEqual(expect.arrayContaining(['sentence_count', 'number', 'banned_word']))
    expect(r.failures?.[0].text).toContain('가장 유명한')
  })

  it('교정 요청: 첫 응답이 검사에 걸린 일차만 이유를 알려 1회 다시 쓰게 하고, 같은 검사를 통과해야 저장한다(글을 코드로 고치지 않음)', async () => {
    const p: DayTextProduct = { ...pkg(), isFreeTravel: true, schedule: [pkg().schedule[1], pkg().schedule[2]] }
    const good = '저라면 왕궁 주변 골목을 천천히 걸으며 하루를 엽니다. 점심에는 차이나타운에서 쌀국수를 먹어 보세요. 오후에는 강변 사원에서 해 질 무렵 풍경을 보시면 좋아요. 저녁에는 야시장에서 꼬치구이를 맛보며 마무리하세요.'
    const prompts: string[] = []
    const out = await generateRegisterDayTexts(p, async (prompt) => {
      prompts.push(prompt)
      if (prompts.length === 1) return JSON.stringify({ days: [{ day: 2, text: good }, { day: 3, text: '방콕에서 가장 유명한 곳 3곳을 가요.' }] })
      return JSON.stringify({ days: [{ day: 3, text: good }] })
    })
    expect(prompts.length).toBe(2)
    expect(prompts[1]).toContain('[교정 요청]')
    expect(prompts[1]).toContain('[3일차] 앞서 쓴 글: 방콕에서 가장 유명한 곳 3곳을 가요.')
    expect(prompts[1]).toContain('금지어("유명")')
    expect(prompts[1]).not.toContain('[2일차]')
    expect(out.status === 'generated' && out.results.map((r) => [r.day, r.ok, !!r.corrected])).toEqual([[2, true, false], [3, true, true]])
    // 교정 뒤에도 걸리면 저장하지 않고 두 번 부르지 않는다
    let n = 0
    const still = await generateRegisterDayTexts(p, async () => (n++, JSON.stringify({ days: [{ day: 2, text: good }, { day: 3, text: '가장 좋은 곳 3곳.' }] })))
    expect(n).toBe(2)
    expect(still.status === 'generated' && still.results.map((r) => r.ok)).toEqual([true, false])
    // 교정 호출이 429 면 통과한 글은 남기고 멈춤 신호
    let c = 0
    const stop = await generateRegisterDayTexts(p, async () => {
      if (++c === 1) return JSON.stringify({ days: [{ day: 2, text: good }, { day: 3, text: '짧아요.' }] })
      throw new Error('429 quota')
    })
    expect(stop.status === 'generated' && stop.stopReason).toContain('429')
    expect(stop.status === 'generated' && stop.results[0].ok).toBe(true)
  })

  it('이미 상한까지 실패한 일차는 대상에서 빼 유료 호출을 하지 않는다', async () => {
    const p: DayTextProduct = { ...pkg(), isFreeTravel: true, schedule: [pkg().schedule[1]] }
    let calls = 0
    const out = await generateRegisterDayTexts(p, async () => (calls++, '{}'), { skipDay: () => true })
    expect(out.status).toBe('nothing_to_do')
    expect(calls).toBe(0)
  })

  it('진행 상태: 재시작은 처리한 상품을 건너뛰고, 실패는 서로 다른 날로만 세며, 같은 날 2회 실패면 멈춘다', async () => {
    const st = await import('@/lib/register-day-text-fill-state')
    const s0 = st.loadDayTextFillState(null, 'req1')
    st.applyDayTextResult(s0, 'pA', { status: 'generated', written: [1], failures: [{ day: 2, kind: 'recommend', issues: ['number', 'sentence_count'] }] })
    st.applyDayTextResult(s0, 'pB', { status: 'failed', written: [] })
    st.applyDayTextResult(s0, 'pC', { status: 'nothing_to_do', written: [] })
    expect(s0.visited).toEqual(['pA', 'pC'])
    const s1 = st.loadDayTextFillState(JSON.parse(JSON.stringify(s0)), 'req1')
    expect(s1.visited).toEqual(['pA', 'pC'])
    expect(st.shouldSkipDayTextDay(s1, 'pA', 2)).toBe(false)
    // 새 요청: 처리 목록만 비우고 실패 횟수는 이어진다
    const s2 = st.loadDayTextFillState(JSON.parse(JSON.stringify(s1)), 'req2')
    expect(s2.visited).toEqual([])
    st.applyDayTextResult(s2, 'pA', { status: 'generated', written: [], failures: [{ day: 2, kind: 'recommend', issues: ['number'] }] })
    expect(st.shouldSkipDayTextDay(s2, 'pA', 2)).toBe(true)
    expect(st.summarizeDayTextFailing(s2)).toMatchObject({ stillFailingDays: 1, stillFailingProducts: 1, capped: 1 })
    // 나중에 통과하면 실패 목록에서 빠진다
    st.applyDayTextResult(s2, 'pA', { status: 'generated', written: [2] })
    expect(st.summarizeDayTextFailing(s2).stillFailingDays).toBe(0)
  })

  it('분류 유지(사장님 12/8 04:18): 추천일정으로 쓴 4문장 글은 본문에 「자유일정」이 없어도 다시 대상이 되지 않는다', async () => {
    const { isWrittenRecommendText } = await import('@/lib/register-day-text-gemini')
    const rec = '저라면 구름이 걸린 테이블 마운틴에 올라 도시를 내려다보며 아침을 엽니다. 펭귄들이 모인 볼더스 해변을 산책하며 바다 풍경을 눈에 담아 보세요. 근처 해산물 식당에서 새우와 생선구이를 맛보시면 좋아요. 해 질 무렵 항구 쪽을 천천히 걸으면 하루가 편하게 마무리돼요.'
    expect(isWrittenRecommendText(rec)).toBe(true)
    const p: DayTextProduct = { ...pkg(), schedule: [{ day: 1, title: '케이프타운', routeText: '케이프타운', description: rec }] }
    expect(planDayTextTargets(p)).toEqual([])
    // 기준은 그대로: 4문장이어도 추천일정 검사에 걸리는 글(숫자)은 추천으로 보지 않는다 → 일정요약 대상(문장 수)
    const bad = rec.replace('새우', '새우 2마리')
    expect(isWrittenRecommendText(bad)).toBe(false)
    expect(planDayTextTargets({ ...p, schedule: [{ day: 1, title: '케이프타운', routeText: '케이프타운', description: bad }] }).map((t) => t.kind)).toEqual(['summary'])
    // 3문장 일정요약은 그대로 일정요약 기준 통과(대상 아님), 5문장 원문은 대상
    expect(isWrittenRecommendText('공항에 도착해요. 호텔로 이동해요. 쉬어요.')).toBe(false)
  })

  it('실패한 날만 다시: 앞 요청이 대상 상품을 모두 처리했을 때만, 그때 남은 실패 날 목록으로', async () => {
    const st = await import('@/lib/register-day-text-fill-state')
    const prev = { requestAt: 'r1', visited: ['a', 'b'], attempts: { 'a:2': 1 }, failing: { 'a:2': { kind: 'recommend', issues: ['time_or_price'] } } }
    expect(st.prevRequestCompleted(prev, 'r2', ['a', 'b'])).toBe(true)
    expect(st.prevRequestCompleted(prev, 'r1', ['a', 'b'])).toBe(false)
    expect(st.prevRequestCompleted({ ...prev, visited: ['a'] }, 'r2', ['a', 'b'])).toBe(false)
    const s2 = st.loadDayTextFillState(prev, 'r2')
    expect(s2.visited).toEqual([])
    expect(st.shouldSkipDayTextDay(s2, 'a', 2)).toBe(false)
    s2.retryOnly = Object.keys(s2.failing)
    // 재시작해도 같은 요청이면 목록 유지
    expect(st.loadDayTextFillState(JSON.parse(JSON.stringify(s2)), 'r2').retryOnly).toEqual(['a:2'])
    expect(st.loadDayTextFillState(JSON.parse(JSON.stringify(s2)), 'r3').retryOnly).toBeUndefined()
    // forceDay: 실패로 남은 날은 지금 글이 기준을 통과해도 대상(그 날만), 다른 날은 그대로
    const p = pkg()
    expect(planDayTextTargets(p, { forceDay: (d) => d === 2 }).map((t) => [t.day, t.reasons[0]])).toEqual([[1, expect.any(String)], [2, 'retry_failed_day'], [3, expect.any(String)]])
  })

  it('등록 훅: 동시 최대 3, 멈춤 뒤에는 새 상품을 부르지 않는다', async () => {
    __resetRegisterDayTextForTest()
    let running = 0
    let peak = 0
    const run = async (id: string) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((r) => setTimeout(r, 5))
      running--
      return id === 'p3' ? { status: 'stopped', reason: '429' } : { status: 'generated' }
    }
    await Promise.all(['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => fireRegisterDayTextsAfterRegister(id, { run })))
    expect(peak).toBeLessThanOrEqual(3)
    expect(registerDayTextStopped()).toBe('429')
    let called = false
    await fireRegisterDayTextsAfterRegister('p6', { run: async () => ((called = true), { status: 'generated' }) })
    expect(called).toBe(false)
    __resetRegisterDayTextForTest()
  })
})

describe('일차 글 채우기 — 준비 단계(Fit 없는 에어텔 추정 금액 포함 생성)가 429 를 내면 멈춘다', () => {
  it('prepare stop → 이후 상품 시작 안 함, 쓰기 0', async () => {
    const { fillRegisterDayTexts } = await import('@/lib/register-day-text-persist')
    const touched: string[] = []
    const db = {
      product: { findUnique: async () => null, update: async () => touched.push('update') },
      fitItineraryMaster: { findUnique: async () => null },
      fitItineraryDay: { findMany: async () => [], update: async () => touched.push('fit') },
    } as never
    const prepared: string[] = []
    const r = await fillRegisterDayTexts(db, ['a', 'b', 'c'], async () => '{}', {
      concurrency: 1,
      backup: async () => undefined,
      prepare: async (id) => (prepared.push(id), id === 'a' ? { stop: '429 quota' } : undefined),
    })
    expect(r.stopped).toBe('429 quota')
    expect(prepared).toEqual(['a'])
    expect(touched).toEqual([])
  })
})

describe('장소 줄 빈 괄호·일차 사진 — 프라하(cmnt8ue12008k11jjrt38m0a2) DAY1 「브로츠와프 공항 도착 ( )」', () => {
  const day = (over: Record<string, unknown>) => ({ day: 1, title: 't', routeText: 'r', description: 'd', detailItems: 1, lunchText: 'x', hotelText: 'h', ...over })
  it('공통 정리 함수는 괄호 안 소요시간을 지울 때 빈 괄호를 남기지 않는다', async () => {
    const { stripRegisterScheduleRouteFlightDurationBlocks } = await import('@/lib/register-schedule-route-place-noise')
    const out = stripRegisterScheduleRouteFlightDurationBlocks('브로츠와프 공항 도착 (약 13시간 35분 소요) - 중세 시장 리넥광장(구 시장관장)')
    expect(out).toBe('브로츠와프 공항 도착 - 중세 시장 리넥광장(구 시장관장)')
    expect(out).not.toMatch(/[(（]\s*[)）]/)
  })
  it('장소 줄·제목에 빈 괄호가 있으면 기준 미달, 내용 있는 괄호는 통과', () => {
    const bad = checkDayDisplayStandard('package', [day({ routeText: '브로츠와프 공항 도착 ( ) - 중세 시장 리넥광장(구 시장관장)' }), day({ day: 2, title: '출발 （ ）' })], null)
    expect(bad.issues).toEqual([{ day: 1, cell: 'routeText:emptyParen' }, { day: 2, cell: 'title:emptyParen' }])
    expect(checkDayDisplayStandard('package', [day({ routeText: '중세 시장 리넥광장(구 시장관장)' })], null).ok).toBe(true)
  })
  it('일차 사진 URL 이 있고 HEAD 200 이어야 한다(URL 없음·404 는 기준 미달)', () => {
    const u = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/x.webp'
    expect(checkDayDisplayStandard('package', [day({ imageUrl: u, imageHttpStatus: 200 })], null).ok).toBe(true)
    expect(checkDayDisplayStandard('package', [day({ imageUrl: '' })], null).issues).toEqual([{ day: 1, cell: 'photo' }])
    expect(checkDayDisplayStandard('package', [day({ imageUrl: u, imageHttpStatus: 404 })], null).issues).toEqual([{ day: 1, cell: 'photo:http404' }])
    const fit = [{ dayNumber: 1, title: 't', summary: 's', activities: [{ category: 'attraction', title: 'a', hasDescription: true, durationMinutes: 60, location: 'l' }] }]
    expect(checkDayDisplayStandard('free_travel', [{ day: 1, imageUrl: u, imageHttpStatus: 404 }], fit).issues).toEqual([{ day: 1, cell: 'photo:http404' }])
    expect(checkDayDisplayStandard('free_travel', [{ day: 1, hasImage: true }], fit).ok).toBe(true)
  })
})

describe('추천일정 금액 — 메모 칸 현지 통화(사장님 12-08 00:16), 원화 화면 0', () => {
  it('메모 칸 형식: 통화코드+숫자, 기존 메모는 | 뒤에 보존, KRW 금지', async () => {
    const m = await import('@/lib/fit-local-cost')
    expect(m.composeLocalCostNote({ currency: 'JPY', amount: 1500 }, null)).toBe('JPY 1500')
    expect(m.composeLocalCostNote({ currency: 'EUR', amount: 12 }, '현지 통화 약 18 EUR 기준')).toBe('EUR 12 | 현지 통화 약 18 EUR 기준')
    expect(m.composeLocalCostNote({ currency: 'EUR', amount: 14 }, 'EUR 12 | 조식 포함 상품')).toBe('EUR 14 | 조식 포함 상품')
    expect(m.composeLocalCostNote(null, '야외 관람 무료')).toBe('야외 관람 무료')
    expect(m.composeLocalCostNote({ currency: 'KRW', amount: 15000 }, '메모')).toBe('메모')
    expect(m.checkLocalCostNote('JPY 1500')).toEqual([])
    expect(m.checkLocalCostNote('JPY 1,500')).toEqual(['bad_format'])
    expect(m.checkLocalCostNote('KRW 15000')).toEqual(['krw_currency'])
    expect(m.checkLocalCostNote('야외 관람 무료')).toEqual([])
  })
  it('화면 표시: ¥1,500·€12·150,000₫·1,200 CZK, 옛 추정 메모·원화는 그리지 않음', async () => {
    const { localCostLabelFromNote } = await import('@/lib/fit-local-cost')
    expect(localCostLabelFromNote('JPY 1500')).toBe('¥1,500')
    expect(localCostLabelFromNote('EUR 12 | 현지 통화 약 18 EUR 기준')).toBe('€12')
    expect(localCostLabelFromNote('VND 150000')).toBe('150,000₫')
    expect(localCostLabelFromNote('CZK 1200')).toBe('1,200 CZK')
    expect(localCostLabelFromNote('현지 통화 약 1,300엔 기준')).toBeNull()
    expect(localCostLabelFromNote('KRW 15000')).toBeNull()
  })
  it('공통 검사: 메모 형식 위반·원화 화면 표시 건수', async () => {
    const { localCostLabelFromNote } = await import('@/lib/fit-local-cost')
    const { checkFitActivityCostDisplay } = await import('@/lib/register-standard')
    expect(checkFitActivityCostDisplay([{ estimatedCostNote: 'JPY 1500' }, { estimatedCostNote: '무료' }, { estimatedCostNote: null }], localCostLabelFromNote)).toEqual({ ok: true, noteFormat: 0, krwOnScreen: 0 })
    expect(checkFitActivityCostDisplay([{ estimatedCostNote: 'JPY 1,500' }], localCostLabelFromNote).noteFormat).toBe(1)
    expect(checkFitActivityCostDisplay([{ estimatedCostNote: 'x' }], () => '약 15,000원').krwOnScreen).toBe(1)
  })
  it('화면 코드는 원화 칸을 그리지 않는다(ItineraryView·일차 초안)', () => {
    for (const f of ['components/itinerary/ItineraryView.tsx', 'lib/register-air-hotel-itinerary-day-drafts.ts']) {
      const src = readFileSync(f, 'utf8')
      expect(src).toContain('localCostLabelFromNote(')
      expect(src).not.toMatch(/₩\{act\.estimatedCostKrw|estimatedCostKrw\.toLocaleString/)
    }
  })
})

describe('금액 채우기 — 그라운딩 확인 금액만, 원화 칸 비움, 메모 보존, 그라운딩 없으면 멈춤', () => {
  const product = (id: string) => ({
    productId: id, title: 'p', country: '일본', city: '오사카',
    days: [{ dayNumber: 1, title: 'd', activities: [
      { id: `${id}-a1`, title: '오사카성 천수각', category: 'attraction', location: '오사카성', description: null, estimatedCostKrw: 12000, estimatedCostNote: '현지 통화 약 1,200엔 기준' },
      { id: `${id}-a2`, title: '도톤보리 산책', category: 'attraction', location: '도톤보리', description: null, estimatedCostKrw: null, estimatedCostNote: null },
    ] }],
  })
  const fakeDb = () => {
    const writes: Array<{ id: string; data: unknown }> = []
    const db = {
      fitItineraryActivity: { update: (a: { where: { id: string }; data: unknown }) => (writes.push({ id: a.where.id, data: a.data }), a) },
      $transaction: async (ops: unknown[]) => ops,
    } as never
    return { db, writes }
  }
  it('그라운딩 있음: 확인된 금액만 메모 칸, 원화 칸 null, 짐작(KRW·이상한 값) 버림', async () => {
    const { fillLocalCosts } = await import('@/lib/fit-local-cost-fill')
    const { db, writes } = fakeDb()
    const gen = async () => ({ grounded: true, text: '[{"id":"P1-a1","currency":"JPY","amount":1200},{"id":"P1-a2","currency":"KRW","amount":5000}]' })
    const r = await fillLocalCosts(db, [product('P1')], gen, { backup: async () => undefined })
    expect(r.groundingCheck).toBe('ok')
    expect({ confirmed: r.confirmed, blank: r.blank, krwCleared: r.krwCleared }).toEqual({ confirmed: 1, blank: 1, krwCleared: 1 })
    expect(writes).toEqual([{ id: 'P1-a1', data: { estimatedCostKrw: null, estimatedCostNote: 'JPY 1200 | 현지 통화 약 1,200엔 기준' } }])
  })
  it('첫 상품에 그라운딩이 없으면 금액 0·이후 상품 시작 안 함', async () => {
    const { fillLocalCosts } = await import('@/lib/fit-local-cost-fill')
    const { db, writes } = fakeDb()
    const seen: string[] = []
    const gen = async (prompt: string) => (seen.push(prompt), { grounded: false, text: '[{"id":"P1-a1","currency":"JPY","amount":1200}]' })
    const r = await fillLocalCosts(db, [product('P1'), product('P2')], gen, { backup: async () => undefined })
    expect(r.groundingCheck).toBe('failed')
    expect(r.confirmed).toBe(0)
    expect(seen.length).toBe(1)
    expect(writes.every((w) => (w.data as { estimatedCostNote: unknown }).estimatedCostNote === '현지 통화 약 1,200엔 기준')).toBe(true)
  })
  it('429 면 멈춘다', async () => {
    const { fillLocalCosts } = await import('@/lib/fit-local-cost-fill')
    const { db } = fakeDb()
    const r = await fillLocalCosts(db, [product('P1'), product('P2')], async () => { throw new Error('429 Too Many Requests') }, { backup: async () => undefined })
    expect(r.stopped).toMatch(/429/)
    expect(r.ran).toBe(1)
  })
})

describe('배포로 죽은 실행 행 이어 받기', () => {
  it('끝나지 않았고 프로세스 시작 전 것이며 5분 지났을 때만', async () => {
    const { isStaleRunRow } = await import('@/lib/scraper-state-stale-reclaim')
    const start = new Date('2026-12-08T00:00:00Z')
    const old = { lastStartedAt: new Date('2026-12-07T23:00:00Z'), lastFinishedAt: null }
    expect(isStaleRunRow(old, new Date('2026-12-08T00:06:00Z'), start)).toBe(true)
    expect(isStaleRunRow(old, new Date('2026-12-08T00:03:00Z'), start)).toBe(false)
    expect(isStaleRunRow({ ...old, lastFinishedAt: new Date() }, new Date('2026-12-08T00:06:00Z'), start)).toBe(false)
    expect(isStaleRunRow({ lastStartedAt: new Date('2026-12-08T00:01:00Z'), lastFinishedAt: null }, new Date('2026-12-08T00:06:00Z'), start)).toBe(false)
  })
})

import { DAY_DISPLAY_EMPTY_PAREN_RE as EMPTY_PAREN_RE_1208, stripEmptyParensForDisplay } from '@/lib/register-standard'
import { applyEmptyParenCleanupToDetailModel } from '@/lib/product-public-detail/empty-paren-render'
// REGRESSION-FREEZE[empty-paren-display-1208]: 사장님 2026-12-08 01:24 「빈 괄호는 화면 표시 코드에서 지우게 해」
describe('빈 괄호 화면 표시 정리 (empty-paren-display-1208)', () => {
  it('일치: 저장된 빈 괄호는 지우고 앞뒤 공백을 정리한다 (프라하 DAY 1)', () => {
    expect(stripEmptyParensForDisplay('브로츠와프 공항 도착 ( ) - 중세 시장 리넥광장(구 시장관장)')).toBe(
      '브로츠와프 공항 도착 - 중세 시장 리넥광장(구 시장관장)',
    )
    expect(stripEmptyParensForDisplay('공항 도착 ()')).toBe('공항 도착')
    expect(stripEmptyParensForDisplay('공항 도착（　）, 호텔 이동')).toBe('공항 도착, 호텔 이동')
    expect(stripEmptyParensForDisplay('( ) 시내 관광')).toBe('시내 관광')
    expect(stripEmptyParensForDisplay('첫째 줄 ( )\n둘째 줄 (전용차량)')).toBe('첫째 줄\n둘째 줄 (전용차량)')
  })

  it('불일치: 내용 있는 괄호·빈 괄호 없는 문장은 한 글자도 바꾸지 않는다', () => {
    const keep = [
      '중세 시장 리넥광장(구 시장관장)',
      '프라하 성 (약 2시간 소요)',
      '호텔 조식 후  이동',
      '  들여쓰기 있는 줄',
      '(자유일정) 시내',
      '',
    ]
    for (const s of keep) expect(stripEmptyParensForDisplay(s)).toBe(s)
  })

  it('정리 결과는 공통 검사(빈 괄호 0)를 통과하고 정상 괄호는 남는다', () => {
    const out = stripEmptyParensForDisplay('브로츠와프 공항 도착 ( ) - 중세 시장 리넥광장(구 시장관장)')
    expect(EMPTY_PAREN_RE_1208.test(out)).toBe(false)
    expect(out).toContain('(구 시장관장)')
  })

  it('화면 모델: schedule 장소줄·제목·설명만 정리하고 원본 모델·가격은 그대로 둔다', () => {
    const model = {
      variant: 'package',
      viewProduct: {
        id: 'p1',
        priceFrom: 2290000,
        schedule: [
          { day: 1, routeText: '브로츠와프 공항 도착 ( ) - 중세 시장 리넥광장(구 시장관장)', title: '여정 시작', description: '설명 ( ) 끝' },
          { day: 2, routeText: '프라하 성 (약 2시간 소요)', title: '프라하', description: '정상' },
        ],
      },
    } as unknown as Parameters<typeof applyEmptyParenCleanupToDetailModel>[0]
    const before = JSON.stringify(model)
    const out = applyEmptyParenCleanupToDetailModel(model) as unknown as {
      viewProduct: { priceFrom: number; schedule: Array<{ routeText: string; title: string; description: string }> }
    }
    expect(JSON.stringify(model)).toBe(before)
    expect(out.viewProduct.schedule[0].routeText).toBe('브로츠와프 공항 도착 - 중세 시장 리넥광장(구 시장관장)')
    expect(out.viewProduct.schedule[0].description).toBe('설명 끝')
    expect(out.viewProduct.schedule[1]).toBe((model as unknown as { viewProduct: { schedule: unknown[] } }).viewProduct.schedule[1])
    expect(out.viewProduct.priceFrom).toBe(2290000)
    const clean = { variant: 'package', viewProduct: { schedule: [{ routeText: '정상 (괄호)' }] } } as unknown as Parameters<
      typeof applyEmptyParenCleanupToDetailModel
    >[0]
    expect(applyEmptyParenCleanupToDetailModel(clean)).toBe(clean)
  })
})
