import { describe, expect, it } from 'vitest'
import fixture from './__fixtures__/stored-3.json'
import { judgeParse2Product } from '@/lib/parse2/common/check'
import { reasonOf } from '@/lib/parse2/common/spec'
import { modetourDetailListingThreeSlotPrices } from '@/lib/register-facts/modetour'
import { modetourDepSource, parseModetourStoredToSpec, type ModetourStoredRow } from './parse'

const TODAY = '2026-12-07'
const rows = fixture as unknown as ModetourStoredRow[]
const by = (c: string) => parseModetourStoredToSpec(rows.find((r) => r.code === c)!, TODAY)

describe('parse2 modetour — 저장분 → 공통 규격', () => {
  it('localPriceText pId·통화', () => {
    expect(modetourDepSource('modetour:pId=107953833')).toEqual({ pId: '107953833', ccy: null })
    expect(modetourDepSource('modetour:pId=1|ccy=usd')).toEqual({ pId: '1', ccy: 'USD' })
  })

  it('기존 lib/register-facts/modetour.test.ts:31 이전 — 상세 KidN·Toddler 는 1출발 값(날짜별 원문 아님의 근거)', () => {
    const slots = modetourDetailListingThreeSlotPrices({
      departureDate: '2026-07-15T00:00:00',
      sellingPriceAdultTotalAmount: 926000,
      sellingPriceKidNTotalAmount: 500000,
      sellingPriceToddlerTotalAmount: 150000,
    })
    expect(slots.departureDate).toBe('2026-07-15')
    expect(slots.childPrice).toBe(500000)
  })

  it('AIA803: 본문 표와 성인가 같은 날짜는 아동·유아 원문 값, 다른 날짜는 AMBIGUOUS(아동>성인 복사값 포함)', () => {
    const p = by('AIA803GAG6P0SI')
    const same = p.departures.find((d) => d.date === '2026-12-09')!
    expect(same.child).toMatchObject({ value: 1799000 })
    expect(same.infant).toMatchObject({ value: 150000 })
    const other = p.departures.find((d) => d.date === '2026-12-10')!
    expect(other.adult).toMatchObject({ value: 1689000 })
    expect(reasonOf(other.child)).toBe('AMBIGUOUS_IN_RAW')
    expect(reasonOf(other.infant)).toBe('AMBIGUOUS_IN_RAW')
    expect(Object.values(judgeParse2Product(p, TODAY)).some((x) => x.status === 'fail')).toBe(false)
  })

  it('AIP100ZEB3: ItineraryDay 0행이어도 일정 JSON 5일로 일수 통과(기존 days fail 원인), 유아 없음은 RAW_NOT_STORED', () => {
    const p = by('AIP100ZEB3')
    expect(p.extra.itineraryDayRows).toBe(0)
    expect(judgeParse2Product(p, TODAY).days.status).toBe('ok')
    expect(reasonOf(p.departures[0]!.infant)).toBe('RAW_NOT_STORED')
    expect(reasonOf(p.departures.find((d) => d.date === '2027-02-04')!.child)).toBe('AMBIGUOUS_IN_RAW')
  })

  it('ADP9037CM4P0SI: 미래 출발 0 → NO_FUTURE_DEPARTURE(기존 price fail)', () => {
    expect(by('ADP9037CM4P0SI').departuresReason).toBe('NO_FUTURE_DEPARTURE')
  })

  it('항공: flightStructured 편명 → 구간 값', () => {
    for (const r of rows) expect(parseModetourStoredToSpec(r, TODAY).flightsReason).toBeUndefined()
  })
})
