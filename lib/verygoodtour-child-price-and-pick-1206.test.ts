import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ProductDeparture } from '@prisma/client'
import { pickVerygoodCalendarJsonRowsForTripDuration } from '@/lib/verygoodtour-price-collect'
import type { VerygoodCalendarProductJsonRow } from '@/lib/verygoodtour-calendar-hxr'
import { productDeparturesToProductPriceRows } from '@/lib/product-departure-to-price-rows-verygoodtour'
import { computeKRWQuotation, computeKRWQuotationPublic, getPublicPerPaxUnitKrw } from '@/lib/price-utils'

// 공급사 호출 0 — 가짜 달력 행·가짜 출발 행만.
const row = (proCode: string, adultPrice: number): VerygoodCalendarProductJsonRow => ({
  date: '2026-11-25',
  returnDate: null,
  proCode,
  tourNights: 3,
  tourDays: 5,
  travelPeriodText: '3박 5일',
  adultPrice,
  statusRaw: '예약가능',
  productName: null,
  carrierText: null,
  minPax: null,
})

describe('참좋은 달력: 같은 날짜 여러 행에서 시드 상품코드 행을 고른다 (성인가 불일치 원인 수정)', () => {
  it('접미가 같은 다른 마스터(AGP5380) 행이 더 싸도 시드(AGP4946) 상품코드 행 가격', () => {
    const r = pickVerygoodCalendarJsonRowsForTripDuration(
      [row('AGP5380-261125RF35', 749000), row('AGP4946-261125RF35', 799000)],
      { nights: 3, days: 5 },
      'AGP4946-261125RF35',
    )
    expect(r.inputs).toHaveLength(1)
    expect(r.inputs[0]!.adultPrice).toBe(799000)
  })
  it('시드와 같은 마스터·접미가 없으면 기존 규칙(같은 접미 → 최저가) 그대로', () => {
    const r = pickVerygoodCalendarJsonRowsForTripDuration(
      [row('ZZZ1-261125RF35', 900000), row('ZZZ2-261125RF35', 800000)],
      { nights: 3, days: 5 },
      'AGP4946-261125RF35',
    )
    expect(r.inputs[0]!.adultPrice).toBe(800000)
  })
})

describe('참좋은 달력: 시드 상품 자신이 마감이거나 기간을 모를 때도 다른 상품 가격으로 채우지 않는다', () => {
  it('시드(APP1982-261125BX35) 행이 마감이면 그 날짜는 비운다 — 같은 날 다른 접미(RF35) 최저가로 대체 안 함', () => {
    const closed = { ...row('APP1982-261125BX35', 1249000), statusRaw: '예약마감' }
    const r = pickVerygoodCalendarJsonRowsForTripDuration([closed, row('APP1982-261125RF35', 1099000)], { nights: 3, days: 5 }, 'APP1982-261125BX35')
    expect(r.inputs).toHaveLength(0)
    expect(r.droppedSeedClosed).toBe(1)
  })
})

