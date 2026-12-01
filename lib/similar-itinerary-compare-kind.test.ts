import { describe, expect, it } from 'vitest'
import {
  isSimilarItineraryCompareFitProduct,
  prismaWhereForSimilarItineraryCompareKind,
  productMatchesSimilarItineraryCompareKind,
  similarItineraryCompareDisclaimer,
} from '@/lib/similar-itinerary-compare-kind'

describe('similar-itinerary-compare-kind', () => {
  // REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: DB 유형(listingKind/productType) 판정, slug 무시 — manifest
  it('treats air_hotel DB type as FIT (fit- slug 자체는 판정에 쓰지 않음)', () => {
    // 진짜 자유여행: DB 유형 air_hotel_free/air-hotel + fit- 슬러그 → 자유여행 유지(회귀 금지)
    expect(
      isSimilarItineraryCompareFitProduct({
        listingKind: 'air_hotel_free',
        productType: 'air-hotel',
        slug: 'fit-nl-0007',
      }),
    ).toBe(true)
    // 슬러그만 있고 DB 유형 정보가 없으면 FIT 아님
    expect(isSimilarItineraryCompareFitProduct({ slug: 'fit-danang-3n5d' })).toBe(false)
    expect(
      isSimilarItineraryCompareFitProduct({
        listingKind: 'air_hotel_free',
        productType: 'travel',
      }),
    ).toBe(true)
    expect(
      isSimilarItineraryCompareFitProduct({
        listingKind: 'travel',
        productType: 'air-hotel',
      }),
    ).toBe(true)
    expect(
      isSimilarItineraryCompareFitProduct({
        listingKind: 'travel',
        productType: 'travel',
        slug: 'pkg-shanghai-3n4d',
      }),
    ).toBe(false)
    // fim-* 는 패키지 (재분류 없음)
    expect(
      isSimilarItineraryCompareFitProduct({
        listingKind: 'travel',
        productType: 'travel',
        slug: 'fim-something-001',
      }),
    ).toBe(false)
  })

  // 2026-12-01 11:18 사장님 지시: fit- 표시 DB 유형 기준
  it('fit- slug with DB travel type is package (공급사 원문 일차일정 있는 패키지)', () => {
    for (const slug of ['fit-hn-0030', 'fit-hn-0059', 'fit-ky-0002', 'FIT-HN-0044']) {
      const p = { listingKind: 'travel', productType: 'travel', slug }
      expect(isSimilarItineraryCompareFitProduct(p), slug).toBe(false)
      expect(productMatchesSimilarItineraryCompareKind(p, 'package'), slug).toBe(true)
      expect(productMatchesSimilarItineraryCompareKind(p, 'fit'), slug).toBe(false)
    }
  })

  it('real free-travel (DB air_hotel) stays FIT regardless of slug prefix', () => {
    for (const p of [
      { listingKind: 'air_hotel_free', productType: 'air-hotel', slug: 'fit-mt-0040' },
      { listingKind: 'air_hotel_free', productType: 'air-hotel', slug: 'fit-ky-0001' },
      { listingKind: 'travel', productType: 'airtel', slug: 'fit-yb-0005' },
      { listingKind: 'air_hotel_free', productType: null, slug: 'pkg-hn-0001' },
    ]) {
      expect(isSimilarItineraryCompareFitProduct(p), p.slug).toBe(true)
      expect(productMatchesSimilarItineraryCompareKind(p, 'fit'), p.slug).toBe(true)
      expect(productMatchesSimilarItineraryCompareKind(p, 'package'), p.slug).toBe(false)
    }
  })

  it('memory filter keeps package and FIT disjoint', () => {
    const pkg = { listingKind: 'travel', productType: 'travel', slug: 'pkg-osaka' }
    const fit = { listingKind: 'air_hotel_free', productType: 'air-hotel', slug: 'fit-osaka' }
    const fitSlugOnly = { listingKind: 'travel', productType: 'travel', slug: 'fit-osaka-legacy' }
    expect(productMatchesSimilarItineraryCompareKind(pkg, 'package')).toBe(true)
    expect(productMatchesSimilarItineraryCompareKind(pkg, 'fit')).toBe(false)
    expect(productMatchesSimilarItineraryCompareKind(fit, 'fit')).toBe(true)
    expect(productMatchesSimilarItineraryCompareKind(fit, 'package')).toBe(false)
    // DB 유형 travel 이면 fit- 슬러그여도 패키지
    expect(productMatchesSimilarItineraryCompareKind(fitSlugOnly, 'fit')).toBe(false)
    expect(productMatchesSimilarItineraryCompareKind(fitSlugOnly, 'package')).toBe(true)
  })

  // REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: DB where kind push-down — manifest
  it('prisma where push-down excludes opposite kind', () => {
    const fitWhere = prismaWhereForSimilarItineraryCompareKind('fit')
    const pkgWhere = prismaWhereForSimilarItineraryCompareKind('package')
    expect(fitWhere).toEqual(
      expect.objectContaining({
        OR: expect.arrayContaining([
          { listingKind: 'air_hotel_free' },
          { productType: expect.objectContaining({ in: expect.arrayContaining(['air-hotel', 'airtel']) }) },
        ]),
      }),
    )
    expect(pkgWhere).toEqual(
      expect.objectContaining({
        NOT: expect.objectContaining({
          OR: expect.arrayContaining([{ listingKind: 'air_hotel_free' }]),
        }),
      }),
    )
    // slug 접두어 조건은 where에 넣지 않음 (DB 유형 기준)
    expect(JSON.stringify(fitWhere)).not.toContain('slug')
    expect(JSON.stringify(pkgWhere)).not.toContain('slug')
  })

  it('disclaimer names package vs FIT slice', () => {
    expect(similarItineraryCompareDisclaimer('package')).toContain('해외 패키지')
    expect(similarItineraryCompareDisclaimer('fit')).toContain('자유여행')
    expect(similarItineraryCompareDisclaimer('package')).toContain('섞지 않습니다')
  })
})
