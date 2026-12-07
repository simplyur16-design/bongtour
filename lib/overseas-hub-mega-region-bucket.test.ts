import { describe, expect, it } from 'vitest'
import type { ResultItem } from '@/components/products/ProductResultsList'
import { filterCatalogByMegaRegionTab } from '@/lib/overseas-hub-mega-region-bucket'

describe('filterCatalogByMegaRegionTab', () => {
  it('filters by browseMegaRegionTabId without tree match', () => {
    const items = [
      { id: '1', title: '오사카', browseMegaRegionTabId: 'japan' },
      { id: '2', title: '방콕', browseMegaRegionTabId: 'southeast-asia' },
    ] as ResultItem[]
    expect(filterCatalogByMegaRegionTab(items, 'japan').map((it) => it.id)).toEqual(['1'])
  })

  // 2026-12-07 사장님 "테마상품을 안가져온거겠지 테마를 왜빼니?" — 옛 기대값(테마 상품은 대륙 탭에서 빠진다)을 뒤집음.
  // 테마 상품도 지리 탭(대륙)에 나오고, 테마여행 탭(sportsThemeTags)에도 나온다.
  it('includes sports-tagged products in their geo region tab (and they keep sportsThemeTags for the theme tab)', () => {
    const items = [
      { id: '1', title: '오사카', browseMegaRegionTabId: 'japan' },
      { id: '2', title: '골프 일본', browseMegaRegionTabId: 'japan', overseasBucket: 'japan', sportsThemeTags: ['golf'] },
      { id: '3', title: '골프 방콕', browseMegaRegionTabId: 'southeast-asia', sportsThemeTags: ['golf'] },
    ] as ResultItem[]
    expect(filterCatalogByMegaRegionTab(items, 'japan').map((it) => it.id)).toEqual(['1', '2'])
    expect(filterCatalogByMegaRegionTab(items, 'southeast-asia').map((it) => it.id)).toEqual(['3'])
  })

  it('legacy cached sports card (browseMegaRegionTabId=sports_theme) falls back to overseasBucket', () => {
    const items = [
      { id: '2', title: '골프 일본', browseMegaRegionTabId: 'sports_theme', overseasBucket: 'japan', sportsThemeTags: ['golf'] },
      { id: '4', title: '골프 (버킷 없음)', browseMegaRegionTabId: 'sports_theme', sportsThemeTags: ['golf'] },
    ] as ResultItem[]
    expect(filterCatalogByMegaRegionTab(items, 'japan').map((it) => it.id)).toEqual(['2'])
  })

  it('falls back to overseasBucket', () => {
    const items = [
      { id: '1', title: '오사카', overseasBucket: 'japan' },
      { id: '2', title: '방콕', overseasBucket: 'sea_taiwan' },
    ] as ResultItem[]
    expect(filterCatalogByMegaRegionTab(items, 'japan').map((it) => it.id)).toEqual(['1'])
  })
})
