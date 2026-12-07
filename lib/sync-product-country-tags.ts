/**
 * ProductCountryTag SSOT — 등록·백필 공통.
 * 다국가 high confidence → 다건 태그. 그 외 countryKey 있으면 primary 1행 강제.
 */
import type { Prisma } from '@prisma/client'
import { findGroupKeyForCountryKey, OVERSEAS_LOCATION_TREE_CLEAN } from '@/lib/overseas-location-tree'
import {
  detectMultiCountryAutoPlan,
  type MultiCountryAutoPlan,
} from '@/lib/normalize-product-geo-master'
import { defaultNodeKeyForMasterCountryTag } from '@/lib/default-node-key-for-country-tag'
import { isMultiCityClusterNode, mapTreeKeysToMasterKeys } from '@/lib/product-master-mapping'
import type { ProductLocationKeyPrismaFields } from '@/lib/product-location-key-match'

export type SyncProductCountryTagsOpts = {
  title: string
  primaryDestination: string | null
  destinationRaw: string | null
  scheduleHaystack?: string | null
}

let masterCountryTreeGroupIndex: Map<string, string | null> | null = null

/**
 * 트리 국가·leaf 노드가 매핑되는 마스터 countryKey → 그 트리 groupKey (그룹이 하나일 때만).
 * 예: 트리 hongkong-macau leaf → master hong-kong·macau → china-circle, 트리 북유럽 leaf → norway·sweden → europe-me-africa.
 * 그룹이 둘 이상으로 갈리면 null(추측하지 않음).
 */
export function treeGroupKeyForMasterCountry(countryKey: string): string | null {
  if (!masterCountryTreeGroupIndex) {
    const groups = new Map<string, Set<string>>()
    for (const g of OVERSEAS_LOCATION_TREE_CLEAN) {
      for (const c of g.countries) {
        const add = (nodeKey: string) => {
          const mk = mapTreeKeysToMasterKeys({ groupKey: g.groupKey, countryKey: c.countryKey, nodeKey })
            .masterCountryKey?.trim()
          if (!mk) return
          if (!groups.has(mk)) groups.set(mk, new Set())
          groups.get(mk)!.add(g.groupKey)
        }
        add(c.countryKey)
        for (const leaf of c.children) add(leaf.nodeKey)
      }
    }
    masterCountryTreeGroupIndex = new Map()
    for (const [mk, set] of groups) masterCountryTreeGroupIndex.set(mk, set.size === 1 ? [...set][0]! : null)
  }
  return masterCountryTreeGroupIndex.get(countryKey.trim()) ?? null
}

/** 마스터 countryKey → 트리 groupKey (중남미는 트리 countryKey가 latin-caribbean 클러스터) */
export function groupKeyForMasterCountryTag(countryKey: string): string | null {
  const fromTree = findGroupKeyForCountryKey(countryKey)
  if (fromTree) return fromTree
  // REGRESSION-FREEZE[mega-menu-product-alignment]: SA master countries → americas group — manifest
  if (
    countryKey === 'peru' ||
    countryKey === 'bolivia' ||
    countryKey === 'brazil' ||
    countryKey === 'argentina' ||
    countryKey === 'chile' ||
    countryKey === 'mexico' ||
    countryKey === 'cuba' ||
    countryKey === 'dominican-republic'
  ) {
    return 'americas'
  }
  // REGRESSION-FREEZE[mega-menu-product-alignment]: central-asia stan masters → china-circle tree — manifest
  if (
    countryKey === 'kazakhstan' ||
    countryKey === 'kyrgyzstan' ||
    countryKey === 'uzbekistan'
  ) {
    return 'china-circle'
  }
  // REGRESSION-FREEZE[mega-menu-product-alignment]: caucasus/balkans leaf masters → europe-me-africa — manifest
  if (
    countryKey === 'georgia' ||
    countryKey === 'azerbaijan' ||
    countryKey === 'armenia' ||
    countryKey === 'croatia' ||
    countryKey === 'slovenia' ||
    countryKey === 'united-arab-emirates'
  ) {
    return 'europe-me-africa'
  }
  // 사장님 2026-12-07 22:17 승인(나라 목록 추가): 발트·몰타·루마니아·불가리아·그린란드(유럽) → europe-me-africa, 타히티·피지(오세아니아) → guam-au-nz
  // (대륙은 Country.continentKey 와 같다. 리투아니아는 나라 목록에 이미 있었으나 이 트리 그룹이 없어 발트 3국 태그 행을 못 만들었다)
  if (
    countryKey === 'lithuania' ||
    countryKey === 'latvia' ||
    countryKey === 'estonia' ||
    countryKey === 'malta' ||
    countryKey === 'romania' ||
    countryKey === 'bulgaria' ||
    countryKey === 'greenland'
  ) {
    return 'europe-me-africa'
  }
  if (countryKey === 'french-polynesia' || countryKey === 'fiji') {
    return 'guam-au-nz'
  }
  return null
}

