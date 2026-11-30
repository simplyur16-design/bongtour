import { describe, expect, it } from 'vitest'
import {
  BROWSE_DEPARTURE_PER_PRODUCT_TAKE,
  groupBrowseDeparturesByProductId,
  type ProductBrowseDepartureRow,
} from '@/lib/product-browse-full-include'

describe('groupBrowseDeparturesByProductId', () => {
  it('keeps the first N departures per product in input order (same cap as before)', () => {
    expect(BROWSE_DEPARTURE_PER_PRODUCT_TAKE).toBe(100)
    const rows = [] as ProductBrowseDepartureRow[]
    for (let i = 0; i < 105; i++) {
      rows.push({
        productId: 'p1',
        adultPrice: 1000 + i,
        baselineAdultPrice: null,
        departureDate: new Date(Date.UTC(2026, 11, 1 + (i % 28))),
        minPax: null,
        outboundDepartureAt: null,
        carrierName: null,
        seatCount: null,
        seatsStatusRaw: null,
        statusRaw: null,
        isBookable: true,
      } as ProductBrowseDepartureRow)
    }
    rows.push({
      productId: 'p2',
      adultPrice: 9,
      baselineAdultPrice: null,
      departureDate: new Date(Date.UTC(2026, 11, 2)),
      minPax: null,
      outboundDepartureAt: null,
      carrierName: null,
      seatCount: null,
      seatsStatusRaw: null,
      statusRaw: null,
      isBookable: true,
    } as ProductBrowseDepartureRow)
    const grouped = groupBrowseDeparturesByProductId(rows)
    expect(grouped.get('p1')).toHaveLength(100)
    expect(grouped.get('p1')?.[0]?.adultPrice).toBe(1000)
    expect(grouped.get('p1')?.[99]?.adultPrice).toBe(1099)
    expect(grouped.get('p2')).toHaveLength(1)
  })
})
