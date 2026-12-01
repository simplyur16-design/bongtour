import { resolveUnsplashCredit } from '@/lib/unsplash-credit'
import type { Prisma } from '@prisma/client'
import {
  deriveTripNightsDays,
  needsScheduleDayCountForTripLabel,
  resolvePublicTripDurationLabel,
  scheduleDayCountFromRows,
} from '@/lib/derive-trip-nights-days'
import { prisma } from '@/lib/prisma'
import {
  attachBrowseDeparturesToProducts,
  buildProductBrowseFindManySelectWithoutDepartures,
  fetchBrowseDeparturesByProductIds,
  fetchEarliestOutboundDepartureAirportByProductIds,
  fetchProductBrowseScheduleByIds,
  fetchProductIdsWithDepartureInCalendarMonth,
  productBrowseRowsWithEmptyDepartures,
  type ProductBrowseIncludedRow,
} from '@/lib/product-browse-full-include'
import { minBrowseBookableAdultPrice } from '@/lib/browse-product-seat-bookable'
import {
  computeEffectivePricePerPersonKrwFromRow,
  fetchProductPriceAdultMinByProductIds,
} from '@/lib/product-price-per-person'
import {
  fetchCardFutureMinAdultPriceByProductIds,
  startOfTodayKstForCardPrice,
} from '@/lib/card-future-min-adult-price'
import { filterProductsForOverseasDestinationTree } from '@/lib/active-overseas-location-tree'
import { aggregateAirlineFacets, aggregateBrandFacets } from '@/lib/products-browse-facets'
import {
  computeFacetFlags,
  productRowPassesExtendedFilters,
  type ExtendedBrowseFilters,
  type ProductBrowseFullRow,
} from '@/lib/products-browse-extended-filter'
import { parseBrowseQuery } from '@/lib/products-browse-query'
import {
  scoreAndFilterProducts,
  type ProductBrowseType,
  type BrowseSort,
} from '@/lib/products-browse-filter'
import { keepOverseasCityLeafTaggedRows } from '@/lib/overseas-city-leaf-scoring-terms'
import { destinationTermsFromQuery } from '@/lib/top-nav-resolve'
import { getScheduleFromProduct } from '@/lib/schedule-from-product'
import { getFinalCoverImageUrl } from '@/lib/final-image-selection'
import { airportTransferTypeForListingKind } from '@/lib/airport-transfer-infer'
import { buildCaptionLookupMapFromPublicUrls, lookupCaptionFromMap } from '@/lib/image-asset-public-caption'
import { resolvePublicImageSourceUserLabel } from '@/lib/public-image-overlay-ssot'
import { resolvePublicProductHeroSeoKeywordOverlay } from '@/lib/public-product-hero-seo-keyword'
import {
  narrowMultiCountryRegionLabelOrNull,
  resolveGeoConsistentDestinationFields,
  resolvePublicProductPlaceLabel,
} from '@/lib/public-region-place-label'
import { toSeoulYmd } from '@/lib/public-bookable-date'
import { kstTodayYmd } from '@/lib/calendar-ymd'
import { departureDateToYmd } from '@/lib/modetour-urgent-deal'
import { storedUrgentDealYmdIsStillPublic, urgentDealPricePairForDisplay } from '@/lib/supplier-urgent-deal'
import { publicProductWhereClause } from '@/lib/product-sales-policy'
import { matchProductToOverseasNode } from '@/lib/match-overseas-product'
import { resolveProductListDestinationLabel } from '@/lib/verygoodtour-listing-title-from-paste'
import { normalizeSupplierRegisterListingTitle } from '@/lib/supplier-product-title-display'
import { resolvePublicBrowseCardTitle } from '@/lib/bongtour-product-display-title-ssot'
import { applyLocalDepartureDisplayPrefix, resolveDisplayLocalDepartureTags } from '@/lib/local-departure-display-prefix'
import { classifyMobileDepartureGroup } from '@/lib/mobile-departure-group'
import {
  resolveBrowseCountryParamToCountryKeySlugs,
  resolveBrowseCountryParamToDbCountries,
} from '@/lib/browse-country-url-resolve'
import {
  buildOverseasBrowseGeoResolution,
  prismaWhereProductCountryTagKeysIn,
  resolveBrowseRegionToCountryKeys,
} from '@/lib/browse-master-geo'
import { productMatchesBrowseRegionTab } from '@/lib/browse-region-tab-match'
import {
  localDepartureTagForBrowseRegion,
  sportsThemeTagForBrowseRegion,
} from '@/lib/browse-master-geo-continents'
import { SPORTS_THEME_TAG_VALUES, type SportsThemeTag } from '@/lib/product-listing-kind'
import {
  resolveOverseasCountryRowLabelForBrowse,
  resolveOverseasDisplayBucketForBrowse,
} from '@/lib/overseas-display-buckets'
import {
  isMegaMenuRegionCityGroupTabId,
  resolveOverseasMegaMenuSubgroupLabelForBrowse,
  resolveOverseasMegaMenuSubgroupLabelFromCountryRow,
} from '@/lib/overseas-mega-region-city-group'
import { resolveBrowseMegaRegionTabIdForBrowse } from '@/lib/browse-mega-region-tab-id'
import { buildBrowseItemFilterMeta } from '@/lib/products-browse-client-sidebar'
import { isOverseasHubFullCatalogQueryKey } from '@/lib/products-browse-hub-query'
import {
  filterPoolByStoredTravelScope,
  prismaWhereForBrowseTravelScope,
} from '@/lib/travel-scope-pool-filter'
import { prismaWhereClausesForBrowseListingSlice } from '@/lib/products-browse-db-where'
import {
  AIR_HOTEL_BROWSE_TYPE,
  isAirHotelBrowseCategoryToken,
  isAirHotelProduct,
  parseAirHotelBrowseTypeParam,
} from '@/lib/air-hotel-product-ssot'
import { parseListingKind } from '@/lib/product-listing-kind'
import { homeDepartureAirportDisplayText } from '@/lib/infer-home-departure-airport'
import {
  capCarrierPriceLines,
  carrierPriceLinesFromSummaries,
  duplicateCandidateIds,
  groupDuplicateProducts,
  type DuplicateGroupInput,
  type ProductBookableSummary,
} from '@/lib/airline-variant-group'
import { fetchProductBookableSummaries } from '@/lib/airline-variant-departures'

function normalizeSportsThemeTagsForBrowse(raw: string[] | null | undefined): SportsThemeTag[] {
  if (!Array.isArray(raw) || raw.length === 0) return []
  const set = new Set(raw.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean))
  return SPORTS_THEME_TAG_VALUES.filter((k) => set.has(k))
}

