import type { Prisma, ProductDeparture } from '@prisma/client'
import { isDepartureRowPublicBookable, isDepartureSoldOut } from '@/lib/departure-seat-availability'
import { buildPublicRouteMapView } from '@/lib/bongtour-route-map-public'
import { decodePublicHtmlEntities } from '@/lib/decode-public-html-entities'
import { resolvePublicProductDisplayFullTitle } from '@/lib/supplier-product-title-display'
import { scrubKrDepartureFromPlaceLabel } from '@/lib/bongtour-product-display-title-ssot'
import { resolveDisplayLocalDepartureTags } from '@/lib/local-departure-display-prefix'
import { scrubPublicHotelDisplayLine, scrubPublicHotelNameList } from '@/lib/public-hotel-display-ssot'
import { getScheduleFromProduct } from '@/lib/schedule-from-product'
import { resolvePublicScheduleDayHotelText } from '@/lib/hotel-meal-display'
import { assertNoInternalMetaLeak } from '@/lib/public-response-guard'
import {
  sanitizeFlightStructuredBodyForPublic,
  toPublicPersistedFlightStructured,
} from '@/lib/public-flight-structured-sanitize'
import type { TravelProduct } from '@/app/components/travel/TravelProductDetail'
import type { ProductJsonLdAggregateOffer, ProductJsonLdItineraryItem } from '@/app/components/seo/ProductJsonLd'
import * as priceRowsHanatour from '@/lib/product-departure-to-price-rows-hanatour'
import * as priceRowsModetour from '@/lib/product-departure-to-price-rows-modetour'
import * as priceRowsVerygoodtour from '@/lib/product-departure-to-price-rows-verygoodtour'
import * as priceRowsYbtour from '@/lib/product-departure-to-price-rows-ybtour'
import * as priceRowsKyowontour from '@/lib/product-departure-to-price-rows-kyowontour'
import * as priceRowsLottetour from '@/lib/product-departure-to-price-rows-lottetour'
import * as priceRowsNaeiltour from '@/lib/product-departure-to-price-rows-naeiltour'
import {
  extractProductPriceTableByLabels,
  mergeProductPriceTableWithLabelExtract,
} from '@/lib/product-price-table-extract'
import {
  normalizeMustKnowItems,
  parseProductRawMetaPublic,
  parseShoppingStopsJson,
} from '@/lib/public-product-extras'
import {
  pickPrimaryAirlineNameForOperationalMeeting,
  resolveOperationalMeetingDisplay,
} from '@/lib/meeting-airline-operational-ssot'
import {
  ensureFitMasterSummaryTwoSentences,
  preserveFitDaySummary,
  extractFitLandmarkHintKoFromActivities,
} from '@/lib/fit-itinerary-summary-two-sentences'
import * as publicConsumptionHanatour from '@/lib/public-consumption-hanatour'
import * as publicConsumptionModetour from '@/lib/public-consumption-modetour'
import * as publicConsumptionVerygoodtour from '@/lib/public-consumption-verygoodtour'
import * as publicConsumptionYbtour from '@/lib/public-consumption-ybtour'
import * as publicConsumptionKyowontour from '@/lib/public-consumption-kyowontour'
import * as publicConsumptionLottetour from '@/lib/public-consumption-lottetour'
import * as publicConsumptionNaeiltour from '@/lib/public-consumption-naeiltour'
import type { FlightStructured } from '@/lib/detail-body-parser-types'
import {
  buildModetourDirectedDisplayFromFlightStructured,
  buildModetourDirectedDisplayFromStructuredBody,
} from '@/lib/flight-modetour-parser'
import { getProductTotalDays } from '@/lib/package-rules'
import {
  buildDepartureKeyFactsByDepartureId,
  buildDepartureKeyFactsMap,
  enrichDepartureKeyFactsMapForDisplay,
  mergeAdminDepartureFactsWithParsedLegs,
} from '@/lib/departure-key-facts'
import {
  resolveRepresentativeFlightSnapshot,
  snapshotAppliesToDeparture,
  kstTodayYmdForRepresentative,
  resolveHeroDepartureCodeForDisplay,
} from '@/lib/representative-departure-snapshot'
import {
  buildKeyFactsFromAdminProfile,
  parseFlightAdminJson,
  resolveFlightDisplayPolicy,
} from '@/lib/admin-flight-profile'
import { getFlightAdminJsonFromRawMeta } from '@/lib/raw-meta-admin-flight'
import * as flightManualHanatour from '@/lib/flight-manual-correction-hanatour'
import * as flightManualModetour from '@/lib/flight-manual-correction-modetour'
import * as flightManualVerygoodtour from '@/lib/flight-manual-correction-verygoodtour'
import * as flightManualYbtour from '@/lib/flight-manual-correction-ybtour'
import * as flightManualKyowontour from '@/lib/flight-manual-correction-kyowontour'
import * as flightManualLottetour from '@/lib/flight-manual-correction-lottetour'
import * as flightManualNaeiltour from '@/lib/flight-manual-correction-naeiltour'
import * as dayHotelHanatour from '@/lib/day-hotel-plans-hanatour'
import * as dayHotelModetour from '@/lib/day-hotel-plans-modetour'
import * as dayHotelVerygoodtour from '@/lib/day-hotel-plans-verygoodtour'
import * as dayHotelYbtour from '@/lib/day-hotel-plans-ybtour'
import * as dayHotelKyowontour from '@/lib/day-hotel-plans-kyowontour'
import * as dayHotelLottetour from '@/lib/day-hotel-plans-lottetour'
import * as dayHotelNaeiltour from '@/lib/day-hotel-plans-naeiltour'
import { normalizePromotionMarketingCopy, normalizePricePromotionViewCopy } from '@/lib/promotion-copy-normalize'
import { isOnOrAfterPublicBookableMinDate, toDepartureDateYmd } from '@/lib/public-bookable-date'
import { enrichPriceRowsWithProductRemainingSeats } from '@/lib/departure-seat-availability'
import { getPriceAdult } from '@/lib/price-utils'
import {
  backfillVerygoodAirtelPublicPriceRows,
  isVerygoodAirtelListing,
  verygoodPublicMergePriceTable,
} from '@/lib/verygood/verygood-airtel-public-price'
import { pickVerygoodPublicDefaultDepartureRow } from '@/lib/verygood/verygood-public-default-departure'
import { verygoodDurationLabelFromDepartureAtPair } from '@/lib/verygood/verygood-selected-row-trip-display'
import { normalizeSupplierOrigin } from '@/lib/normalize-supplier-origin'
import { brandKeyResolvesToYbtour } from '@/lib/overseas-supplier-canonical-keys'
import { resolvePublicConsumptionModuleKey } from '@/lib/resolve-public-consumption-module-key'
import { tryApplyVerygoodPublicProductSerializedPatch } from '@/lib/verygood-public-product-detail-patch'
import { getFinalCoverImageUrl } from '@/lib/final-image-selection'
import { isAirHotelProduct } from '@/lib/air-hotel-product-ssot'
import { tryCaptionFromPublicImageUrl } from '@/lib/image-asset-public-caption'
import { resolvePublicProductHeroSeoKeywordOverlay } from '@/lib/public-product-hero-seo-keyword'
import {
  formatModetourStickyLocalPayPerPersonLine,
  sanitizeModetourPublicDepartureKeyFacts,
  sanitizeModetourPublicProductAirlineLine,
} from '@/lib/modetour-product-public-display'
import {
  formatKyowontourStickyLocalPayPerPersonLine,
  sanitizeKyowontourPublicDepartureKeyFacts,
  sanitizeKyowontourPublicProductAirlineLine,
} from '@/lib/kyowontour-product-public-display'
import {
  formatLottetourStickyLocalPayPerPersonLine,
  sanitizeLottetourPublicDepartureKeyFacts,
  sanitizeLottetourPublicProductAirlineLine,
} from '@/lib/lottetour-product-public-display'
import { deriveIncludedExcludedFromRaw } from '@/lib/derive-included-excluded-from-raw'
import { buildProductDetailPageSelect } from '@/lib/product-detail-page-include'
import { parseCounselingNotes } from '@/lib/parsed-product-types'
import type {
  FitItineraryMaster,
  FitItineraryDay,
  FitItineraryActivity,
  FitItineraryActivityValidation,
} from '@prisma/client'
import type {
  ProductPublicDetailRenderModel,
  ProductPublicDetailSeoBundle,
} from '@/lib/product-public-detail/types'
import { absoluteUrl, buildPublicProductDescription } from '@/lib/site-metadata'
import { publicProductPath } from '@/lib/product-public-path'
import { resolveProductAirlineFromDeparturesForDisplay } from '@/lib/departure-airline-display'
import { homeDepartureAirportDisplayText } from '@/lib/infer-home-departure-airport'
import { shouldSuppressIcnTerminalGuide } from '@/lib/icn-terminal'
import { resolveDepartureRowAirlineForDisplay } from '@/lib/departure-airline-display'
import {
  isProductAdultOnly2030,
  stripAdultOnly2030PriceRows,
} from '@/lib/product-adult-only-2030'

