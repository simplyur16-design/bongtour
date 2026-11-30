import { overseasHubGeoBrowseQueryKeyFromHref } from '@/lib/overseas-hub-city-list-load'
import { fetchProductsBrowseClientJson } from '@/lib/products-browse-client-fetch'

/**
 * 메가메뉴 도시·국가 호버 — 문서 Link prefetch는 하지 않고 geo browse API만 워밍.
 * 전량 카탈로그(limit=10000)는 요청하지 않음.
 */
export function prefetchMegaMenuCityListBrowse(href: string): void {
  if (typeof window === 'undefined') return
  const key = overseasHubGeoBrowseQueryKeyFromHref(href)
  if (!key) return
  void fetchProductsBrowseClientJson(key).catch(() => {})
}
