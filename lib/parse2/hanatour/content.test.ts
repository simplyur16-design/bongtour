import { describe, expect, it } from 'vitest'
import { hasValue, reasonOf } from '../common/spec'
import { parseHanatourContentFromStored, type HanatourContentRow } from './content'

const base: HanatourContentRow = {
  code: 'TST101261201AAA',
  inc: '[교통] 왕복항공권\n[숙박] 숙박비 : 1일차 호텔 3인1실 / 4인1실 기준 2일차 호텔 1인 1실 기준',
  exc: '[숙박] 객실 1인 사용료 : 150,000원\n[기타] 기타 : 가격문의',
  idays2: [
    { day: 1, hotel: '그랜드 호텔(4성급)', b: '조식', l: '중식 불포함', d: '현지식', mealSum: '조식 / 중식 불포함 / 석식 현지식' },
    { day: 2, hotel: '숙박 없음(귀국)', mealSum: '조식 불포함', b: '불포함' },
  ],
  ss: { singleRoomSurchargeRaw: '* 1인 객실 사용료 : 150,000원', singleRoomSurchargeAmount: 150000, singleRoomSurchargeCurrency: 'KRW', shoppingVisitCount: 2 },
}

describe('parseHanatourContentFromStored', () => {
  it('식사 칸: 이름뿐이면 RAW_NOT_STORED, 내용이 있으면 값, 끼니 없으면 NOT_IN_RAW', () => {
    const c = parseHanatourContentFromStored(base)
    expect(reasonOf(c.days[0]!.breakfast)).toBe('RAW_NOT_STORED')
    expect(hasValue(c.days[0]!.lunch) && c.days[0]!.lunch.value).toBe('중식 불포함')
    expect(hasValue(c.days[0]!.dinner)).toBe(true)
    expect(hasValue(c.days[1]!.breakfast)).toBe(true)
    expect(reasonOf(c.days[1]!.lunch)).toBe('NOT_IN_RAW')
  })
  it('호텔: 이름·성급 값, 등급·주소 미저장 사유, 숙박 없음', () => {
    const c = parseHanatourContentFromStored(base)
    expect(hasValue(c.days[0]!.hotelName)).toBe(true)
    expect(hasValue(c.days[0]!.hotelGrade) && c.days[0]!.hotelGrade.value).toBe('4성')
    expect(reasonOf(c.days[0]!.hotelAddress)).toBe('RAW_NOT_STORED')
    expect(reasonOf(c.days[1]!.hotelGrade)).toBe('NOT_IN_RAW')
  })
  it('1인실: 불포함에 있고, 포함에는 없다(숙박 기준 안내 "1인 1실 기준"은 추가요금이 아님)', () => {
    const c = parseHanatourContentFromStored(base)
    expect(c.singleRoom.inExcluded).toBe(true)
    expect(c.singleRoom.includedWrongLines).toBe(0)
    expect(hasValue(c.singleRoom.surcharge) && c.singleRoom.surcharge.value.amount).toBe(150000)
    const bad = parseHanatourContentFromStored({ ...base, inc: '[숙박] 객실 1인 사용료 : 100,000원' })
    expect(bad.singleRoom.includedWrongLines).toBe(1)
  })
  it('1인실: 금액이 원문 줄과 다르면 fail 사유', () => {
    const c = parseHanatourContentFromStored({ ...base, ss: { ...base.ss, singleRoomSurchargeAmount: 120000 } })
    expect(reasonOf(c.singleRoom.surcharge)).toBe('RAW_HAS_VALUE_PARSED_EMPTY')
  })
  it('선택관광: 금액 0·통화 없음인데 설명 글에 금액이 있으면 글에서 읽고 저장 불일치로 표시, 없으면 NOT_IN_RAW', () => {
    const c = parseHanatourContentFromStored({
      ...base,
      optstruct: JSON.stringify([
        { name: 'A', currency: null, priceAdult: 0, priceChild: 0, description: '■요금 - 성인/아동 USD50' },
        { name: 'B', currency: null, priceAdult: 0, priceChild: 0, description: '스페셜포함은 추가요금이 없습니다' },
        { name: 'C', currency: 'USD', priceAdult: 30, priceChild: 30, description: '' },
      ]),
    })
    expect(hasValue(c.optionalTours.rows[0]!.adult) && c.optionalTours.rows[0]!.adult.value).toBe(50)
    expect(c.optionalTours.rows[0]!.storedMismatch).toMatch(/USD50/)
    expect(reasonOf(c.optionalTours.rows[1]!.adult)).toBe('NOT_IN_RAW')
    expect(hasValue(c.optionalTours.rows[2]!.adult)).toBe(true)
  })
  it('쇼핑: 횟수는 있는데 행이 없으면 RAW_NOT_STORED, 0회면 NOT_IN_RAW', () => {
    const c = parseHanatourContentFromStored(base)
    expect(hasValue(c.shopping.count)).toBe(true)
    expect(reasonOf(c.shopping.items)).toBe('RAW_NOT_STORED')
    const z = parseHanatourContentFromStored({ ...base, ss: { shoppingVisitCount: 0 } })
    expect(reasonOf(z.shopping.items)).toBe('NOT_IN_RAW')
  })
})
