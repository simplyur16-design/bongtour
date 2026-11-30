import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResultItem } from '@/components/products/ProductResultsList'

/**
 * 국가·도시 페이지 카드 = 그 국가·도시 상품만.
 * 상위탭(전량 카탈로그 로드) → 국가 페이지 이동(warm)과 국가 페이지 처음 진입(server geo)의 카드가 같아야 한다.
 * 가짜 데이터·가짜 시계, fetch는 mock (서버 geo 응답은 실제처럼 countryTags/cityTags 없이 돌려준다).
 */

type Tagged = ResultItem & {
  countryTags?: { countryKey: string; nodeKey: string | null }[]
  cityTags?: { cityKey: string }[]
}

function pkg(
  id: string,
  tab: string,
  countries: string[],
  cities: string[] = [],
  nodeKey?: string,
): Tagged {
  return {
    id,
    title: id,
    originSource: 'modetour',
    browseMegaRegionTabId: tab,
    coverImageUrl: `https://img.example/${id}.jpg`,
    countryTags: countries.map((c) => ({ countryKey: c, nodeKey: nodeKey ?? c })),
    cityTags: cities.map((c) => ({ cityKey: c })),
  } as unknown as Tagged
}

const many = (n: number, f: (i: number) => Tagged) => Array.from({ length: n }, (_, i) => f(i))

const FULL_CATALOG: Tagged[] = [
  ...many(13, (i) => pkg(`it-${i}`, 'europe-me', ['italy'], ['rome'])),
  ...many(12, (i) => pkg(`fr-${i}`, 'europe-me', ['france'], ['paris'])),
  ...many(3, (i) => pkg(`es-${i}`, 'europe-me', ['spain'], ['barcelona'])),
  ...many(22, (i) => pkg(`czhu-${i}`, 'europe-me', ['czech', 'hungary'], ['prague', 'budapest'])),
  ...many(4, (i) => pkg(`no-${i}`, 'europe-me', ['norway'], ['oslo'])),
  ...many(6, (i) => pkg(`osaka-${i}`, 'japan', ['jp'], ['osaka'], 'osaka')),
  ...many(5, (i) => pkg(`kyoto-${i}`, 'japan', ['jp'], ['kyoto'], 'kyoto')),
  ...many(8, (i) => pkg(`bkk-${i}`, 'southeast-asia', ['thailand'], ['bangkok'])),
]

const URLS = {
  europeTab: 'scope=overseas&region=europe-me',
  italy: 'scope=overseas&region=europe-me&country=italy&menuGroup=western-europe',
  france: 'scope=overseas&region=europe-me&country=france&menuGroup=western-europe',
  czech: 'scope=overseas&region=europe-me&country=czech&menuGroup=eastern-europe',
  hungary: 'scope=overseas&region=europe-me&country=hungary&menuGroup=eastern-europe',
  osaka: 'scope=overseas&region=japan&country=japan&menuGroup=kansai&city=osaka',
} as const

/** 서버 geo WHERE 흉내: 국가/도시 태그로 좁힌 뒤 비-허브 응답처럼 태그를 뺀다 */
function serverGeoResponse(queryKey: string): ResultItem[] {
  const p = new URLSearchParams(queryKey)
  const country = p.get('country')
  const city = p.get('city')
  const want = country === 'japan' ? ['jp'] : country ? [country] : []
  return FULL_CATALOG.filter((it) => {
    if (want.length && !(it.countryTags ?? []).some((t) => want.includes(t.countryKey))) return false
    if (city && !(it.cityTags ?? []).some((t) => t.cityKey === city)) return false
    return true
  }).map(({ countryTags: _c, cityTags: _ct, ...rest }) => rest as ResultItem)
}

const fetchMock = vi.hoisted(() => vi.fn())
vi.mock('@/lib/products-browse-client-fetch', () => ({
  fetchProductsBrowseClientJson: (key: string) => fetchMock(key),
}))

import {
  ensureOverseasHubCatalog,
  peekOverseasHubCatalogItems,
  resetOverseasHubCatalogClientState,
} from '@/lib/overseas-hub-catalog-client'
import { resolveOverseasHubCatalogLoadPlan } from '@/lib/overseas-hub-catalog-load-plan'
import { filterOverseasHubCatalogByUrl } from '@/lib/overseas-hub-client-catalog-filter'
import { buildOverseasHubCatalogSectionsForUrl } from '@/lib/overseas-hub-catalog-sections'
import { buildOverseasHubBrowseQueryKey } from '@/lib/products-browse-hub-query'

