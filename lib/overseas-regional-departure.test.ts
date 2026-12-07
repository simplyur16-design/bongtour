import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResultItem } from '@/components/products/ProductResultsList'
import {
  excludeRegionalDepartureItems,
  isRegionalDepartureItem,
  pickRegionalDepartureItems,
  regionalDepartureTagForRegion,
  regionalDepartureTagsOfItem,
} from '@/lib/overseas-regional-departure'
import { REGIONAL_DEPARTURE_EXCLUDE_WHERE } from '@/lib/overseas-regional-departure-where'
import { filterOverseasHubCatalogByUrl } from '@/lib/overseas-hub-client-catalog-filter'
import { buildOverseasHubCatalogSectionsForUrl } from '@/lib/overseas-hub-catalog-sections'
import {
  clearOverseasHubMegaRegionIndex,
  rebuildOverseasHubMegaRegionIndex,
} from '@/lib/overseas-hub-catalog-region-index'
import { publicProductSsrIndexWhere } from '@/lib/public-product-ssr-index'

function item(id: string, over: Partial<ResultItem>): ResultItem {
  return {
    id,
    title: id,
    originSource: 'hanatour',
    productType: 'travel',
    listingKind: 'travel',
    overseasBucket: 'japan',
    browseMegaRegionTabId: 'japan',
    localDepartureTags: [],
    ...over,
  } as unknown as ResultItem
}

const catalog: ResultItem[] = [
  item('icn-japan', {}),
  item('icn-europe', { overseasBucket: 'europe_me_af', browseMegaRegionTabId: 'europe-me' }),
  item('no-info-sea', { overseasBucket: 'sea_taiwan', browseMegaRegionTabId: 'southeast-asia', localDepartureTags: undefined, mobileDepartureGroup: 'unknown' }),
  item('busan-japan', { localDepartureTags: ['busan'] }),
  item('busan-europe', { localDepartureTags: ['busan'], overseasBucket: 'europe_me_af', browseMegaRegionTabId: 'europe-me' }),
  item('daegu-japan', { localDepartureTags: ['daegu'] }),
  item('cheongju-sea', { localDepartureTags: ['cheongju'], overseasBucket: 'sea_taiwan', browseMegaRegionTabId: 'southeast-asia' }),
  item('busan-daegu-sea', { localDepartureTags: ['busan', 'daegu'], overseasBucket: 'sea_taiwan', browseMegaRegionTabId: 'southeast-asia' }),
  item('busan-free', { localDepartureTags: ['busan'], listingKind: 'air_hotel_free', productType: 'air_hotel' }),
]

const ids = (xs: ResultItem[]) => xs.map((x) => x.id).sort()

describe('지방출발 판별 (lib/overseas-regional-departure)', () => {
  it('태그가 있으면 지방출발, 비어 있으면(인천·김포·미상) 메인', () => {
    expect(isRegionalDepartureItem(item('a', { localDepartureTags: ['busan'] }))).toBe(true)
    expect(isRegionalDepartureItem(item('b', { localDepartureTags: [] }))).toBe(false)
  })
  it('허용값 외 태그는 무시', () => {
    expect(regionalDepartureTagsOfItem({ localDepartureTags: ['busan', 'incheon', 'x'] })).toEqual(['busan'])
  })
  it('태그 필드 없는 옛 캐시 카드는 모바일 출발 그룹 regional 일 때만 지방출발, unknown 은 메인', () => {
    expect(isRegionalDepartureItem({ mobileDepartureGroup: 'regional' })).toBe(true)
    expect(isRegionalDepartureItem({ mobileDepartureGroup: 'unknown' })).toBe(false)
    expect(isRegionalDepartureItem({})).toBe(false)
  })
  it('제외·선택·region→태그', () => {
    expect(ids(excludeRegionalDepartureItems(catalog))).toEqual(['icn-europe', 'icn-japan', 'no-info-sea'])
    expect(ids(pickRegionalDepartureItems(catalog, 'busan'))).toEqual(['busan-daegu-sea', 'busan-europe', 'busan-free', 'busan-japan'])
    expect(regionalDepartureTagForRegion('daegu_dep')).toBe('daegu')
    expect(regionalDepartureTagForRegion('japan')).toBeNull()
    expect(regionalDepartureTagForRegion(undefined)).toBeNull()
  })
})

