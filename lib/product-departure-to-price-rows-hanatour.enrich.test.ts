import { describe, expect, it } from 'vitest'
import {
  enrichHanatourDepartureInputsFromProductPriceTable,
  enrichHanatourParsedPricesFromProductPriceTable,
} from '@/lib/product-departure-to-price-rows-hanatour'
import type { DepartureInput } from '@/lib/upsert-product-departures-hanatour'

describe('enrichHanatourDepartureInputsFromProductPriceTable', () => {
  const table = {
    adultPrice: 1_200_000,
    childExtraBedPrice: 980_000,
    childNoBedPrice: null,
    infantPrice: 150_000,
  }

  it('fills missing child and infant from body table', () => {
    const inputs: DepartureInput[] = [
      { departureDate: '2026-07-01', adultPrice: 1_250_000 },
      { departureDate: '2026-07-08', adultPrice: 1_280_000 },
    ]
    const out = enrichHanatourDepartureInputsFromProductPriceTable(inputs, table)
    expect(out[0]?.childBedPrice).toBe(980_000)
    expect(out[1]?.childBedPrice).toBe(980_000)
    expect(out[0]?.infantPrice).toBe(150_000)
  })

  it('does not overwrite distinct per-departure child tiers', () => {
    const inputs: DepartureInput[] = [
      { departureDate: '2026-07-01', adultPrice: 1_250_000, childBedPrice: 900_000 },
    ]
    const out = enrichHanatourDepartureInputsFromProductPriceTable(inputs, table)
    expect(out[0]?.childBedPrice).toBe(900_000)
  })
})

describe('enrichHanatourParsedPricesFromProductPriceTable', () => {
  it('fills childBedBase when calendar rows are adult-only', () => {
    const out = enrichHanatourParsedPricesFromProductPriceTable(
      [
        {
          date: '2026-07-01',
          adultBase: 1_250_000,
          adultFuel: 0,
          childFuel: 0,
          infantFuel: 0,
          status: '예약가능',
          availableSeats: 0,
        },
      ],
      {
        adultPrice: 1_200_000,
        childExtraBedPrice: 980_000,
        childNoBedPrice: null,
        infantPrice: 150_000,
      },
    )
    expect(out[0]?.childBedBase).toBe(980_000)
    expect(out[0]?.infantBase).toBe(150_000)
  })
})

describe('아동가=성인가인 기본상품 표 (하나 12-07 아동가 수정)', () => {
  const table = { adultPrice: 899_000, childExtraBedPrice: 899_000, childNoBedPrice: null, infantPrice: 150_000 }

  it('출발일마다 그 날짜의 성인가를 아동가로 둔다(표의 한 값을 모든 날짜에 쓰지 않음)', () => {
    const inputs: DepartureInput[] = [
      { departureDate: '2026-12-24', adultPrice: 899_000 },
      { departureDate: '2026-12-25', adultPrice: 699_000 },
    ]
    const out = enrichHanatourDepartureInputsFromProductPriceTable(inputs, table)
    expect(out[0]?.childBedPrice).toBe(899_000)
    expect(out[1]?.childBedPrice).toBe(699_000)
    expect(out[1]?.infantPrice).toBe(150_000)
  })

  it('parsed prices 도 날짜별 성인가를 아동가로 둔다', () => {
    const out = enrichHanatourParsedPricesFromProductPriceTable(
      [
        { date: '2026-12-25', adultBase: 699_000, adultFuel: 0, childFuel: 0 } as never,
      ],
      table,
    )
    expect((out[0] as { childBedBase?: number }).childBedBase).toBe(699_000)
  })
})
