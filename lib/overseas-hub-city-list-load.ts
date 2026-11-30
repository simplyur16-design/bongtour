import {
  HUB_BROWSE_GEO_FOCUSED_LIMIT,
  buildOverseasHubBrowseQueryKey,
  overseasHubUrlNeedsServerGeoFetch,
} from '@/lib/products-browse-hub-query'

function qsFromHrefOrSearch(hrefOrSearch: string): string {
  const raw = hrefOrSearch.trim()
  const qIndex = raw.indexOf('?')
  if (qIndex >= 0) return raw.slice(qIndex + 1)
  if (raw.startsWith('/')) return ''
  return raw
}

/**
 * 메가메뉴 도시·국가(중·하) 첫 진입에서 전량 카탈로그(limit=10000)를 병행할지.
 * - 상위 탭(region-only): 전량이 필요함
 * - 중·하: geo 응답이 상한에 닿아 잘렸을 때만 전량으로 보완
 * REGRESSION-FREEZE[overseas-hub-server-geo-fetch] 와 같은 경로 — geo 우선, 전량은 필요할 때만
 */
export function shouldEnsureOverseasHubFullCatalog(
  qsInput: URLSearchParams | string,
  geoResultCount?: number,
): boolean {
  if (!overseasHubUrlNeedsServerGeoFetch(qsInput)) return true
  if (geoResultCount == null) return false
  const cap = Number.parseInt(HUB_BROWSE_GEO_FOCUSED_LIMIT, 10)
  return Number.isFinite(cap) && geoResultCount >= cap
}

/** 메가메뉴 도시·국가 링크 → 허브 목록과 동일 geo browse 키. 전량 카탈로그 키는 만들지 않음. */
export function overseasHubGeoBrowseQueryKeyFromHref(href: string): string | null {
  const qs = qsFromHrefOrSearch(href)
  if (!overseasHubUrlNeedsServerGeoFetch(qs)) return null
  return buildOverseasHubBrowseQueryKey(qs)
}