describe('해외 허브 클라이언트 필터', () => {
  beforeEach(() => clearOverseasHubMegaRegionIndex())

  it('해외 메인(지역 없음)에는 지방출발 0개', () => {
    const out = filterOverseasHubCatalogByUrl(catalog, new URLSearchParams(''))
    expect(ids(out)).toEqual(['icn-europe', 'icn-japan', 'no-info-sea'])
    expect(out.some(isRegionalDepartureItem)).toBe(false)
  })
  it('대륙 탭(region=japan·europe-me)에도 지방출발 0개 — 인덱스 경로 포함', () => {
    rebuildOverseasHubMegaRegionIndex(catalog)
    expect(ids(filterOverseasHubCatalogByUrl(catalog, new URLSearchParams('region=japan')))).toEqual(['icn-japan'])
    expect(ids(filterOverseasHubCatalogByUrl(catalog, new URLSearchParams('region=europe-me')))).toEqual(['icn-europe'])
    clearOverseasHubMegaRegionIndex()
    expect(ids(filterOverseasHubCatalogByUrl(catalog, new URLSearchParams('region=japan')))).toEqual(['icn-japan'])
  })
  it('지방출발 메뉴는 그 공항 상품만 (복수 태그 상품은 각 메뉴에 한 번씩), 자유여행 제외', () => {
    expect(ids(filterOverseasHubCatalogByUrl(catalog, new URLSearchParams('region=busan_dep')))).toEqual(['busan-daegu-sea', 'busan-europe', 'busan-japan'])
    expect(ids(filterOverseasHubCatalogByUrl(catalog, new URLSearchParams('region=daegu_dep')))).toEqual(['busan-daegu-sea', 'daegu-japan'])
    expect(ids(filterOverseasHubCatalogByUrl(catalog, new URLSearchParams('region=cheongju_dep')))).toEqual(['cheongju-sea'])
    expect(filterOverseasHubCatalogByUrl(catalog, new URLSearchParams('region=jeju_dep'))).toEqual([])
  })
  it('지방출발 메뉴 안은 대륙별 섹션으로 나뉜다', () => {
    const busan = filterOverseasHubCatalogByUrl(catalog, new URLSearchParams('region=busan_dep'))
    const sections = buildOverseasHubCatalogSectionsForUrl(busan, new URLSearchParams('region=busan_dep'))
    const byKey = Object.fromEntries(sections.map((s) => [s.key, s.items.map((i) => i.id).sort()]))
    expect(byKey).toEqual({
      'bucket:japan': ['busan-japan'],
      'bucket:europe_me_af': ['busan-europe'],
      'bucket:sea_taiwan': ['busan-daegu-sea'],
    })
    expect(sections.every((s) => s.label.length > 0)).toBe(true)
  })
  it('자유여행(type=air-hotel)·테마여행은 적용하지 않는다', () => {
    const free = filterOverseasHubCatalogByUrl(catalog, new URLSearchParams('type=air-hotel'))
    expect(ids(free)).toEqual(['busan-free'])
    const themed = [item('t1', { localDepartureTags: ['busan'], sportsThemeTags: ['golf'] as never })]
    expect(filterOverseasHubCatalogByUrl(themed, new URLSearchParams('region=sports_theme'))).toHaveLength(1)
  })
})

describe('서버 조건', () => {
  it('DB 조건은 태그가 빈 상품만', () => {
    expect(REGIONAL_DEPARTURE_EXCLUDE_WHERE).toEqual({ localDepartureTag: { isEmpty: true } })
  })
  it('해외 패키지 SSR 목록은 지방출발 제외, 전체 목록(/products)은 그대로', () => {
    expect(JSON.stringify(publicProductSsrIndexWhere('overseas_package'))).toContain('"localDepartureTag":{"isEmpty":true}')
    expect(JSON.stringify(publicProductSsrIndexWhere('all'))).not.toContain('localDepartureTag')
  })
})

describe('browse payload 쿼리 (findMany where 확인, DB 호출 없음)', () => {
  const calls: unknown[] = []
  beforeEach(() => {
    calls.length = 0
    vi.resetModules()
  })

  async function whereFor(queryKey: string): Promise<string> {
    vi.doMock('@/lib/prisma', () => ({
      prisma: {
        product: {
          findMany: async (args: unknown) => {
            calls.push(args)
            throw new Error('STOP_AFTER_FINDMANY')
          },
        },
      },
    }))
    const { productsBrowseBuildPayload } = await import('@/lib/products-browse-build-payload')
    await expect(productsBrowseBuildPayload(queryKey)).rejects.toThrow('STOP_AFTER_FINDMANY')
    return JSON.stringify((calls[0] as { where: unknown }).where)
  }

  it('해외 패키지 목록(scope=overseas&type=travel&limit=24)은 지방출발 제외', async () => {
    expect(await whereFor('scope=overseas&type=travel&limit=24')).toContain('"localDepartureTag":{"isEmpty":true}')
  })
  it('허브 전량 카탈로그는 클라이언트가 나누므로 서버에서는 빼지 않는다', async () => {
    expect(await whereFor('hubCatalog=14&limit=10000&scope=overseas&type=travel')).not.toContain('"isEmpty":true')
  })
  it('지방출발 메뉴(region=busan_dep)는 그 태그 상품만', async () => {
    const w = await whereFor('region=busan_dep&scope=overseas&type=travel&limit=500')
    expect(w).toContain('"localDepartureTag":{"has":"busan"}')
    expect(w).not.toContain('"isEmpty":true')
  })
  it('자유여행(type=air-hotel)은 빼지 않는다', async () => {
    expect(await whereFor('scope=overseas&type=air-hotel&limit=24')).not.toContain('"localDepartureTag":{"isEmpty":true}')
  })
})