function cardsFor(items: ResultItem[], qs: string): string[] {
  const sp = new URLSearchParams(qs)
  return buildOverseasHubCatalogSectionsForUrl(filterOverseasHubCatalogByUrl(items, sp), sp)
    .flatMap((s) => s.items.map((it) => it.id))
    .sort()
}

/** OverseasHubCatalogRoot effect 순서 그대로: plan → warm 필터 / 서버 geo / 전량 */
async function visit(qs: string): Promise<{ plan: string; cards: string[] }> {
  const peek = peekOverseasHubCatalogItems()
  const plan = resolveOverseasHubCatalogLoadPlan({
    renderedSearchParams: qs,
    liveSearchParams: qs,
    warmCatalogCount: peek.length,
  })
  if (plan === 'warm-catalog') return { plan, cards: cardsFor(peek, qs) }
  if (plan === 'full-catalog') {
    const p = ensureOverseasHubCatalog()
    await vi.advanceTimersByTimeAsync(2_000)
    return { plan, cards: cardsFor(await p, qs) }
  }
  const p = fetchMock(buildOverseasHubBrowseQueryKey(qs)) as Promise<{ items: ResultItem[] }>
  await vi.advanceTimersByTimeAsync(2_000)
  return { plan, cards: cardsFor((await p).items, qs) }
}

describe('country/city page shows only that country/city — warm (tab first) == cold (geo)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetOverseasHubCatalogClientState()
    fetchMock.mockReset()
    fetchMock.mockImplementation(
      (key: string) =>
        new Promise((resolve) =>
          setTimeout(() => {
            const isCatalog = new URLSearchParams(key).has('hubCatalog')
            resolve({ ok: true, items: isCatalog ? FULL_CATALOG : serverGeoResponse(key) })
          }, 1_500),
        ),
    )
  })
  afterEach(() => {
    resetOverseasHubCatalogClientState()
    vi.useRealTimers()
  })

  it.each([
    ['italy', 13, 'it-'],
    ['france', 12, 'fr-'],
    ['czech', 22, 'czhu-'],
    ['hungary', 22, 'czhu-'],
  ] as const)('상위탭 → %s: warm 카드 %d장, 다른 나라 섞이지 않음, 처음 진입과 동일', async (name, n, prefix) => {
    const qs = URLS[name]
    // 1) 처음 진입(cold) — 서버 geo
    const cold = await visit(qs)
    expect(cold.plan).toBe('server-geo')
    expect(cold.cards).toHaveLength(n)

    // 2) 상위 탭 → 전량 카탈로그 로드
    resetOverseasHubCatalogClientState()
    const tab = await visit(URLS.europeTab)
    expect(tab.plan).toBe('full-catalog')
    expect(tab.cards.length).toBeGreaterThan(n)

    // 3) 같은 탭에서 국가 페이지로 이동 — warm 카탈로그 필터
    const warm = await visit(qs)
    expect(warm.plan).toBe('warm-catalog')
    expect(warm.cards).toHaveLength(n)
    expect(warm.cards.every((id) => id.startsWith(prefix))).toBe(true)
    expect(warm.cards).toEqual(cold.cards)
  })

  it('이탈리아 warm 카드에 서유럽 다른 나라(프랑스·스페인)가 묶이지 않음', async () => {
    await visit(URLS.europeTab)
    const warm = await visit(URLS.italy)
    expect(warm.cards.some((id) => id.startsWith('fr-') || id.startsWith('es-'))).toBe(false)
  })

  it('도시 페이지(오사카): 상위탭 뒤 warm == 처음 진입, 교토 섞이지 않음', async () => {
    const cold = await visit(URLS.osaka)
    expect(cold.plan).toBe('server-geo')
    resetOverseasHubCatalogClientState()
    await visit('scope=overseas&region=japan')
    const warm = await visit(URLS.osaka)
    expect(warm.plan).toBe('warm-catalog')
    expect(warm.cards).toHaveLength(6)
    expect(warm.cards).toEqual(cold.cards)
  })

  it('서버 geo 응답(태그 없음)은 국가 좁히기에서 그대로 통과 — PR196 가드 의도 유지', () => {
    const geo = serverGeoResponse(URLS.italy)
    expect(geo.every((it) => !(it as Tagged).countryTags)).toBe(true)
    expect(cardsFor(geo, URLS.italy)).toHaveLength(13)
  })
})
