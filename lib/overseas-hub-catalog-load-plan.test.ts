import { describe, expect, it } from 'vitest'
import type { ResultItem } from '@/components/products/ProductResultsList'
import { filterOverseasHubCatalogByUrl } from '@/lib/overseas-hub-client-catalog-filter'
import { resolveOverseasHubCatalogLoadPlan } from '@/lib/overseas-hub-catalog-load-plan'
import { buildOverseasHubCatalogSectionsForUrl } from '@/lib/overseas-hub-catalog-sections'

const ITALY = 'scope=overseas&region=europe-me&country=italy&menuGroup=western-europe'
const MONACO = 'scope=overseas&region=europe-me&country=monaco&menuGroup=western-europe'
const KAZAKHSTAN = 'scope=overseas&region=europe-me&country=kazakhstan&menuGroup=central-asia'
const NORWAY = 'scope=overseas&region=europe-me&country=norway&menuGroup=northern-europe'
const FRANCE = 'scope=overseas&region=europe-me&country=france&menuGroup=western-europe'
const CZECH = 'scope=overseas&region=europe-me&country=czech&menuGroup=eastern-europe'
const HUNGARY = 'scope=overseas&region=europe-me&country=hungary&menuGroup=eastern-europe'

describe('resolveOverseasHubCatalogLoadPlan — no full catalog from hydration snapshot', () => {
  it.each([ITALY, MONACO, KAZAKHSTAN, NORWAY, FRANCE, CZECH])(
    'country page %s: server snapshot "" vs live URL → await (no fetch at all)',
    (live) => {
      expect(
        resolveOverseasHubCatalogLoadPlan({ renderedSearchParams: '', liveSearchParams: live, warmCatalogCount: 0 }),
      ).toBe('await-live-url')
    },
  )

  it.each([ITALY, MONACO, KAZAKHSTAN, NORWAY, FRANCE, CZECH])(
    'country page %s cold with live URL → server geo only (never full catalog)',
    (live) => {
      expect(
        resolveOverseasHubCatalogLoadPlan({ renderedSearchParams: live, liveSearchParams: live, warmCatalogCount: 0 }),
      ).toBe('server-geo')
    },
  )

  it('param order difference is not a mismatch', () => {
    expect(
      resolveOverseasHubCatalogLoadPlan({
        renderedSearchParams: 'country=italy&scope=overseas&region=europe-me&menuGroup=western-europe',
        liveSearchParams: `?${ITALY}`,
        warmCatalogCount: 0,
      }),
    ).toBe('server-geo')
  })

  it('warm catalog → client filter, no server wait', () => {
    expect(
      resolveOverseasHubCatalogLoadPlan({ renderedSearchParams: ITALY, liveSearchParams: ITALY, warmCatalogCount: 300 }),
    ).toBe('warm-catalog')
  })

  it('region-only tab and hub root keep the single full-catalog fetch', () => {
    expect(
      resolveOverseasHubCatalogLoadPlan({
        renderedSearchParams: 'scope=overseas&region=europe-me',
        liveSearchParams: 'scope=overseas&region=europe-me',
        warmCatalogCount: 0,
      }),
    ).toBe('full-catalog')
    expect(
      resolveOverseasHubCatalogLoadPlan({ renderedSearchParams: '', liveSearchParams: '', warmCatalogCount: 0 }),
    ).toBe('full-catalog')
  })

  it('server render (no window) uses rendered params', () => {
    expect(
      resolveOverseasHubCatalogLoadPlan({ renderedSearchParams: ITALY, liveSearchParams: null, warmCatalogCount: 0 }),
    ).toBe('server-geo')
  })
})

/**
 * 카드 수 고정: 국가 페이지 cold 진입은 (이제 항상) 서버 geo 응답 → 같은 URL 클라이언트 필터 → 섹션.
 * 서버가 좁혀 준 목록(이탈리아13·프랑스12·체코/헝가리22)을 클라이언트 단계가 줄이거나 늘리지 않아야 한다.
 */
function pkg(id: string, title: string, countries: string[], cities: string[] = []): ResultItem {
  return {
    id,
    title,
    originSource: 'modetour',
    countryTags: countries.map((c) => ({ countryKey: c, nodeKey: c })),
    cityTags: cities.map((c) => ({ cityKey: c })),
  } as unknown as ResultItem
}

const catalog: ResultItem[] = [
  ...Array.from({ length: 13 }, (_, i) => pkg(`it-${i}`, `이탈리아 일주 ${i}`, ['italy'], ['rome'])),
  ...Array.from({ length: 12 }, (_, i) => pkg(`fr-${i}`, `프랑스 일주 ${i}`, ['france'], ['paris'])),
  ...Array.from({ length: 22 }, (_, i) =>
    pkg(`czhu-${i}`, `체코 헝가리 ${i}`, ['czech', 'hungary'], ['prague', 'budapest']),
  ),
  ...Array.from({ length: 30 }, (_, i) => pkg(`th-${i}`, `방콕 ${i}`, ['thailand'], ['bangkok'])),
  ...Array.from({ length: 9 }, (_, i) => pkg(`jp-${i}`, `오사카 ${i}`, ['japan'], ['osaka'])),
]

function geoSubset(countryKeys: string[]): ResultItem[] {
  return catalog.filter((it) =>
    ((it as unknown as { countryTags: { countryKey: string }[] }).countryTags ?? []).some((t) =>
      countryKeys.includes(t.countryKey),
    ),
  )
}

describe('card counts unchanged on the cold server-geo path', () => {
  it.each([
    ['italy', ITALY, 13],
    ['france', FRANCE, 12],
    ['czech', CZECH, 22],
    ['hungary', HUNGARY, 22],
  ] as const)('%s leaf → %d cards', (country, url, expected) => {
    const live = url
    expect(
      resolveOverseasHubCatalogLoadPlan({ renderedSearchParams: '', liveSearchParams: live, warmCatalogCount: 0 }),
    ).toBe('await-live-url')
    expect(
      resolveOverseasHubCatalogLoadPlan({ renderedSearchParams: live, liveSearchParams: live, warmCatalogCount: 0 }),
    ).toBe('server-geo')
    const sp = new URLSearchParams(url)
    // OverseasHubCatalogRoot와 같은 순서: 서버 geo 응답 → URL 필터 → 섹션(화면 카드)
    const serverGeo = geoSubset([country])
    expect(serverGeo).toHaveLength(expected)
    const cards = buildOverseasHubCatalogSectionsForUrl(filterOverseasHubCatalogByUrl(serverGeo, sp), sp).flatMap(
      (s) => s.items,
    )
    expect(cards).toHaveLength(expected)
    expect(cards.map((it) => it.id).sort()).toEqual(serverGeo.map((it) => it.id).sort())
  })
})
