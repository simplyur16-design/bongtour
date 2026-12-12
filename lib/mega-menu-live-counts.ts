/**
 * 메가메뉴 링크별 공개 상품 수(서버 전용). browse와 같은 DB 조건(등록·공개·해외·geo)으로 count만 센다.
 * - DB count가 0이면 browse 목록도 0건이다(browse는 DB 결과에서 더 거르기만 함) → 숨김 판단에 안전.
 * - 수는 정렬용 근사치다(browse 메모리 필터 전 값).
 * REGRESSION-FREEZE[mega-menu-live-auto-1122]: 링크별 공개 상품 수 — manifest
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { publicProductWhereClause } from '@/lib/product-sales-policy'
import { prismaWhereForBrowseTravelScope } from '@/lib/travel-scope-pool-filter'
import { prismaWhereClausesForBrowseListingSlice } from '@/lib/products-browse-db-where'
import {
  buildOverseasBrowseGeoResolution,
  prismaWhereProductCountryTagKeysIn,
  resolveBrowseRegionToCountryKeys,
  withBrowseGeoLookupMemo,
} from '@/lib/browse-master-geo'
import {
  localDepartureTagForBrowseRegion,
  sportsThemeTagForBrowseRegion,
} from '@/lib/browse-master-geo-continents'
import { REGIONAL_DEPARTURE_EXCLUDE_WHERE } from '@/lib/overseas-regional-departure-where'
import { TOP_NAV_MEGA_REGIONS } from '@/lib/top-nav-resolve'
import { collectMegaMenuHrefs, type MegaMenuLiveCounts } from '@/lib/mega-menu-live-menu'

export async function megaMenuHrefGeoWhere(href: string): Promise<Prisma.ProductWhereInput[]> {
  const sp = new URL(href, 'https://bongtour.com').searchParams
  const region = (sp.get('region') ?? '').trim()
  const country = (sp.get('country') ?? '').trim()
  const city = (sp.get('city') ?? '').trim()
  const menuGroup = (sp.get('menuGroup') ?? '').trim()
  const sportsTheme = (sp.get('sportsTheme') ?? '').trim()
  const localDep = localDepartureTagForBrowseRegion(region)
  if (localDep) return [{ localDepartureTag: { has: localDep } }]
  if (region === 'sports_theme' || sportsTheme) {
    const tag = sportsThemeTagForBrowseRegion(region, sportsTheme || null)
    return [tag ? { sportsThemeTag: { has: tag } } : { sportsThemeTag: { isEmpty: false } }]
  }
  // 지방출발 상품은 지방출발 메뉴에서만 센다 — 대륙·국가·도시 링크 수에서 제외 (lib/overseas-regional-departure.ts)
  const noRegional = REGIONAL_DEPARTURE_EXCLUDE_WHERE
  if (region && !country && !city && !menuGroup) {
    return [prismaWhereProductCountryTagKeysIn(await resolveBrowseRegionToCountryKeys(region)), noRegional]
  }
  const geo = await buildOverseasBrowseGeoResolution({
    region: region || null,
    country: country || null,
    city: city || null,
    menuGroup: menuGroup || null,
  })
  return [...geo.whereClauses, noRegional]
}

export async function countPublicProductsForMegaMenuHref(href: string): Promise<number> {
  const sp = new URL(href, 'https://bongtour.com').searchParams
  const geo = await megaMenuHrefGeoWhere(href)
  const scope = prismaWhereForBrowseTravelScope('overseas')
  const slice = prismaWhereClausesForBrowseListingSlice({
    scope: 'overseas',
    typeParam: sp.get('type'),
    listingKindParsed: null,
  })
  return prisma.product.count({
    where: {
      registrationStatus: 'registered',
      AND: [...geo, ...(scope ? [scope] : []), ...slice, publicProductWhereClause()],
    },
  })
}

export type MegaMenuLiveCountsPayload = { at: string; counts: MegaMenuLiveCounts; failed: number }

/**
 * 링크별 수를 메모리에서 세기 위해 한 번에 읽는 칸(태그·지방출발·테마만, 가격·제목 등은 읽지 않음).
 * 2026-12-12: 링크마다 product.count 1번(링크 수만큼 쿼리) → 링크 유형(type)별 findMany 1번 + 메모리 판정.
 */
