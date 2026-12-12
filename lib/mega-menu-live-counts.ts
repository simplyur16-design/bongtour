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

type StrFilter = { in?: unknown; equals?: unknown }

function strFieldMatches(value: string | null | undefined, cond: unknown): boolean | null {
  if (typeof cond === 'string') return value === cond
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return null
  const c = cond as StrFilter
  for (const k of Object.keys(c)) if (k !== 'in' && k !== 'equals') return null
  if (c.in !== undefined) {
    if (!Array.isArray(c.in)) return null
    if (value == null || !(c.in as unknown[]).includes(value)) return false
  }
  if (c.equals !== undefined) {
    if (typeof c.equals !== 'string') return null
    if (value !== c.equals) return false
  }
  return true
}

function tagRowMatches(tag: Record<string, string | null>, cond: unknown, allowed: readonly string[]): boolean | null {
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return null
  for (const [k, v] of Object.entries(cond as Record<string, unknown>)) {
    if (!allowed.includes(k)) return null
    const m = strFieldMatches(tag[k], v)
    if (m == null) return null
    if (!m) return false
  }
  return true
}

function relationSomeMatches(
  tags: ReadonlyArray<Record<string, string | null>>,
  cond: unknown,
  allowed: readonly string[],
): boolean | null {
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return null
  const keys = Object.keys(cond as object)
  if (keys.length !== 1 || keys[0] !== 'some') return null
  const inner = (cond as { some: unknown }).some
  let any = false
  for (const t of tags) {
    const m = tagRowMatches(t, inner, allowed)
    if (m == null) return null
    if (m) any = true
  }
  // 빈 태그 목록이어도 inner 가 지원 형태인지 확인
  if (tags.length === 0 && tagRowMatches({}, inner, allowed) == null) return null
  return any
}

function scalarListMatches(list: readonly string[] | null, cond: unknown): boolean | null {
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return null
  const arr = list ?? []
  for (const [k, v] of Object.entries(cond as Record<string, unknown>)) {
    if (k === 'has') {
      if (typeof v !== 'string') return null
      if (!arr.includes(v)) return false
    } else if (k === 'isEmpty') {
      if (typeof v !== 'boolean') return null
      if ((arr.length === 0) !== v) return false
    } else return null
  }
  return true
}

/**
 * 메가메뉴 geo where(megaMenuHrefGeoWhere 가 만드는 모양)를 메모리 행 1개에 적용.
 * 모르는 모양이면 null — 호출부는 그 링크만 예전 방식(DB count)으로 센다(수 틀릴 위험 없음).
 */
export function megaMenuRowMatchesGeoWhere(row: MegaMenuCountRow, where: unknown): boolean | null {
  if (Array.isArray(where)) {
    let all = true
    for (const w of where) {
      const m = megaMenuRowMatchesGeoWhere(row, w)
      if (m == null) return null
      if (!m) all = false
    }
    return all
  }
  if (!where || typeof where !== 'object') return null
  let ok = true
  for (const [k, v] of Object.entries(where as Record<string, unknown>)) {
    let m: boolean | null
    if (k === 'AND') m = megaMenuRowMatchesGeoWhere(row, Array.isArray(v) ? v : [v])
    else if (k === 'OR') {
      if (!Array.isArray(v)) return null
      let any = false
      for (const w of v) {
        const x = megaMenuRowMatchesGeoWhere(row, w)
        if (x == null) return null
        if (x) any = true
      }
      m = any
    } else if (k === 'NOT') {
      const list = Array.isArray(v) ? v : [v]
      let anyHit = false
      for (const w of list) {
        const x = megaMenuRowMatchesGeoWhere(row, w)
        if (x == null) return null
        if (x) anyHit = true
      }
      m = !anyHit
    } else if (k === 'countryTags') m = relationSomeMatches(row.countryTags, v, ['countryKey', 'nodeKey'])
    else if (k === 'cityTags') m = relationSomeMatches(row.cityTags, v, ['cityKey'])
    else if (k === 'localDepartureTag') m = scalarListMatches(row.localDepartureTag, v)
    else if (k === 'sportsThemeTag') m = scalarListMatches(row.sportsThemeTag, v)
    else return null
    if (m == null) return null
    if (!m) ok = false
  }
  return ok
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
 * - 링크 유형(type)별 findMany 1번(보통 1번)으로 공개 해외 상품 태그를 읽고, 링크별 geo 조건은 메모리에서 센다.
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
    const rowsByType = new Map<string, Promise<MegaMenuCountRow[]>>()
    const rowsFor = (typeParam: string | null) => {
      const key = typeParam ?? '\u0000'
      let p = rowsByType.get(key)
      if (!p) {
        p = db.product
          .findMany({ where: megaMenuBaseWhere(typeParam, now), select: MEGA_MENU_COUNT_ROW_SELECT })
          .then((rows) => rows as MegaMenuCountRow[])
        rowsByType.set(key, p)
      }
      return p
    }
    for (const h of hrefs) {
      try {
        const typeParam = new URL(h, 'https://bongtour.com').searchParams.get('type')
        const geo = await megaMenuHrefGeoWhere(h)
        const rows = await rowsFor(typeParam)
        let n = 0
        let unsupported = false
        for (const row of rows) {
          const m = megaMenuRowMatchesGeoWhere(row, geo)
          if (m == null) {
            unsupported = true
            break
          }
          if (m) n++
        }
        if (unsupported) {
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
