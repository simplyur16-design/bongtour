import { overseasHubUrlNeedsServerGeoFetch } from '@/lib/products-browse-hub-query'

/**
 * 해외 허브 목록 로드 경로 SSOT (`OverseasHubCatalogRoot` effect).
 *
 * - `await-live-url`: 하이드레이션 첫 커밋은 `useSyncExternalStore` 서버 스냅샷(`''`)으로 그려진다.
 *   이때 effect를 그대로 돌리면 중·하(국가·도시) 페이지에서도 URL이 비어 보여 전량 카탈로그
 *   (`hubCatalog=…&limit=10000`)를 먼저 요청한다. 실제 URL(라이브 스냅샷)과 다르면 아무 fetch도
 *   하지 않고 곧 이어지는 라이브 URL 렌더를 기다린다.
 * - `warm-catalog`: 모듈·sessionStorage 카탈로그가 이미 있으면 네트워크 없이 클라이언트 필터.
 * - `server-geo`: 중·하 cold — 서버 geo WHERE(limit=500)만.
 * - `full-catalog`: 상위 탭(region-only)·허브 루트만 전량 카탈로그 1회.
 *
 * REGRESSION-FREEZE[overseas-hub-no-hydration-full-catalog]: 서버 스냅샷 URL로 전량 카탈로그 금지 — manifest
 */
export type OverseasHubCatalogLoadPlan = 'await-live-url' | 'warm-catalog' | 'server-geo' | 'full-catalog'

export type OverseasHubCatalogLoadPlanInput = {
  /** 이번 렌더에 쓰인 search string (`?` 제외) */
  renderedSearchParams: string
  /** 브라우저 실제 search string. 서버(window 없음)면 null */
  liveSearchParams: string | null
  /** peek 카탈로그 건수 */
  warmCatalogCount: number
}

function sameSearchParams(a: string, b: string): boolean {
  if (a === b) return true
  const sa = new URLSearchParams(a)
  const sb = new URLSearchParams(b)
  sa.sort()
  sb.sort()
  return sa.toString() === sb.toString()
}

export function resolveOverseasHubCatalogLoadPlan(
  input: OverseasHubCatalogLoadPlanInput,
): OverseasHubCatalogLoadPlan {
  const rendered = input.renderedSearchParams.replace(/^\?/, '')
  if (input.liveSearchParams != null) {
    const live = input.liveSearchParams.replace(/^\?/, '')
    if (!sameSearchParams(rendered, live)) return 'await-live-url'
  }
  if (input.warmCatalogCount > 0) return 'warm-catalog'
  return overseasHubUrlNeedsServerGeoFetch(rendered) ? 'server-geo' : 'full-catalog'
}