export const MEGA_MENU_COUNT_ROW_SELECT = {
  id: true,
  localDepartureTag: true,
  sportsThemeTag: true,
  countryTags: { select: { countryKey: true, nodeKey: true } },
  cityTags: { select: { cityKey: true } },
} as const

export type MegaMenuCountRow = {
  id: string
  localDepartureTag: readonly string[] | null
  sportsThemeTag: readonly string[] | null
  countryTags: ReadonlyArray<{ countryKey: string | null; nodeKey: string | null }>
  cityTags: ReadonlyArray<{ cityKey: string | null }>
}

/** 링크의 geo 외 조건(등록·공개·해외·유형) — countPublicProductsForMegaMenuHref 의 where 에서 geo 만 뺀 것 */
export function megaMenuBaseWhere(typeParam: string | null, now: Date = new Date()): Prisma.ProductWhereInput {
  const scope = prismaWhereForBrowseTravelScope('overseas')
  const slice = prismaWhereClausesForBrowseListingSlice({
    scope: 'overseas',
    typeParam,
    listingKindParsed: null,
  })
  return {
    registrationStatus: 'registered',
    AND: [...(scope ? [scope] : []), ...slice, publicProductWhereClause(now)],
  }
}

type Ids = ReadonlySet<string>

/**
 * 한 번 훑어 만든 색인 — 태그·나라·도시 → 상품 id 집합. 링크마다 상품 전체를 다시 훑지 않고 집합 조회·교집합으로 센다.
 * 2026-12-12: 링크 × 상품 판정(O(상품×링크)) → 색인 1회 O(상품) + 링크별 조회.
 */
export type MegaMenuCountIndex = {
  all: Ids
  byCountry: Map<string, Set<string>>
  byNode: Map<string, Set<string>>
  byCountryNode: Map<string, Set<string>>
  byCity: Map<string, Set<string>>
  localDep: Map<string, Set<string>>
  localDepEmpty: Set<string>
  sports: Map<string, Set<string>>
  sportsEmpty: Set<string>
}

const EMPTY: Ids = new Set<string>()
const cnKey = (c: string, n: string) => `${c}\u0001${n}`

function addTo(m: Map<string, Set<string>>, k: string | null | undefined, id: string) {
  if (k == null) return
  let s = m.get(k)
  if (!s) {
    s = new Set()
    m.set(k, s)
  }
  s.add(id)
}

export function buildMegaMenuCountIndex(rows: readonly MegaMenuCountRow[]): MegaMenuCountIndex {
  const idx: MegaMenuCountIndex = {
    all: new Set(rows.map((r) => r.id)),
    byCountry: new Map(),
    byNode: new Map(),
    byCountryNode: new Map(),
    byCity: new Map(),
    localDep: new Map(),
    localDepEmpty: new Set(),
    sports: new Map(),
    sportsEmpty: new Set(),
  }
  for (const r of rows) {
    for (const t of r.countryTags) {
      addTo(idx.byCountry, t.countryKey, r.id)
      addTo(idx.byNode, t.nodeKey, r.id)
      if (t.countryKey != null && t.nodeKey != null) addTo(idx.byCountryNode, cnKey(t.countryKey, t.nodeKey), r.id)
    }
    for (const t of r.cityTags) addTo(idx.byCity, t.cityKey, r.id)
    const ld = r.localDepartureTag ?? []
    if (ld.length === 0) idx.localDepEmpty.add(r.id)
    for (const t of ld) addTo(idx.localDep, t, r.id)
    const st = r.sportsThemeTag ?? []
    if (st.length === 0) idx.sportsEmpty.add(r.id)
    for (const t of st) addTo(idx.sports, t, r.id)
  }
  return idx
}

function intersectAll(sets: Ids[]): Ids {
  if (sets.length === 0) return EMPTY
  if (sets.length === 1) return sets[0]!
  const sorted = [...sets].sort((a, b) => a.size - b.size)
  const [small, ...rest] = sorted
  const out = new Set<string>()
  for (const id of small!) if (rest.every((s) => s.has(id))) out.add(id)
  return out
}

function unionAll(sets: Ids[]): Ids {
  if (sets.length === 0) return EMPTY
  if (sets.length === 1) return sets[0]!
  const out = new Set<string>()
  for (const s of sets) for (const id of s) out.add(id)
  return out
}

