import { describe, expect, it } from 'vitest'
import stored from '@/lib/parse2/verygoodtour/__fixtures__/stored-10.json'
import { judgeParse2Product } from '@/lib/parse2/common/check'
import { hasValue } from '@/lib/parse2/common/spec'
import { parseVerygoodStoredToSpec, verygoodPageVsStored, type VerygoodStoredRow } from '@/lib/parse2/verygoodtour/parse'
import { parseVerygoodFlightsFromText } from '@/lib/parse2/verygoodtour/flights-text'

// 저장 원문(DB SELECT 사본)만 — 공급사 호출 0
const TODAY = '2026-12-06'
const rows = stored as unknown as VerygoodStoredRow[]
const by = Object.fromEntries(rows.map((r) => [r.code, r]))
const nos = (code: string) => {
  const f = parseVerygoodStoredToSpec(by[code], TODAY).flights['*']
  const no = (g: unknown) => (g && typeof g === 'object' && 'value' in g ? ((g as { value: { flightNo: { value?: string; reason?: string } } }).value.flightNo.value ?? (g as { value: { flightNo: { reason?: string } } }).value.flightNo.reason) : (g as { reason?: string })?.reason)
  return [no(f?.out), no(f?.back)]
}

describe('parse2 참좋은 저장분 → 공통 규격', () => {
  it('모든 칸이 값 또는 사유, fail 0', () => {
    for (const r of rows) {
      const v = judgeParse2Product(parseVerygoodStoredToSpec(r, TODAY), TODAY)
      for (const k of Object.keys(v) as (keyof typeof v)[]) expect([r.code, k, v[k].status]).toEqual([r.code, k, expect.stringMatching(/^(ok|reason)$/)])
    }
  })

  it('AGP9523: 편명 TW045/TW046 · 본문 출발일(11/29)이 저장 출발일에 없어 그 유아가는 못 붙이고 나머지는 RAW_NOT_STORED', () => {
    expect(nos('AGP9523-261129TW06')).toEqual(['TW045', 'TW046'])
    const p = parseVerygoodStoredToSpec(by['AGP9523-261129TW06'], TODAY)
    expect(p.departures.find((d) => d.date === '2026-11-29')).toBeUndefined()
    for (const d of p.departures) expect(d.infant).toMatchObject({ reason: 'RAW_NOT_STORED' })
  })

  it('APP1982-2612037C35: 본문 출발일 12/03 유아 100,000 은 상세 표 원문값(DB 는 빈칸)', () => {
    const p = parseVerygoodStoredToSpec(by['APP1982-2612037C35'], TODAY)
    expect(p.departures.find((d) => d.date === '2026-12-03')?.infant).toMatchObject({ value: 100000 })
    expect(by['APP1982-2612037C35'].deps!.find((d) => d.date === '2026-12-03')?.infant).toBeNull()
  })

  it('기존 파서가 놓친 편명: TW663/TW664(대괄호·시각 뒤), 자정 넘은 오는편 TW038(전날 일차)', () => {
    expect(nos('APP9119-261124TW5')).toEqual(['TW663', 'TW664'])
    expect(nos('TPPT101-261217TW5')).toEqual(['TW037', 'TW038'])
  })

  it('CPP9357: 중국 고속열차 D1820·D1881 은 편명 아님, 가는 BX783·오는 BX784', () => {
    expect(nos('CPP9357-261202CAN5')).toEqual(['BX783', 'BX784'])
    const tf = parseVerygoodFlightsFromText(by['CPP9357-261202CAN5'].ss!.flightStructured!.rawFlightLines!.join('\n'))
    expect(tf.tokens).not.toContain('D1881')
  })

  it('CPP4007-2611268L6: DR5039 는 오는편(기존 파서는 가는편으로 저장), 가는편 편명은 원문에 없어 NOT_IN_RAW', () => {
    expect(nos('CPP4007-2611268L6')).toEqual(['NOT_IN_RAW', 'DR5039'])
  })

  it('APP1982-261125BX35: 기존 BX103/BX103 → BX103/BX104', () => {
    expect(nos('APP1982-261125BX35')).toEqual(['BX103', 'BX104'])
  })

  it('배편 JPC953 은 SHIP_TRANSPORT, 편명 없는 JPP824 는 NOT_IN_RAW', () => {
    const ship = parseVerygoodStoredToSpec(by['JPC953-261120NI'], TODAY)
    expect(ship.flightsReason).toBe('SHIP_TRANSPORT')
    expect(judgeParse2Product(ship, TODAY).flights.status).toBe('reason')
    expect(judgeParse2Product(parseVerygoodStoredToSpec(by['JPP824-261121LJ'], TODAY), TODAY).flights).toMatchObject({ status: 'reason', code: 'NOT_IN_RAW' })
  })

  it('출발일 0행 UPP244 는 RAW_NOT_STORED(재수집), 과거만 남은 상품은 NO_FUTURE_DEPARTURE', () => {
    expect(parseVerygoodStoredToSpec(by['UPP244-261130'], TODAY).departuresReason).toBe('RAW_NOT_STORED')
    const past = parseVerygoodStoredToSpec(by['CPP4007-2611268L6'], TODAY)
    if (!past.departures.some((d) => d.date >= TODAY)) expect(past.departuresReason).toBe('NO_FUTURE_DEPARTURE')
  })

  it('APP1982-2612037C35: 상세 표 아동 1,399,000 은 원문값, 저장 아동가=성인가인 다른 출발일은 AMBIGUOUS_IN_RAW(성인가 대체 의심)', () => {
    const r = by['APP1982-2612037C35']
    const pv = verygoodPageVsStored(r)
    expect(pv.tiers).toEqual({ adult: 1849000, child: 1399000, infant: 100000 })
    const p = parseVerygoodStoredToSpec(r, TODAY)
    expect(p.departures.find((d) => d.date === pv.pageDate)?.child).toMatchObject({ value: 1399000 })
    const other = p.departures.find((d) => d.date !== pv.pageDate && hasValue(d.adult))
    if (other && r.deps!.find((x) => x.date === other.date)!.childBed === r.deps!.find((x) => x.date === other.date)!.adult)
      expect(other.child).toMatchObject({ reason: 'AMBIGUOUS_IN_RAW' })
  })

  it('일차 본문은 원문 N일차 구간(자가힐 합성문 아님), 장소는 원문 경로 이름', () => {
    const p = parseVerygoodStoredToSpec(by['AGP9523-261129TW06'], TODAY)
    const d2 = p.days.find((d) => d.day === 2)!
    expect(d2.body).toMatchObject({ value: expect.stringMatching(/^2일차 2026년 11월 30일/) })
    expect(d2.places.length).toBeGreaterThan(0)
    expect(p.dayCount).toMatchObject({ value: 6 })
    expect(p.nightCount).toMatchObject({ value: 4 })
  })
})

describe('기존 테스트 사례 이식 (lib/verygoodtour-register-schedule-flight-no.test.ts)', () => {
  it('요약 시각과 같은 시각 옆 편명: 15:00 TW245 가는편 / 18:55 TW246 오는편', () => {
    const text =
      '한국출발 2026.10.21 (수) 15:00 인천 출발 2026.10.21 (수) 17:40 도쿄 도착 한국도착 2026.10.24 (토) 18:55 도쿄 출발 2026.10.24 (토) 21:45 인천 도착 ' +
      '15:00 TW245 인천국제공항 출발 18:55 TW246 나리타 국제공항 출발 진에어'
    const tf = parseVerygoodFlightsFromText(text)
    expect([tf.outNo, tf.backNo]).toEqual(['TW245', 'TW246'])
  })
})