export function buildMultiCountryTagRows(
  productId: string,
  geo: ProductLocationKeyPrismaFields,
  countryKeys: string[],
  /** 제목에 국가명이 그대로 적힌 나라 — 트리 groupKey가 없으면 트리 leaf 역매핑 그룹을 쓴다 */
  titleCountryKeys: readonly string[] = [],
): Array<{
  productId: string
  countryKey: string
  nodeKey: string | null
  groupKey: string
  isPrimary: boolean
  sortOrder: number
}> | null {
  const primary = geo.countryKey?.trim()
  const keys = [...new Set(countryKeys.map((k) => k.trim()).filter(Boolean))]
  if (keys.length < 2) return null

  /** 트리 클러스터(latin-caribbean)는 Country FK가 아니므로 found master keys만 태그 */
  const ordered =
    primary && keys.includes(primary)
      ? [primary, ...keys.filter((k) => k !== primary)]
      : keys

  /**
   * 트리 groupKey가 없는 마스터 국가 보강 — 제목에 국가명이 적힌 나라끼리만(대표 국가 포함).
   * 대표 국가는 등록 geo의 groupKey, 제목 국가는 트리 leaf 역매핑 그룹. 일정에서만 잡힌 나라에는 쓰지 않는다.
   * (홍콩/마카오 → macau만, 미동부·캐나다 → united-states만, 북유럽 4국 → 0행 누락 대응)
   */
  const titled = new Set(titleCountryKeys)
  // 트리 groupKey가 있는데 제목에 없는 나라(일정에서만 잡힌 나라)가 섞이면 보강하지 않는다. groupKey 없는 나라는 원래대로 빠진다.
  const titledOnly = ordered
    .filter((k) => groupKeyForMasterCountryTag(k) != null)
    .every((k) => titled.has(k) || k === primary)
  const fallbackGroupKey = (countryKey: string): string | null => {
    if (!titledOnly || !ordered.some((k) => k !== primary && titled.has(k))) return null
    if (countryKey === primary) return geo.groupKey?.trim() || treeGroupKeyForMasterCountry(countryKey)
    return titled.has(countryKey) ? treeGroupKeyForMasterCountry(countryKey) : null
  }

  const mapped = ordered.map((countryKey, i) => {
    // REGRESSION-FREEZE[ingest-region-guard-1204]: 대표 국가(primary)는 트리 groupKey가 없어도(말레이시아·홍콩 등) 등록 geo의 groupKey로 항상 포함 — 맞는 나라가 빠지고 틀린 나라만 남던 대체 오염 방지
    const groupKey =
      groupKeyForMasterCountryTag(countryKey) ??
      fallbackGroupKey(countryKey) ??
      (countryKey === primary ? geo.groupKey?.trim() || null : null)
    if (!groupKey) return null
    const defaultNk = defaultNodeKeyForMasterCountryTag(countryKey)
    const nodeKey =
      defaultNk ??
      (i === 0 && geo.countryKey?.trim() === countryKey ? geo.nodeKey?.trim() || null : null)
    return {
      productId,
      countryKey,
      nodeKey: nodeKey ?? null,
      groupKey,
      isPrimary: false,
      sortOrder: 0,
    }
  })

  // REGRESSION-FREEZE[mega-menu-product-alignment]: skip masters without tree groupKey — manifest
  const rows = mapped.filter((r): r is NonNullable<(typeof mapped)[number]> => r != null)
  if (rows.length < 2) return null
  return rows.map((r, i) => ({ ...r, isPrimary: i === 0, sortOrder: i }))
}

type ProductCountryTagInsertRow = {
  productId: string
  countryKey: string
  nodeKey: string | null
  groupKey: string
  isPrimary: boolean
  sortOrder: number
}

