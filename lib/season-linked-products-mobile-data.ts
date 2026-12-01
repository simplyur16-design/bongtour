/**
 * +1/+2월 시즌 큐레이션 linkedProductId + 동일 도시 관련 상품(모바일 메인).
 */
import { unstable_cache } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { publicProductWhereClause } from '@/lib/product-sales-policy'
import { getCachedSeasonLinkedProductIds } from '@/lib/season-curation-content'
import { computeEffectivePricePerPersonKrwFromRow, PRODUCT_PRICE_FOR_BROWSE_INCLUDE } from '@/lib/product-price-per-person'
import { fetchCardFutureMinAdultPriceByProductIds } from '@/lib/card-future-min-adult-price'
import { getScheduleFromProduct } from '@/lib/schedule-from-product'
import { getFinalCoverImageUrl } from '@/lib/final-image-selection'
import type { ResultItem } from '@/components/products/ProductResultsList'
import { applyLocalDepartureDisplayPrefix, resolveDisplayLocalDepartureTags } from '@/lib/local-departure-display-prefix'
import { classifyMobileDepartureGroup, type MobileDepartureGroup } from '@/lib/mobile-departure-group'
import { fetchEarliestOutboundDepartureAirportByProductIds } from '@/lib/product-browse-full-include'
import { resolveGeoConsistentDestinationFields } from '@/lib/public-region-place-label'
import { detailPlaceGeoFromRow } from '@/lib/product-public-detail/geo-consistent-place-render'

function startOfTodayKst(): Date {
  const seoul = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }))
  seoul.setHours(0, 0, 0, 0)
  return seoul
}

function earliestFutureDeparture(departures: { departureDate: Date }[], nowFloor: Date): Date | null {
  let min: number | null = null
  for (const d of departures) {
    const t = d.departureDate.getTime()
    if (t < nowFloor.getTime()) continue
    if (min == null || t < min) min = t
  }
  return min == null ? null : new Date(min)
}

function toResultItem(p: {
  cardFutureMinAdultPrice?: number | null
  id: string
  slug?: string | null
  title: string
  localDepartureTag?: readonly string[] | null
  departureAirportLabel?: string | null
  originSource: string
  productType: string | null
  listingKind: string | null
  airportTransferType: string | null
  primaryDestination: string | null
  primaryRegion: string | null
  country?: string | null
  countryKey?: string | null
  countryTags?: { countryKey: string }[]
  duration: string | null
  bgImageUrl: string | null
  schedule: string | null
  itineraries: { day: number; description: string }[]
  departures: { adultPrice: number | null; departureDate: Date }[]
  prices: { adult: number }[]
  priceFrom: number | null
}, mobileDepartureGroup: MobileDepartureGroup): ResultItem {
  const scheduleRows = getScheduleFromProduct(p as Parameters<typeof getScheduleFromProduct>[0])
  const coverUrl = getFinalCoverImageUrl({
    bgImageUrl: p.bgImageUrl,
    scheduleDays: scheduleRows,
  })
  return {
    id: p.id,
    slug: p.slug ?? null,
    // REGRESSION-FREEZE[local-departure-display-prefix]: 공개 상품명은 지방출발 표시 함수 경유 — manifest
    title: applyLocalDepartureDisplayPrefix(p.title, resolveDisplayLocalDepartureTags(p)),
    originSource: p.originSource,
    productType: p.productType,
    listingKind: p.listingKind ?? null,
    airportTransferType: p.airportTransferType,
    // REGRESSION-FREEZE[public-place-label-geo-consistent]: 목적지 모순 나라·넓은 권역(유럽) → 국가 데이터·PR204 규칙 — manifest
    primaryDestination: resolveGeoConsistentDestinationFields({ primaryDestination: p.primaryDestination }, detailPlaceGeoFromRow(p)).primaryDestination ?? null,
    primaryRegion: p.primaryRegion,
    duration: p.duration,
    bgImageUrl: p.bgImageUrl,
    coverImageUrl: coverUrl,
    effectivePricePerPersonKrw: computeEffectivePricePerPersonKrwFromRow(p),
    mobileDepartureGroup,
  }
}

