/**
 * 목록 페이지(/products, /travel/overseas) 서버 렌더 상품 목록 — JS 없이도 상품명·링크·짧은 설명이 HTML 에 있도록.
 * REGRESSION-FREEZE[seo-list-ssr-index]: 공개 상품만(registered + publicProductWhereClause), 국외연수 제외 — manifest
 */
import { REGIONAL_DEPARTURE_EXCLUDE_WHERE } from '@/lib/overseas-regional-departure-where'
import type { Prisma } from '@prisma/client'
import { unstable_cache } from 'next/cache'
import { resolveGeoConsistentDestinationFields } from '@/lib/public-region-place-label'
import { detailPlaceGeoFromRow } from '@/lib/product-public-detail/geo-consistent-place-render'
import { prisma } from '@/lib/prisma'
import { shouldSkipDbAtBuild } from '@/lib/build-time-db'
import { publicProductWhereClause } from '@/lib/product-sales-policy'
import { publicProductPath } from '@/lib/product-public-path'
import { OVERSEAS_TRAINING_LISTING_KIND } from '@/lib/overseas-training-program-query'
import { AIR_HOTEL_LISTING_KIND, AIR_HOTEL_PRODUCT_TYPE } from '@/lib/air-hotel-product-ssot'
import { resolvePublicProductDisplayFullTitle } from '@/lib/supplier-product-title-display'
import {
  applyLocalDepartureDisplayPrefix,
  resolveDisplayLocalDepartureTags,
} from '@/lib/local-departure-display-prefix'

export type PublicProductSsrIndexItem = {
  id: string
  href: string
  title: string
  summary: string
}

export type PublicProductSsrIndexScope = 'all' | 'overseas_package'

const AIR_HOTEL_PRODUCT_TYPES = [AIR_HOTEL_PRODUCT_TYPE, 'airtel', 'air-tel', 'air_hotel']

export function publicProductSsrIndexWhere(
  scope: PublicProductSsrIndexScope,
  now: Date = new Date(),
): Prisma.ProductWhereInput {
  const and: Prisma.ProductWhereInput[] = [
    publicProductWhereClause(now),
    { OR: [{ listingKind: null }, { NOT: { listingKind: OVERSEAS_TRAINING_LISTING_KIND } }] },
  ]
  if (scope === 'overseas_package') {
    // 해외 허브 = 패키지만 (자유여행 항공+호텔 제외) — products-browse-db-where 와 같은 기준
    and.push({
      NOT: {
        OR: [{ listingKind: AIR_HOTEL_LISTING_KIND }, { productType: { in: AIR_HOTEL_PRODUCT_TYPES } }],
      },
    })
    // 해외 메인 목록과 같게 지방출발 상품은 뺀다(지방출발 메뉴에서만 노출) — lib/overseas-regional-departure.ts
    and.push(REGIONAL_DEPARTURE_EXCLUDE_WHERE)
  }
  return { registrationStatus: 'registered', AND: and }
}

type Row = {
  id: string
  slug: string | null
  title: string
  primaryDestination: string | null
  destination: string | null
  duration: string | null
  localDepartureTag: string[]
  departureAirportLabel: string | null
  country?: string | null
  countryKey?: string | null
  cityKey?: string | null
  countryTags?: { countryKey: string }[]
}

export function toPublicProductSsrIndexItem(r: Row): PublicProductSsrIndexItem {
  // REGRESSION-FREEZE[local-departure-display-prefix]: 공개 상품명은 지방출발 표시 함수 경유 — manifest
  const title = applyLocalDepartureDisplayPrefix(
    resolvePublicProductDisplayFullTitle(r.title),
    resolveDisplayLocalDepartureTags(r),
  )
  // REGRESSION-FREEZE[public-place-label-geo-consistent]: 목적지 모순 나라·넓은 권역(유럽) → 국가 데이터·PR204 규칙 — manifest
  const g = resolveGeoConsistentDestinationFields(
    { primaryDestination: r.primaryDestination, destination: r.destination },
    detailPlaceGeoFromRow(r),
  )
  const dest = (g.primaryDestination ?? g.destination ?? '').trim()
  const dur = (r.duration ?? '').trim()
  const parts = [dest, dur].filter(Boolean)
  const summary = parts.length
    ? `${parts.join(' · ')} — 일정·출발 정보와 여행 안내를 확인하세요.`
    : '일정·출발 정보와 여행 안내를 확인하세요.'
  return { id: r.id, href: publicProductPath(r), title: (title ?? '').trim() || '여행 상품', summary }
}

async function listPublicProductsForSsrIndexUncached(args: {
  scope: PublicProductSsrIndexScope
  limit: number
}): Promise<PublicProductSsrIndexItem[]> {
  try {
    const rows = await prisma.product.findMany({
      where: publicProductSsrIndexWhere(args.scope),
      select: {
        id: true,
        slug: true,
        title: true,
        primaryDestination: true,
        destination: true,
        duration: true,
        localDepartureTag: true,
        departureAirportLabel: true,
        country: true,
        countryKey: true,
        cityKey: true,
        countryTags: { select: { countryKey: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: args.limit,
    })
    return rows.map(toPublicProductSsrIndexItem)
  } catch (e) {
    console.error('[public-product-ssr-index] DB unavailable — empty list', e)
    return []
  }
}

/** 문서 ISR(300초)과 같은 주기로 동일 쿼리 재사용. 항목·정렬·개수 공식은 그대로. */
export async function listPublicProductsForSsrIndex(args: {
  scope: PublicProductSsrIndexScope
  limit?: number
}): Promise<PublicProductSsrIndexItem[]> {
  if (shouldSkipDbAtBuild()) return []
  const limit = Math.min(Math.max(args.limit ?? 48, 1), 120)
  return unstable_cache(
    () => listPublicProductsForSsrIndexUncached({ scope: args.scope, limit }),
    ['public-product-ssr-index-v1', args.scope, String(limit)],
    { revalidate: 300, tags: ['products-browse'] },
  )()
}
