import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { extractTripNightsFromSource } from './register-trip-nights-source'
import { ybtourRawPeriod } from './register-supplier7-raw'

describe('박 수 원문 규칙(사장님 12/12 13:15 — 명시 → 항공 → 숙박 줄 → 기내 박 표시)', () => {
  it('호텔 줄과 항공이 다르면 항공 기준', () => {
    const r = extractTripNightsFromSource({
      title: '오키나와 6일',
      itineraryHotels: [1, 2, 3, 4, 5].map((d) => ({ day: d, hotel: '호텔' })).concat([{ day: 6, hotel: '' }]),
      flights: [{ outboundDepartureAt: '2027-01-01T09:00:00', outboundArrivalAt: '2027-01-01T11:00:00', inboundDepartureAt: '2027-01-05T23:00:00', inboundArrivalAt: '2027-01-06T02:00:00' }],
    })
    expect(r.ok && r.basis).toBe('flights')
    expect(r.ok && r.nights).toBe(4)
  })
  it('귀국일 숙박 칸은 세지 않음 · 기내/숙박 없음 표시는 숙박 아님', () => {
    const r = extractTripNightsFromSource({ title: '나트랑/달랏 5일', itineraryHotels: [
      { day: 1, hotel: '※ 본 여행상품의 호텔은 출발 전 확정' }, { day: 2, hotel: '※ 본 여행상품의 호텔은 출발 전 확정' }, { day: 3, hotel: '※ 본 여행상품의 호텔은 출발 전 확정' }, { day: 4, hotel: '기내숙박' }, { day: 5, hotel: '숙박 없음(귀국)' }] })
    expect(r.ok && r.nights).toBe(3)
  })
  it('명시된 기내 박 표시 + 일수(중남미 20일, 기내박 2)', () => {
    const hotels = Array.from({ length: 17 }, (_, i) => ({ day: i + 1, hotel: 'HOTEL ' + i }))
    const r = extractTripNightsFromSource({ title: '중남미 20일', scheduleHotels: Array.from({ length: 20 }, (_, i) => ({ day: i + 1, hotel: null })), itineraryHotels: [...hotels, { day: 18, hotel: '기내박' }, { day: 19, hotel: '기내박' }, { day: 20, hotel: '숙박 없음(귀국)' }] })
    expect(r.ok && r.nights).toBe(17)
  })
  it('근거가 없으면 짓지 않는다(일수−1 금지)', () => {
    const r = extractTripNightsFromSource({ title: '홍콩 4일' })
    expect(r.ok).toBe(false)
  })
  it('노랑 원문 항공 칸 evStartDt·evArriveDt·DayDiff', () => {
    expect(ybtourRawPeriod({ schedule: { scheduleDetailTm: [{ evStartDt: '20261207', evArriveDt: '20261211', outDayDiff: 0, inDayDiff: 1 }] } })).toEqual({ nights: 3, days: 5 })
    expect(ybtourRawPeriod({ schedule: { scheduleDetailTm: [{ evStartDt: '20261207', evArriveDt: '20261210', outDayDiff: 0, inDayDiff: 0 }] } })).toEqual({ nights: 3, days: 4 })
    expect(ybtourRawPeriod({ schedule: {} })).toBeNull()
  })
})

describe('일정 행 1개만으로 0박1일을 만들지 않는다(JWP1139)', () => {
  it('일정 JSON 1행·호텔 없음이어도 ItineraryDay 4일 숙박 줄로 정한다', () => {
    const r = extractTripNightsFromSource({ title: '#1일자유', scheduleHotels: [{ day: 1, hotel: null }], itineraryHotels: [{ day: 1, hotel: 'A' }, { day: 2, hotel: 'B' }, { day: 3, hotel: 'B' }, { day: 4, hotel: null }] })
    expect(r.ok && [r.nights, r.days]).toEqual([3, 4])
  })
})