const productSelect = {
  id: true,
  slug: true,
  title: true,
  localDepartureTag: true,
  departureAirportLabel: true,
  originSource: true,
  productType: true,
  listingKind: true,
  airportTransferType: true,
  primaryDestination: true,
  primaryRegion: true,
  country: true,
  countryKey: true,
  countryTags: { select: { countryKey: true } },
  duration: true,
  bgImageUrl: true,
  priceFrom: true,
  cityKey: true,
  schedule: true,
  itineraries: { select: { day: true, description: true }, orderBy: { day: 'asc' as const }, take: 24 },
  ...PRODUCT_PRICE_FOR_BROWSE_INCLUDE,
} as const

/** 카드 가격·정렬은 오늘(KST) 이후 출발행만 — 지난 출발 최저가가 카드에 남지 않게 (공정13 검수). */
// REGRESSION-FREEZE[process13-browse-fixes]: future departures only at call site — manifest
function selectWithFutureDepartures(nowFloor: Date) {
  return {
    ...productSelect,
    departures: {
      ...PRODUCT_PRICE_FOR_BROWSE_INCLUDE.departures,
      where: { departureDate: { gte: nowFloor } },
    },
  } as const
}

async function loadSeasonLinkedProductsMobileUncached(): Promise<ResultItem[]> {
  const now = new Date()
  const nowFloor = startOfTodayKst()
  const ids = await getCachedSeasonLinkedProductIds()
  if (ids.length === 0) return []

  const linked = await prisma.product.findMany({
    where: {
      id: { in: ids },
      registrationStatus: 'registered',
      travelScope: 'overseas',
      AND: [publicProductWhereClause(now)],
    },
    select: selectWithFutureDepartures(nowFloor),
  })

  const cityKeys = [...new Set(linked.map((p) => p.cityKey).filter((k): k is string => Boolean(k?.trim())))]
  const linkedIds = new Set(linked.map((p) => p.id))

  let related: typeof linked = []
  if (cityKeys.length > 0) {
    related = await prisma.product.findMany({
      where: {
        registrationStatus: 'registered',
        cityKey: { in: cityKeys },
        id: { notIn: [...linkedIds] },
        travelScope: 'overseas',
        AND: [publicProductWhereClause(now)],
      },
      select: selectWithFutureDepartures(nowFloor),
      take: 24,
    })
  }

  // REGRESSION-FREEZE[card-min-price-beyond-row-cap]: 시즌 카드 최저가는 미래 출발 전체 집계 — manifest
  const futureMinById = await fetchCardFutureMinAdultPriceByProductIds(
    [...linked, ...related].map((p) => p.id),
    nowFloor,
  )
  const score = (p: (typeof linked)[number]) => {
    const earliest = earliestFutureDeparture(p.departures, nowFloor)
    const price = computeEffectivePricePerPersonKrwFromRow({
      ...p,
      cardFutureMinAdultPrice: futureMinById.get(p.id) ?? null,
    })
    return { p, earliest, price }
  }

  const orderedLinked = [...linked].map(score).sort((a, b) => {
    const ta = a.earliest?.getTime() ?? Number.MAX_SAFE_INTEGER
    const tb = b.earliest?.getTime() ?? Number.MAX_SAFE_INTEGER
    if (ta !== tb) return ta - tb
    return (a.price ?? 1e12) - (b.price ?? 1e12)
  })

  const orderedRelated = [...related].map(score).sort((a, b) => {
    const ta = a.earliest?.getTime() ?? Number.MAX_SAFE_INTEGER
    const tb = b.earliest?.getTime() ?? Number.MAX_SAFE_INTEGER
    if (ta !== tb) return ta - tb
    return (a.price ?? 1e12) - (b.price ?? 1e12)
  })

  const merged = [...orderedLinked, ...orderedRelated].slice(0, 8)
  const airports = await fetchEarliestOutboundDepartureAirportByProductIds(merged.map(({ p }) => p.id))
  return merged.map(({ p }) =>
    toResultItem(
      { ...p, cardFutureMinAdultPrice: futureMinById.get(p.id) ?? null },
      classifyMobileDepartureGroup({
        departureAirportLabel: p.departureAirportLabel,
        localDepartureTags: p.localDepartureTag,
        outboundDepartureAirport: airports.get(p.id) ?? null,
      }),
    ),
  )
}

export async function getCachedSeasonLinkedProductItemsForMobile(): Promise<ResultItem[]> {
  const run = unstable_cache(
    () => loadSeasonLinkedProductsMobileUncached(),
    ['season-linked-products-mobile-v3'],
    { revalidate: 21_600 },
  )
  return run()
}