/** 4xx 등 클라이언트 오류 — unstable_cache 밖에서 Response 생성 (캐시하지 않음) */
export class BrowseRouteClientError extends Error {
  constructor(
    public readonly guardContext: string,
    public readonly body: unknown,
    public readonly status: number,
  ) {
    super(guardContext)
    this.name = 'BrowseRouteClientError'
  }
}

function displayNameFromImageUrl(url: string | null | undefined): string | null {
  const raw = (url ?? '').trim()
  if (!raw) return null
  const noQuery = raw.split('?')[0] ?? raw
  const base = noQuery.split('/').pop() ?? noQuery
  const noExt = base.replace(/\.[a-z0-9]{2,5}$/i, '')
  const cleaned = noExt
    .replace(/[_-]+/g, ' ')
    .replace(/\b(day|d)\s*\d{1,2}\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return null
  if (/^day\s*\d{1,2}$/i.test(cleaned)) return null
  return cleaned
}

function parseBrowseType(raw: string | null): ProductBrowseType | null {
  return parseAirHotelBrowseTypeParam(raw)
}

function parseSort(raw: string | null): BrowseSort {
  const u = (raw ?? 'popular').toLowerCase().trim()
  if (u === 'budget_fit' || u === 'price_asc' || u === 'price_desc' || u === 'popular' || u === 'departure_asc')
    return u
  return 'popular'
}

/** 목록 풀 단계에서 출발 행이 필요한 필터만 — 기본 browse는 Product derived 만 사용 */
function browsePoolNeedsDepartureAttach(opts: {
  paxFilter: number | null
  departHours: string[]
  departWeekdays: number[]
}): boolean {
  if (opts.paxFilter != null && !Number.isNaN(opts.paxFilter) && opts.paxFilter > 0) return true
  if (opts.departHours.length > 0 || opts.departWeekdays.length > 0) return true
  return false
}

/**
 * GET /api/products/browse
 *
 * 예산 필터는 등록된 상품의 실제 금액을 확인하여 예산 범위 내 상품만 노출한다.
 * (priceFrom / 출발별 adultPrice / 레거시 adult 중 최소 = 인당 유효가)
 */
function productHasStoredHeroSeo(
  p: Pick<ProductBrowseIncludedRow, 'publicImageHeroSeoLine' | 'publicImageHeroSeoKeywordsJson'>,
): boolean {
  if (String(p.publicImageHeroSeoLine ?? '').trim()) return true
  const raw = p.publicImageHeroSeoKeywordsJson
  return typeof raw === 'string' && raw.trim().length > 2
}

/** PERF-LOG: 측정 후 제거 — GET Server-Timing용 (응답 본문 변경 없음) */
export let browsePerfLastPhases: {
  parseMs: number
  dbMs: number
  filterMs: number
  scoreMs: number
  mapMs: number
  rowCount: number
  finalCount: number
  cacheKey: string
} | null = null

type HubCatalogSlimBrowseItem = Record<string, unknown> & {
  browseFilterMeta?: unknown
  coverImageDisplayName?: unknown
  earliestDeparture?: unknown
  priceFrom?: unknown
  bgImageUrl?: string | null
  coverImageUrl?: string | null
}

/** `hubCatalog` 명시 쿼리(해외 허브 카탈로그) — 응답 JSON만 축소. map 로직·DB는 동일. */
function slimHubCatalogBrowseItem(item: HubCatalogSlimBrowseItem): Record<string, unknown> {
  const {
    browseFilterMeta: _browseFilterMeta,
    coverImageDisplayName: _coverImageDisplayName,
    earliestDeparture: _earliestDeparture,
    priceFrom: _priceFrom,
    bgImageUrl,
    coverImageUrl,
    ...rest
  } = item
  const slimmed: Record<string, unknown> = { ...rest, coverImageUrl }
  const bg = (bgImageUrl ?? '').trim()
  const cover = (coverImageUrl ?? '').trim()
  if (bg && bg !== cover) slimmed.bgImageUrl = bgImageUrl
  return slimmed
}

/** 성공 JSON 본문만 반환 — 실패는 throw (unstable_cache가 500 Response를 캐시하지 않도록). */
export async function productsBrowseBuildPayload(queryKey: string) {
  const perf = process.env.BONGTOUR_PERF_LOG === '1' ? { t0: performance.now(), parse: 0, db: 0, filter: 0, score: 0, map: 0, rowCount: 0, finalCount: 0 } : null // PERF-LOG: 측정 후 제거
  const searchParams = new URLSearchParams(queryKey)
  const isHubFullCatalog = isOverseasHubFullCatalogQueryKey(queryKey)
  // slim 적용 조건:
  // - hubCatalog 명시 파라미터 존재 (현재는 hubCatalog=6만)
  // - isHubFullCatalog만으로 적용하지 않음 — 향후 ProductsBrowseClient가
  //   geo 없는 full catalog 쿼리로 sidebar(facets/browseFilterMeta) 쓸 가능성 보호
  const hubCatalogParam = searchParams.get('hubCatalog')
  const applyHubCatalogSlim =
    isHubFullCatalog && hubCatalogParam !== null && hubCatalogParam.trim() !== ''
    const q = parseBrowseQuery(searchParams)

    const scopeEarly = (searchParams.get('scope') ?? '').trim().toLowerCase()
    if (scopeEarly === 'domestic') {
      const typeParam = searchParams.get('type')
      const region = searchParams.get('region')
      const country = searchParams.get('country')
      const destination = searchParams.get('destination')?.trim() || null
      const city = searchParams.get('city')?.trim() || destination
      return {
        ok: true as const,
        total: 0,
        page: q.page,
        limit: q.limit,
        items: [],
        destinationTerms: [],
        suggestedBudgetMax: null,
        facets: {
          brands: [],
          airlines: [],
          hasDepartureTimeData: false,
          hasWeekdayData: false,
        },
        queryEcho: {
          type: typeParam,
          categories: q.categories,
          region,
          country,
          city,
        },
      }
    }

    const typeParam = searchParams.get('type')
    const sort = parseSort(searchParams.get('sort'))
    const region = searchParams.get('region')
    const country = searchParams.get('country')
    const menuGroup = searchParams.get('menuGroup')?.trim() || null
    const destination = searchParams.get('destination')?.trim() || null
    const city = searchParams.get('city')?.trim() || destination
    const scope = searchParams.get('scope')
    const sportsThemeParam = searchParams.get('sportsTheme')?.trim() || null
    const hasOverseasUrlGeo = Boolean(
        (region ?? '').trim() ||
          (country ?? '').trim() ||
          (city ?? '').trim() ||
          sportsThemeParam,
      )
    const overseasGeoAnd: Prisma.ProductWhereInput[] = []
    let browseRegionCountryKeys: string[] = []
    let overseasRegionTabOnlyGeo = false
    if (hasOverseasUrlGeo) {
      const r = (region ?? '').trim()
      const c = (country ?? '').trim()
      const ct = (city ?? '').trim()
      const localDepTag = localDepartureTagForBrowseRegion(r)
      const sportsThemeTag = sportsThemeTagForBrowseRegion(r, sportsThemeParam)
      overseasRegionTabOnlyGeo =
        Boolean(r) &&
        !c &&
        !ct &&
        !menuGroup &&
        !localDepTag &&
        r !== 'sports_theme' &&
        !sportsThemeParam
      if (localDepTag) {
        overseasGeoAnd.push({ localDepartureTag: { has: localDepTag } })
      } else if (r === 'sports_theme' || sportsThemeParam) {
        if (sportsThemeTag) {
          overseasGeoAnd.push({ sportsThemeTag: { has: sportsThemeTag } })
        } else {
          /** 테마 미지정 시 `sportsThemeTag` 빈 배열 상품 제외 — 미태그 상품 유입 방지 */
          overseasGeoAnd.push({ sportsThemeTag: { isEmpty: false } })
        }
      } else if (overseasRegionTabOnlyGeo) {
        browseRegionCountryKeys = await resolveBrowseRegionToCountryKeys(r)
      } else {
        const geo = await buildOverseasBrowseGeoResolution({
          region,
          country,
          city: ct,
          menuGroup,
        })
        browseRegionCountryKeys = geo.regionCountryKeys
        overseasGeoAnd.push(...geo.whereClauses)
      }
    }

    const seasonCountriesRaw = (searchParams.get('seasonCountries') ?? '').trim()
    const seasonCountrySlugs = seasonCountriesRaw
      ? seasonCountriesRaw
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      : []
    if (seasonCountrySlugs.length > 0) {
      const seasonDbCountries = [
        ...new Set(seasonCountrySlugs.flatMap((s) => resolveBrowseCountryParamToDbCountries(s))),
      ]
      const seasonKeySlugs = [
        ...new Set(seasonCountrySlugs.flatMap((s) => resolveBrowseCountryParamToCountryKeySlugs(s))),
      ]
      const seasonKeys =
        seasonKeySlugs.length > 0
          ? seasonKeySlugs
          : seasonDbCountries.flatMap((lab) => resolveBrowseCountryParamToCountryKeySlugs(lab))
      overseasGeoAnd.push(prismaWhereProductCountryTagKeysIn(seasonKeys))
    }

    const budgetRaw = searchParams.get('budgetPerPerson')
    const budgetPerPersonMax =
      budgetRaw != null && budgetRaw !== '' ? Math.max(0, parseInt(budgetRaw, 10)) : null
    if (budgetPerPersonMax != null && Number.isNaN(budgetPerPersonMax)) {
      throw new BrowseRouteClientError(
        'api.products.browse.budget',
        { ok: false, error: 'budgetPerPerson 형식이 올바르지 않습니다.' },
        400,
      )
    }

    const regionPref = (searchParams.get('regionPref') ?? '').trim()
    const extraTerms = regionPref
      ? regionPref
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : []
    const baseTerms = destinationTermsFromQuery(region, country, city, menuGroup)
    const destinationTerms = [...baseTerms, ...extraTerms]

    const tripDaysRaw = searchParams.get('tripDays')
    const tripDaysFilter =
      tripDaysRaw != null && tripDaysRaw !== '' ? parseInt(tripDaysRaw, 10) : null
    const departMonth = searchParams.get('departMonth')
    const paxRaw = searchParams.get('pax')
    const paxFilter = paxRaw != null && paxRaw !== '' ? parseInt(paxRaw, 10) : null

    const page = q.page
    const scopeForLimit = searchParams.get('scope')
    const limitParam = searchParams.get('limit')
    const parsedLimit =
      limitParam != null && limitParam !== '' ? parseInt(limitParam, 10) : Number.NaN
    const rawLimit = Number.isFinite(parsedLimit) ? parsedLimit : null
    /** 해외·항공+호텔 허브: 등록 풀 전량. `/products` 등 일반 목록만 60 상한 */
    const isTravelHubScope = scopeForLimit === 'overseas'
    const limitCap = isTravelHubScope ? 10_000 : 60
    const limit = Math.min(limitCap, Math.max(1, rawLimit ?? (isTravelHubScope ? limitCap : 24)))

    if (perf) perf.parse = performance.now() // PERF-LOG: 측정 후 제거

    const listingKindRaw = searchParams.get('listingKind')
    const listingKindParsed = listingKindRaw ? parseListingKind(listingKindRaw) : null
    const listingSliceWhere = prismaWhereClausesForBrowseListingSlice({
      scope: scopeForLimit,
      typeParam,
      listingKindParsed,
      airHotelCategory: q.categories.some((c) => isAirHotelBrowseCategoryToken(c)),
    })

    const travelScopeDb =
      prismaWhereForBrowseTravelScope(scopeForLimit) ??
      prismaWhereForBrowseTravelScope(region?.trim() ? 'overseas' : null)

    // REGRESSION-FREEZE[overseas-hub-server-geo-fetch]: mid/leaf geo applies take — manifest
    // REGRESSION-FREEZE[browse-preview-db-take]: small page-1 preview (home air-hotel) DB take — manifest
    // REGRESSION-FREEZE[browse-hub-catalog-db-take]: hub full catalog도 limit take — statement timeout 방지 — manifest
    const hasGeoDbTake =
      Boolean((searchParams.get('menuGroup') ?? '').trim()) ||
      Boolean((searchParams.get('city') ?? '').trim()) ||
      Boolean((searchParams.get('country') ?? '').trim()) ||
      Boolean((searchParams.get('destination') ?? '').trim()) ||
      Boolean((searchParams.get('sportsTheme') ?? '').trim()) ||
      (q.region ?? '').trim() === 'sports_theme'
    const poolNeedsDeparturesEarly = browsePoolNeedsDepartureAttach({
      paxFilter,
      departHours: q.departHours,
      departWeekdays: q.departWeekdays,
    })
    const previewDbTake =
      page === 1 &&
      limit <= 48 &&
      !hasOverseasUrlGeo &&
      !hasGeoDbTake &&
      !poolNeedsDeparturesEarly
    // hubCatalog 전량도 take 없이 가면 statement_timeout → 해외 목록 영구 로딩
    const applyDbTake = isHubFullCatalog || hasGeoDbTake || previewDbTake
    /** geo는 limit 그대로, 미리보기는 over-fetch 후 score (urgent·updatedAt 이후 정렬 여유) */
    const dbTake = !applyDbTake
      ? undefined
      : isHubFullCatalog
        ? limit
        : previewDbTake
          ? Math.min(200, Math.max(limit * 4, 80))
          : limit
    const productRows = await prisma.product.findMany({
      where: {
        registrationStatus: 'registered',
        AND: [
          ...(overseasGeoAnd.length > 0 ? overseasGeoAnd : []),
          ...(travelScopeDb ? [travelScopeDb] : []),
          ...listingSliceWhere,
          publicProductWhereClause(),
        ],
      },
      orderBy: [
        { hasUrgentDeal: 'desc' },
        { urgentDealNextDate: { sort: 'asc', nulls: 'last' } },
        { updatedAt: 'desc' },
      ],
      ...(dbTake != null ? { take: dbTake } : {}),
      select: buildProductBrowseFindManySelectWithoutDepartures(),
    })

    const overseasLike = scope === 'overseas' || !!region

    const poolNeedsDepartures = poolNeedsDeparturesEarly
    let rows: ProductBrowseIncludedRow[]
    if (poolNeedsDepartures) {
      const departureByProductId = await fetchBrowseDeparturesByProductIds(
        productRows.map((p) => p.id),
      )
      rows = attachBrowseDeparturesToProducts(productRows, departureByProductId)
    } else {
      rows = productBrowseRowsWithEmptyDepartures(productRows)
    }
    if (perf) {
      perf.db = performance.now() // PERF-LOG: 측정 후 제거
      perf.rowCount = rows.length // PERF-LOG: 측정 후 제거
    }
    /** region만 있어도 해외 목적지 트리와 동일하게 travelScope 정렬 */
    const travelScopeParam = overseasLike ? 'overseas' : null
    const scopedBeforeTree = filterPoolByStoredTravelScope(rows, travelScopeParam)
    let pool: typeof rows = scopedBeforeTree
    if (overseasLike) {
      pool = filterProductsForOverseasDestinationTree(scopedBeforeTree)
    }

    let filteredRows = pool
    if (tripDaysFilter != null && !Number.isNaN(tripDaysFilter)) {
      // REGRESSION-FREEZE[trip-duration-hashtag-leak]: DB tripDays는 미기록(null) — duration·제목에서 도출한 일수로 거른다
      filteredRows = filteredRows.filter(
        (p) =>
          deriveTripNightsDays({
            duration: p.duration,
            title: p.title,
            tripDays: p.tripDays,
          }).tripDays === tripDaysFilter,
      )
    }
    if (paxFilter != null && !Number.isNaN(paxFilter) && paxFilter > 0) {
      filteredRows = filteredRows.filter((p) => {
        if (!Array.isArray(p.departures) || p.departures.length === 0) return true
        return p.departures.some((d) => d.minPax == null || paxFilter >= d.minPax)
      })
    }

    /** DB `Product.listingKind` 로 한정. 레거시 null 은 일반 패키지(travel)로 간주 */
    if (listingKindParsed) {
      filteredRows = filteredRows.filter((p) => {
        const lk = p.listingKind
        if (listingKindParsed === 'travel') {
          return lk === 'travel' || lk == null || lk === ''
        }
        return lk === listingKindParsed
      })
    }

    const wantsAirHotelHubSlice =
      parseBrowseType(typeParam) === AIR_HOTEL_BROWSE_TYPE ||
      q.categories.some((c) => isAirHotelBrowseCategoryToken(c)) ||
      listingKindParsed === 'air_hotel_free'

    if (overseasRegionTabOnlyGeo) {
      const regionTabId = (region ?? '').trim()
      filteredRows = filteredRows.filter((p) =>
        productMatchesBrowseRegionTab(
          {
            title: p.title,
            originSource: p.originSource,
            primaryDestination: p.primaryDestination,
            destinationRaw: p.destinationRaw,
            destination: p.destination,
            primaryRegion: p.primaryRegion,
            country: p.country ?? null,
            city: p.city ?? null,
            countryKey: p.countryKey ?? null,
            continentKey: p.continentKey ?? null,
            cityKey: p.cityKey ?? null,
            nodeKey: p.nodeKey ?? null,
            countryTags: p.countryTags,
            cityTags: p.cityTags,
          },
          regionTabId,
        ),
      )
    }

    if (wantsAirHotelHubSlice) {
      filteredRows = filteredRows.filter((p) => isAirHotelProduct(p))
    } else if (overseasLike) {
      // REGRESSION-FREEZE[overseas-hub-package-fit-split]: 해외 패키지 목록 메모리에서도 FIT 제거 — manifest
      filteredRows = filteredRows.filter((p) => !isAirHotelProduct(p))
    }

    let scoringDestinationTerms = destinationTerms
    if (hasOverseasUrlGeo) {
      scoringDestinationTerms =
        menuGroup || extraTerms.length > 0 ? [...baseTerms, ...extraTerms] : []
    }

    if (perf) perf.filter = performance.now() // PERF-LOG: 측정 후 제거

    /** 사이드바 상품유형이 있으면 1차 유형은 카테고리 필터에 맡기고 목적지만 좁힌다 */
    const browseTypeForScore: ProductBrowseType | null =
      q.categories.length > 0 ? null : parseBrowseType(typeParam)

    const effectiveSort: BrowseSort =
      budgetPerPersonMax != null && sort === 'popular'
        ? 'budget_fit'
        : sort === 'budget_fit' && budgetPerPersonMax == null
          ? 'popular'
          : sort

    /** 해외 URL geo: 1차 Prisma `ProductCountryTag`/`ProductCityTag` where만 적용. 메모리 재필터는 하지 않는다. */
    const urlGeoForScore = hasOverseasUrlGeo
      ? undefined
      : { region, country, city, regionCountryKeys: browseRegionCountryKeys }

    // REGRESSION-FREEZE[yokohama-menu-city-terms]: 제목 terms가 도시 태그 결과를 0으로 비우면 terms 제거 — manifest
    if (
      hasOverseasUrlGeo &&
      (city ?? '').trim() &&
      scoringDestinationTerms.length > 0 &&
      filteredRows.length > 0
    ) {
      const textMatched = scoreAndFilterProducts(filteredRows, {
        type: browseTypeForScore,
        destinationTerms: scoringDestinationTerms,
        budgetPerPersonMax: null,
        sort: 'popular',
        urlGeo: undefined,
      })
      scoringDestinationTerms = keepOverseasCityLeafTaggedRows({
        city,
        leafTerms: scoringDestinationTerms,
        taggedCount: filteredRows.length,
        textMatchCount: textMatched.length,
      })
    }

    // REGRESSION-FREEZE[card-min-price-beyond-row-cap]: 목록·메가메뉴 카드 최저가는 미래 출발 전체 집계 — manifest
    const futureMinById = await fetchCardFutureMinAdultPriceByProductIds(
      filteredRows.map((p) => p.id),
      startOfTodayKstForCardPrice(),
    )
    const pricedRows = filteredRows.map((p) => ({
      ...p,
      cardFutureMinAdultPrice: futureMinById.get(p.id) ?? null,
    }))

    const scoredForFacets = scoreAndFilterProducts(pricedRows, {
      type: browseTypeForScore,
      destinationTerms: scoringDestinationTerms,
      budgetPerPersonMax: null,
      sort: 'popular',
      urlGeo: urlGeoForScore,
    })

    const facetRows = scoredForFacets.map((s) => s.product as ProductBrowseFullRow)
    const brandFacets = aggregateBrandFacets(facetRows)
    const airlineFacets = aggregateAirlineFacets(facetRows)
    const facetFlags = computeFacetFlags(facetRows)

    let scored = scoreAndFilterProducts(pricedRows, {
      type: browseTypeForScore,
      destinationTerms: scoringDestinationTerms,
      budgetPerPersonMax,
      sort: effectiveSort,
      urlGeo: urlGeoForScore,
    })

    if (departMonth && /^\d{4}-\d{2}$/.test(departMonth)) {
      const monthKeyFromDate = (dt: Date) => toSeoulYmd(dt).slice(0, 7)
      const scoredIds = scored.map((s) => s.product.id)
      const anyDepartureInMonth = await fetchProductIdsWithDepartureInCalendarMonth(
        scoredIds,
        departMonth,
      )
      /** bookable `nextBookableDepartureAt` 우선, 없으면 해당 월 출발 행 존재 여부(과거 출발 포함) */
      scored = scored.filter((s) => {
        const bookable = s.earliestDeparture
        if (bookable && monthKeyFromDate(bookable) === departMonth) return true
        return anyDepartureInMonth.has(s.product.id)
      })
    }

    const ext: ExtendedBrowseFilters = {
      noOptionalTour: q.noOptionalTour || undefined,
      noShopping: q.noShopping || undefined,
      brandKeys: q.brands.length > 0 ? q.brands : undefined,
      productCategories: q.categories.length > 0 ? q.categories : undefined,
      airlineCodes: q.airlines.length > 0 ? q.airlines : undefined,
      departureHourBuckets: q.departHours.length > 0 ? q.departHours : undefined,
      departureWeekdays: q.departWeekdays.length > 0 ? q.departWeekdays : undefined,
      budgetMin: q.budgetMin,
      budgetMax: null,
    }

    scored = scored.filter((s) => productRowPassesExtendedFilters(s.product as ProductBrowseFullRow, ext))

    // REGRESSION-FREEZE[airline-variant-group]: 완전 같은 상품(공급사·마스터코드·전체제목·박일·지방출발)만 카드 1장 — 허브 전체 카탈로그는 묶지 않음 — manifest
    const duplicateInputOf = (s: (typeof scored)[number]): DuplicateGroupInput => ({
      id: s.product.id,
      originSource: s.product.originSource,
      originCode: (s.product as { originCode?: string | null }).originCode ?? null,
      title: s.product.title,
      duration: s.product.duration,
      tripDays: s.product.tripDays,
      localDepartureTag: s.product.localDepartureTag,
    })
    const bookableSummaryById = new Map<string, ProductBookableSummary>()
    let duplicateMembersByKeptId = new Map<string, string[]>()
    if (!isHubFullCatalog) {
      const candidateIds = new Set(duplicateCandidateIds(scored, duplicateInputOf))
      if (candidateIds.size > 0) {
        const summaries = await fetchProductBookableSummaries(
          scored
            .filter((s) => candidateIds.has(s.product.id))
            .map((s) => ({ id: s.product.id, slug: s.product.slug ?? null })),
        )
        for (const [id, sum] of summaries) bookableSummaryById.set(id, sum)
        const duplicateGrouping = groupDuplicateProducts(scored, duplicateInputOf, bookableSummaryById)
        scored = duplicateGrouping.kept
        duplicateMembersByKeptId = duplicateGrouping.membersByKeptId
      }
    }

    if (perf) perf.score = performance.now() // PERF-LOG: 측정 후 제거

    const total = scored.length
    const slice = scored.slice((page - 1) * limit, page * limit)
    if (perf) perf.finalCount = slice.length // PERF-LOG: 측정 후 제거

    const sliceProductIds = slice.map(({ product }) => product.id)
    // REGRESSION-FREEZE[public-place-label-geo-consistent]: duration·제목 머리 일수가 어긋난 상품만 일정 일수 근거로 schedule 추가 조회 — manifest
    const sliceProductIdsNeedingDayEvidence = new Set(
      slice
        .filter(({ product }) =>
          needsScheduleDayCountForTripLabel({ duration: product.duration, title: product.title }),
        )
        .map(({ product }) => product.id),
    )
    const sliceProductIdsNeedingSchedule = slice
      .filter(
        ({ product }) =>
          !String(product.bgImageUrl ?? '').trim() || sliceProductIdsNeedingDayEvidence.has(product.id),
      )
      .map(({ product }) => product.id)

    const scopeIsOverseas = (scope ?? '').trim().toLowerCase() === 'overseas'
    const airportByProductIdPromise = scopeIsOverseas
      ? fetchEarliestOutboundDepartureAirportByProductIds(sliceProductIds)
      : Promise.resolve(new Map<string, string | null>())
    const [sliceDepartureByProductId, scheduleByProductId, airportByProductId] = isHubFullCatalog
      ? await Promise.all([
          Promise.resolve(new Map<string, ProductBrowseIncludedRow['departures']>()),
          sliceProductIdsNeedingSchedule.length > 0
            ? fetchProductBrowseScheduleByIds(sliceProductIdsNeedingSchedule)
            : Promise.resolve(new Map<string, string | null>()),
          airportByProductIdPromise,
        ])
      : await Promise.all([
          fetchBrowseDeparturesByProductIds(sliceProductIds),
          fetchProductBrowseScheduleByIds(sliceProductIdsNeedingSchedule),
          airportByProductIdPromise,
        ])

    // REGRESSION-FREEZE[airline-variant-group]: 카드 항공사별 가격·대표가 = 상한 없는 실제 예약가능 회차 — manifest
    if (!isHubFullCatalog) {
      const missingSummary = slice
        .filter(({ product }) => !bookableSummaryById.has(product.id))
        .map(({ product }) => ({ id: product.id, slug: product.slug ?? null }))
      if (missingSummary.length > 0) {
        for (const [id, sum] of await fetchProductBookableSummaries(missingSummary)) bookableSummaryById.set(id, sum)
      }
    }
    const cardSummariesFor = (productId: string): ProductBookableSummary[] =>
      (duplicateMembersByKeptId.get(productId) ?? [productId])
        .map((id) => bookableSummaryById.get(id))
        .filter((x): x is ProductBookableSummary => x != null)
    const realBookableMinFor = (productId: string): number | null => {
      let min: number | null = null
      for (const s of cardSummariesFor(productId)) {
        if (s.minPriceKrw != null && (min == null || s.minPriceKrw < min)) min = s.minPriceKrw
      }
      return min
    }

    const metaRows = slice.map(({ product: p, effectivePricePerPerson }) => {
      const hasBgImage = Boolean(String(p.bgImageUrl ?? '').trim())
      const scheduleRows = hasBgImage
        ? []
        : getScheduleFromProduct({
            ...p,
            schedule: scheduleByProductId.get(p.id) ?? null,
          })
      const coverUrl = getFinalCoverImageUrl({
        bgImageUrl: p.bgImageUrl,
        scheduleDays: scheduleRows,
      })
      const firstScheduleName = hasBgImage
        ? null
        : (scheduleRows.find((d) => d.imageDisplayName?.trim())?.imageDisplayName?.trim() ?? null)
      const scheduleDayCount = sliceProductIdsNeedingDayEvidence.has(p.id)
        ? scheduleDayCountFromRows(
            hasBgImage
              ? getScheduleFromProduct({ ...p, schedule: scheduleByProductId.get(p.id) ?? null })
              : scheduleRows,
          )
        : null
      return { p, effectivePricePerPerson, scheduleRows, coverUrl, firstScheduleName, scheduleDayCount }
    })

    const urlsForCaptionBatch = isHubFullCatalog
      ? []
      : metaRows
          .filter(
            (m) => !m.firstScheduleName && m.coverUrl && !productHasStoredHeroSeo(m.p),
          )
          .map((m) => m.coverUrl as string)
    const captionMap = isHubFullCatalog
      ? new Map<string, string>()
      : await buildCaptionLookupMapFromPublicUrls(urlsForCaptionBatch)

    const overseasGeoFieldCache = new Map<
      string,
      {
        overseasBucket: ReturnType<typeof resolveOverseasDisplayBucketForBrowse>
        countryRowLabel: string
        browseMegaRegionTabId: string | null
      }
    >()

    // REGRESSION-FREEZE[browse-price-product-price-fallback]: 출발행·priceFrom 없을 때 ProductPrice 폴백 — manifest
    const provisionalCardPriceById = new Map<string, number | null>()
    const needProductPriceFallbackIds: string[] = []
    for (const { p: pRaw, effectivePricePerPerson } of metaRows) {
      const departures = sliceDepartureByProductId.get(pRaw.id) ?? []
      const seatAwareMin = isHubFullCatalog ? null : minBrowseBookableAdultPrice(departures)
      const realBookableMin = isHubFullCatalog ? null : realBookableMinFor(pRaw.id)
      const cardFutureMin = pRaw.cardFutureMinAdultPrice
      const cardPriceKrw =
        realBookableMin ??
        (cardFutureMin != null && cardFutureMin > 0 ? cardFutureMin : null) ??
        seatAwareMin ??
        (isHubFullCatalog && pRaw.minBookableAdultPrice != null ? pRaw.minBookableAdultPrice : null) ??
        computeEffectivePricePerPersonKrwFromRow(
          { ...pRaw, departures },
          { seatAware: !isHubFullCatalog },
        ) ??
        effectivePricePerPerson
      provisionalCardPriceById.set(pRaw.id, cardPriceKrw)
      if (cardPriceKrw == null || cardPriceKrw <= 0) needProductPriceFallbackIds.push(pRaw.id)
    }
    const productPriceMinById = isHubFullCatalog
      ? new Map<string, number>()
      : await fetchProductPriceAdultMinByProductIds(needProductPriceFallbackIds)

    const mappedItems = metaRows.map(({ p: pRaw, coverUrl, firstScheduleName, scheduleDayCount }) => {
      const departures = sliceDepartureByProductId.get(pRaw.id) ?? []
      const p: ProductBrowseIncludedRow = {
        ...(pRaw as ProductBrowseIncludedRow),
        departures,
      }
      const provisional = provisionalCardPriceById.get(pRaw.id)
      const resolvedCardPriceKrw =
        provisional != null && provisional > 0
          ? provisional
          : productPriceMinById.get(pRaw.id) ?? null
      const seoAssetHint = lookupCaptionFromMap(captionMap, coverUrl)
      const coverImageSeoKeyword = resolvePublicProductHeroSeoKeywordOverlay({
        storedRegisterSeoKeywordsJson: p.publicImageHeroSeoKeywordsJson,
        storedRegisterSeoLine: p.publicImageHeroSeoLine,
        seoCaptionFromAsset: seoAssetHint,
        title: p.title,
        primaryDestination: p.primaryDestination,
        destination: p.destination,
        duration: p.duration,
        originSource: p.originSource ?? '',
        country: p.country ?? null,
        countryKey: p.countryKey ?? null,
        countryTagKeys: (p.countryTags ?? []).map((t) => t.countryKey),
      })
      const coverImageSourceUserLabel = resolvePublicImageSourceUserLabel({
        dbSource: p.bgImageSource,
        dbIsGenerated: p.bgImageIsGenerated,
        imageUrl: coverUrl,
      })
      // REGRESSION-FREEZE[unsplash-credit-1030]: 카드 대표 사진이 Unsplash일 때만 작은 크레딧(작가·프로필) — manifest
      const coverImageUnsplashCredit = resolveUnsplashCredit({
        source: p.bgImageSource,
        photographer: p.bgImagePhotographer,
        profileUrl: p.bgImageSourceUrl,
        imageUrl: p.bgImageUrl,
        displayedUrl: coverUrl ?? null,
      })
      return {
      coverImageDisplayName:
        firstScheduleName ??
        seoAssetHint ??
        displayNameFromImageUrl(coverUrl),
      coverImageSeoKeyword,
      coverImageSourceUserLabel,
      ...(coverImageUnsplashCredit ? { coverImageUnsplashCredit } : {}),
      ...(() => {
        let hotelName: string | null = null
        let hotelGrade: string | null = null
        let roomType: string | null = null
        try {
          const info = p.airtelHotelInfoJson ? (JSON.parse(p.airtelHotelInfoJson) as Record<string, unknown>) : null
          if (info && typeof info === 'object') {
            if (typeof info.hotelName === 'string' && info.hotelName.trim()) hotelName = info.hotelName.trim()
            if (typeof info.hotelGrade === 'string' && info.hotelGrade.trim()) hotelGrade = info.hotelGrade.trim()
            if (typeof info.roomType === 'string' && info.roomType.trim()) roomType = info.roomType.trim()
          }
        } catch {
          // ignore malformed hotel json
        }
        return { hotelName, hotelGrade, roomType }
      })(),
      id: p.id,
      slug: p.slug ?? null,
      // REGRESSION-FREEZE[supplier-title-no-sale-status-season]: 홈 카드 제목에서 판매마감·단풍시즌 제거 — manifest
      // REGRESSION-FREEZE[public-card-hero-short-title]: browse 카드 heroShort — manifest
      ...(() => {
        const planB = normalizeSupplierRegisterListingTitle(p.title) || p.title
        const placeGeo = {
          title: p.title,
          country: p.country ?? null,
          countryKey: p.countryKey ?? null,
          countryTagKeys: (p.countryTags ?? []).map((t) => t.countryKey),
          cityKey: p.cityKey ?? null,
        }
        // REGRESSION-FREEZE[public-place-label-geo-consistent]: 목적지 나라가 상품 국가와 모순이면 카드 제목·대표 목적지 교정 — manifest
        const geoDest = resolveGeoConsistentDestinationFields(
          { primaryDestination: p.primaryDestination, destination: p.destination, destinationRaw: p.destinationRaw },
          placeGeo,
        )
        const destLabel = resolveProductListDestinationLabel({
          primaryDestination: geoDest.primaryDestination,
          destination: geoDest.destination,
          destinationRaw: geoDest.destinationRaw,
          primaryRegion: p.primaryRegion,
          title: p.title,
          countryKey: p.countryKey,
          cityKey: p.cityKey,
        })
        // REGRESSION-FREEZE[public-region-label-single-country]: 카드 대표 목적지도 권역(유럽 등)이면 국가/좁은 권역 — manifest
        const primaryDestination = resolvePublicProductPlaceLabel(
          destLabel !== '—' ? destLabel : geoDest.primaryDestination,
          placeGeo,
        ) || geoDest.primaryDestination || p.primaryDestination
        const card = resolvePublicBrowseCardTitle(
          {
            title: p.title,
            duration: p.duration,
            primaryDestination,
            // REGRESSION-FREEZE[public-place-label-geo-consistent]: 다국가 좁은 권역(동유럽)이면 카드 제목도 상세와 같은 「권역 N일」 — manifest
            multiCountryRegionPlace: narrowMultiCountryRegionLabelOrNull(geoDest.primaryDestination),
            destination: geoDest.destination,
            destinationRaw: geoDest.destinationRaw,
            primaryRegion: p.primaryRegion,
            countryRowLabel: p.country,
            cityKey: p.cityKey,
            countryKey: p.countryKey,
            countryTagKeys: placeGeo.countryTagKeys,
            scheduleDayCount,
          },
          planB,
        )
        return {
          // REGRESSION-FREEZE[local-departure-display-prefix]: 지방출발 머리말(태그 SSOT, 제목 추론 금지) — manifest
          title: applyLocalDepartureDisplayPrefix(card.cardTitle, resolveDisplayLocalDepartureTags(p)),
          heroSubtitle: card.heroSubtitle,
          primaryDestination,
        }
      })(),
      originSource: p.originSource,
      productType: p.productType,
      listingKind: p.listingKind ?? null,
      airportTransferType: airportTransferTypeForListingKind(p.listingKind, {
        airportTransferType: p.airportTransferType,
        includedText: p.includedText,
        excludedText: p.excludedText,
      }),
      primaryRegion: p.primaryRegion,
      // REGRESSION-FREEZE[trip-duration-hashtag-leak]: 카드 박일 — 빈 duration은 제목 머리, 해시태그 누수 교정 (DB 미기록)
      duration: resolvePublicTripDurationLabel({ duration: p.duration, title: p.title, scheduleDayCount }),
      bgImageUrl: p.bgImageUrl,
      coverImageUrl: coverUrl,
      priceFrom: p.priceFrom,
      effectivePricePerPersonKrw: resolvedCardPriceKrw,
      earliestDeparture:
        p.nextBookableDepartureAt?.toISOString() ??
        p.departures[0]?.departureDate?.toISOString() ??
        null,
      browseFilterMeta: buildBrowseItemFilterMeta(p),
      ...(isHubFullCatalog
        ? {
            countryTags: (p.countryTags ?? []).map((t) => ({
              countryKey: t.countryKey,
              nodeKey: t.nodeKey ?? null,
            })),
            cityTags: (p.cityTags ?? []).map((t) => ({ cityKey: t.cityKey })),
          }
        : {}),
      sportsThemeTags: normalizeSportsThemeTagsForBrowse(p.sportsThemeTag),
      departureAirportLabelDisplay: homeDepartureAirportDisplayText(p.departureAirportLabel),
      // REGRESSION-FREEZE[mobile-departure-group-actual-airport]: browse group uses stored airport — manifest
      mobileDepartureGroup: classifyMobileDepartureGroup({
        departureAirportLabel: p.departureAirportLabel,
        localDepartureTags: p.localDepartureTag,
        outboundDepartureAirport: airportByProductId.get(p.id) ?? null,
      }),
      ...(() => {
        if (isHubFullCatalog) return {}
        const memberCount = duplicateMembersByKeptId.get(p.id)?.length ?? 1
        const { shown, moreCount } = capCarrierPriceLines(carrierPriceLinesFromSummaries(cardSummariesFor(p.id)))
        return {
          ...(memberCount > 1 ? { duplicateMergedCount: memberCount } : {}),
          ...(shown.length > 0
            ? {
                airlinePriceLines: shown.map((l) => ({
                  label: l.label,
                  param: l.param,
                  priceKrw: l.priceKrw,
                  slug: l.slug,
                  productId: l.productId,
                })),
                airlinePriceMoreCount: moreCount,
              }
            : {}),
        }
      })(),
      ...(p.hasUrgentDeal
        ? (() => {
            const ymd = p.urgentDealNextDate
              ? departureDateToYmd(p.urgentDealNextDate)
              : null
            const dep =
              ymd != null
                ? (p.departures ?? []).find((d) => departureDateToYmd(d.departureDate) === ymd)
                : null
            if (!ymd) return { hasUrgentDeal: true as const }
            // REGRESSION-FREEZE[urgent-expired-departure-link]: 지난 urgentDealNextDate 는 카드에 안 싣는다 — manifest
            if (!storedUrgentDealYmdIsStillPublic(ymd, kstTodayYmd())) return {}
            const pricePair = dep
              ? urgentDealPricePairForDisplay(dep.baselineAdultPrice, dep.adultPrice)
              : null
            return {
              hasUrgentDeal: true as const,
              urgentDealNextDepartureDate: ymd,
              ...(pricePair
                ? {
                    urgentDealBaselinePriceKrw: pricePair.baselinePriceKrw,
                    urgentDealCurrentPriceKrw: pricePair.currentPriceKrw,
                  }
                : {}),
            }
          })()
        : {}),
      ...(scope === 'overseas' || region
        ? (() => {
            const matchInput = {
              title: p.title,
              originSource: p.originSource,
              primaryDestination: p.primaryDestination,
              destinationRaw: p.destinationRaw,
              destination: p.destination,
              primaryRegion: p.primaryRegion,
              country: p.country ?? null,
              city: p.city ?? null,
              countryKey: p.countryKey ?? null,
              continentKey: p.continentKey ?? null,
              cityKey: p.cityKey ?? null,
              nodeKey: p.nodeKey ?? null,
              countryTags: p.countryTags,
              cityTags: p.cityTags,
            }
            const sportsThemeTags = normalizeSportsThemeTagsForBrowse(p.sportsThemeTag)
            const geoCacheKey = [
              p.cityKey ?? '',
              p.countryKey ?? '',
              p.nodeKey ?? '',
              p.primaryDestination ?? '',
              sportsThemeTags.join(','),
              (p.countryTags ?? []).map((t) => t.countryKey).sort().join(','),
              !p.cityKey?.trim() && !p.countryKey?.trim() ? p.title : '',
            ].join('\0')
            const canReuseGeoCache = Boolean(p.cityKey?.trim() || p.countryKey?.trim())
            const cachedGeo = canReuseGeoCache ? overseasGeoFieldCache.get(geoCacheKey) : undefined
            if (cachedGeo) {
              const hubSubgroupRegionId =
                isHubFullCatalog &&
                cachedGeo.browseMegaRegionTabId &&
                isMegaMenuRegionCityGroupTabId(cachedGeo.browseMegaRegionTabId)
                  ? cachedGeo.browseMegaRegionTabId
                  : null
              return {
                overseasBucket: cachedGeo.overseasBucket,
                countryRowLabel: cachedGeo.countryRowLabel,
                browseMegaSubgroupLabel: hubSubgroupRegionId
                  ? resolveOverseasMegaMenuSubgroupLabelFromCountryRow(
                      hubSubgroupRegionId,
                      cachedGeo.countryRowLabel,
                    )
                  : null,
                browseCountry: (p.country ?? '').trim() || null,
                browseMegaRegionTabId: cachedGeo.browseMegaRegionTabId,
              }
            }
            const match = matchProductToOverseasNode(matchInput)
            const overseasBucket = resolveOverseasDisplayBucketForBrowse(matchInput, match)
            const countryRowLabel = resolveOverseasCountryRowLabelForBrowse(matchInput, match)
            const browseMegaRegionTabId = resolveBrowseMegaRegionTabIdForBrowse(
              matchInput,
              match,
              overseasBucket,
              sportsThemeTags,
            )
            overseasGeoFieldCache.set(geoCacheKey, {
              overseasBucket,
              countryRowLabel,
              browseMegaRegionTabId,
            })
            const regionForSubgroup =
              (region ?? '').trim() ||
              (browseMegaRegionTabId && isMegaMenuRegionCityGroupTabId(browseMegaRegionTabId)
                ? browseMegaRegionTabId
                : '')
            const browseMegaSubgroupLabel = regionForSubgroup
              ? resolveOverseasMegaMenuSubgroupLabelForBrowse(
                  matchInput,
                  match,
                  regionForSubgroup,
                  countryRowLabel,
                )
              : null
            const browseCountry = (p.country ?? '').trim() || null
            return {
              overseasBucket,
              countryRowLabel,
              browseMegaSubgroupLabel,
              browseCountry,
              browseMegaRegionTabId,
            }
          })()
        : {}),
    }
    })

    const items = applyHubCatalogSlim
      ? mappedItems.map((item) => slimHubCatalogBrowseItem(item as HubCatalogSlimBrowseItem))
      : mappedItems

    let suggestedBudgetMax: number | null = null
    if (budgetPerPersonMax != null && total === 0 && filteredRows.length > 0) {
      const priced = pricedRows
        .map((p) => ({ p, v: computeEffectivePricePerPersonKrwFromRow(p) }))
        .filter((x): x is { p: (typeof pricedRows)[0]; v: number } => x.v != null)
        .map((x) => x.v)
      if (priced.length > 0) {
        const over = priced.filter((v) => v > budgetPerPersonMax!).sort((a, b) => a - b)
        if (over.length > 0) suggestedBudgetMax = over[0]!
      }
    }

    if (perf) {
      perf.map = performance.now() // PERF-LOG: 측정 후 제거
      const { t0, parse, db, filter, score, map, rowCount, finalCount } = perf
      const phases = {
        parseMs: Math.round(parse - t0),
        dbMs: Math.round(db - parse),
        filterMs: Math.round(filter - db),
        scoreMs: Math.round(score - filter),
        mapMs: Math.round(map - score),
        rowCount,
        finalCount,
        cacheKey: `products-browse-v20|${queryKey}`,
      }
      browsePerfLastPhases = phases // PERF-LOG: 측정 후 제거
      console.log('[browse-perf]', JSON.stringify({ cacheHit: false, ...phases })) // PERF-LOG: 측정 후 제거
    }

    if (applyHubCatalogSlim) {
      return {
        ok: true as const,
        total,
        page,
        limit,
        items,
        suggestedBudgetMax,
      }
    }

    return {
      ok: true as const,
      total,
      page,
      limit,
      items,
      destinationTerms: scoringDestinationTerms,
      suggestedBudgetMax,
      facets: {
        brands: brandFacets,
        airlines: airlineFacets,
        hasDepartureTimeData: facetFlags.hasDepartureTimeData,
        hasWeekdayData: facetFlags.hasWeekdayData,
      },
      queryEcho: {
        type: typeParam,
        categories: q.categories,
        region,
        country,
        city,
      },
    }
}

