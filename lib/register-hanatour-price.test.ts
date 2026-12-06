import { describe, expect, it } from 'vitest'
import {
  extractBasicProductThreeSlotsFromBlob,
  extractHanatourThreeSlotPricesFromBlob,
  finalizeHanatourProductPriceTable,
  labeledBasicThreeSlotsFromSegment,
} from '@/lib/register-hanatour-price'

const EQUAL = '상품가격\n기본상품 성인 899,000원 아동 899,000원 유아 150,000원\n출발일 가격\n2026-12-24 성인 899,000원 아동 899,000원 유아 150,000원 상태 예약가능'
const DISTINCT = '상품가격\n기본상품 성인 899,000원 아동 799,000원 유아 150,000원\n출발일 가격\n2026-12-24 성인 899,000원 아동 799,000원 유아 150,000원'

describe('하나 기본상품 3슬롯 — 아동가가 성인가와 같아도 아동 칸을 건너뛰지 않는다', () => {
  it('라벨 줄: 아동=성인이어도 아동 칸=원문 아동가, 유아 칸=원문 유아가', () => {
    expect(labeledBasicThreeSlotsFromSegment('기본상품 성인 899,000원 아동 899,000원 유아 150,000원')).toEqual({ adultPrice: 899000, childPrice: 899000, infantPrice: 150000 })
    expect(extractBasicProductThreeSlotsFromBlob(EQUAL)).toEqual({ adultPrice: 899000, childPrice: 899000, infantPrice: 150000 })
    expect(extractHanatourThreeSlotPricesFromBlob(EQUAL)).toEqual({ adultPrice: 899000, childPrice: 899000, infantPrice: 150000 })
    expect(finalizeHanatourProductPriceTable(null, EQUAL)).toMatchObject({ adultPrice: 899000, childExtraBedPrice: 899000, infantPrice: 150000 })
  })
  it('아동가가 다르면 그대로', () => {
    expect(extractHanatourThreeSlotPricesFromBlob(DISTINCT)).toEqual({ adultPrice: 899000, childPrice: 799000, infantPrice: 150000 })
  })
  it('아동만 있고 유아 라벨이 없으면 유아는 null', () => {
    expect(labeledBasicThreeSlotsFromSegment('기본상품 성인 35,990,000원 아동 35,990,000원')).toEqual({ adultPrice: 35990000, childPrice: 35990000, infantPrice: null })
  })
  it('라벨이 없는 줄은 기존 순서 기반 경로 그대로(연속 같은 값 합침)', () => {
    expect(labeledBasicThreeSlotsFromSegment('기본상품 1,200,000원 980,000원 150,000원')).toBeNull()
    expect(extractBasicProductThreeSlotsFromBlob('상품가격\n기본상품 1,200,000원 980,000원 150,000원')).toEqual({ adultPrice: 1200000, childPrice: 980000, infantPrice: 150000 })
  })
  it('유류·제세공과금 금액은 라벨 줄 읽기에 섞이지 않는다', () => {
    const t = '상품가격\n기본상품 성인 649,000원 아동 649,000원 유아 150,000원 유류할증료 및 제세공과금은 별도 120,000원'
    expect(extractHanatourThreeSlotPricesFromBlob(t)).toEqual({ adultPrice: 649000, childPrice: 649000, infantPrice: 150000 })
  })
})