function minus(all: Ids, drop: Ids): Ids {
  if (drop.size === 0) return all
  const out = new Set<string>()
  for (const id of all) if (!drop.has(id)) out.add(id)
  return out
}

/** 문자열 칸 조건 → 허용 값 목록. 모르는 모양이면 null */
function strValues(cond: unknown): string[] | null {
  if (typeof cond === 'string') return [cond]
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return null
  const c = cond as { in?: unknown; equals?: unknown }
  let vals: string[] | null = null
  for (const k of Object.keys(c)) if (k !== 'in' && k !== 'equals') return null
  if (c.in !== undefined) {
    if (!Array.isArray(c.in) || !c.in.every((v) => typeof v === 'string')) return null
    vals = c.in as string[]
  }
  if (c.equals !== undefined) {
    if (typeof c.equals !== 'string') return null
    vals = vals ? vals.filter((v) => v === c.equals) : [c.equals]
  }
  return vals
}

function relationSome(cond: unknown): Record<string, unknown> | null {
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return null
  const keys = Object.keys(cond as object)
  if (keys.length !== 1 || keys[0] !== 'some') return null
  const inner = (cond as { some: unknown }).some
  if (!inner || typeof inner !== 'object' || Array.isArray(inner)) return null
  return inner as Record<string, unknown>
}

function countryTagsSet(idx: MegaMenuCountIndex, cond: unknown): Ids | null {
  const inner = relationSome(cond)
  if (!inner) return null
  for (const k of Object.keys(inner)) if (k !== 'countryKey' && k !== 'nodeKey') return null
  const countries = inner.countryKey !== undefined ? strValues(inner.countryKey) : undefined
  const nodes = inner.nodeKey !== undefined ? strValues(inner.nodeKey) : undefined
  if (countries === null || nodes === null) return null
  if (countries && nodes) {
    const sets: Ids[] = []
    for (const c of new Set(countries)) for (const n of new Set(nodes)) sets.push(idx.byCountryNode.get(cnKey(c, n)) ?? EMPTY)
    return unionAll(sets)
  }
  if (countries) return unionAll([...new Set(countries)].map((c) => idx.byCountry.get(c) ?? EMPTY))
  if (nodes) return unionAll([...new Set(nodes)].map((n) => idx.byNode.get(n) ?? EMPTY))
  return null
}

function cityTagsSet(idx: MegaMenuCountIndex, cond: unknown): Ids | null {
  const inner = relationSome(cond)
  if (!inner) return null
  const keys = Object.keys(inner)
  if (keys.length !== 1 || keys[0] !== 'cityKey') return null
  const cities = strValues(inner.cityKey)
  if (!cities) return null
  return unionAll([...new Set(cities)].map((c) => idx.byCity.get(c) ?? EMPTY))
}

function scalarListSet(idx: MegaMenuCountIndex, by: Map<string, Set<string>>, empty: Ids, cond: unknown): Ids | null {
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return null
  const parts: Ids[] = []
  for (const [k, v] of Object.entries(cond as Record<string, unknown>)) {
    if (k === 'has') {
      if (typeof v !== 'string') return null
      parts.push(by.get(v) ?? EMPTY)
    } else if (k === 'isEmpty') {
      if (typeof v !== 'boolean') return null
      parts.push(v ? empty : minus(idx.all, empty))
    } else return null
  }
  return parts.length ? intersectAll(parts) : idx.all
}

/**
 * 메가메뉴 geo where(megaMenuHrefGeoWhere 가 만드는 모양) → 맞는 상품 id 집합(색인 조회·교집합만).
 * 모르는 모양이면 null — 호출부는 그 링크만 예전 방식(DB count)으로 센다(수 틀릴 위험 없음).
 */