/** Country 마스터에 없는 countryKey는 ProductCountryTag FK 위반 — createMany 전 1회 조회로 필터 */
async function filterRowsToExistingMasterCountries(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  rows: ProductCountryTagInsertRow[],
): Promise<ProductCountryTagInsertRow[]> {
  if (rows.length === 0) return rows
  const keys = [...new Set(rows.map((r) => r.countryKey))]
  const existing = await db.country.findMany({
    where: { countryKey: { in: keys }, isActive: true },
    select: { countryKey: true },
  })
  const allowed = new Set(existing.map((c) => c.countryKey))
  return rows.filter((r) => allowed.has(r.countryKey))
}

function buildSinglePrimaryTagRow(
  productId: string,
  geo: ProductLocationKeyPrismaFields,
): Array<{
  productId: string
  countryKey: string
  nodeKey: string | null
  groupKey: string
  isPrimary: boolean
  sortOrder: number
}> | null {
  const countryKey = geo.countryKey?.trim()
  if (!countryKey) return null

  const groupKey = (geo.groupKey ?? groupKeyForMasterCountryTag(countryKey))?.trim()
  if (!groupKey) return null

  const nodeKey =
    geo.nodeKey?.trim() ||
    (geo.cityKey?.trim() && !isMultiCityClusterNode(geo.cityKey) ? geo.cityKey.trim() : null) ||
    null

  return [
    {
      productId,
      countryKey,
      nodeKey,
      groupKey,
      isPrimary: true,
      sortOrder: 0,
    },
  ]
}

/**
 * 상품 1건 ProductCountryTag 동기화 — 기존 태그 전부 교체.
 */
export async function syncProductCountryTags(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  productId: string,
  geo: ProductLocationKeyPrismaFields,
  opts: SyncProductCountryTagsOpts,
): Promise<{ plan: MultiCountryAutoPlan; tagCount: number }> {
  await db.productCountryTag.deleteMany({ where: { productId } })

  const countryKey = geo.countryKey?.trim() || null
  // REGRESSION-FREEZE[mega-menu-product-alignment]: null/latin-caribbean primary도 다국가 태그 — manifest
  const plan = await detectMultiCountryAutoPlan(db, opts, countryKey)

  let rows: ReturnType<typeof buildSinglePrimaryTagRow> = null
  if (
    plan.kind === 'multi' &&
    plan.countryKeys.length >= 2 &&
    (plan.confidence === 'high' || plan.confidence === 'medium' || plan.fromTitle === true)
  ) {
    rows = buildMultiCountryTagRows(productId, geo, plan.countryKeys, plan.titleCountryKeys ?? [])
  }
  if (!rows?.length && countryKey) {
    rows = buildSinglePrimaryTagRow(productId, geo)
  }

  const safeRows = rows?.length ? await filterRowsToExistingMasterCountries(db, rows) : []
  if (safeRows.length > 0) {
    await db.productCountryTag.createMany({ data: safeRows })
  }

  return { plan, tagCount: safeRows.length }
}

/**
 * 도시 태그에 묶인 국가를 ProductCountryTag에 보조 연결 (다국가 클러스터·메가메뉴 다도시).
 * 기존 primary/다국 태그는 유지하고, 아직 없는 countryKey만 추가한다.
 */
export async function syncSupplementalCountryTagsFromCityKeys(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  productId: string,
  cityKeys: readonly string[],
): Promise<number> {
  const keys = [...new Set(cityKeys.map((k) => k.trim()).filter(Boolean))]
  if (keys.length === 0) return 0

  const existing = await db.productCountryTag.findMany({
    where: { productId },
    select: { countryKey: true, sortOrder: true },
  })
  const haveCountry = new Set(existing.map((t) => t.countryKey))
  let nextSort =
    existing.length > 0 ? Math.max(...existing.map((t) => t.sortOrder)) + 1 : 1

  const cities = await db.city.findMany({
    where: { cityKey: { in: keys } },
    select: { cityKey: true, countryKey: true },
  })

  const rows: Array<{
    productId: string
    countryKey: string
    nodeKey: string | null
    groupKey: string
    isPrimary: boolean
    sortOrder: number
  }> = []

  for (const c of cities) {
    if (haveCountry.has(c.countryKey)) continue
    const groupKey = findGroupKeyForCountryKey(c.countryKey)?.trim()
    if (!groupKey) continue
    rows.push({
      productId,
      countryKey: c.countryKey,
      nodeKey: c.cityKey,
      groupKey,
      isPrimary: false,
      sortOrder: nextSort++,
    })
    haveCountry.add(c.countryKey)
  }

  const safeRows = await filterRowsToExistingMasterCountries(db, rows)
  if (safeRows.length > 0) {
    await db.productCountryTag.createMany({ data: safeRows })
  }
  return safeRows.length
}