export type ProductDetailViewRow = Prisma.ProductGetPayload<{
  select: ReturnType<typeof buildProductDetailPageSelect>
}>

export type FitMasterWithDays = FitItineraryMaster & {
  days: (FitItineraryDay & {
    activities: (FitItineraryActivity & {
      validation: FitItineraryActivityValidation | null
    })[]
  })[]
}

export function mapFitMasterForItinerary(fitMaster: FitMasterWithDays) {
  return {
    id: fitMaster.id,
    title: fitMaster.title,
    summary: ensureFitMasterSummaryTwoSentences(fitMaster.summary ?? ''),
    totalDays: fitMaster.totalDays,
    persona: fitMaster.persona as 'mixed' | 'couple' | 'with-parents' | 'with-kids',
    cityNameKo: fitMaster.cityNameKo,
    productId: fitMaster.productId,
    days: fitMaster.days.map((d) => ({
      id: d.id,
      dayNumber: d.dayNumber,
      title: d.title,
      summary: preserveFitDaySummary(d.summary ?? '', {
        title: d.title,
        landmarkHint: extractFitLandmarkHintKoFromActivities(d.activities),
      }),
      activities: d.activities.map((act) => ({
        id: act.id,
        order: act.order,
        category: act.category as
          | 'transport'
          | 'hotel'
          | 'meal'
          | 'attraction'
          | 'shopping'
          | 'tip'
          | 'leisure',
        title: act.title,
        description: act.description ?? '',
        location: act.location,
        startTime: act.startTime ?? '',
        durationMinutes: act.durationMinutes ?? 0,
        estimatedCostKrw: act.estimatedCostKrw ?? 0,
        estimatedCostNote: act.estimatedCostNote,
        transportMode: act.transportMode,
        transportDuration: act.transportDuration,
        transportCostKrw: act.transportCostKrw,
      })),
    })),
  }
}

type ProductDetailItineraryDayRow = NonNullable<ProductDetailViewRow['itineraryDays']>[number]

function itineraryDayMetaByDay(days: readonly ProductDetailItineraryDayRow[]): Map<number, ProductDetailItineraryDayRow> {
  const m = new Map<number, ProductDetailItineraryDayRow>()
  for (const d of days) {
    const k = Math.floor(Number(d.day))
    if (Number.isFinite(k) && k >= 1) m.set(k, d)
  }
  return m
}

function coalesceItineraryOrScheduleText(
  db: string | null | undefined,
  fromScheduleJson: string | null | undefined
): string | null {
  const a = typeof db === 'string' ? db.trim() : ''
  if (a) return a
  const b = typeof fromScheduleJson === 'string' ? fromScheduleJson.trim() : ''
  return b || null
}

