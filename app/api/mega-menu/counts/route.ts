import { unstable_cache } from 'next/cache'
import { computeMegaMenuLiveCounts } from '@/lib/mega-menu-live-counts'
import { MEGA_MENU_COUNTS_CACHE_TAG, flushMegaMenuCountsIfDue } from '@/lib/mega-menu-counts-invalidate'
import { jsonWithLeakGuard } from '@/lib/public-response-guard'

/**
 * GET /api/mega-menu/counts — 메가메뉴 링크별 공개 상품 수(1시간 캐시).
 * 사장님 2026-11-22 00:50 메뉴 자동 정리. 실패하면 counts:null → 화면은 원래 메뉴 그대로.
 * REGRESSION-FREEZE[mega-menu-live-auto-1122]: 1시간 캐시 수 API — manifest
 * 2026-12-12: 자기 태그만 단다(상품 목록 태그 products-browse 무효화 때 매번 전체 다시 세지 않음).
 * 등록 때 무효화는 lib/mega-menu-counts-invalidate.ts 가 10분 간격으로 묶는다.
 */
const getCounts = unstable_cache(() => computeMegaMenuLiveCounts(), ['mega-menu-live-counts-v1'], {
  revalidate: 3600,
  tags: [MEGA_MENU_COUNTS_CACHE_TAG],
})

export async function GET() {
  try {
    flushMegaMenuCountsIfDue()
    const payload = await getCounts()
    const res = jsonWithLeakGuard(payload, 'api.mega-menu.counts.ok')
    res.headers.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600')
    return res
  } catch (e) {
    console.error('[GET /api/mega-menu/counts]', e instanceof Error ? e.name : 'Error')
    return jsonWithLeakGuard({ at: null, counts: null, failed: -1 }, 'api.mega-menu.counts.fail')
  }
}
