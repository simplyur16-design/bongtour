/**
 * 비슷한 일정 사실 비교 — 진입 href SSOT (상품 상세 CTA · 공개 travel 경로).
 * place/duration 추출은 loadSimilarItineraryCompare 매칭과 동일해야 함.
 * REGRESSION-FREEZE[similar-itinerary-compare-entry]: 사실 비교 CTA href — manifest
 * REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: 패키지↔자유여행 비교 혼입 금지 — manifest
 */

import {
  normalizeCompareDurationLabel,
  resolveComparePlaceCluster,
} from '@/lib/similar-itinerary-compare-cluster'
import { isSimilarItineraryCompareFitProduct } from '@/lib/similar-itinerary-compare-kind'

/** 공개 경로 — 상품 상세 CTA·프리셋 진입 */
export const SIMILAR_ITINERARY_COMPARE_PATH = '/travel/similar-itinerary-compare'

export const SIMILAR_ITINERARY_COMPARE_CTA_LABEL = '같은 일정, 공급사별 사실 비교'

/** 비교 목록 슬라이스 — 패키지 해외여행 vs 자유여행(항공+호텔) */
export type SimilarItineraryCompareKind = 'package' | 'fit'

export function parseSimilarItineraryCompareKind(
  raw: string | null | undefined,
): SimilarItineraryCompareKind {
  const t = String(raw || '')
    .trim()
    .toLowerCase()
  if (t === 'fit' || t === 'air-hotel' || t === 'air_hotel_free' || t === 'free') return 'fit'
  // REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: kind 없으면 패키지 — manifest
  return 'package'
}

export function similarItineraryCompareKindFromProduct(input: {
  listingKind?: string | null
  productType?: string | null
  slug?: string | null
}): SimilarItineraryCompareKind {
  // REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: DB 유형(listingKind/productType) 판정, slug 무시 — manifest
  return isSimilarItineraryCompareFitProduct(input) ? 'fit' : 'package'
}

/** 메가메뉴 leaf 라벨 — 나라/탭 단독이면 빈 문자열 */
export function similarItineraryComparePlaceFromProduct(input: {
  primaryDestination?: string | null
  destination?: string | null
  title?: string | null
}): string {
  // REGRESSION-FREEZE[similar-itinerary-compare-entry]: place는 메가메뉴 leaf — manifest
  return (
    resolveComparePlaceCluster({
      primaryDestination: input.primaryDestination,
      destination: input.destination,
      title: input.title,
    })?.label || ''
  )
}

export function similarItineraryCompareDurationFromProduct(input: {
  duration?: string | null
  title?: string | null
  totalDays?: number | null
}): string {
  // REGRESSION-FREEZE[similar-itinerary-compare-entry]: duration은 compose·title 힌트만 (임의 문자열 통과 금지) — manifest
  return normalizeCompareDurationLabel(input.duration, input.title, input.totalDays)
}

export function buildSimilarItineraryCompareHref(input: {
  place: string
  duration: string
  kind?: SimilarItineraryCompareKind | string | null
  /** 공개 표에서 빼는 현재 상품 */
  from?: string | null
}): string | null {
  const placeCluster = resolveComparePlaceCluster({ placeQuery: input.place })
  const place = placeCluster?.label || ''
  const duration = normalizeCompareDurationLabel(input.duration)
  if (!place || !duration) return null
  const kind = parseSimilarItineraryCompareKind(input.kind)
  const qs = new URLSearchParams({ place, duration, kind })
  const from = String(input.from || '').trim()
  if (from) qs.set('from', from)
  return `${SIMILAR_ITINERARY_COMPARE_PATH}?${qs.toString()}`
}

/** 상품 필드 → 비교 페이지 href. 매칭 불가 시 null */
export function buildSimilarItineraryCompareHrefFromProduct(input: {
  primaryDestination?: string | null
  destination?: string | null
  duration?: string | null
  title?: string | null
  totalDays?: number | null
  listingKind?: string | null
  productType?: string | null
  slug?: string | null
  /** CTA가 속한 상세 표면 — 있으면 listingKind보다 우선 (패키지 상세=package, 자유여행 상세=fit) */
  forceKind?: SimilarItineraryCompareKind | null
}): string | null {
  // REGRESSION-FREEZE[similar-itinerary-compare-entry]: place+duration 메가메뉴 leaf 클러스터 — manifest
  // REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: href에 kind=package|fit — manifest
  const kind =
    input.forceKind === 'package' || input.forceKind === 'fit'
      ? input.forceKind
      : similarItineraryCompareKindFromProduct(input)
  return buildSimilarItineraryCompareHref({
    place: similarItineraryComparePlaceFromProduct(input),
    duration: similarItineraryCompareDurationFromProduct(input),
    kind,
    from: input.slug,
  })
}
