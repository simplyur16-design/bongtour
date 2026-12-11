/**
 * 필리핀 상품 저장값 고치기(사장님 2026-12-12 07:55).
 * 일정 글자는 2026-12-12 DB SELECT(읽기만)로 읽은 실제 저장값이다(옛 값 = 정해 둔 from).
 */
import { describe, expect, it } from 'vitest'
import { registerScheduleKeywordMatchesOwnDayRoute } from '@/lib/register-pre-photo-verify'
import {
  applyDayOps,
  checkDatafix,
  planDatafixWrites,
  runDatafix,
  verifyDatafixAfter,
  PH_DATAFIX_1212,
  type DatafixItineraryRow,
  type DatafixProductRow,
  type DatafixWrite,
} from '@/lib/ph-datafix-1212'

const K = PH_DATAFIX_1212
const CMX6 = 'cmx6ohrka1ynkrparrsb2kecs'
const LT0102 = 'cmv3uepe50h4sd11e4jfobdvv'

/** 실제 저장 일정 모양 — from 값 + 손대지 않는 칸 */
function scheduleOf(id: string): string {
  const t = K.schedule.find((s) => s.id === id)!
  const maxDay = Math.max(id === CMX6 ? 18 : 5, ...t.ops.map((o) => o.day))
  const rows = Array.from({ length: maxDay }, (_, i) => ({ day: i + 1, title: `d${i + 1}`, routeText: `r${i + 1}`, description: '설명', imageKeyword: '', supplierOriginal: null }))
  for (const o of t.ops) {
    const r = rows[o.day - 1] as Record<string, unknown>
    if (o.field === 'cities') r.cities = o.from === null ? (id === 'cmwhteiz20d4hfbfnaax9uvyp' ? [] : null) : o.from
    else r[o.field] = o.from
  }
  return JSON.stringify(rows)
}

function startRows(): { products: DatafixProductRow[]; days: DatafixItineraryRow[] } {
  const products: DatafixProductRow[] = [
    ...K.airport.map((a) => ({ id: a.id, departureAirportLabel: null, localDepartureTag: [], schedule: '[]', departureAirports: ['인천국제공항', null, null] })),
    ...K.schedule.map((s) => ({ id: s.id, departureAirportLabel: 'incheon', localDepartureTag: [], schedule: scheduleOf(s.id), departureAirports: [] })),
  ]
  const days: DatafixItineraryRow[] = K.itineraryCity.map((c) => ({
    productId: c.productId,
    day: c.day,
    city: c.from,
    summaryTextRaw: K.itinerarySummary.find((m) => m.productId === c.productId && m.day === c.day)?.from ?? '다른 일차 설명',
  }))
  return { products, days }
}

function fakeDeps(start = startRows(), opts: { failBackup?: boolean; countDelta?: number } = {}) {
  let db = structuredClone(start)
  let backups = 0
  return {
    get db() {
      return db
    },
    get backups() {
      return backups
    },
    deps: {
      load: async () => structuredClone(db),
      backupAll: async () => {
        if (opts.failBackup) throw new Error('ncloud_down')
        backups++
      },
      writeAll: async (writes: DatafixWrite[]) => {
        const next = structuredClone(db)
        let product = 0
        let itineraryDay = 0
        for (const w of writes) {
          if (w.kind === 'airport') {
            const p = next.products.find((x) => x.id === w.id && x.departureAirportLabel === null)
            if (p) (p.departureAirportLabel = w.to), product++
          } else if (w.kind === 'schedule') {
            const p = next.products.find((x) => x.id === w.id && x.schedule === w.fromSchedule)
            if (p) (p.schedule = w.toSchedule), product++
          } else if (w.kind === 'itineraryCity') {
            const d = next.days.find((x) => x.productId === w.productId && x.day === w.day && x.city === w.from)
            if (d) (d.city = w.to), itineraryDay++
          } else {
            const d = next.days.find((x) => x.productId === w.productId && x.day === w.day && x.summaryTextRaw === w.from)
            if (d) (d.summaryTextRaw = w.to), itineraryDay++
          }
        }
        product += opts.countDelta ?? 0
        if (product !== K.plannedProductRows || itineraryDay !== K.plannedItineraryRows) throw new Error(`ph_datafix_1212_count_mismatch:${product}+${itineraryDay}`)
        db = next
        return { product, itineraryDay }
      },
    },
  }
}

