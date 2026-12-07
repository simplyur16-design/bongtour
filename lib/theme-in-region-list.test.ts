/**
 * 2026-12-07 사장님 "테마상품을 안가져온거겠지 테마를 왜빼니?" —
 * 테마(골프·트레킹·다이빙 등) 상품은 대륙·나라·도시 목록과 테마여행 탭 양쪽에 나온다.
 * 지방출발 상품은 (테마여도) 메인·대륙·나라·도시 목록이 아니라 지방출발 메뉴와 테마여행 탭에만 나온다.
 */
import { describe, expect, it } from 'vitest'
import type { ResultItem } from '@/components/products/ProductResultsList'
import { createOverseasBrowseGeoResolver } from '@/lib/overseas-browse-geo-fields'
import { filterOverseasHubCatalogByUrl } from '@/lib/overseas-hub-client-catalog-filter'
import { buildOverseasHubCatalogSectionsForUrl } from '@/lib/overseas-hub-catalog-sections'
import {
  clearOverseasHubMegaRegionIndex,
  rebuildOverseasHubMegaRegionIndex,
} from '@/lib/overseas-hub-catalog-region-index'

function item(id: string, over: Partial<ResultItem>): ResultItem {
  return {
    id,
    title: id,
    originSource: 'hanatour',
    productType: 'travel',
    listingKind: 'travel',
    overseasBucket: 'sea_taiwan',
    browseMegaRegionTabId: 'southeast-asia',
    localDepartureTags: [],
    sportsThemeTags: [],
    ...over,
  } as unknown as ResultItem
}

const VN = { countryTags: [{ countryKey: 'vietnam', nodeKey: 'hanoi' }], cityTags: [{ cityKey: 'hanoi' }], browseCountry: '베트남' }
const catalog: ResultItem[] = [
  item('vn-plain', { ...VN }),
  item('vn-diving', { ...VN, sportsThemeTags: ['diving'] as never }),
  item('vn-golf-busan', { ...VN, sportsThemeTags: ['golf'] as never, localDepartureTags: ['busan'] }),
  item('jp-plain', { overseasBucket: 'japan', browseMegaRegionTabId: 'japan', countryTags: [{ countryKey: 'jp', nodeKey: 'osaka' }], cityTags: [{ cityKey: 'osaka' }] }),
]
const ids = (xs: ResultItem[]) => xs.map((x) => x.id).sort()
const run = (qs: string) => filterOverseasHubCatalogByUrl(catalog, new URLSearchParams(qs))

describe('테마 상품은 대륙·나라·도시 목록과 테마여행 탭 양쪽에 나온다', () => {
  it('대륙 탭(region=southeast-asia): 일반 + 테마 상품, 지방출발 상품은 제외', () => {
    clearOverseasHubMegaRegionIndex()
    rebuildOverseasHubMegaRegionIndex(catalog)
    expect(ids(run('scope=overseas&region=southeast-asia'))).toEqual(['vn-diving', 'vn-plain'])
    clearOverseasHubMegaRegionIndex()
  })

  it('대륙 탭: 인덱스 없는 경로(filterCatalogByMegaRegionTab)도 같은 결과', () => {
    clearOverseasHubMegaRegionIndex()
    expect(ids(run('scope=overseas&region=southeast-asia'))).toEqual(['vn-diving', 'vn-plain'])
  })

  it('나라 목록(menuGroup=vietnam&country=vietnam)에도 테마 상품이 나온다', () => {
    expect(ids(run('scope=overseas&region=southeast-asia&country=vietnam&menuGroup=vietnam'))).toEqual(['vn-diving', 'vn-plain'])
  })

  it('도시 목록(city=hanoi)에도 테마 상품이 나온다', () => {
    expect(ids(run('scope=overseas&region=southeast-asia&country=vietnam&menuGroup=vietnam&city=hanoi'))).toEqual(['vn-diving', 'vn-plain'])
  })

  it('해외 메인(지역 없음): 테마 상품은 나오고 지방출발 테마 상품은 안 나온다', () => {
    expect(ids(run('scope=overseas'))).toEqual(['jp-plain', 'vn-diving', 'vn-plain'])
  })

  it('테마여행 탭: 테마 상품 전부(지방출발 테마 포함)가 그대로 나온다 — 탭 동작 변경 없음', () => {
    expect(ids(run('scope=overseas&region=sports_theme'))).toEqual(['vn-diving', 'vn-golf-busan'])
    expect(ids(run('scope=overseas&region=sports_theme&sportsTheme=diving'))).toEqual(['vn-diving'])
    expect(ids(run('scope=overseas&region=sports_theme&sportsTheme=golf'))).toEqual(['vn-golf-busan'])
  })

  it('지방출발 메뉴(busan_dep): 지방출발 테마 상품이 나오고, 일반 상품은 안 나온다', () => {
    expect(ids(run('scope=overseas&region=busan_dep'))).toEqual(['vn-golf-busan'])
  })

  it('옛 캐시 카드(browseMegaRegionTabId=sports_theme)도 overseasBucket 으로 대륙 탭에 나온다', () => {
    const legacy = [item('old-golf', { ...VN, browseMegaRegionTabId: 'sports_theme', sportsThemeTags: ['golf'] as never })]
    expect(ids(filterOverseasHubCatalogByUrl(legacy, new URLSearchParams('scope=overseas&region=southeast-asia')))).toEqual(['old-golf'])
  })

  it('섹션: 대륙 탭 목록에서 테마 상품이 사라지지 않는다', () => {
    const sp = new URLSearchParams('scope=overseas&region=southeast-asia')
    const sections = buildOverseasHubCatalogSectionsForUrl(run(sp.toString()), sp)
    expect(ids(sections.flatMap((s) => s.items))).toEqual(['vn-diving', 'vn-plain'])
  })
})

describe('서버 카드 필드: 테마 상품도 지리 탭 id 를 받는다', () => {
  it('골프 태그가 있어도 browseMegaRegionTabId 는 대륙 탭(sports_theme 아님), sportsThemeTags 로 테마 탭에 남는다', () => {
    const resolve = createOverseasBrowseGeoResolver()
    const input = {
      title: '하노이 골프 3박 5일',
      originSource: 'hanatour',
      primaryDestination: '하노이',
      destinationRaw: '하노이',
      destination: '하노이',
      primaryRegion: null,
      country: '베트남',
      city: null,
      countryKey: 'vietnam',
      continentKey: 'southeast-asia',
      cityKey: 'hanoi',
      nodeKey: 'hanoi',
      countryTags: [{ countryKey: 'vietnam', nodeKey: 'hanoi' }],
      cityTags: [{ cityKey: 'hanoi' }],
    } as never
    const plain = resolve(input, [], null)
    const golf = resolve(input, ['golf'], null)
    expect(plain.browseMegaRegionTabId).toBe('southeast-asia')
    expect(golf.browseMegaRegionTabId).toBe('southeast-asia')
    expect(golf.overseasBucket).toBe(plain.overseasBucket)
  })
})
