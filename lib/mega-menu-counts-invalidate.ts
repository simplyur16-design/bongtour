/**
 * 메가메뉴 링크 수 캐시 무효화 — 등록마다 전체 다시 세지 않게 태그 + 묶음(debounce) (2026-12-12).
 * - 수 캐시는 자기 태그(MEGA_MENU_COUNTS_CACHE_TAG)만 단다. 상품 목록 태그(products-browse)가 무효화돼도 같이 버려지지 않는다.
 * - 등록·상태 변경 때 markMegaMenuCountsChanged(): 마지막 무효화 후 MEGA_MENU_COUNTS_INVALIDATE_MIN_GAP_MS 가 지났으면 바로 무효화,
 *   아니면 '바뀜' 표시만 남긴다. 수 API 요청(flushMegaMenuCountsIfDue)이 간격이 찬 뒤 한 번에 무효화한다.
 * - Next 요청 밖(worker·스크립트)에서는 safeRevalidateTag 가 건너뛴다(기존 동작과 같음). 캐시 자체 수명(1시간)은 그대로.
 */
import { safeRevalidateTag } from '@/lib/safe-next-cache-revalidate'

export const MEGA_MENU_COUNTS_CACHE_TAG = 'mega-menu-live-counts'
export const MEGA_MENU_COUNTS_INVALIDATE_MIN_GAP_MS = 10 * 60 * 1000

type State = { lastInvalidatedAtMs: number | null; dirty: boolean }
const state: State = { lastInvalidatedAtMs: null, dirty: false }

type Revalidate = (tag: string) => unknown

function due(nowMs: number): boolean {
  return state.lastInvalidatedAtMs == null || nowMs - state.lastInvalidatedAtMs >= MEGA_MENU_COUNTS_INVALIDATE_MIN_GAP_MS
}

/** 상품 공개 목록이 바뀌었을 때. 반환: 이번에 무효화했으면 true */
export function markMegaMenuCountsChanged(
  nowMs: number = Date.now(),
  revalidate: Revalidate = (t) => safeRevalidateTag(t, 'mega-menu-counts'),
): boolean {
  if (due(nowMs)) {
    revalidate(MEGA_MENU_COUNTS_CACHE_TAG)
    state.lastInvalidatedAtMs = nowMs
    state.dirty = false
    return true
  }
  state.dirty = true
  return false
}

/** 수 API 요청 앞에서 — 미뤄 둔 바뀜이 있고 간격이 찼으면 한 번 무효화 */
export function flushMegaMenuCountsIfDue(
  nowMs: number = Date.now(),
  revalidate: Revalidate = (t) => safeRevalidateTag(t, 'mega-menu-counts'),
): boolean {
  if (!state.dirty || !due(nowMs)) return false
  revalidate(MEGA_MENU_COUNTS_CACHE_TAG)
  state.lastInvalidatedAtMs = nowMs
  state.dirty = false
  return true
}

export function __resetMegaMenuCountsInvalidateForTest(): void {
  state.lastInvalidatedAtMs = null
  state.dirty = false
}
