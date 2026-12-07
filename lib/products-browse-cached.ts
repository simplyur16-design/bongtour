import { unstable_cache } from 'next/cache'
import { productsBrowseBuildPayload } from '@/lib/products-browse-build-payload'
import { canonicalBrowseQueryKey } from '@/lib/products-browse-hub-query'
import { createInflightPromiseDedupe } from '@/lib/inflight-promise-dedupe'

export type ProductsBrowseOkPayload = Awaited<ReturnType<typeof productsBrowseBuildPayload>>

// REGRESSION-FREEZE[public-place-label-geo-consistent]: 목적지·권역 표시 교정(12/01) 배포 즉시 새 payload — v22→v23 — manifest
// 12/01 19:54 카드 제목 교정(동유럽 N일·B분류) — v23→v24
// 지방출발 메뉴 정리 12/07 — 카드 localDepartureTags 추가·해외 목록 지방출발 제외 — v24→v25
// 테마 상품 대륙·국가·도시 목록 포함 12/07 — 카드 browseMegaRegionTabId 변경 — v25→v26
const BROWSE_CACHE_TAG = 'products-browse-v26'

/**
 * 동시 콜드 요청(허브 진입·cron·워밍)이 browse 빌드를 중복 실행하지 않도록 프로세스 내 합류.
 * 캐시 미스 빌드는 web Prisma 연결(소수)을 점유하므로, 같은 canonical 키는 진행 중 Promise 1개만.
 * 실패는 합류한 호출자 모두에 전파하고 Map에서 지움(unstable_cache는 reject를 저장하지 않음).
 * REGRESSION-FREEZE[browse-cache-miss-inflight-dedupe]: same key → builder 1회 — manifest
 */
const inflightBrowseByKey = createInflightPromiseDedupe<ProductsBrowseOkPayload>()

function loadBrowsePayloadCached(queryKey: string): Promise<ProductsBrowseOkPayload> {
  return unstable_cache(
    () => productsBrowseBuildPayload(queryKey),
    [BROWSE_CACHE_TAG, queryKey],
    { revalidate: 3600, tags: ['products-browse'] },
  )()
}

/** browse API·RSC 공통 — queryKey는 canonical(정렬) 키로 통일해 워밍/홈 HIT 맞춤 */
export function getCachedProductsBrowsePayload(queryKey: string): Promise<ProductsBrowseOkPayload> {
  // REGRESSION-FREEZE[browse-preview-db-take]: canonical cache key — manifest
  const key = canonicalBrowseQueryKey(new URLSearchParams(queryKey))
  return inflightBrowseByKey.run(key, () => loadBrowsePayloadCached(key))
}

/** 테스트·진단용 — 진행 중 browse 빌드 키 수 */
export function productsBrowseInflightCount(): number {
  return inflightBrowseByKey.size()
}
