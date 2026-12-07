/**
 * 해외 상품 geo 태그 일괄 동기화 — 등록·백필 공통 진입점.
 * REGRESSION-FREEZE[supplier-register-mega-menu-geo]: confirm은 syncProductGeoTagsForRegister — manifest
 */
import type { Prisma } from '@prisma/client'
import type { ProductLocationKeyPrismaFields } from '@/lib/product-location-key-match'
import type { SyncProductCityTagsOpts } from '@/lib/sync-product-city-tags'
import type { SyncProductCountryTagsOpts } from '@/lib/sync-product-country-tags'
import {
  buildRegisterMegaMenuGeoSummary,
  megaMenuSummaryNeedsOperatorReview,
  type RegisterMegaMenuGeoSummary,
} from '@/lib/register-mega-menu-geo-summary'
import type { MultiCountryAutoPlan } from '@/lib/normalize-product-geo-master'
import {
  applyParse2GeoTags,
  multiPlanFromParse2Plan,
  type Parse2GeoPlan,
  type TagWriteMode,
} from '@/lib/register-parse2-geo'

export type SyncProductGeoTagsOpts = SyncProductCountryTagsOpts &
  SyncProductCityTagsOpts & {
    /** 새 파서(parse2) 출력으로 만든 태그 계획 — 이것만 태그를 쓴다. 없으면 태그를 쓰지 않는다 */
    parse2Plan?: Parse2GeoPlan | null
    /** 'replace'(등록 확인 기본) | 'insert-only'(빈 칸 채우기 — 지우지 않음) */
    tagMode?: TagWriteMode
  }

export type SyncProductGeoTagsResult = {
  country: { plan: MultiCountryAutoPlan; tagCount: number }
  cityTagCount: number
  cityKeys: string[]
  cityKey: string | null
  supplementalCountryTagCount: number
  /** 등록 confirm — 메가메뉴 대·중·소분류 정합 요약 */
  megaMenuSummary: RegisterMegaMenuGeoSummary
}

/**
 * ProductCountryTag + ProductCityTag — 새 파서(parse2) 계획만 쓴다.
 * REGRESSION-FREEZE[register-parse2-geo-single-path]: 옛 태그 쓰기(syncProductCountryTags·syncProductCityTags·보조 나라 태그)는 여기서 호출하지 않는다 — manifest
 */
export async function syncProductGeoTags(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  productId: string,
  geo: ProductLocationKeyPrismaFields,
  opts: SyncProductGeoTagsOpts,
): Promise<SyncProductGeoTagsResult> {
  const plan = opts.parse2Plan ?? null
  const written = plan ? await applyParse2GeoTags(db, productId, plan, opts.tagMode ?? 'replace') : null
  const countryTagKeys = plan ? plan.countryTags.map((t) => t.countryKey) : []
  const cityKeys = plan ? plan.cityTags.map((t) => t.cityKey) : []
  const cityKey = plan ? (plan.cityTags.find((t) => t.isPrimary)?.cityKey ?? null) : null
  const megaMenuSummary = buildRegisterMegaMenuGeoSummary({
    geo,
    cityKeys,
    countryTagKeys,
    countryKeyOverride: geo.countryKey,
    tagOpts: {
      title: opts.title,
      primaryDestination: opts.primaryDestination,
      destinationRaw: opts.destinationRaw,
      scheduleHaystack: opts.scheduleHaystack,
    },
  })
  if (megaMenuSummary.warnings.length > 0) {
    console.warn('[syncProductGeoTags] mega menu geo gaps', {
      productId,
      browseRegionTab: megaMenuSummary.browseRegionTab,
      subgroupLabel: megaMenuSummary.subgroupLabel,
      warnings: megaMenuSummary.warnings,
    })
  }
  return {
    country: { plan: plan ? multiPlanFromParse2Plan(plan) : { kind: 'none' }, tagCount: written?.countryInserted ?? 0 },
    cityTagCount: written?.cityInserted ?? 0,
    cityKeys,
    cityKey,
    supplementalCountryTagCount: 0,
    megaMenuSummary,
  }
}

/**
 * 등록 confirm — geo 태그 동기화 후 메가메뉴 대·중·소분류 미달 시 registered → pending 강등.
 * REGRESSION-FREEZE[supplier-register-mega-menu-geo]: syncProductGeoTagsForRegister — manifest
 * REGRESSION-FREEZE[register-mega-menu-auto-classify]: country/city 태그만으로 browse 가능하면 pending 금지 — manifest
 * REGRESSION-FREEZE[register-confirm-mega-menu-image-guard]: countryTagKeys → megaMenuSummaryNeedsOperatorReview — manifest
 * 전 공급사 orchestration은 `syncProductGeoTags` 대신 본 함수만 호출한다.
 */
export async function syncProductGeoTagsForRegister(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  productId: string,
  geo: ProductLocationKeyPrismaFields,
  opts: SyncProductGeoTagsOpts,
): Promise<SyncProductGeoTagsResult> {
  const result = await syncProductGeoTags(db, productId, geo, opts)
  const countryTagKeys =
    result.country.plan.kind === 'multi' && result.country.plan.countryKeys.length >= 2
      ? result.country.plan.countryKeys
      : geo.countryKey?.trim()
        ? [geo.countryKey.trim()]
        : []
  if (
    !megaMenuSummaryNeedsOperatorReview(result.megaMenuSummary, { countryTagKeys })
  ) {
    return result
  }

  const downgraded = await db.product.updateMany({
    where: { id: productId, registrationStatus: 'registered' },
    data: { registrationStatus: 'pending' },
  })
  if (downgraded.count > 0) {
    console.warn('[syncProductGeoTagsForRegister] mega menu geo gaps — registrationStatus pending', {
      productId,
      browseRegionTab: result.megaMenuSummary.browseRegionTab,
      subgroupLabel: result.megaMenuSummary.subgroupLabel,
      warnings: result.megaMenuSummary.warnings,
    })
  }
  return result
}
