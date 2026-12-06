import { describe, expect, it } from 'vitest'
import { readHanatourOptionPriceFromText } from './hanatour-option-price-text'

describe('readHanatourOptionPriceFromText', () => {
  it('성인/아동 같은 금액', () => {
    expect(readHanatourOptionPriceFromText('■요금 - 성인/아동 USD50 - 출발 전')).toMatchObject({ currency: 'USD', adultPrice: 50, childPrice: 50 })
    expect(readHanatourOptionPriceFromText('성인/아동 USD 65')).toMatchObject({ currency: 'USD', adultPrice: 65, childPrice: 65 })
  })
  it('성인·아동 따로', () => {
    expect(readHanatourOptionPriceFromText('이용요금 성인 $35 아동 $30')).toMatchObject({ currency: 'USD', adultPrice: 35, childPrice: 30 })
    expect(readHanatourOptionPriceFromText('※ 요금 : 성인 CAD 120 소아 CAD 100 ※')).toMatchObject({ currency: 'CAD', adultPrice: 120, childPrice: 100 })
    expect(readHanatourOptionPriceFromText('성인 60EUR')).toMatchObject({ currency: 'EUR', adultPrice: 60, childPrice: 60 })
  })
  it('통화가 숫자 옆에 없으면 읽지 않는다(추정 금지)', () => {
    expect(readHanatourOptionPriceFromText('성인 2인 이상 신청 가능')).toBeNull()
    expect(readHanatourOptionPriceFromText('체험 비용: 30$')).toBeNull()
    expect(readHanatourOptionPriceFromText('식사비용(30만동)')).toBeNull()
    expect(readHanatourOptionPriceFromText('')).toBeNull()
  })
})