export async function buildProductPublicDetailRenderModel(
  travelProduct: ProductDetailViewRow,
  fitMaster: FitMasterWithDays | null,
): Promise<ProductPublicDetailRenderModel> {
  const {
    departures: rawDepartures,
    rawMeta: _omitRawMeta,
    itineraryDays: _omitItineraryDays,
    publicDetailPayloadJson: _omitPayloadJson,
    publicDetailPayloadBuiltAt: _omitPayloadBuiltAt,
    ...productForDetail
  } = travelProduct
  /** include select는 `buildProductDetailDepartureSelect` — price-row·key-facts 모듈은 full `ProductDeparture` 타입 */
  const departures = (rawDepartures ?? []).filter((d) =>
    isOnOrAfterPublicBookableMinDate(d.departureDate),
  ) as ProductDeparture[]
  const publicPrices = (travelProduct.prices ?? []).filter((p) => isOnOrAfterPublicBookableMinDate(p.date))

  const publicConsumptionModuleKey = resolvePublicConsumptionModuleKey(
    travelProduct.brand?.brandKey,
    travelProduct.originSource
  )
  // REGRESSION-FREEZE[public-consumption-naeiltour]: 공개 모듈 스위치에 naeiltour — manifest
  const publicFlightManualModule = (() => {
    switch (publicConsumptionModuleKey) {
      case 'modetour':
        return flightManualModetour
      case 'verygoodtour':
        return flightManualVerygoodtour
      case 'ybtour':
        return flightManualYbtour
      case 'kyowontour':
        return flightManualKyowontour
      case 'lottetour':
        return flightManualLottetour
      case 'naeiltour':
        return flightManualNaeiltour
      default:
        return flightManualHanatour
    }
  })()

  const publicDayHotelModule = (() => {
    switch (publicConsumptionModuleKey) {
      case 'modetour':
        return dayHotelModetour
      case 'verygoodtour':
        return dayHotelVerygoodtour
      case 'ybtour':
        return dayHotelYbtour
      case 'kyowontour':
        return dayHotelKyowontour
      case 'lottetour':
        return dayHotelLottetour
      case 'naeiltour':
        return dayHotelNaeiltour
      default:
        return dayHotelHanatour
    }
  })()

  const publicPriceRowsModule = (() => {
    switch (publicConsumptionModuleKey) {
      case 'modetour':
        return priceRowsModetour
      case 'verygoodtour':
        return priceRowsVerygoodtour
      case 'ybtour':
        return priceRowsYbtour
      case 'kyowontour':
        return priceRowsKyowontour
      case 'lottetour':
        return priceRowsLottetour
      case 'naeiltour':
        return priceRowsNaeiltour
      default:
        return priceRowsHanatour
    }
  })()

  const rawParsed = parseProductRawMetaPublic(travelProduct.rawMeta ?? null)
  const structured = rawParsed?.structuredSignals

  const derivedIncludedExcluded = deriveIncludedExcludedFromRaw(
    structured?.detailBodyNormalizedRaw ?? null
  )
  const finalIncludedText =
    travelProduct.includedText && travelProduct.includedText.trim().length > 0
      ? travelProduct.includedText
      : derivedIncludedExcluded.includedItems.length > 0
        ? derivedIncludedExcluded.includedItems.join('\n')
        : null
  const finalExcludedText =
    travelProduct.excludedText && travelProduct.excludedText.trim().length > 0
      ? travelProduct.excludedText
      : derivedIncludedExcluded.excludedItems.length > 0
        ? derivedIncludedExcluded.excludedItems.join('\n')
        : null

  const itineraryDaysList = travelProduct.itineraryDays ?? []
  const scheduleArr = getScheduleFromProduct(travelProduct)
  const dayMeta = itineraryDayMetaByDay(itineraryDaysList)
  const scheduleMergedBase =
    scheduleArr.length > 0
      ? scheduleArr.map((s) => {
          const sk = Math.floor(Number(s.day))
          const iday = Number.isFinite(sk) && sk >= 1 ? dayMeta.get(sk) : undefined
          /** ItineraryDay가 비어 있으면 Product.schedule JSON에 넣어 둔 식사·숙소(모두투어 confirm)로 보조 */
          return {
            ...s,
            city: iday?.city?.trim() || null,
            // REGRESSION-FREEZE[public-hotel-display-scrub]: schedule hotelText scrub — manifest
            // no-hotel-day-render-model-1031: 무숙박(기내박·숙박 없음) 판단은 scrub 전 원문, 그 외는 scrubPublicHotelDisplayLine
            hotelText: resolvePublicScheduleDayHotelText(
              coalesceItineraryOrScheduleText(iday?.hotelText, s.hotelText),
            ),
            breakfastText: coalesceItineraryOrScheduleText(iday?.breakfastText, s.breakfastText),
            lunchText: coalesceItineraryOrScheduleText(iday?.lunchText, s.lunchText),
            dinnerText: coalesceItineraryOrScheduleText(iday?.dinnerText, s.dinnerText),
            mealSummaryText: coalesceItineraryOrScheduleText(iday?.mealSummaryText, s.mealSummaryText),
            meals: coalesceItineraryOrScheduleText(iday?.meals, s.meals),
          }
        })
      : []
  const scheduleMerged = scheduleMergedBase
  const seoItinerary: ProductJsonLdItineraryItem[] =
    scheduleMerged.length > 0
      ? scheduleMerged.flatMap((s, idx) => {
          const rawDay = Number(s.day)
          const dayNum = Number.isFinite(rawDay) && rawDay >= 1 ? Math.floor(rawDay) : idx + 1
          const fromTitle = typeof s.title === 'string' ? s.title.trim() : ''
          const descFirst =
            typeof s.description === 'string'
              ? (s.description
                  .trim()
                  .split(/\r?\n/)
                  .find((ln) => ln.trim().length > 0) ?? ''
                ).trim()
              : ''
          const title = (fromTitle || descFirst || `제${dayNum}일`).slice(0, 240).trim()
          if (!title) return []
          const cityField = (s as { city?: string | null }).city
          const city: string | null =
            typeof cityField === 'string' && cityField.trim() ? cityField.trim() : null
          const row: ProductJsonLdItineraryItem = { dayNumber: dayNum, title, city }
          return [row]
        })
      : []
  const schedule = scheduleMerged.length > 0 ? scheduleMerged : null

  const seoCoverUrl = getFinalCoverImageUrl({
    bgImageUrl: travelProduct.bgImageUrl,
    scheduleDays: scheduleMerged.length > 0 ? scheduleMerged : null,
  })
  const heroCoverCaptionFromAsset = await tryCaptionFromPublicImageUrl(seoCoverUrl)
  const heroImageSeoKeywordOverlay = resolvePublicProductHeroSeoKeywordOverlay({
    storedRegisterSeoKeywordsJson: travelProduct.publicImageHeroSeoKeywordsJson,
    storedRegisterSeoLine: travelProduct.publicImageHeroSeoLine,
    seoCaptionFromAsset: heroCoverCaptionFromAsset,
    title: travelProduct.title ?? '',
    primaryDestination: travelProduct.primaryDestination,
    destination: travelProduct.destination,
    duration: travelProduct.duration ?? null,
    originSource: travelProduct.originSource ?? '',
    country: travelProduct.country ?? null,
    countryKey: travelProduct.countryKey ?? null,
  })
  const seoProductDescription = buildPublicProductDescription({
    title: travelProduct.title ?? '',
    primaryDestination: travelProduct.primaryDestination,
    destination: travelProduct.destination,
  })

  const flightManualCorrection = publicFlightManualModule.getFlightManualCorrectionFromRawMeta(
    travelProduct.rawMeta ?? null
  )
  const structuredAny = structured as Record<string, unknown> | null
  const flightStructuredDebug = (() => {
    const fs = structuredAny?.flightStructured
    if (!fs || typeof fs !== 'object' || Array.isArray(fs)) return null
    const dbg = (fs as { debug?: { supplierBrandKey?: unknown } }).debug
    return dbg && typeof dbg === 'object' && !Array.isArray(dbg) ? dbg : null
  })()
  /** Brand 행이 비어 있어도 등록 시 파서가 남긴 supplierBrandKey 로 모두투어 directed 경로 탄다 */
  const useModetourDirectedParse =
    travelProduct.brand?.brandKey === 'modetour' || flightStructuredDebug?.supplierBrandKey === 'modetour'
  const modetourPersistedFlightStructured: FlightStructured | null = (() => {
    const fs = structuredAny?.flightStructured
    if (!fs || typeof fs !== 'object' || Array.isArray(fs)) return null
    return fs as FlightStructured
  })()
  const useYbtourHeroFlight =
    brandKeyResolvesToYbtour(travelProduct.brand?.brandKey) ||
    brandKeyResolvesToYbtour(
      typeof flightStructuredDebug?.supplierBrandKey === 'string'
        ? flightStructuredDebug.supplierBrandKey
        : null
    ) ||
    normalizeSupplierOrigin(travelProduct.originSource) === 'ybtour'
  const ybtourFlightStructuredForHeroPublic = useYbtourHeroFlight
    ? toPublicPersistedFlightStructured(modetourPersistedFlightStructured)
    : null
  /** 가격 병합 보정도 동일 조건에서만 활성(다른 공급사에는 미적용) */
  const useModetourPriceMergeContext = useModetourDirectedParse
  const useYbtourPriceMergeContext = publicConsumptionModuleKey === 'ybtour'
  const useKyowontourPriceMergeContext = publicConsumptionModuleKey === 'kyowontour'
  const useLottetourPriceMergeContext = publicConsumptionModuleKey === 'lottetour'
  const useKyowontourPublicFlightScrub = publicConsumptionModuleKey === 'kyowontour'
  const useLottetourPublicFlightScrub = publicConsumptionModuleKey === 'lottetour'
  const modetourDirectedDisplay = useModetourDirectedParse
    ? buildModetourDirectedDisplayFromStructuredBody(
        structured?.flightRaw ?? null,
        structured?.detailBodyNormalizedRaw ?? null
      ) ?? buildModetourDirectedDisplayFromFlightStructured(modetourPersistedFlightStructured)
    : null
  const pricePromoView = normalizePricePromotionViewCopy(rawParsed?.pricePromotion?.merged ?? null)
  const shoppingStopsFromDb = parseShoppingStopsJson(travelProduct.shoppingShopOptions ?? null)
  const shoppingStopsFromMeta = parseShoppingStopsJson(structured?.shoppingStops ?? null)
  const shoppingConsumption = (() => {
    const input = {
      canonical: structured?.shoppingStructured,
      legacyDbRows: shoppingStopsFromDb,
      legacyMetaRows: shoppingStopsFromMeta,
      shoppingPasteRaw:
        publicConsumptionModuleKey === 'hanatour'
          ? (structured?.shoppingPasteRaw ?? null)
          : undefined,
    }
    switch (publicConsumptionModuleKey) {
      case 'modetour':
        return publicConsumptionModetour.resolveShoppingConsumption(input)
      case 'verygoodtour':
        return publicConsumptionVerygoodtour.resolveShoppingConsumption(input)
      case 'ybtour':
        return publicConsumptionYbtour.resolveShoppingConsumption(input)
      case 'kyowontour':
        return publicConsumptionKyowontour.resolveShoppingConsumption(input)
      case 'lottetour':
        return publicConsumptionLottetour.resolveShoppingConsumption(input)
      case 'naeiltour':
        return publicConsumptionNaeiltour.resolveShoppingConsumption(input)
      default:
        return publicConsumptionHanatour.resolveShoppingConsumption(input)
    }
  })()
  const optionalConsumption = (() => {
    const input = {
      canonical: structured?.optionalToursStructuredCanonical,
      legacyOptionalToursStructured: travelProduct.optionalToursStructured ?? null,
    }
    switch (publicConsumptionModuleKey) {
      case 'modetour':
        return publicConsumptionModetour.resolveOptionalToursConsumption(input)
      case 'verygoodtour':
        return publicConsumptionVerygoodtour.resolveOptionalToursConsumption(input)
      case 'ybtour':
        return publicConsumptionYbtour.resolveOptionalToursConsumption(input)
      case 'kyowontour':
        return publicConsumptionKyowontour.resolveOptionalToursConsumption(input)
      case 'lottetour':
        return publicConsumptionLottetour.resolveOptionalToursConsumption(input)
      case 'naeiltour':
        return publicConsumptionNaeiltour.resolveOptionalToursConsumption(input)
      default:
        return publicConsumptionHanatour.resolveOptionalToursConsumption(input)
    }
  })()
  /** 수동 `hotelSummaryRaw` 경로 제외 — 본문 `hotelInfoRaw`·구조화·일정만 소비 결정에 사용 */
  const hotelConsumption = (() => {
    const input = {
      canonical: structured?.hotelStructured,
      legacyStructuredPlans: structured?.dayHotelPlans ?? null,
      hasLegacyNarrativeFallback: Boolean((structured?.hotelInfoRaw ?? '').trim()),
    }
    switch (publicConsumptionModuleKey) {
      case 'modetour':
        return publicConsumptionModetour.resolveHotelConsumption(input)
      case 'verygoodtour':
        return publicConsumptionVerygoodtour.resolveHotelConsumption(input)
      case 'ybtour':
        return publicConsumptionYbtour.resolveHotelConsumption(input)
      case 'kyowontour':
        return publicConsumptionKyowontour.resolveHotelConsumption(input)
      case 'lottetour':
        return publicConsumptionLottetour.resolveHotelConsumption(input)
      case 'naeiltour':
        return publicConsumptionNaeiltour.resolveHotelConsumption(input)
      default:
        return publicConsumptionHanatour.resolveHotelConsumption(input)
    }
  })()

  /** 항공 enrich: 모두투어 본문 파서·leg 병합은 brand/debug로만 켬 — 타 공급사 자동 적용 금지 */
  const flightStructured = structured
    ? {
        airlineName: modetourDirectedDisplay?.airlineName ?? structured.airlineName ?? null,
        departureSegmentText:
          modetourDirectedDisplay?.departureLine ?? structured.departureSegmentText ?? null,
        returnSegmentText: modetourDirectedDisplay?.returnLine ?? structured.returnSegmentText ?? null,
        routeRaw: structured.routeRaw ?? null,
        flightRaw: structured.flightRaw ?? null,
        detailBodyNormalizedRaw: structured.detailBodyNormalizedRaw ?? null,
        outboundFlightNo: structured.outboundFlightNo ?? null,
        inboundFlightNo: structured.inboundFlightNo ?? null,
        departureDateTimeRaw: structured.departureDateTimeRaw ?? null,
        arrivalDateTimeRaw: structured.arrivalDateTimeRaw ?? null,
        useModetourStructuredFlightLegs: useModetourDirectedParse,
        modetourPersistedFlightStructured: useModetourDirectedParse ? modetourPersistedFlightStructured : null,
      }
    : null
  const parsedFlightExposurePolicy = (() => {
    const fs = structuredAny?.flightStructured
    if (!fs || typeof fs !== 'object' || Array.isArray(fs)) return null
    const debug = (fs as { debug?: { exposurePolicy?: unknown } }).debug
    const ep = debug?.exposurePolicy
    return ep === 'public_full' || ep === 'public_limited' || ep === 'admin_only' ? ep : null
  })()
  // 항공 표시 정책: 관리자 확정값(rawMeta.structuredSignals.flightAdminJson) 우선,
  // 없으면 본문/출발행 자동 추출(legacy parsed) fallback.
  const adminFlightRaw =
    getFlightAdminJsonFromRawMeta(travelProduct.rawMeta ?? null) ??
    ((travelProduct as { flightAdminJson?: string | null }).flightAdminJson ?? null)
  const adminFlightProfile = parseFlightAdminJson(adminFlightRaw)
  const flightDisplayPolicy = resolveFlightDisplayPolicy(adminFlightProfile)
  const verygoodtourPublicRowFactsOnly =
    travelProduct.brand?.brandKey === 'verygoodtour' ||
    flightStructuredDebug?.supplierBrandKey === 'verygoodtour'
  const verygoodFlightStructuredForPublic = verygoodtourPublicRowFactsOnly
    ? toPublicPersistedFlightStructured(modetourPersistedFlightStructured)
    : null

  // REGRESSION-FREEZE[airline-code-follow-departure]: 대표 항공사 = 출발 회차 항공사 집계(표시 전용, Product.airline 원문 유지) — vitest
  const productAirlineForDisplay = resolveProductAirlineFromDeparturesForDisplay(travelProduct.airline ?? null, departures)
  const baseFactsByDate = departures.length > 0 ? buildDepartureKeyFactsMap(departures) : {}
  const departureKeyFactsByDepartureId =
    departures.length > 0 ? buildDepartureKeyFactsByDepartureId(departures) : undefined
  // REGRESSION-FREEZE[rep-departure-future-1031]: 다른(지난) 출발 회차에서 수집한 대표 항공 스냅샷은
  // 항공사/편명 계열이 다른 회차에 덮어쓰지 않는다 — 회차 자체 값만(추정 금지). 오늘 날짜와 무관한 판단.
  const representativeFlightSnapshot = resolveRepresentativeFlightSnapshot({
    structuredSignals: structuredAny,
    flightManualCorrection,
    originCode: travelProduct.originCode ?? null,
  })
  const flightSnapshotExcludedDateKeys = new Set<string>()
  const flightSnapshotExcludedDepartureIds = new Set<string>()
  for (const d of departures) {
    const ymd =
      d.departureDate instanceof Date
        ? d.departureDate.toISOString().slice(0, 10)
        : String(d.departureDate ?? '').slice(0, 10) || null
    if (
      !snapshotAppliesToDeparture(representativeFlightSnapshot, {
        ymd,
        carrierName: d.carrierName ?? null,
        outboundFlightNo: d.outboundFlightNo ?? null,
      })
    ) {
      if (ymd) flightSnapshotExcludedDateKeys.add(ymd)
      flightSnapshotExcludedDepartureIds.add(String(d.id))
    }
  }
  const enrichedFactsByDate =
    departures.length > 0
      ? verygoodtourPublicRowFactsOnly
        ? baseFactsByDate
        : enrichDepartureKeyFactsMapForDisplay(
            baseFactsByDate,
            flightStructured,
            productAirlineForDisplay
          )
      : undefined
  const parsedFactsByDate =
    enrichedFactsByDate && flightSnapshotExcludedDateKeys.size > 0
      ? Object.fromEntries(
          Object.entries(enrichedFactsByDate).map(([dateKey, f]) => {
            if (!flightSnapshotExcludedDateKeys.has(dateKey) || !baseFactsByDate[dateKey]) return [dateKey, f]
            const own = enrichDepartureKeyFactsMapForDisplay(
              { [dateKey]: baseFactsByDate[dateKey]! },
              null,
              productAirlineForDisplay
            )[dateKey]
            return [dateKey, { ...(own ?? baseFactsByDate[dateKey]!), flightSnapshotExcluded: true }]
          })
        )
      : enrichedFactsByDate
  if (departureKeyFactsByDepartureId && flightSnapshotExcludedDepartureIds.size > 0) {
    for (const id of flightSnapshotExcludedDepartureIds) {
      const f = departureKeyFactsByDepartureId[id]
      if (f) departureKeyFactsByDepartureId[id] = { ...f, flightSnapshotExcluded: true }
    }
  }
  const adminFactsTemplate =
    adminFlightProfile != null
      ? buildKeyFactsFromAdminProfile(adminFlightProfile, productAirlineForDisplay)
      : null
  let departureKeyFactsByDate =
    departures.length === 0
      ? undefined
      : flightDisplayPolicy === 'admin_only' && adminFactsTemplate != null
        ? Object.fromEntries(
            Object.keys(baseFactsByDate).map((dateKey) => {
              const parsedRow = parsedFactsByDate?.[dateKey]
              const merged =
                parsedRow != null
                  ? mergeAdminDepartureFactsWithParsedLegs(adminFactsTemplate, parsedRow)
                  : adminFactsTemplate
              return [
                dateKey,
                {
                  ...merged,
                  meetingSummary: baseFactsByDate[dateKey]?.meetingSummary ?? merged.meetingSummary ?? null,
                },
              ]
            })
          )
        : flightDisplayPolicy === 'suppress_no_parsed'
          ? Object.fromEntries(
              Object.keys(baseFactsByDate).map((dateKey) => [
                dateKey,
                {
                  airline:
                    adminFactsTemplate?.airline ??
                    baseFactsByDate[dateKey]?.airline ??
                    productAirlineForDisplay ??
                    null,
                  outbound: null,
                  inbound: null,
                  outboundSummary: null,
                  inboundSummary: null,
                  meetingSummary: baseFactsByDate[dateKey]?.meetingSummary ?? null,
                },
              ])
            )
          : parsedFactsByDate

  if (useModetourDirectedParse && departureKeyFactsByDate) {
    departureKeyFactsByDate = Object.fromEntries(
      Object.entries(departureKeyFactsByDate).map(([dateKey, facts]) => [
        dateKey,
        sanitizeModetourPublicDepartureKeyFacts(facts),
      ])
    )
  }
  if (useKyowontourPublicFlightScrub && departureKeyFactsByDate) {
    departureKeyFactsByDate = Object.fromEntries(
      Object.entries(departureKeyFactsByDate).map(([dateKey, facts]) => [
        dateKey,
        sanitizeKyowontourPublicDepartureKeyFacts(facts),
      ])
    )
  }
  if (useLottetourPublicFlightScrub && departureKeyFactsByDate) {
    departureKeyFactsByDate = Object.fromEntries(
      Object.entries(departureKeyFactsByDate).map(([dateKey, facts]) => [
        dateKey,
        sanitizeLottetourPublicDepartureKeyFacts(facts),
      ])
    )
  }

  /** 가격: 본문 라벨 추출 보강·날짜별 아동/유아 후처리는 모두투어 컨텍스트에서만 (타 공급사 공통화 금지) */
  const priceTableRawTrim = structured?.priceTableRawText?.trim() ?? ''
  const modetourLabelPriceExtract =
    useModetourPriceMergeContext && priceTableRawTrim
      ? extractProductPriceTableByLabels(priceTableRawTrim)
      : null
  const productPriceTableForMerge = useModetourPriceMergeContext
    ? mergeProductPriceTableWithLabelExtract(structured?.productPriceTable ?? null, modetourLabelPriceExtract) ??
      structured?.productPriceTable ??
      null
    : structured?.productPriceTable ?? null

  const optionalToursPasteRawPublic =
    typeof structuredAny?.optionalToursPasteRaw === 'string' && structuredAny.optionalToursPasteRaw.trim()
      ? structuredAny.optionalToursPasteRaw.trim()
      : null
  const shoppingPasteRawPublic =
    typeof structuredAny?.shoppingPasteRaw === 'string' && structuredAny.shoppingPasteRaw.trim()
      ? structuredAny.shoppingPasteRaw.trim()
      : null

  const verygoodAirtelListing = isVerygoodAirtelListing(
    travelProduct.listingKind,
    travelProduct.productType,
  )

  /** 참좋은 패키지: 출발 행 성인가 SSOT. 자유여행(airtel): 본문 연령별 표 SSOT. */
  const verygoodPriceTableForStickyMerge = verygoodPublicMergePriceTable(
    verygoodAirtelListing,
    structured?.productPriceTable ?? null,
    productPriceTableForMerge,
  )

  const mergedPriceRows = publicPriceRowsModule.mergeProductPriceRowsWithBodyPriceTable(
    departures.length > 0
      ? publicPriceRowsModule.productDeparturesToProductPriceRows(departures)
      : publicPrices.map((p) => {
          const dateStr = toDepartureDateYmd(p.date)
          const adultPx = p.adult ?? 0
          const childBedPx = p.childBed != null ? p.childBed : null
          const childNoBedPx = p.childNoBed != null ? p.childNoBed : null
          const infantPx = p.infant != null ? p.infant : null
          return {
            id: p.id,
            productId: p.productId,
            date: dateStr,
            adult: adultPx,
            childBed: childBedPx,
            childNoBed: childNoBedPx,
            infant: infantPx,
            localPrice: p.localPrice,
            priceGap: p.priceGap,
            priceAdult: adultPx,
            priceChildWithBed: childBedPx,
            priceChildNoBed: childNoBedPx,
            priceInfant: infantPx,
          }
        }),
    verygoodPriceTableForStickyMerge,
    useModetourPriceMergeContext
      ? { modetourVaryingAdultChildLinkage: true }
      : useYbtourPriceMergeContext
        ? { ybtourVaryingAdultChildLinkage: true }
        : useKyowontourPriceMergeContext
          ? { kyowontourVaryingAdultChildLinkage: true }
          : useLottetourPriceMergeContext
            ? { lottetourVaryingAdultChildLinkage: true }
            : undefined
  )
  let priceRowsForPublic = Array.isArray(mergedPriceRows) ? mergedPriceRows : []

  // REGRESSION-FREEZE[product-adult-only-2030]: public rows strip child/infant — manifest
  const adultOnly2030 = isProductAdultOnly2030({
    title: travelProduct.title,
    rawTitle: travelProduct.rawTitle,
    sportsThemeTag: travelProduct.sportsThemeTag,
  })
  if (adultOnly2030) {
    priceRowsForPublic = stripAdultOnly2030PriceRows(priceRowsForPublic)
  }

  if (isAirHotelProduct({ listingKind: travelProduct.listingKind, productType: travelProduct.productType })) {
    /** 자유여행: 출발 달력·ProductPrice 행이 비어도 본문 연령별 표·priceFrom으로 견적 SSOT 보강 */
    const fallbackDate =
      (departures[0]?.departureDate != null ? toDepartureDateYmd(departures[0].departureDate) : '') ||
      mergedPriceRows[0]?.date?.slice(0, 10) ||
      new Date().toISOString().slice(0, 10)
    priceRowsForPublic = backfillVerygoodAirtelPublicPriceRows(
      priceRowsForPublic,
      structured?.productPriceTable ?? productPriceTableForMerge ?? null,
      {
        productId: travelProduct.id,
        priceFrom: travelProduct.priceFrom,
        fallbackDateYmd: fallbackDate,
      },
    )
    priceRowsForPublic = enrichPriceRowsWithProductRemainingSeats(
      priceRowsForPublic,
      structured?.remainingSeatsCount ?? null,
    )
  }

  const verygoodPublicRepRow =
    verygoodtourPublicRowFactsOnly && priceRowsForPublic.length > 0
      ? pickVerygoodPublicDefaultDepartureRow(
          priceRowsForPublic as Array<{ date: string; id: string; status?: string }>
        )
      : null
  const verygoodPublicRepCarrier =
    verygoodPublicRepRow && departures.length > 0
      ? departures.find((d) => String(d.id) === String(verygoodPublicRepRow.id))?.carrierName?.trim() ?? null
      : null
  const verygoodPublicRepDeparture =
    verygoodtourPublicRowFactsOnly && verygoodPublicRepRow && departures.length > 0
      ? departures.find((d) => String(d.id) === String(verygoodPublicRepRow.id)) ?? null
      : null
  const verygoodPublicDurationFromRepRow =
    verygoodPublicRepDeparture != null
      ? verygoodDurationLabelFromDepartureAtPair(
          verygoodPublicRepDeparture.outboundDepartureAt,
          verygoodPublicRepDeparture.inboundArrivalAt
        )
      : null
  const verygoodPublicPriceFromRepRow =
    verygoodPublicRepRow != null ? getPriceAdult(verygoodPublicRepRow as never) : null

  const resolvedPriceFrom =
    verygoodtourPublicRowFactsOnly && verygoodPublicPriceFromRepRow != null && verygoodPublicPriceFromRepRow > 0
      ? verygoodPublicPriceFromRepRow
      : travelProduct.priceFrom ?? null

  const meetingPublic = resolveOperationalMeetingDisplay(
    pickPrimaryAirlineNameForOperationalMeeting({
      departureCarrierFirst:
        verygoodtourPublicRowFactsOnly && verygoodPublicRepDeparture?.carrierName?.trim()
          ? verygoodPublicRepDeparture.carrierName.trim()
          : departures[0]?.carrierName ?? null,
      structuredAirlineName: (structured?.airlineName as string | undefined) ?? null,
      productAirline: travelProduct.airline ?? null,
    }),
    {
      // 인천공항 터미널은 출발 회차 항공사(+출발일)별로 판정 — 대표 1곳만 보여 주면 다른 항공사 출발일 고객이 오안내된다.
      carriers: (verygoodtourPublicRowFactsOnly && verygoodPublicRepDeparture
        ? [verygoodPublicRepDeparture]
        : departures
      ).map((d) => ({
        // 공개 표시명(공동운항 접미 포함)으로 판정 — 판매 항공사로 터미널을 단정하지 않음
        name: resolveDepartureRowAirlineForDisplay(d) ?? d.carrierName ?? null,
        date: d.departureDate ?? null,
      })),
      // 지방출발·김포(GMP)는 인천공항 터미널을 안내하지 않는다(사장님 2026-12-04 17:47).
      localDeparture: shouldSuppressIcnTerminalGuide({
        airportLabel: travelProduct.departureAirportLabel,
        title: travelProduct.title,
        departureAirports: departures.map((d) => d.outboundDepartureAirport ?? null),
      }) || homeDepartureAirportDisplayText(travelProduct.departureAirportLabel) != null,
    }
  )

  const routeMap = buildPublicRouteMapView(travelProduct.rawMeta ?? null)

  // REGRESSION-FREEZE[hero-departure-code-1031]: 히어로 코드 = 가장 가까운 판매 중 같은 상품 출발 회차 코드(표시 전용)
  const heroOriginCodeDisplay = resolveHeroDepartureCodeForDisplay({
    originCode: travelProduct.originCode ?? null,
    departures: departures.map((d) => ({
      ymd:
        d.departureDate instanceof Date
          ? d.departureDate.toISOString().slice(0, 10)
          : String(d.departureDate ?? '').slice(0, 10),
      code: (d as { supplierDepartureCodeCandidate?: string | null }).supplierDepartureCodeCandidate ?? null,
      statusRaw: d.statusRaw ?? null,
    })),
    todayYmd: kstTodayYmdForRepresentative(),
  })
  const viewProduct: TravelProduct = {
    ...productForDetail,
    heroOriginCodeDisplay,
    routeMap,
    includedText: finalIncludedText,
    excludedText: finalExcludedText,
    airline: (() => {
      const vgPublic =
        verygoodtourPublicRowFactsOnly &&
        flightDisplayPolicy !== 'admin_only' &&
        flightDisplayPolicy !== 'suppress_no_parsed'
      const raw = (() => {
        if (!vgPublic) return productAirlineForDisplay
        if (verygoodPublicRepCarrier) return verygoodPublicRepCarrier
        return productAirlineForDisplay
      })()
      return useModetourDirectedParse
        ? sanitizeModetourPublicProductAirlineLine(raw) ?? raw
        : useKyowontourPublicFlightScrub
          ? sanitizeKyowontourPublicProductAirlineLine(raw) ?? raw
          : useLottetourPublicFlightScrub
            ? sanitizeLottetourPublicProductAirlineLine(raw) ?? raw
            : raw
    })(),
    // REGRESSION-FREEZE[public-card-no-kr-departure-place]: payload dest scrub — manifest
    destination: scrubKrDepartureFromPlaceLabel(travelProduct.destination) || '',
    // plan-b-v6: 상세 노출도 디스플레이 클린 (DB 원문 유지, 저장 없음)
    // REGRESSION-FREEZE[public-title-meta-display-clean]: 탭·공유 제목과 같은 함수 — manifest
    title: resolvePublicProductDisplayFullTitle(travelProduct.title),
    duration:
      verygoodtourPublicRowFactsOnly && verygoodPublicDurationFromRepRow
        ? verygoodPublicDurationFromRepRow
        : travelProduct.duration ?? '',
    counselingNotes: parseCounselingNotes(travelProduct.counselingNotes),
    criticalExclusions: travelProduct.criticalExclusions ?? null,
    productType: travelProduct.productType ?? null,
    airportTransferType: travelProduct.airportTransferType ?? null,
    // Temporary compatibility fallback:
    // canonical optionalToursStructuredCanonical -> legacy Product.optionalToursStructured
    optionalToursStructured: optionalConsumption.value,
    optionalTourNoticeRaw: structured?.optionalTourNoticeRaw ?? null,
    optionalTourNoticeItems: structured?.optionalTourNoticeItems ?? [],
    optionalTourDisplayNoticeFinal: structured?.optionalTourDisplayNoticeFinal ?? null,
    optionalToursPasteRaw: optionalToursPasteRawPublic,
    shoppingPasteRaw: shoppingPasteRawPublic,
    // REGRESSION-FREEZE[supplier-product-fact-ssot]: 공개 쇼핑횟수 = Product 스칼라 우선 — manifest
    shoppingVisitCountTotal:
      travelProduct.shoppingVisitCountTotal ?? structured?.shoppingVisitCount ?? null,
    shoppingNoticeRaw: structured?.shoppingNoticeRaw ?? travelProduct.shoppingCustomsNoticeRaw ?? null,
    shoppingStopsStructured: shoppingConsumption.value.length > 0 ? shoppingConsumption.value : null,
    freeTimeSummaryText: structured?.freeTimeSummaryText ?? null,
    hasFreeTime: structured?.hasFreeTime ?? null,
    // REGRESSION-FREEZE[supplier-product-fact-ssot]: 공개 옵션 유무 = Product 스칼라 — manifest
    hasOptionalTours: travelProduct.hasOptionalTours ?? null,
    pricePromotionView: pricePromoView,
    benefitSummary:
      normalizePromotionMarketingCopy(travelProduct.benefitSummary) ?? travelProduct.benefitSummary ?? null,
    highlightPoints: travelProduct.highlightPoints
      ? decodePublicHtmlEntities(travelProduct.highlightPoints)
      : null,
    highlightPointsRaw: travelProduct.highlightPointsRaw
      ? decodePublicHtmlEntities(travelProduct.highlightPointsRaw)
      : null,
    promotionLabelsRaw:
      normalizePromotionMarketingCopy(travelProduct.promotionLabelsRaw) ??
      travelProduct.promotionLabelsRaw ??
      null,
    priceFrom: resolvedPriceFrom,
    priceCurrency: travelProduct.priceCurrency ?? null,
    departureKeyFactsByDate,
    departureKeyFactsByDepartureId,
    // 관리자 확정 항공이 있으면 자동 파싱 본문값으로 덮어쓰지 않도록 병합 소스를 차단.
    // persisted 모두투어 leg 스냅샷은 debug·modetourParseTrace 등 내부 필드 포함 → 공개용만 통과.
    flightStructured:
      flightDisplayPolicy === 'legacy_parsed'
        ? sanitizeFlightStructuredBodyForPublic(verygoodFlightStructuredForPublic ?? flightStructured)
        : null,
    hotelSummaryRaw: travelProduct.hotelSummaryRaw ?? null,
    // REGRESSION-FREEZE[public-hotel-display-scrub]: payload 호텔 scrub — manifest
    hotelSummaryText: (() => {
      const raw = travelProduct.hotelSummaryText ?? structured?.hotelSummaryText ?? null
      return scrubPublicHotelDisplayLine(raw) ?? null
    })(),
    hotelNames: scrubPublicHotelNameList(structured?.hotelNames ?? null),
    dayHotelPlans: (() => {
      const plans = publicDayHotelModule.resolveDayHotelPlansForPublic(
        hotelConsumption.value,
        structured?.hotelInfoRaw ?? null,
        null,
        schedule
      )
      if (plans.length === 0) return null
      return plans.map((p) => ({
        ...p,
        hotels: scrubPublicHotelNameList(p.hotels ?? []),
        raw: scrubPublicHotelDisplayLine(p.raw) ?? undefined,
      }))
    })(),
    hotelInfoRaw: structured?.hotelInfoRaw ?? null,
    hotelStatusText: structured?.hotelStatusText ?? null,
    hotelNoticeRaw: structured?.hotelNoticeRaw ?? null,
    priceTableRawText: structured?.priceTableRawText ?? null,
    primaryRegion: travelProduct.primaryRegion ?? null,
    airtelHotelInfoJson: travelProduct.airtelHotelInfoJson ?? null,
    flightAdminJson: adminFlightRaw,
    schedule,
    // 출발일/가격 행: ProductDeparture가 있으면 SSOT(스케줄러·재수집은 출발행 기준). 없을 때만 ProductPrice 레거시 fallback.
    prices: priceRowsForPublic,
    optionalTours: (travelProduct as { optionalTours?: { id: string; name: string; priceUsd: number; duration: string | null; waitPlaceIfNotJoined: string | null }[] }).optionalTours?.map((o) => ({
      id: o.id,
      name: o.name,
      priceUsd: o.priceUsd,
      duration: o.duration ?? '',
      waitPlaceIfNotJoined: o.waitPlaceIfNotJoined ?? '',
    })) ?? [],
    shoppingCount: (travelProduct as { shoppingCount?: number | null }).shoppingCount ?? null,
    shoppingItems: (travelProduct as { shoppingItems?: string | null }).shoppingItems ?? null,
    reservationNoticeRaw: travelProduct.reservationNoticeRaw ?? null,
    /** 꼭 알아야 할 사항: structured `mustKnowItems`만 공개 소비. `reservationNoticeRaw`는 이 축에서 쓰지 않음(다른 용도·레거시만 DB 유지 가능). */
    mustKnowItems: normalizeMustKnowItems(structured?.mustKnowItems),
    singleRoomSurchargeDisplayText: structured?.singleRoomSurchargeDisplayText ?? null,
    singleRoomSurchargeAmount: structured?.singleRoomSurchargeAmount ?? null,
    singleRoomSurchargeCurrency: structured?.singleRoomSurchargeCurrency ?? null,
    minimumDepartureCount: structured?.minimumDepartureCount ?? travelProduct.minimumDepartureCount ?? null,
    minimumDepartureText: structured?.minimumDepartureText ?? travelProduct.minimumDepartureText ?? null,
    isDepartureGuaranteed: structured?.isDepartureGuaranteed ?? travelProduct.isDepartureGuaranteed ?? null,
    currentBookedCount: structured?.currentBookedCount ?? travelProduct.currentBookedCount ?? null,
    remainingSeatsCount: structured?.remainingSeatsCount ?? null,
    departureStatusText: structured?.departureStatusText ?? travelProduct.departureStatusText ?? null,
    meetingInfoRaw: meetingPublic.meetingInfoRaw,
    meetingPlaceRaw: meetingPublic.meetingPlaceRaw,
    meetingFallbackText: meetingPublic.meetingFallbackText,
    flightExposurePolicy:
      flightDisplayPolicy === 'legacy_parsed'
        ? parsedFlightExposurePolicy ?? 'public_full'
        : flightDisplayPolicy === 'suppress_no_parsed'
          ? 'admin_only'
          : 'public_full',
    flightManualCorrection,
    applyFlightManualCorrectionOverlay: publicFlightManualModule.flightManualCorrectionHasActiveFinal(
      flightManualCorrection
    ),
    // REGRESSION-FREEZE[public-card-no-kr-departure-place]: payload primaryDestination scrub — manifest
    primaryDestination: scrubKrDepartureFromPlaceLabel(travelProduct.primaryDestination) || null,
    listingKind: travelProduct.listingKind ?? null,
    departureAirportLabelDisplay: homeDepartureAirportDisplayText(travelProduct.departureAirportLabel),
    // REGRESSION-FREEZE[local-departure-display-prefix]: 지방출발 머리말(태그 SSOT, 제목 추론 금지) — manifest
    localDepartureDisplayTags: resolveDisplayLocalDepartureTags(travelProduct),
    sportsThemeTag: Array.isArray(travelProduct.sportsThemeTag) ? travelProduct.sportsThemeTag : [],
    adultOnly2030,
    infantAgeRuleText: structured?.infantAgeRuleText ?? null,
    childAgeRuleText: structured?.childAgeRuleText ?? null,
    bgImageSource: travelProduct.bgImageSource ?? null,
    bgImageIsGenerated: travelProduct.bgImageIsGenerated ?? false,
    bgImagePhotographer: travelProduct.bgImagePhotographer ?? null,
    bgImageSourceUrl: travelProduct.bgImageSourceUrl ?? null,
    /** schedule 캡션 없을 때 image_assets(public_url 일치) seo_title/title/alt 로 히어로 보강 */
    heroCoverCaptionFromAsset,
    /** 히어로 이미지 내부 좌측 SEO 키워드 전용(캡션 파이프라인과 분리) */
    heroImageSeoKeywordOverlay,
    ...(useModetourPriceMergeContext
      ? {
          modetourStickyLocalPayLine: formatModetourStickyLocalPayPerPersonLine(
            travelProduct.mandatoryLocalFee ?? null,
            travelProduct.mandatoryCurrency ?? null
          ),
        }
      : useKyowontourPriceMergeContext
        ? {
            modetourStickyLocalPayLine: formatKyowontourStickyLocalPayPerPersonLine(
              travelProduct.mandatoryLocalFee ?? null,
              travelProduct.mandatoryCurrency ?? null
            ),
          }
        : useLottetourPriceMergeContext
          ? {
              modetourStickyLocalPayLine: formatLottetourStickyLocalPayPerPersonLine(
                travelProduct.mandatoryLocalFee ?? null,
                travelProduct.mandatoryCurrency ?? null
              ),
            }
          : {}),
  }
  assertNoInternalMetaLeak(viewProduct, '/products/[id]')

  const product = viewProduct

  const productType = travelProduct.productType ?? ''
  const isAirHotel = isAirHotelProduct({
    listingKind: travelProduct.listingKind,
    productType,
  })
  const isAirHotelItineraryView = isAirHotel
  const isPackageItineraryBody = ['travel', 'private', 'semi'].includes(productType)
  const isPrivateOrSemi = productType === 'private' || productType === 'semi'

  const travelScopeLabel =
    travelProduct.travelScope === 'overseas'
      ? '해외여행'
      : travelProduct.travelScope === 'domestic'
        ? '국내여행'
        : null
  const travelScopeHref = travelProduct.travelScope === 'overseas' ? '/travel/overseas' : '/products'

  const seoProductPath = publicProductPath({
    id: travelProduct.id,
    slug: travelProduct.slug ?? null,
  })
  const buildSeoBundle = (offers: ProductJsonLdAggregateOffer | null): ProductPublicDetailSeoBundle => ({
    coverUrl: seoCoverUrl ?? '',
    productDescription: seoProductDescription,
    productPath: seoProductPath,
    offers,
    breadcrumbItems: [
      { position: 1, name: '홈', item: absoluteUrl('/') },
      ...(travelScopeLabel
        ? [{ position: 2, name: travelScopeLabel, item: absoluteUrl(travelScopeHref) }]
        : []),
      {
        position: travelScopeLabel ? 3 : 2,
        name: travelProduct.title ?? '상품',
        item: absoluteUrl(seoProductPath),
      },
    ],
    itinerary: seoItinerary.length > 0 ? seoItinerary : null,
  })

  if (isAirHotelItineraryView) {
    // REGRESSION-FREEZE[departure-onsale-import-filter]: air-hotel band excludes 마감 — keep 대기예약 — manifest
    const bookableRows = priceRowsForPublic.filter((r) => isDepartureRowPublicBookable(r))
    const lowestAdultPrice = bookableRows.length > 0 ? Math.min(...bookableRows.map((r) => r.priceAdult)) : 0
    const highestAdultPrice = bookableRows.length > 0 ? Math.max(...bookableRows.map((r) => r.priceAdult)) : 0
    const sortedByDate = [...priceRowsForPublic].sort((a, b) => a.date.localeCompare(b.date))
    const departureDateFrom = sortedByDate[0]?.date ?? ''
    const departureDateTo = sortedByDate[sortedByDate.length - 1]?.date ?? ''
    const firstBookable = bookableRows[0]
    const minPaxFromDepartures = (() => {
      let min: number | null = null
      for (const d of departures) {
        const p = d.minPax
        if (p != null && p > 0) min = min == null ? p : Math.min(min, p)
      }
      return min
    })()
    const masterArg =
      isAirHotel && fitMaster && fitMaster.status === 'published' ? mapFitMasterForItinerary(fitMaster) : null
    const computedTotalDays = getProductTotalDays(travelProduct, masterArg?.totalDays)
    const priceInfo = {
      departureDateFrom,
      departureDateTo,
      lowestAdultPrice,
      highestAdultPrice,
      infantPrice: firstBookable?.priceInfant ?? null,
      childBedPrice: firstBookable?.priceChildWithBed ?? lowestAdultPrice,
      minPaxPerDeparture:
        minPaxFromDepartures ??
        travelProduct.minimumDepartureCount ??
        structured?.minimumDepartureCount ??
        null,
      totalDays: computedTotalDays,
    }

    const pricedDepartures = departures.filter((d) => d.adultPrice != null && d.adultPrice > 0)
    let seoOffers: ProductJsonLdAggregateOffer | null = null
    if (pricedDepartures.length > 0) {
      const prices = pricedDepartures.map((d) => d.adultPrice as number)
      const dates = pricedDepartures
        .map((d) => d.departureDate)
        .sort((a, b) => toDepartureDateYmd(a).localeCompare(toDepartureDateYmd(b)))
      seoOffers = {
        lowPrice: Math.min(...prices),
        highPrice: Math.max(...prices),
        offerCount: pricedDepartures.length,
        availability: 'InStock',
        validFrom: toDepartureDateYmd(dates[0]),
        priceValidUntil: toDepartureDateYmd(dates[dates.length - 1]),
      }
    }

    return {
      variant: 'air-hotel',
      viewProduct: product,
      priceRowsForPublic,
      priceInfo,
      masterArg,
      adminFlightRaw,
      heroImageSeoKeywordOverlay,
      travelProductScalars: {
        id: travelProduct.id,
        originSource: travelProduct.originSource ?? '',
        originCode: travelProduct.originCode ?? '',
        bgImageUrl: travelProduct.bgImageUrl ?? null,
        bgImagePhotographer: travelProduct.bgImagePhotographer ?? null,
        bgImageSourceUrl: travelProduct.bgImageSourceUrl ?? null,
        bgImagePlaceName: travelProduct.bgImagePlaceName ?? null,
        bgImageRehostSearchLabel: travelProduct.bgImageRehostSearchLabel ?? null,
        airtelHotelInfoJson: travelProduct.airtelHotelInfoJson ?? null,
        duration: travelProduct.duration ?? null,
        travelScope: travelProduct.travelScope === 'domestic' ? 'domestic' : 'overseas',
        listingKind: travelProduct.listingKind ?? null,
        airportTransferType: travelProduct.airportTransferType ?? null,
        productType,
      },
      seo: buildSeoBundle(seoOffers),
      registrationStatus: travelProduct.registrationStatus,
    }
  }

  if (isPackageItineraryBody) {
    assertNoInternalMetaLeak(viewProduct, '/products/[id] package-itinerary')
  }

  const viewProductForRender = tryApplyVerygoodPublicProductSerializedPatch(
    publicConsumptionModuleKey,
    viewProduct,
  )
  const ybtourPayloadSlimEligible =
    publicConsumptionModuleKey === 'ybtour' && travelProduct.listingKind !== 'air_hotel_free'
  const ybtourDetailProduct =
    ybtourPayloadSlimEligible && ybtourFlightStructuredForHeroPublic
      ? { ybtourFlightStructuredForHero: ybtourFlightStructuredForHeroPublic }
      : null
  const showEsimCrossSell = travelProduct.travelScope === 'overseas'

  const pricedDepartures = departures.filter((d) => d.adultPrice != null && d.adultPrice > 0)
  const isSoldOutPriced = (d: (typeof departures)[number]) =>
    isDepartureSoldOut({
      adult: d.adultPrice,
      seatCount: d.seatCount,
      seatsStatusRaw: d.seatsStatusRaw,
      statusRaw: d.statusRaw,
    })
  const soldOutPricedCount = pricedDepartures.filter(isSoldOutPriced).length

  let seoOffers: ProductJsonLdAggregateOffer | null = null
  if (pricedDepartures.length > 0) {
    const prices = pricedDepartures.map((d) => d.adultPrice as number)
    const dates = pricedDepartures
      .map((d) => d.departureDate)
      .sort((a, b) => toDepartureDateYmd(a).localeCompare(toDepartureDateYmd(b)))
    let availability: 'InStock' | 'LimitedAvailability' | 'SoldOut' = 'InStock'
    if (soldOutPricedCount === pricedDepartures.length) availability = 'SoldOut'
    else if (soldOutPricedCount * 2 >= pricedDepartures.length) availability = 'LimitedAvailability'
    seoOffers = {
      lowPrice: Math.min(...prices),
      highPrice: Math.max(...prices),
      offerCount: pricedDepartures.length,
      availability,
      validFrom: toDepartureDateYmd(dates[0]),
      priceValidUntil: toDepartureDateYmd(dates[dates.length - 1]),
    }
  } else if (resolvedPriceFrom != null && resolvedPriceFrom > 0) {
    seoOffers = {
      lowPrice: resolvedPriceFrom,
      highPrice: resolvedPriceFrom,
      offerCount: 0,
      availability: 'OutOfStock',
    }
  }

  return {
    variant: 'package',
    viewProduct: viewProductForRender,
    ybtourDetailProduct,
    publicConsumptionModuleKey,
    isPackageItineraryBody,
    isPrivateOrSemi,
    showEsimCrossSell,
    resolvedPriceFrom,
    seo: buildSeoBundle(seoOffers),
    registrationStatus: travelProduct.registrationStatus,
    departuresForSeo: departures.map((d) => ({
      adultPrice: d.adultPrice,
      departureDate: d.departureDate,
      statusRaw: d.statusRaw,
      seatsStatusRaw: d.seatsStatusRaw,
    })),
  }
}
