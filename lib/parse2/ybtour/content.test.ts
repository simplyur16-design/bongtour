import { describe, expect, it } from 'vitest'
import { deriveStayFromCities } from '@/lib/parse2/common/free-day'
import { parseYbtourContentFromStored, readCurrencyFromPriceText, readKrwAmountFromText } from './content'

const ok = (x: unknown) => !!x && typeof x === 'object' && 'value' in (x as object)
const reasonOf = (x: unknown) => (x as { reason?: string }).reason

describe('노랑풍선 내용 칸 — 저장분', () => {
  it('1인실 금액: 만원 단위 문구(55만원)를 읽는다(옛 코드는 못 읽어 금액을 비움)', () => {
    expect(readKrwAmountFromText('싱글룸 사용시 : 전일정 55만원')).toBe(550000)
    expect(readKrwAmountFromText('싱글차지 : 전일정 490,000원')).toBe(490000)
    expect(readKrwAmountFromText('1.5만원')).toBe(15000)
    expect(readKrwAmountFromText('안내만 있음')).toBeNull()
    const r = parseYbtourContentFromStored({ code: 'X', inc: 'a', exc: '싱글룸 사용시 : 전일정 55만원', ss: { singleRoomSurchargeRaw: '싱글룸 사용시 : 전일정 55만원', singleRoomSurchargeAmount: null } })
    expect(ok(r.singleRoom.surcharge)).toBe(true)
    expect((r.singleRoom.surcharge as { value: { amount: number } }).value.amount).toBe(550000)
  })
  it('선택관광 통화: 요금 문구의 통화(AUD)가 저장 USD 보다 우선, 저장 불일치는 표시', () => {
    expect(readCurrencyFromPriceText('AUD $70')).toBe('AUD')
    expect(readCurrencyFromPriceText('€30')).toBe('EUR')
    expect(readCurrencyFromPriceText('$70')).toBeNull()
    const r = parseYbtourContentFromStored({ code: 'X', optstruct: JSON.stringify([{ tourName: '요트', adultPrice: 70, currency: 'USD', priceText: 'AUD $70' }]), ss: { optionalTourCount: 1 } })
    const row = r.optionalTours.rows[0]!
    expect((row.currency as { value: string }).value).toBe('AUD')
    expect(row.storedMismatch).toMatch(/USD/)
  })
  it("통화 문구가 없으면 지어내지 않고 AMBIGUOUS", () => {
    const r = parseYbtourContentFromStored({ code: 'X', optstruct: JSON.stringify([{ tourName: 'A', adultPrice: 50, currency: null, priceText: null }]), ss: {} })
    expect(reasonOf(r.optionalTours.rows[0]!.currency)).toBe('AMBIGUOUS_IN_RAW')
  })
  it('호텔: 미확정 안내문은 호텔명이 아니라 NOT_IN_RAW, 정상 호텔명·성급은 값', () => {
    const r = parseYbtourContentFromStored({
      code: 'X',
      idays2: [
        { day: 1, hotel: '미정, 본 여행상품의 호텔은 현재 미정으로 출발 2일전 문자 또는 전화로 안내', b: '기내식', l: '현지식', d: '호텔식' },
        { day: 2, hotel: '그랜드 호텔 (5성)', b: '호텔식', l: null, d: null },
      ],
    })
    expect(reasonOf(r.days[0]!.hotelName)).toBe('NOT_IN_RAW')
    expect(ok(r.days[1]!.hotelName)).toBe(true)
    expect((r.days[1]!.hotelGrade as { value: string }).value).toBe('5성')
    expect(reasonOf(r.days[1]!.lunch)).toBe('NOT_IN_RAW')
  })
  it('쇼핑 0회는 사유, 회수만 있고 행이 없으면 저장 빠짐', () => {
    expect(reasonOf(parseYbtourContentFromStored({ code: 'X', shopvisit: 0, ss: { hasShopping: false } }).shopping.items)).toBe('NOT_IN_RAW')
    expect(reasonOf(parseYbtourContentFromStored({ code: 'X', shopvisit: 2, ss: {} }).shopping.items)).toBe('RAW_NOT_STORED')
  })
})

describe('그날 머무는 도시·나라(노랑풍선 일차 도시 줄)', () => {
  it('도시 줄의 마지막 도시가 머무는 도시', () => {
    const s = deriveStayFromCities('인천 - 오사카', '', false)
    expect((s.city as { value: string }).value).toBe('오사카')
    expect((s.country as { value: string }).value).toBe('일본')
  })
  it('마지막 날 귀국은 한국, 중간 기내박은 도시 없음', () => {
    expect((deriveStayFromCities('오사카 - 인천', '', true).city as { value: string }).value).toBe('인천')
    expect(reasonOf(deriveStayFromCities('시드니 - 인천', '기내박', false).city)).toBe('NOT_IN_RAW')
  })
})

import { detectFreeDay } from '@/lib/parse2/common/free-day'
describe('노랑풍선 자유일', () => {
  it("'하루자유' 제목은 전일 자유", () => {
    expect(detectFreeDay({ title: '하루자유', route: null, body: null, spots: [] })).toMatchObject({ isFree: true, scope: 'full' })
  })
})
