import { unstable_cache } from 'next/cache'
import { cache as reactCache } from 'react'
import { prisma } from '@/lib/prisma'
import { withCheapestBookableDateDepartures } from '@/lib/product-detail-cheapest-date-departures'
import { bookableMinDateYmdForPayload } from '@/lib/product-public-detail/payload-io'
import { requireAdmin } from '@/lib/require-admin'
import {
  buildProductDetailPageSelect,
  type ProductDetailPageLoadRow,
  type ProductDetailPageRow,
} from '@/lib/product-detail-page-include'
import type { ProductDetailSelectKind } from '@/lib/product-detail-perf'
import { loadProductDetailRowSmartPublic } from '@/lib/product-detail-smart-load'
import { publicProductWhereClause } from '@/lib/product-sales-policy'
import { resolveProductByPathSegment } from '@/lib/resolve-product-by-path-segment'

const PRODUCT_METADATA_SELECT = {
  id: true,
  slug: true,
  title: true,
  originalTitle: true,
  primaryDestination: true,
  destination: true,
  duration: true,
  bgImageUrl: true,
  schedule: true,
  registrationStatus: true,
  localDepartureTag: true,
  departureAirportLabel: true,
  // REGRESSION-FREEZE[public-place-label-geo-consistent]: 메타 설명·탭 제목 목적지 나라 ↔ 상품 국가 대조 — manifest
  country: true,
  countryKey: true,
  // REGRESSION-FREEZE[public-place-label-geo-consistent]: 혜택 문구 목적지 → 대표 도시 근거 — manifest
  cityKey: true,
  countryTags: { select: { countryKey: true } },
  itineraries: { orderBy: { day: 'asc' as const }, select: { day: true, description: true } },
} as const

export type ProductDetailCachedLoad = {
  row: ProductDetailPageLoadRow | null
  selectKind: ProductDetailSelectKind
}

/** PERF-LOG: unstable_cache MISS 시 true (HIT이면 callback 미실행) */
let productDetailUnstableCacheMiss: boolean | null = null

export function consumeProductDetailUnstableCacheMiss(): boolean | null {
  const v = productDetailUnstableCacheMiss
  productDetailUnstableCacheMiss = null
  return v
}

/** 동일 RSC 요청 안에서 slug 해석·메타·페이지가 중복 조회하지 않도록 */
export const resolveProductByPathSegmentCached = reactCache((rawSegment: string, allowAdminDraft: boolean) =>
  resolveProductByPathSegment(rawSegment, { allowAdminDraft }),
)

export const loadProductForMetadataCached = reactCache(async (productId: string) => {
  let p = await prisma.product.findFirst({
    where: {
      id: productId,
      registrationStatus: 'registered',
      AND: [publicProductWhereClause()],
    },
    select: PRODUCT_METADATA_SELECT,
  })
  if (!p) {
    const admin = await requireAdmin()
    if (admin) {
      p = await prisma.product.findFirst({
        where: { id: productId },
        select: PRODUCT_METADATA_SELECT,
      })
    }
  }
  return p
})

async function loadProductDetailRowFull(
  productId: string,
  allowAdminDraftFallback: boolean,
): Promise<ProductDetailPageRow | null> {
  let row = await prisma.product.findFirst({
    where: {
      id: productId,
      registrationStatus: 'registered',
      AND: [publicProductWhereClause()],
    },
    select: buildProductDetailPageSelect(new Date()),
  })
  if (!row && allowAdminDraftFallback) {
    row = await prisma.product.findFirst({
      where: { id: productId },
      select: buildProductDetailPageSelect(new Date()),
    })
  }
  return withCheapestBookableDateDepartures(row)
}

function loadProductDetailRowCachedPublic(productId: string): Promise<ProductDetailCachedLoad> {
  // bookableMinDateYmd — KST 자정 rollover 후 전날 slim 캐시가 남지 않도록 키에 포함
  const bookableYmd = bookableMinDateYmdForPayload()
  return unstable_cache(
    () => {
      productDetailUnstableCacheMiss = true
      return loadProductDetailRowSmartPublic(productId)
    },
    ['product-detail-public-v4', productId, bookableYmd],
    { revalidate: 3600, tags: [`product-detail-${productId}`, 'product-detail'] },
  )()
}

export const loadProductDetailRowCached = reactCache(
  async (productId: string, allowAdminDraftFallback: boolean): Promise<ProductDetailCachedLoad> => {
    productDetailUnstableCacheMiss = null
    if (allowAdminDraftFallback) {
      productDetailUnstableCacheMiss = true
      const row = await loadProductDetailRowFull(productId, true)
      return { row, selectKind: 'draft' }
    }
    const loaded = await loadProductDetailRowCachedPublic(productId)
    if (productDetailUnstableCacheMiss === null) {
      productDetailUnstableCacheMiss = false
    }
    return loaded
  },
)