describe('참좋은 달력: 시드 항공 코드 행이 없는 날짜는 다른 항공 최저가로 채우지 않는다 (APP1982 7C35, 2026-12-07)', () => {
  it('저장 원문(APP1982 달력, 2027-03-04·2027-05-29): 7C35 행이 없으면 두 날짜 모두 비운다', () => {
    const rows = (JSON.parse(fs.readFileSync(path.join(process.cwd(), 'lib/__fixtures__/verygoodtour-APP1982-calendar-1207.json'), 'utf8')) as Array<{ date: string; proCode: string; adultPrice: number; statusRaw: string; tourDays: number }>).map(
      (x): VerygoodCalendarProductJsonRow => ({ date: x.date, returnDate: null, proCode: x.proCode, tourNights: null, tourDays: x.tourDays, travelPeriodText: null, adultPrice: x.adultPrice, statusRaw: x.statusRaw, productName: null, carrierText: null, minPax: null }),
    )
    expect(rows.some((x) => /7C35$/.test(x.proCode ?? ''))).toBe(false)
    const r = pickVerygoodCalendarJsonRowsForTripDuration(rows, { nights: 3, days: 5 }, 'APP1982-2612037C35')
    expect(r.inputs).toHaveLength(0)
    expect(r.droppedNoOwnCode).toBe(2)
  })
  it('같은 날 자기 접미(7C35) 행이 있으면 그 행 가격, 다른 항공이 더 싸도 쓰지 않는다', () => {
    const r = pickVerygoodCalendarJsonRowsForTripDuration(
      [row('APP1982-2611257C35', 1099000), row('APP1982-261125TW35', 949000), row('APP1982-261125ZE35', 999000)],
      { nights: 3, days: 5 },
      'APP1982-2611257C35',
    )
    expect(r.inputs.map((x) => x.adultPrice)).toEqual([1099000])
    expect(r.droppedNoOwnCode).toBe(0)
  })
  it('날짜마다 따로 판단: 7C35 가 있는 날은 채우고 없는 날만 비운다', () => {
    const d2 = { ...row('APP1982-261126TW35', 900000), date: '2026-11-26' }
    const r = pickVerygoodCalendarJsonRowsForTripDuration([row('APP1982-2611257C35', 1099000), d2], { nights: 3, days: 5 }, 'APP1982-2611257C35')
    expect(r.inputs.map((x) => x.departureDate)).toEqual(['2026-11-25'])
    expect(r.droppedNoOwnCode).toBe(1)
  })
  it('시드 접미를 모르면(시드 코드 없음) 기존처럼 날짜 전체 최저가', () => {
    const r = pickVerygoodCalendarJsonRowsForTripDuration([row('AAA1-261125TW35', 949000), row('AAA1-261125ZE35', 999000)], { nights: 3, days: 5 }, null)
    expect(r.inputs.map((x) => x.adultPrice)).toEqual([949000])
  })
})

describe('참좋은 출발 저장: 아동가가 원문에 없으면 성인가로 채우지 않는다', () => {
  it('upsert 에 성인가 대입이 없다', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'lib/upsert-product-departures-verygoodtour.ts'), 'utf8')
    expect(src).not.toMatch(/child(Bed|NoBed)Raw \?\? adultPrice/)
    expect(src).toContain('const childBedPrice = childBedRaw')
    expect(src).toContain('const childNoBedPrice = childNoBedRaw')
  })
})

describe('화면: 아동가 빈칸(null)이어도 요금 표시가 깨지지 않는다', () => {
  const dep = {
    id: 'd1',
    productId: 'p1',
    departureDate: new Date('2026-12-20T00:00:00Z'),
    adultPrice: 999000,
    childBedPrice: null,
    childNoBedPrice: null,
    infantPrice: null,
    localPriceText: null,
    statusRaw: '예약가능',
    statusLabelsRaw: null,
    seatsStatusRaw: null,
  } as unknown as ProductDeparture

  it('요금 행: 아동·유아 null 유지(0·NaN·성인가 아님), 성인가 그대로', () => {
    const [r] = productDeparturesToProductPriceRows([dep])
    expect(r!.adult).toBe(999000)
    expect(r!.childBed).toBeNull()
    expect(r!.childNoBed).toBeNull()
    expect(r!.infant).toBeNull()
  })
  it('공개 단가: 아동 null → 표시값 없음(문의), 성인 1인 견적은 정상', () => {
    const [r] = productDeparturesToProductPriceRows([dep])
    expect(getPublicPerPaxUnitKrw(r!, 'childBed')).toBeNull()
    expect(getPublicPerPaxUnitKrw(r!, 'adult')).toBe(999000)
    expect(computeKRWQuotationPublic(r!, { adult: 1, childBed: 0, childNoBed: 0, infant: 0 }).total).toBe(999000)
    // 아동을 넣으면 합계를 지어내지 않고 null(상담) — 성인가로 계산하지 않음
    expect(computeKRWQuotationPublic(r!, { adult: 1, childBed: 1, childNoBed: 0, infant: 0 }).total).toBeNull()
    // 참좋은 상세 화면의 1인가(VerygoodTravelProductDetail.tsx:685) 경로
    expect(computeKRWQuotation(r!, { adult: 1, childBed: 0, childNoBed: 0, infant: 0 }).total).toBe(999000)
  })
})
