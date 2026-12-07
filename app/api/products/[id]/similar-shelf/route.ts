/**
 * REGRESSION-FREEZE[detail-speed-stream-1208]: 비슷한 일정 묶음은 상세 본문을 먼저 보낸 뒤 화면이 따로 받아 그린다(상품별 10분 캐시) — manifest
 */
import { NextResponse } from 'next/server'
import { jsonWithLeakGuard } from '@/lib/public-response-guard'
import { loadSimilarItineraryDetailShelfCached, SIMILAR_SHELF_CACHE_SECONDS } from '@/lib/similar-itinerary-detail-shelf-cached'
import { recordDetailStageSample } from '@/lib/product-detail-stage-timing'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return NextResponse.json({ shelf: null }, { status: 400 })
  const t0 = Date.now()
  let shelf = null
  try {
    shelf = await loadSimilarItineraryDetailShelfCached(id)
  } catch (err) {
    console.error('[similar-itinerary-detail] load failed', id, err instanceof Error ? err.message : '')
  }
  recordDetailStageSample({ kind: 'similar-shelf', key: id, ms: { shelf: Date.now() - t0 } })
  return jsonWithLeakGuard(
    { shelf },
    'similar-shelf',
    { headers: { 'Cache-Control': `public, max-age=60, s-maxage=${SIMILAR_SHELF_CACHE_SECONDS}, stale-while-revalidate=60` } },
  )
}
