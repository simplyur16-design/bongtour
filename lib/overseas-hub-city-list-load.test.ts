import { describe, expect, it } from 'vitest'
import type { ResultItem } from '@/components/products/ProductResultsList'
import { filterOverseasHubCatalogByUrl } from '@/lib/overseas-hub-client-catalog-filter'
import {
  overseasHubGeoBrowseQueryKeyFromHref,
  shouldEnsureOverseasHubFullCatalog,
} from '@/lib/overseas-hub-city-list-load'
import { buildOverseasHubCatalogFetchQueryKey } from '@/lib/products-browse-hub-query'

function item(partial: Partial<ResultItem> & { id: string }): ResultItem {
  return { title: partial.title ?? partial.id, ...partial } as ResultItem
}

const JAPAN_OSAKA = 'scope=overseas&region=japan&country=japan&menuGroup=kansai&city=osaka'
const JAPAN_TAB = 'scope=overseas&region=japan'
const ITALY = '/travel/overseas?scope=overseas&region=europe-me&country=italy&menuGroup=western-europe'

describe('shouldEnsureOverseasHubFullCatalog', () => {
  it('loads full catalog for region-only / bare hub', () => {
    expect(shouldEnsureOverseasHubFullCatalog('scope=overseas')).toBe(true)
    expect(shouldEnsureOverseasHubFullCatalog(JAPAN_TAB)).toBe(true)
    expect(shouldEnsureOverseasHubFullCatalog(new URLSearchParams(JAPAN_TAB))).toBe(true)
  })

  it('does not start full catalog in parallel on city/country before geo returns', () => {
    expect(shouldEnsureOverseasHubFullCatalog(JAPAN_OSAKA)).toBe(false)
    expect(shouldEnsureOverseasHubFullCatalog(JAPAN_OSAKA, 21)).toBe(false)
    expect(shouldEnsureOverseasHubFullCatalog(ITALY, 0)).toBe(false)
  })

  it('loads full catalog only when geo result hits the 500 cap', () => {
    expect(shouldEnsureOverseasHubFullCatalog(JAPAN_OSAKA, 499)).toBe(false)
    expect(shouldEnsureOverseasHubFullCatalog(JAPAN_OSAKA, 500)).toBe(true)
    expect(shouldEnsureOverseasHubFullCatalog(JAPAN_OSAKA, 501)).toBe(true)
  })
})

describe('overseasHubGeoBrowseQueryKeyFromHref', () => {
  it('builds the same geo key the hub list uses, never the full catalog key', () => {
    const key = overseasHubGeoBrowseQueryKeyFromHref(ITALY)
    expect(key).toBeTruthy()
    expect(key).toContain('limit=500')
    expect(key).toContain('country=italy')
    expect(key).toContain('menuGroup=western-europe')
    expect(key).not.toContain('limit=10000')
    expect(key).not.toBe(buildOverseasHubCatalogFetchQueryKey())
    expect(key).not.toContain('hubCatalog=')
  })

  it('returns null for region-only hrefs (full catalog path, not geo prefetch)', () => {
    expect(overseasHubGeoBrowseQueryKeyFromHref('/travel/overseas?scope=overseas&region=japan')).toBeNull()
    expect(overseasHubGeoBrowseQueryKeyFromHref('/travel/overseas')).toBeNull()
  })
})

describe('city/country list identity: filter(geo) matches filter(full catalog) in id, order, count', () => {
  const catalog: ResultItem[] = [
    item({
      id: 'osaka',
      title: '오사카',
      browseMegaRegionTabId: 'japan',
      countryRowLabel: '오사카',
      cityTags: [{ cityKey: 'osaka' }],
      countryTags: [{ countryKey: 'jp', nodeKey: 'osaka' }],
      originSource: 'modetour',
    }),
    item({
      id: 'kyoto',
      title: '교토',
      browseMegaRegionTabId: 'japan',
      countryRowLabel: '교토',
      cityTags: [{ cityKey: 'kyoto' }],
      countryTags: [{ countryKey: 'jp', nodeKey: 'kyoto' }],
      originSource: 'modetour',
    }),
    item({
      id: 'bangkok',
      title: '방콕',
      browseMegaRegionTabId: 'southeast-asia',
      browseCountry: '태국',
      cityTags: [{ cityKey: 'bangkok' }],
      countryTags: [{ countryKey: 'thailand', nodeKey: 'bangkok' }],
      originSource: 'modetour',
    }),
    item({
      id: 'sapporo',
      title: '삿포로',
      browseMegaRegionTabId: 'japan',
      countryRowLabel: '삿포로',
      cityTags: [{ cityKey: 'sapporo' }],
      countryTags: [{ countryKey: 'jp', nodeKey: 'sapporo' }],
      originSource: 'modetour',
    }),
  ]

  it('osaka leaf: geo subset filtered equals full catalog filtered', () => {
    const sp = new URLSearchParams(JAPAN_OSAKA)
    const expected = filterOverseasHubCatalogByUrl(catalog, sp)
    expect(expected.map((it) => it.id)).toEqual(['osaka'])
    const geo = catalog.filter((it) => it.id === 'osaka' || it.id === 'kyoto')
    const fromGeo = filterOverseasHubCatalogByUrl(geo, sp)
    expect(fromGeo.map((it) => it.id)).toEqual(expected.map((it) => it.id))
    expect(fromGeo).toHaveLength(expected.length)
  })

  it('keeps catalog relative order', () => {
    const sp = new URLSearchParams('scope=overseas&region=japan&country=japan&menuGroup=kansai')
    const expected = filterOverseasHubCatalogByUrl(catalog, sp)
    const fromGeo = filterOverseasHubCatalogByUrl(
      catalog.filter((it) => it.browseMegaRegionTabId === 'japan'),
      sp,
    )
    expect(fromGeo.map((it) => it.id)).toEqual(expected.map((it) => it.id))
  })
})
