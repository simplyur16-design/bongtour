import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MEGA_MENU_COUNTS_CACHE_TAG,
  MEGA_MENU_COUNTS_INVALIDATE_MIN_GAP_MS,
  __resetMegaMenuCountsInvalidateForTest,
  flushMegaMenuCountsIfDue,
  markMegaMenuCountsChanged,
} from '@/lib/mega-menu-counts-invalidate'
import { readFileSync } from 'node:fs'

describe('mega-menu counts invalidate 1212 (tag + debounce)', () => {
  beforeEach(() => __resetMegaMenuCountsInvalidateForTest())

  it('등록이 연달아 와도 10분에 한 번만 무효화하고, 미룬 것은 수 API 요청 때 한 번에', () => {
    const rv = vi.fn()
    const t = 1_000_000
    expect(markMegaMenuCountsChanged(t, rv)).toBe(true)
    for (let i = 1; i <= 50; i++) expect(markMegaMenuCountsChanged(t + i * 1000, rv)).toBe(false)
    expect(rv).toHaveBeenCalledTimes(1)
    expect(flushMegaMenuCountsIfDue(t + 60_000, rv)).toBe(false)
    expect(flushMegaMenuCountsIfDue(t + MEGA_MENU_COUNTS_INVALIDATE_MIN_GAP_MS, rv)).toBe(true)
    expect(rv).toHaveBeenCalledTimes(2)
    expect(rv).toHaveBeenLastCalledWith(MEGA_MENU_COUNTS_CACHE_TAG)
    // 바뀜이 없으면 flush 하지 않는다
    expect(flushMegaMenuCountsIfDue(t + 10 * MEGA_MENU_COUNTS_INVALIDATE_MIN_GAP_MS, rv)).toBe(false)
  })

  it('수 캐시는 자기 태그만 달고(products-browse 아님) 1시간 수명은 그대로', () => {
    const src = readFileSync('app/api/mega-menu/counts/route.ts', 'utf8')
    expect(src).toContain('tags: [MEGA_MENU_COUNTS_CACHE_TAG]')
    expect(src).not.toContain("tags: ['products-browse']")
    expect(src).toContain('revalidate: 3600')
    const listing = readFileSync('lib/revalidate-product-listing-caches.ts', 'utf8')
    expect(listing).toContain("safeRevalidateTag('products-browse'")
    expect(listing).toContain('markMegaMenuCountsChanged()')
  })
})