export function megaMenuIndexMatch(idx: MegaMenuCountIndex, where: unknown): Ids | null {
  if (Array.isArray(where)) {
    const sets: Ids[] = []
    for (const w of where) {
      const s = megaMenuIndexMatch(idx, w)
      if (s == null) return null
      sets.push(s)
    }
    return sets.length ? intersectAll(sets) : idx.all
  }
  if (!where || typeof where !== 'object') return null
  const parts: Ids[] = []
  for (const [k, v] of Object.entries(where as Record<string, unknown>)) {
    let s: Ids | null
    if (k === 'AND') s = megaMenuIndexMatch(idx, Array.isArray(v) ? v : [v])
    else if (k === 'OR') {
      if (!Array.isArray(v)) return null
      const sets: Ids[] = []
      for (const w of v) {
        const x = megaMenuIndexMatch(idx, w)
        if (x == null) return null
        sets.push(x)
      }
      s = unionAll(sets)
    } else if (k === 'NOT') {
      const list = Array.isArray(v) ? v : [v]
      const sets: Ids[] = []
      for (const w of list) {
        const x = megaMenuIndexMatch(idx, w)
        if (x == null) return null
        sets.push(x)
      }
      s = minus(idx.all, unionAll(sets))
    } else if (k === 'countryTags') s = countryTagsSet(idx, v)
    else if (k === 'cityTags') s = cityTagsSet(idx, v)
    else if (k === 'localDepartureTag') s = scalarListSet(idx, idx.localDep, idx.localDepEmpty, v)
    else if (k === 'sportsThemeTag') s = scalarListSet(idx, idx.sports, idx.sportsEmpty, v)
    else return null
    if (s == null) return null
    parts.push(s)
  }
  return parts.length ? intersectAll(parts) : idx.all
}

type CountDb = {
  product: {
    findMany: (args: { where: Prisma.ProductWhereInput; select: typeof MEGA_MENU_COUNT_ROW_SELECT }) => Promise<unknown[]>
    count: (args: { where: Prisma.ProductWhereInput }) => Promise<number>
  }
}

export type ComputeMegaMenuLiveCountsDeps = {
  /** 테스트용 — 기본 TOP_NAV_MEGA_REGIONS 링크 전부 */
  hrefs?: readonly string[]
  /** 테스트용 — 기본 lib/prisma */
  db?: CountDb
  now?: Date
}

/**
 * 메뉴 전체 링크 수 계산.
 * - 링크 유형(type)별 findMany 1번(보통 1번)으로 공개 해외 상품 태그를 읽어 색인(태그·나라·도시 → id 집합)을 한 번 만들고, 링크별 geo 조건은 색인 조회·교집합으로 센다.
 * - geo 조건 해석(메가메뉴 카드 국가·도시 조회)은 한 회차 안에서 같은 키를 다시 묻지 않는다(withBrowseGeoLookupMemo).
 * - 메모리 판정이 모르는 모양이면 그 링크만 예전처럼 DB count. 링크 하나 실패는 건너뜀(수 모름=보이게 둠).
 */
export async function computeMegaMenuLiveCounts(deps: ComputeMegaMenuLiveCountsDeps = {}): Promise<MegaMenuLiveCountsPayload> {
  const hrefs = deps.hrefs ?? collectMegaMenuHrefs(TOP_NAV_MEGA_REGIONS)
  const db: CountDb = deps.db ?? (prisma as unknown as CountDb)
  const now = deps.now ?? new Date()
  const counts: MegaMenuLiveCounts = {}
  let failed = 0
  await withBrowseGeoLookupMemo(async () => {
    // 링크 유형별 findMany 1번 → 색인 1번(상품 한 번 훑기)
    const indexByType = new Map<string, Promise<MegaMenuCountIndex>>()
    const indexFor = (typeParam: string | null) => {
      const key = typeParam ?? '\u0000'
      let p = indexByType.get(key)
      if (!p) {
        p = db.product
          .findMany({ where: megaMenuBaseWhere(typeParam, now), select: MEGA_MENU_COUNT_ROW_SELECT })
          .then((rows) => buildMegaMenuCountIndex(rows as MegaMenuCountRow[]))
        indexByType.set(key, p)
      }
      return p
    }
    for (const h of hrefs) {
      try {
        const typeParam = new URL(h, 'https://bongtour.com').searchParams.get('type')
        const geo = await megaMenuHrefGeoWhere(h)
        const idx = await indexFor(typeParam)
        const matched = megaMenuIndexMatch(idx, geo)
        let n = matched?.size ?? 0
        if (matched == null) {
          const base = megaMenuBaseWhere(typeParam, now)
          n = await db.product.count({
            where: { registrationStatus: 'registered', AND: [...geo, ...((base.AND as Prisma.ProductWhereInput[]) ?? [])] },
          })
        }
        counts[h] = n
      } catch {
        failed++
      }
    }
  })
  return { at: new Date().toISOString(), counts, failed }
}
