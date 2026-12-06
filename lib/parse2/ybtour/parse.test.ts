import { describe, expect, it } from 'vitest'
import fixture from './__fixtures__/stored-4.json'
import { judgeParse2Product } from '@/lib/parse2/common/check'
import { reasonOf } from '@/lib/parse2/common/spec'
import { parseYbtourStoredToSpec, ybtourDepSource, ybtourEvCdDate, type YbtourStoredRow } from './parse'

const TODAY = '2026-12-07'
const rows = fixture as unknown as YbtourStoredRow[]
const by = (c: string) => parseYbtourStoredToSpec(rows.find((r) => r.code === c)!, TODAY)

describe('parse2 ybtour — 저장분 → 공통 규격', () => {
  it('기존 lib/ybtour-api-departures.test.ts:177 이전 — evCd YYMMDD', () => {
    expect(ybtourEvCdDate('EEP1284-260703LO01')).toBe('2026-07-03')
    expect(ybtourDepSource('ybtour:by-goods+price evCd=ATP5048-261207KE00')).toEqual({ evCd: 'ATP5048-261207KE00', priced: true })
    expect(ybtourDepSource('')).toEqual({ evCd: null, priced: false })
  })

  it('ATP5048: 행사 요금 붙은 행의 아동≠성인은 값, 아동=성인은 AMBIGUOUS, by-goods 행 유아는 RAW_NOT_STORED', () => {
    const p = by('ATP5048')
    const priced = p.departures.find((d) => d.eventCode === 'ATP5048-261207KE00')!
    expect(priced.child).toMatchObject({ value: 1629000 })
    expect(priced.infant).toMatchObject({ value: 150000 })
    const goods = p.departures.find((d) => d.date === '2026-12-08')!
    expect(reasonOf(goods.child)).toBe('AMBIGUOUS_IN_RAW')
    expect(reasonOf(goods.infant)).toBe('RAW_NOT_STORED')
    expect(Object.values(judgeParse2Product(p, TODAY)).some((x) => x.status === 'fail')).toBe(false)
  })

  it('AVP7312: ItineraryDay 0행이어도 일정 JSON 5일로 일수·장소 통과(기존 fail 은 idays 0 탓)', () => {
    const p = by('AVP7312')
    expect(p.extra.itineraryDayRows).toBe(0)
    expect(p.dayCount).toMatchObject({ value: 5 })
    expect(judgeParse2Product(p, TODAY).days.status).toBe('ok')
  })

  it('CCP1031: 기간 5일 vs 일정 4일 원문 충돌 → AMBIGUOUS_IN_RAW(추정 안 함)', () => {
    const p = by('CCP1031')
    expect(reasonOf(p.dayCount)).toBe('AMBIGUOUS_IN_RAW')
    expect(p.days).toHaveLength(4)
  })

  it('CSP1049: 미래 출발 0 → NO_FUTURE_DEPARTURE', () => {
    expect(by('CSP1049').departuresReason).toBe('NO_FUTURE_DEPARTURE')
  })

  it('항공: flightStructured 편명 → 출발일 키, evCd 날짜와 일치', () => {
    for (const r of rows) {
      const p = parseYbtourStoredToSpec(r, TODAY)
      expect(p.flightsReason).toBeUndefined()
      expect(p.extra.flightDateMatchesCode).not.toBe(false)
    }
  })
})