describe('필리핀 상품 저장값 고치기', () => {
  it('계획 행 수: Product 12(공항 2 + 일정 10) · ItineraryDay 5(도시 4 + 1일차 설명 1)', () => {
    expect(K.airport.length + K.schedule.length).toBe(K.plannedProductRows)
    expect(K.itineraryCity.length + K.itinerarySummary.length).toBe(K.plannedItineraryRows)
    expect(new Set([...K.airport.map((a) => a.id), ...K.schedule.map((s) => s.id)]).size).toBe(12)
  })

  it('원문 미확인 칸은 대상에 없다(0317·0370 공항, 0298 도시)', () => {
    const ids = [...K.airport.map((a) => a.id), ...K.schedule.map((s) => s.id)]
    for (const id of ['cmx0g11vh0062ih4ilfxmqgpw', 'cmx4qhhof00p5csy96n01nkwh', 'cmwtb3pau1m3vqx3an5f6eayk']) expect(ids).not.toContain(id)
  })

  it('새 값에 공지·퍼스 글자가 남지 않는다', () => {
    const all = JSON.stringify([K.schedule.flatMap((s) => s.ops.map((o) => o.to)), K.itineraryCity.map((c) => c.to)])
    expect(all).not.toMatch(/전자담배|퍼스|Perth/)
  })

  it('지금 값이 정해 둔 옛 값이면 확인 통과, 쓰고 다시 읽으면 새 값', async () => {
    const f = fakeDeps()
    const r = await runDatafix(f.deps)
    expect(r.status).toBe('written')
    expect(r.written).toBe(17)
    expect(f.backups).toBe(1)
    if (r.status === 'written') expect(r.after.every((c) => c.ok)).toBe(true)
    const clark = JSON.parse(f.db.products.find((p) => p.id === 'cmwhteiz20d4hfbfnaax9uvyp')!.schedule!)
    expect(clark[0]).toMatchObject({ routeText: '클락', cities: ['클락'], imageKeyword: 'Clark', supplierOriginal: null })
    expect(clark[4].routeText).toBe('클락')
    const lt = JSON.parse(f.db.products.find((p) => p.id === 'cmv3uepe50h4sd11e4jfobdvv')!.schedule!)
    expect(lt.map((d: { title: string }) => d.title).slice(0, 4)).toEqual(['', '세부', '세부', '세부'])
    expect(f.db.days.map((d) => d.city)).toEqual([null, '세부', '세부', '세부'])
  })

  it('한 칸이라도 이미 바뀌었으면 아무것도 쓰지 않음', async () => {
    const s = startRows()
    const p = s.products.find((x) => x.id === 'cmx4wxxue006hrparqaz8a5dr')!
    const arr = JSON.parse(p.schedule!)
    arr[3].cities = ['세부']
    p.schedule = JSON.stringify(arr)
    const f = fakeDeps(s)
    const r = await runDatafix(f.deps)
    expect(r.status).toBe('check_failed')
    expect(r.written).toBe(0)
    expect(f.backups).toBe(0)
    expect(r.checks.find((c) => c.key === 'schedule:pkg-hn-0374')!.why).toBe('changed:day4.cities')
  })

  it('공항: 라벨이 이미 있거나 출발일 행이 인천이 아니면 쓰지 않음', () => {
    const s = startRows()
    s.products[0] = { ...s.products[0]!, departureAirportLabel: 'busan' }
    expect(checkDatafix(s.products, s.days).ok).toBe(false)
    const s2 = startRows()
    s2.products[1] = { ...s2.products[1]!, departureAirports: [null] }
    expect(checkDatafix(s2.products, s2.days).checks.find((c) => c.key === 'airport:pkg-hn-0315')!.why).toBe('departure_rows_airport:none')
  })

  it('일차 도시 칸이 바뀌었으면 쓰지 않음', () => {
    const s = startRows()
    s.days[2] = { ...s.days[2]!, city: '세부' }
    expect(checkDatafix(s.products, s.days).ok).toBe(false)
  })

  it('백업 실패면 0건', async () => {
    const f = fakeDeps(startRows(), { failBackup: true })
    const r = await runDatafix(f.deps)
    expect(r).toMatchObject({ written: 0, status: 'backup_failed' })
    expect(f.db).toEqual(startRows())
  })

  it('쓴 행 수가 계획과 다르면 되돌림', async () => {
    const f = fakeDeps(startRows(), { countDelta: -1 })
    const r = await runDatafix(f.deps)
    expect(r).toMatchObject({ written: 0, status: 'rolled_back' })
    expect(f.db).toEqual(startRows())
  })

  it('일정 JSON 다른 칸·다른 일차는 그대로', () => {
    const s = startRows()
    const id = 'cmwh376pa000p3osm1s2zkute'
    const before = JSON.parse(s.products.find((p) => p.id === id)!.schedule!)
    const w = planDatafixWrites(s.products).find((x) => x.kind === 'schedule' && x.id === id) as Extract<DatafixWrite, { kind: 'schedule' }>
    const after = JSON.parse(w.toSchedule)
    expect(after[1]).toEqual({ ...before[1], cities: ['보라카이'] })
    expect([after[0], after[2], after[3], after[4]]).toEqual([before[0], before[2], before[3], before[4]])
  })

  it('깨진 일정·같은 일차 두 줄이면 쓰지 않음', () => {
    expect(applyDayOps('{', K.schedule[2]!.ops).ok).toBe(false)
    expect(applyDayOps(JSON.stringify([{ day: 2 }, { day: 2 }]), K.schedule[2]!.ops).why).toBe('day_2_rows:2')
  })

  it('다시 읽기 확인: 옛 값이면 실패로 보인다', () => {
    const s = startRows()
    expect(verifyDatafixAfter(s.products, s.days).every((c) => !c.ok)).toBe(true)
  })

  // ── 12-12 08:36 추가: 남미 6일차 키워드 · pkg-lt-0102 1일차 summaryTextRaw ──
  const KW6 = 'Salar de Uyuni salt flats mirror Bolivia'
  const cmxSchedule = (db: { products: DatafixProductRow[] }) => JSON.parse(db.products.find((p) => p.id === CMX6)!.schedule!) as Array<Record<string, unknown>>

  it('남미 6일차: 빈 칸일 때만 쓰고 9일차·다른 일차·다른 칸은 그대로', async () => {
    const f = fakeDeps()
    const before = cmxSchedule(f.db)
    expect(before[5]!.imageKeyword).toBe('')
    expect(before[8]!.imageKeyword).toBe('')
    const r = await runDatafix(f.deps)
    expect(r.status).toBe('written')
    const after = cmxSchedule(f.db)
    expect(after[5]).toEqual({ ...before[5], imageKeyword: KW6 })
    expect(after[8]).toEqual(before[8]) // 9일차 손대지 않음
    expect(after[8]!.imageKeyword).toBe('')
    expect(after.filter((_, i) => i !== 5)).toEqual(before.filter((_, i) => i !== 5))
    expect(K.schedule.find((t) => t.id === CMX6)!.ops.map((o) => o.day)).toEqual([6])
  })

  it('남미 6일차 키워드가 이미 있으면(비어 있지 않으면) 아무것도 쓰지 않음', async () => {
    const s = startRows()
    const p = s.products.find((x) => x.id === CMX6)!
    const arr = JSON.parse(p.schedule!)
    arr[5].imageKeyword = 'Something Else'
    p.schedule = JSON.stringify(arr)
    const f = fakeDeps(s)
    const r = await runDatafix(f.deps)
    expect(r).toMatchObject({ written: 0, status: 'check_failed' })
    expect(r.checks.find((c) => c.key === 'schedule:' + K.schedule.find((t) => t.id === CMX6)!.slug)!.why).toBe('changed:day6.imageKeyword')
    expect(f.backups).toBe(0)
  })

  it('남미 6일차 키워드는 그날 동선과 맞고, 다른 날 동선에는 여전히 맞지 않는다(가드 그대로)', () => {
    expect(registerScheduleKeywordMatchesOwnDayRoute('콜차니 마을 - 소금사막 - STARS WATCHING TOUR', KW6)).toBe(true)
    expect(registerScheduleKeywordMatchesOwnDayRoute('쿠스코 - 우루밤바 - 산토도밍고 성당 - 아르마스광장', KW6)).toBe(false)
  })

  it('pkg-lt-0102 1일차 summaryTextRaw: 공지 문장만 빠지고 나머지 글자는 그대로', async () => {
    const m = K.itinerarySummary[0]!
    expect(m.productId).toBe(LT0102)
    expect(m.from).toMatch(/보호자|전자담배/)
    expect(m.to).not.toMatch(/보호자|전자담배|공지/)
    expect(m.from.endsWith(m.to)).toBe(true) // 남은 글자는 옛 값의 끝부분 그대로
    expect(m.from.slice(0, m.from.length - m.to.length).trim().split('. ').filter(Boolean)).toHaveLength(2) // 빠진 것은 공지 두 문장뿐
    const f = fakeDeps()
    const before = structuredClone(f.db.days)
    const r = await runDatafix(f.deps)
    expect(r.status).toBe('written')
    const d1 = f.db.days.find((d) => d.productId === LT0102 && d.day === 1)!
    expect(d1.summaryTextRaw).toBe(m.to)
    expect(f.db.days.filter((d) => d.day !== 1).map((d) => d.summaryTextRaw)).toEqual(before.filter((d) => d.day !== 1).map((d) => d.summaryTextRaw))
  })

  it('pkg-lt-0102 1일차 summaryTextRaw 가 옛 값과 한 글자라도 다르면 아무것도 쓰지 않음', async () => {
    const s = startRows()
    const d = s.days.find((x) => x.productId === LT0102 && x.day === 1)!
    d.summaryTextRaw = d.summaryTextRaw + ' '
    const f = fakeDeps(s)
    const r = await runDatafix(f.deps)
    expect(r).toMatchObject({ written: 0, status: 'check_failed' })
    expect(r.checks.find((c) => c.key.startsWith('itinerarySummary:'))!.why).toBe('summary_changed')
    expect(f.backups).toBe(0)
    expect(f.db).toEqual(s)
  })

  it('6일차·summaryTextRaw 추가분도: 백업 실패면 0건, 행 수가 다르면 되돌림', async () => {
    const f1 = fakeDeps(startRows(), { failBackup: true })
    expect(await runDatafix(f1.deps)).toMatchObject({ written: 0, status: 'backup_failed' })
    expect(f1.db).toEqual(startRows())
    expect(cmxSchedule(f1.db)[5]!.imageKeyword).toBe('')
    const f2 = fakeDeps(startRows(), { countDelta: 1 })
    expect(await runDatafix(f2.deps)).toMatchObject({ written: 0, status: 'rolled_back' })
    expect(f2.db).toEqual(startRows())
  })

  it('계획 행 수 상수: 12·5', () => {
    expect([K.plannedProductRows, K.plannedItineraryRows]).toEqual([12, 5])
  })
})
