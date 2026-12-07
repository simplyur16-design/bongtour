/**
 * REGRESSION-FREEZE[detail-speed-stream-1208]: 사장님 2026-12-08 01:56 「속도는 세 가지 다 하고」 —
 * 비슷한 일정 묶음은 상세 본문과 떼어 상품별로 10분 캐시한다(같은 계산 함수 loadSimilarItineraryDetailShelf 그대로, 결과 동일) — manifest
 */
import { unstable_cache } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { loadSimilarItineraryDetailShelf, type SimilarItineraryDetailShelf } from '@/lib/similar-itinerary-detail-shelf'

export const SIMILAR_SHELF_CACHE_SECONDS = 600

export async function loadSimilarItineraryDetailShelfUncached(productId: string): Promise<SimilarItineraryDetailShelf | null> {
  const row = await prisma.product.findFirst({
    where: { id: productId, registrationStatus: 'registered' },
    select: { id: true, slug: true, listingKind: true, productType: true },
  })
  if (!row) return null
  return loadSimilarItineraryDetailShelf({
    id: row.id,
    slug: row.slug ?? null,
    listingKind: row.listingKind ?? null,
    productType: row.productType ?? null,
  })
}

export function loadSimilarItineraryDetailShelfCached(productId: string): Promise<SimilarItineraryDetailShelf | null> {
  return unstable_cache(() => loadSimilarItineraryDetailShelfUncached(productId), ['similar-itinerary-detail-shelf-1208', productId], {
    revalidate: SIMILAR_SHELF_CACHE_SECONDS,
  })()
}
