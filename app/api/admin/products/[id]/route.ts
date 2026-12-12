import { loadRegisterPublishFacts } from '@/lib/register-publish-facts'
import { adminHoldReasonFromBody, ADMIN_HOLD_REASON_REQUIRED_ERROR } from '@/lib/admin-hold-reason'
import { registerPublishBlockReasons } from '@/lib/register-auto-register-gate'
import { after, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { readMaterializedRevision } from '@/lib/register-pending-revision'
import { requireAdmin } from '@/lib/require-admin'
import { isRegisterPendingPhotosReady } from '@/lib/register-pending-photos-ready'
import { isRegisterPrePhotoKeywordPhotoGateStatus } from '@/lib/register-pre-photo-pending-queue'
import { verifyRegisterPrePhotoForStoredProduct } from '@/lib/register-pre-photo-verify'
import { revalidateProductListingCaches } from '@/lib/revalidate-product-listing-caches'
import { notifyProductPublicUrlChanged } from '@/lib/seo/product-index-events'
import { revalidateProductDetailCaches } from '@/lib/revalidate-product-detail-caches'
import { adminProductJsonWithPromotionRef } from '@/lib/admin-product-reference-prices'
import {
  getFlightAdminJsonFromRawMeta,
  mergeFlightAdminJsonIntoRawMeta,
  mergeFlightManualCorrectionIntoRawMeta,
} from '@/lib/raw-meta-admin-flight'
import * as flightManualHanatour from '@/lib/flight-manual-correction-hanatour'
import * as flightManualModetour from '@/lib/flight-manual-correction-modetour'
import * as flightManualVerygoodtour from '@/lib/flight-manual-correction-verygoodtour'
import * as flightManualYbtour from '@/lib/flight-manual-correction-ybtour'
import { resolvePublicConsumptionModuleKey } from '@/lib/resolve-public-consumption-module-key'
import { parseProductRawMetaPublic } from '@/lib/public-product-extras'
import {
  pickPrimaryAirlineNameForOperationalMeeting,
  resolveOperationalMeetingDisplay,
} from '@/lib/meeting-airline-operational-ssot'
import { computeAdminProductSupplierDerivatives } from '@/lib/admin-product-supplier-derivatives'
import {
  LISTING_KIND_VALUES,
  parseLocalDepartureTagArrayFromAdminBody,
  parseSportsThemeTagArrayFromAdminBody,
  TRAVEL_SCOPE_VALUES,
} from '@/lib/product-listing-kind'
import {
  resolveSingleDepartureOnlyForAdminWrite,
} from '@/lib/single-departure-product-ssot'
import {
  getImageStorageBucket,
  isObjectStorageConfigured,
  tryParseObjectKeyFromPublicUrl,
} from '@/lib/object-storage'
import { extractPexelsPhotoIdFromCdnUrl } from '@/lib/product-pexels-image-rehost'
import { toHeroStorageSourceTypeSegment } from '@/lib/product-hero-image-source-type'
import { rehostPexelsUrlsInScheduleEntries, type ScheduleEntryRecord } from '@/lib/schedule-day-image-rehost'
import { findPhotoPoolBySourcePhotoId } from '@/lib/photo-pool'
import {
  rehostPendingCoverIfUnchanged,
  type PendingCoverRehostJob,
} from '@/lib/pending-pexels-pick-fast-persist'
import { updateLastPriceObservedAt } from '@/lib/product-price-freshness'

type RouteParams = { params: Promise<{ id: string }> }

const MAX_HIGHLIGHT_POINTS_LEN = 5000

function normalizeHighlightPointsPatchValue(
  v: unknown
): { ok: true; value: string | null } | { ok: false; message: string } {
  if (v === null) return { ok: true, value: null }
  const s = typeof v === 'string' ? v : String(v)
  if (s.length > MAX_HIGHLIGHT_POINTS_LEN) {
    return {
      ok: false,
      message: `핵심 포인트 필드는 ${MAX_HIGHLIGHT_POINTS_LEN}자 이하여야 합니다.`,
    }
  }
  const t = s.trim()
  return { ok: true, value: t.length > 0 ? t : null }
}

function originForFlightManualModulePick(
  deriv: ReturnType<typeof computeAdminProductSupplierDerivatives>,
  rawOrigin: string | null | undefined
) {
  return deriv.normalizedOriginSupplier !== 'etc' ? deriv.normalizedOriginSupplier : (rawOrigin ?? '')
}

function pickFlightManualModule(brandKey: string | null | undefined, originSource: string | null | undefined) {
  switch (resolvePublicConsumptionModuleKey(brandKey, originSource)) {
    case 'modetour':
      return flightManualModetour
    case 'verygoodtour':
      return flightManualVerygoodtour
    case 'ybtour':
      return flightManualYbtour
    default:
      return flightManualHanatour
  }
}

function buildStructuredSignalsPreviewForAdmin(
  rawMeta: string | null | undefined,
  departureCarrierFirst: string | null,
  productAirline: string | null
) {
  const rawParsed = parseProductRawMetaPublic(rawMeta ?? null)
  const sig = rawParsed?.structuredSignals
  const shopSr = sig?.shoppingStructured?.rows
  if (sig == null) return null
  const meeting = resolveOperationalMeetingDisplay(
    pickPrimaryAirlineNameForOperationalMeeting({
      departureCarrierFirst,
      structuredAirlineName: (sig.airlineName as string | undefined) ?? null,
      productAirline,
    })
  )
  return {
    remainingSeatsCount: sig.remainingSeatsCount ?? null,
    currentBookedCount: sig.currentBookedCount ?? null,
    minimumDepartureCount: sig.minimumDepartureCount ?? null,
    departureStatusText: sig.departureStatusText ?? null,
    meetingInfoRaw: meeting.meetingInfoRaw,
    meetingPlaceRaw: meeting.meetingPlaceRaw,
    meetingFallbackText: meeting.meetingFallbackText,
    shoppingVisitCount: sig.shoppingVisitCount ?? null,
    shoppingRows:
      Array.isArray(shopSr) && shopSr.length > 0
        ? shopSr.slice(0, 24).map((r) => ({
            city: r.city ?? null,
            shopName: r.shopName ?? null,
            shopLocation: r.shopLocation ?? null,
            itemsText: r.itemsText ?? null,
            shoppingItem: r.shoppingItem ?? '',
            shoppingPlace: r.shoppingPlace ?? '',
            durationText: r.durationText ?? '',
            noteText: r.noteText ?? null,
          }))
        : null,
  }
}

/**
 * GET /api/admin/products/[id] — 단일 상품. 인증: 관리자.
 */
export async function GET(_request: Request, { params }: RouteParams) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 })
  try {
    const { id } = await params
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
    }
    const product = await prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        originSource: true,
        brand: { select: { brandKey: true } },
        originCode: true,
        originUrl: true,
        title: true,
        originalTitle: true,
        rawTitle: true,
        destination: true,
        destinationRaw: true,
        primaryDestination: true,
        // REGRESSION-FREEZE[register-pre-photo-product-country-schedule]: admin detail returns countryKey — manifest
        countryKey: true,
        supplierGroupId: true,
        productType: true,
        airtelHotelInfoJson: true,
        airportTransferType: true,
        optionalToursStructured: true,
        priceFrom: true,
        priceCurrency: true,
        duration: true,
        airline: true,
        bgImageUrl: true,
        bgImageSource: true,
        bgImagePhotographer: true,
        bgImageSourceUrl: true,
        bgImageExternalId: true,
        bgImageIsGenerated: true,
        bgImageStoragePath: true,
        bgImageStorageBucket: true,
        bgImageRehostSearchLabel: true,
        bgImagePlaceName: true,
        bgImageCityName: true,
        bgImageWidth: true,
        bgImageHeight: true,
        bgImageRehostedAt: true,
        bgImageSourceType: true,
        schedule: true,
        isFuelIncluded: true,
        isGuideFeeIncluded: true,
        mandatoryLocalFee: true,
        mandatoryCurrency: true,
        includedText: true,
        excludedText: true,
        hotelSummaryRaw: true,
        criticalExclusions: true,
        shoppingCount: true,
        shoppingItems: true,
        shoppingShopOptions: true,
        registrationStatus: true,
        lastPriceObservedAt: true,
        autoUnpublishedAt: true,
        autoUnpublishedReason: true,
        primaryRegion: true,
        themeTags: true,
        displayCategory: true,
        targetAudience: true,
        rejectReason: true,
        rejectedAt: true,
        needsImageReview: true,
        imageReviewRequestedAt: true,
        createdAt: true,
        updatedAt: true,
        prices: { orderBy: { date: 'asc' } },
        itineraries: { orderBy: { day: 'asc' } },
        optionalTours: true,
        rawMeta: true,
        counselingNotes: true,
        benefitSummary: true,
        highlightPointsRaw: true,
        highlightPoints: true,
        travelScope: true,
        listingKind: true,
        localDepartureTag: true,
        sportsThemeTag: true,
        singleDepartureOnly: true,
        departures: { orderBy: { departureDate: 'asc' }, take: 1, select: { carrierName: true } },
      },
    })
    if (!product) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const firstDepCarrierGet = product.departures?.[0]?.carrierName ?? null
    const supplierDeriv = computeAdminProductSupplierDerivatives({
      brandKey: product.brand?.brandKey ?? null,
      originSource: product.originSource,
    })
    return NextResponse.json({
      ...adminProductJsonWithPromotionRef(product),
      // 문과장 1106 v4: remat revision 상품 = 등록 전 3축 사람 검수 필요(관리자 화면 버튼 분기용, 읽기 전용)
      humanReviewRequired: Boolean(readMaterializedRevision(product.rawMeta ?? null)),
      ...supplierDeriv,
      structuredSignalsPreview: buildStructuredSignalsPreviewForAdmin(
        product.rawMeta ?? null,
        firstDepCarrierGet,
        product.airline ?? null
      ),
      flightAdminJson: getFlightAdminJsonFromRawMeta(product.rawMeta ?? null),
      flightManualCorrection: pickFlightManualModule(
        supplierDeriv.canonicalBrandKey ?? product.brand?.brandKey,
        originForFlightManualModulePick(supplierDeriv, product.originSource)
      ).getFlightManualCorrectionFromRawMeta(product.rawMeta ?? null),
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json(
      { error: '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 500 }
    )
  }
}

/**
 * PATCH /api/admin/products/[id]. 인증: 관리자.
 * REGRESSION-FREEZE[single-departure-product-ssot]: singleDepartureOnly PATCH — manifest
 */
export async function PATCH(request: Request, { params }: RouteParams) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 })
  try {
    const { id } = await params
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
    }
    const body = (await request.json()) as Record<string, unknown>
    // 문과장 1106 v3: 3축 사람 검수 기록 — 이 키만 단독으로 받는다(내용 편집과 섞지 않음).
    // 검수자 = requireAdmin 세션 사람 id(서비스 bearer·개발 mock 거부), 시각·digest 는 서버가 현재 행에서 계산.
    if (body.humanReviewPass !== undefined) {
      if (Object.keys(body).length !== 1) {
        return NextResponse.json({ error: 'humanReviewPass 는 다른 필드와 함께 보낼 수 없습니다.' }, { status: 400 })
      }
      const { recordExplicitHumanReviewPass } = await import('@/lib/register-pending-review-stamp')
      const hp = body.humanReviewPass && typeof body.humanReviewPass === 'object' ? (body.humanReviewPass as Record<string, unknown>) : {}
      const r = await recordExplicitHumanReviewPass({
        productId: id,
        sessionUser: { id: admin.user?.id ?? null, role: admin.user?.role ?? null },
        inspected: {
          scheduleSha256: typeof hp.scheduleSha256 === 'string' ? hp.scheduleSha256 : undefined,
          summaryDescriptionSha256: typeof hp.summaryDescriptionSha256 === 'string' ? hp.summaryDescriptionSha256 : undefined,
          photoIdentitySha256: typeof hp.photoIdentitySha256 === 'string' ? hp.photoIdentitySha256 : undefined,
        },
      })
      if (r.ok) return NextResponse.json({ ok: true, humanReviewAudit: r.audit })
      const code =
        r.reason === 'reviewer_not_human' ? 403
        : r.reason === 'product_missing' ? 404
        : r.reason === 'inspected_content_mismatch' || r.reason === 'aborted_concurrent' ? 409
        : 400
      return NextResponse.json({ ok: false, reason: r.reason, mismatch: r.mismatch ?? undefined }, { status: code })
    }
    const willChangeListing =
      body.registrationStatus !== undefined ||
      body.listingKind !== undefined ||
      body.travelScope !== undefined
    const MAX_STR = 500
    const MAX_REJECT_REASON = 200
    const strOrNull = (v: unknown, max = MAX_STR): string | null =>
      v == null ? null : String(v).trim().slice(0, max) || null
    const MAX_URL = 2000
    const MAX_DETAIL = 32000
    const data: {
      title?: string | null
      duration?: string | null
      airline?: string | null
      includedText?: string | null
      excludedText?: string | null
      hotelSummaryRaw?: string | null
      criticalExclusions?: string | null
      counselingNotes?: string | null
      benefitSummary?: string | null
      travelScope?: string | null
      listingKind?: string | null
      schedule?: string | null
      registrationStatus?: string | null
      autoUnpublishedAt?: Date | null
      autoUnpublishedReason?: string | null
      rejectReason?: string | null
      rejectedAt?: Date | null
      primaryRegion?: string | null
      themeTags?: string | null
      displayCategory?: string | null
      targetAudience?: string | null
      destinationRaw?: string | null
      primaryDestination?: string | null
      supplierGroupId?: string | null
      productType?: string | null
      airtelHotelInfoJson?: string | null
      airportTransferType?: string | null
      optionalToursStructured?: string | null
      priceFrom?: number | null
      priceCurrency?: string | null
      bgImageUrl?: string | null
      bgImageSource?: string | null
      bgImagePhotographer?: string | null
      bgImageSourceUrl?: string | null
      bgImageExternalId?: string | null
      bgImageIsGenerated?: boolean
      bgImageStoragePath?: string | null
      bgImageStorageBucket?: string | null
      bgImageRehostSearchLabel?: string | null
      bgImagePlaceName?: string | null
      bgImageCityName?: string | null
      bgImageWidth?: number | null
      bgImageHeight?: number | null
      bgImageRehostedAt?: Date | null
      bgImageSourceType?: string | null
      needsImageReview?: boolean
      imageReviewRequestedAt?: Date | null
      rawMeta?: string | null
      localDepartureTag?: string[]
      sportsThemeTag?: string[]
      singleDepartureOnly?: boolean
      highlightPointsRaw?: string | null
      highlightPoints?: string | null
    } = {}
    let registerFlipExpect: import('@/lib/register-pending-review-stamp').RegisterFlipExpect | null = null
    // REGRESSION-FREEZE[pending-pexels-pick-fast-persist]: persist CDN immediately; PhotoPool rehost after() — manifest
    let pendingCoverRehost: PendingCoverRehostJob | null = null
    if (body.flightAdminJson !== undefined || body.flightManualCorrection !== undefined) {
      const current = await prisma.product.findUnique({
        where: { id },
        select: {
          rawMeta: true,
          originSource: true,
          brand: { select: { brandKey: true } },
        },
      })
      if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      let nextMeta: string | null = current.rawMeta ?? null
      if (body.flightAdminJson !== undefined) {
        const raw = body.flightAdminJson == null ? null : String(body.flightAdminJson).trim()
        if (raw) {
          try {
            JSON.parse(raw)
          } catch {
            return NextResponse.json({ error: 'flightAdminJson은 유효한 JSON이어야 합니다.' }, { status: 400 })
          }
        }
        nextMeta = mergeFlightAdminJsonIntoRawMeta(nextMeta, raw || null)
      }
      if (body.flightManualCorrection !== undefined) {
        const p = body.flightManualCorrection
        const derivCurrent = computeAdminProductSupplierDerivatives({
          brandKey: current.brand?.brandKey ?? null,
          originSource: current.originSource,
        })
        const fmc = pickFlightManualModule(
          derivCurrent.canonicalBrandKey ?? current.brand?.brandKey,
          originForFlightManualModulePick(derivCurrent, current.originSource)
        )
        const normalized =
          p == null ? null : fmc.normalizeFlightManualCorrectionPayload(p as Record<string, unknown>)
        nextMeta = mergeFlightManualCorrectionIntoRawMeta(nextMeta, normalized)
      }
      data.rawMeta = nextMeta
    }
    if (body.title !== undefined) {
      data.title = strOrNull(body.title, 500) ?? '상품명 없음'
    }
    if (body.duration !== undefined) {
      data.duration = strOrNull(body.duration, 80)
    }
    if (body.airline !== undefined) {
      data.airline = strOrNull(body.airline, 120)
    }
    if (body.includedText !== undefined) {
      data.includedText = strOrNull(body.includedText, MAX_DETAIL)
    }
    if (body.excludedText !== undefined) {
      data.excludedText = strOrNull(body.excludedText, MAX_DETAIL)
    }
    if (body.hotelSummaryRaw !== undefined) {
      data.hotelSummaryRaw = strOrNull(body.hotelSummaryRaw, MAX_DETAIL)
    }
    if (body.criticalExclusions !== undefined) {
      data.criticalExclusions = strOrNull(body.criticalExclusions)
    }
    if (body.counselingNotes !== undefined) {
      data.counselingNotes = body.counselingNotes == null ? null : strOrNull(body.counselingNotes, MAX_DETAIL)
    }
    if (body.benefitSummary !== undefined) {
      data.benefitSummary = strOrNull(body.benefitSummary, MAX_DETAIL)
    }
    if (body.highlightPointsRaw !== undefined) {
      const parsed = normalizeHighlightPointsPatchValue(body.highlightPointsRaw)
      if (!parsed.ok) return NextResponse.json({ error: parsed.message }, { status: 400 })
      data.highlightPointsRaw = parsed.value
    }
    if (body.highlightPoints !== undefined) {
      const parsed = normalizeHighlightPointsPatchValue(body.highlightPoints)
      if (!parsed.ok) return NextResponse.json({ error: parsed.message }, { status: 400 })
      data.highlightPoints = parsed.value
    }
    if (body.travelScope !== undefined) {
      const raw = body.travelScope
      if (raw == null || raw === '') {
        data.travelScope = null
      } else {
        const v = String(raw).trim()
        if (!(TRAVEL_SCOPE_VALUES as readonly string[]).includes(v)) {
          return NextResponse.json(
            { error: 'travelScope는 domestic 또는 overseas 이어야 합니다.' },
            { status: 400 }
          )
        }
        data.travelScope = v
      }
    }
    if (body.listingKind !== undefined) {
      const raw = body.listingKind
      if (raw == null || raw === '') {
        data.listingKind = null
      } else {
        const v = String(raw).trim()
        if (!(LISTING_KIND_VALUES as readonly string[]).includes(v)) {
          return NextResponse.json(
            { error: 'listingKind는 travel, private_trip, air_hotel_free, overseas_training 중 하나여야 합니다.' },
            { status: 400 }
          )
        }
        data.listingKind = v
      }
    }
    if (body.schedule !== undefined) {
      if (body.schedule == null) {
        data.schedule = null
      } else {
        const raw =
          typeof body.schedule === 'string' ? body.schedule : JSON.stringify(body.schedule)
        if (!isObjectStorageConfigured()) {
          return NextResponse.json(
            {
              error:
                'Object Storage(NCLOUD_*)가 설정되지 않아 일정 이미지를 저장할 수 없습니다.',
            },
            { status: 503 }
          )
        }
        let parsed: unknown
        try {
          parsed = JSON.parse(raw)
        } catch {
          return NextResponse.json({ error: 'schedule JSON 형식이 올바르지 않습니다.' }, { status: 400 })
        }
        if (!Array.isArray(parsed)) {
          return NextResponse.json({ error: 'schedule은 배열이어야 합니다.' }, { status: 400 })
        }
        try {
          const productShort = await prisma.product.findUnique({
            where: { id },
            select: { primaryDestination: true, destinationRaw: true, destination: true },
          })
          const cityFb =
            productShort?.primaryDestination?.trim() ||
            productShort?.destinationRaw?.trim() ||
            productShort?.destination?.trim() ||
            null
          const nextArr = await rehostPexelsUrlsInScheduleEntries(
            prisma,
            id,
            parsed as ScheduleEntryRecord[],
            (_day, row) => {
              const kw = typeof row.imageKeyword === 'string' ? String(row.imageKeyword).trim() : ''
              const placeGuess = kw ? kw.split(/[|,]/)[0]?.trim() || null : null
              return {
                placeName: placeGuess,
                cityName: cityFb,
                searchKeyword: kw || placeGuess || cityFb,
              }
            }
          )
          data.schedule = JSON.stringify(nextArr)
        } catch (e) {
          const msg =
            e instanceof Error ? e.message : '일정 이미지를 Object Storage로 저장하지 못했습니다.'
          return NextResponse.json({ error: msg }, { status: 503 })
        }
      }
    }
    if (body.registrationStatus !== undefined) {
      const v = body.registrationStatus
      const allowed = ['pending', 'registered', 'on_hold', 'rejected', 'pre_photo_blocked'] as const
      data.registrationStatus = typeof v === 'string' && allowed.includes(v as (typeof allowed)[number]) ? v : null
      // 보류는 사유 필수(12/12). 저장할 전용 칸이 없어 검사만 한다 — lib/admin-hold-reason.ts
      if (data.registrationStatus === 'on_hold' && !adminHoldReasonFromBody(body)) {
        return NextResponse.json(
          { error: ADMIN_HOLD_REASON_REQUIRED_ERROR, missing: { holdReason: true } },
          { status: 400 },
        )
      }
      if (data.registrationStatus === 'registered') {
        // REGRESSION-FREEZE[pending-approve-photos-ready]: registered 전 photosReady — manifest
        // REGRESSION-FREEZE[pre-photo-keyword-verify-before-photos]: registered 전 키워드 검증 — manifest
        const [departureCount, itineraryDayCount, photoRow] = await Promise.all([
          prisma.productDeparture.count({ where: { productId: id } }),
          prisma.itineraryDay.count({ where: { productId: id } }),
          prisma.product.findUnique({
            where: { id },
            select: {
              bgImageUrl: true,
              schedule: true,
              listingKind: true,
              productType: true,
              sportsThemeTag: true,
              destination: true,
              title: true,
              countryKey: true,
              duration: true,
            },
          }),
        ])
        // REGRESSION-FREEZE[fit-gemini-recommended-itinerary-1101]: 향후 출발일 없음·자유여행 추천일정 없음 → registered 금지 — manifest
        const publishFacts = await loadRegisterPublishFacts(id, {
          listingKind: photoRow?.listingKind,
          productType: photoRow?.productType,
          duration: photoRow?.duration,
          title: photoRow?.title,
          schedule: typeof data.schedule === 'string' ? data.schedule : photoRow?.schedule,
        })
        const publishBlocks = registerPublishBlockReasons(publishFacts)
        if (publishBlocks.length) {
          return NextResponse.json(
            {
              error: publishBlocks.includes('no_future_departures')
                ? '오늘 이후 출발일이 없는 상품은 등록하지 않습니다.'
                : '자유여행 추천일정(제미나이)이 모든 일차에 만들어진 뒤에 등록할 수 있습니다. 등록중 상태로 두세요.',
              missing: {
                futureDepartures: publishBlocks.includes('no_future_departures'),
                fitItinerary: publishBlocks.includes('fit_itinerary_missing'),
              },
            },
            { status: 400 },
          )
        }
        if (departureCount === 0 || itineraryDayCount === 0) {
          return NextResponse.json(
            {
              error:
                '등록 확정 전 ProductDeparture(일자별 가격/상태)와 ItineraryDay(원문 일정표) 수집이 필요합니다.',
              missing: {
                departures: departureCount === 0,
                itineraryDays: itineraryDayCount === 0,
              },
            },
            { status: 400 }
          )
        }
        const bodyCover =
          typeof body.primaryImageUrl === 'string' ? String(body.primaryImageUrl).trim() : ''
        const nextBg =
          typeof data.bgImageUrl === 'string' && data.bgImageUrl.trim()
            ? data.bgImageUrl
            : bodyCover || photoRow?.bgImageUrl
        const nextSchedule =
          typeof data.schedule === 'string' ? data.schedule : photoRow?.schedule
        if (!isRegisterPendingPhotosReady(nextBg, nextSchedule)) {
          return NextResponse.json(
            {
              error: '등록 확정 전 대표 이미지와 일정 일차 사진을 모두 넣어야 합니다. 등록중 상태로 두세요.',
              missing: { photosReady: true },
            },
            { status: 400 },
          )
        }
        const keywordVerify = verifyRegisterPrePhotoForStoredProduct({
          listingKind: photoRow?.listingKind,
          productType: photoRow?.productType,
          sportsThemeTag: photoRow?.sportsThemeTag,
          schedule: nextSchedule,
          destination: photoRow?.destination,
          title: photoRow?.title,
          countryKey: photoRow?.countryKey,
        })
        if (!keywordVerify.ok) {
          return NextResponse.json(
            {
              error: '등록 확정 전 이미지 키워드 검증을 통과해야 합니다. 등록중 상태로 두세요.',
              missing: { keywordsVerified: true, issues: keywordVerify.issues },
            },
            { status: 400 },
          )
        }
        // REGRESSION-FREEZE[photo-registration-gate-wiring]: 방문지 불일치·공개 상품과 중복·무관 사진·저화질·용량 → registered 금지 — manifest
        {
          const { evaluateStoredProductPhotosForRegistration } = await import('@/lib/photo-gate-runner')
          const { probeStoredImage } = await import('@/lib/register-auto-photo-register-job')
          const photoGate = await evaluateStoredProductPhotosForRegistration(prisma, id, {
            bgImageUrl: typeof nextBg === 'string' ? nextBg : null,
            schedule: typeof nextSchedule === 'string' ? nextSchedule : null,
          }, (u) => probeStoredImage(u))
          if (photoGate && !photoGate.ok) {
            return NextResponse.json(
              {
                error: '등록 확정 전 사진 검사를 통과해야 합니다(방문지 불일치·목록 카드 대표 사진 중복·무관 사진·저화질·용량). 등록중 상태로 두세요.',
                missing: { photoGate: true, blocks: photoGate.blocks.slice(0, 20) },
              },
              { status: 400 },
            )
          }
        }
        // 문과장 1106 v4: remat revision 상품은 3축 사람 검수 기록이 '지금 행'과 일치해야만 registered (legacy 무변경)
        const { checkRegisterFlipHumanReviewGate } = await import('@/lib/register-pending-review-stamp')
        const flipGate = await checkRegisterFlipHumanReviewGate(id, Object.keys(body))
        if (flipGate.required && !flipGate.ok) {
          return NextResponse.json(
            {
              error: '사람 검수(일정·요약/설명·사진) 기록이 현재 저장 내용과 일치해야 등록할 수 있습니다. 저장 후 "검수 후 등록"을 다시 누르세요.',
              missing: { humanReview: true },
              reason: flipGate.reason,
            },
            { status: 409 },
          )
        }
        if (flipGate.required && flipGate.ok) registerFlipExpect = flipGate.expect
        data.autoUnpublishedAt = null
        data.autoUnpublishedReason = null
      }
      if (data.registrationStatus === 'rejected') {
        data.rejectReason = strOrNull(body.rejectReason, MAX_REJECT_REASON)
        data.rejectedAt = new Date()
      } else {
        data.rejectReason = null
        data.rejectedAt = null
      }
    }
    if (body.primaryRegion !== undefined) data.primaryRegion = strOrNull(body.primaryRegion)
    if (body.destinationRaw !== undefined) data.destinationRaw = strOrNull(body.destinationRaw)
    if (body.primaryDestination !== undefined) data.primaryDestination = strOrNull(body.primaryDestination)
    if (body.supplierGroupId !== undefined) data.supplierGroupId = strOrNull(body.supplierGroupId)
    if (body.productType !== undefined) data.productType = strOrNull(body.productType, 40)
    if (body.airtelHotelInfoJson !== undefined) data.airtelHotelInfoJson = strOrNull(body.airtelHotelInfoJson, 32000)
    if (body.airportTransferType !== undefined) data.airportTransferType = strOrNull(body.airportTransferType, 20)
    if (body.optionalToursStructured !== undefined) data.optionalToursStructured = strOrNull(body.optionalToursStructured, 32000)
    if (body.priceFrom !== undefined) data.priceFrom = typeof body.priceFrom === 'number' ? body.priceFrom : null
    if (body.priceCurrency !== undefined) data.priceCurrency = strOrNull(body.priceCurrency)
    if (body.themeTags !== undefined) data.themeTags = strOrNull(body.themeTags)
    if (body.displayCategory !== undefined) data.displayCategory = strOrNull(body.displayCategory)
    if (body.targetAudience !== undefined) data.targetAudience = strOrNull(body.targetAudience)
    if (body.localDepartureTag !== undefined) {
      data.localDepartureTag = parseLocalDepartureTagArrayFromAdminBody(body)
    }
    if (body.sportsThemeTag !== undefined) {
      data.sportsThemeTag = parseSportsThemeTagArrayFromAdminBody(body)
    }
    if (
      body.singleDepartureOnly !== undefined ||
      body.listingKind !== undefined ||
      body.travelScope !== undefined ||
      body.productType !== undefined
    ) {
      const currentForSingleDep =
        data.listingKind !== undefined ||
        data.productType !== undefined ||
        data.travelScope !== undefined ||
        body.singleDepartureOnly !== undefined
          ? await prisma.product.findUnique({
              where: { id },
              select: {
                singleDepartureOnly: true,
                listingKind: true,
                productType: true,
                travelScope: true,
              },
            })
          : null
      if (currentForSingleDep) {
        data.singleDepartureOnly = resolveSingleDepartureOnlyForAdminWrite(body, {
          singleDepartureOnly: currentForSingleDep.singleDepartureOnly,
          listingKind: currentForSingleDep.listingKind,
          productType: currentForSingleDep.productType,
          travelScope: currentForSingleDep.travelScope,
        })
      }
    }
    // 대표 이미지 (Pexels 선택 등): primaryImage* → bgImage* (URL 비우면 메타도 null)
    if (body.primaryImageUrl !== undefined) {
      let url = String(body.primaryImageUrl).trim().slice(0, MAX_URL) || null
      // REGRESSION-FREEZE[pre-photo-keyword-verify-before-photos]: pending 대표 이미지 전 키워드 검증 — manifest
      if (url) {
        const pendingPhotoRow = await prisma.product.findUnique({
          where: { id },
          select: {
            registrationStatus: true,
            listingKind: true,
            productType: true,
            sportsThemeTag: true,
            schedule: true,
            destination: true,
            title: true,
            countryKey: true,
          },
        })
        const pendingStatus = pendingPhotoRow?.registrationStatus
        if (isRegisterPrePhotoKeywordPhotoGateStatus(pendingStatus)) {
          const keywordVerify = verifyRegisterPrePhotoForStoredProduct({
            listingKind: pendingPhotoRow?.listingKind,
            productType: pendingPhotoRow?.productType,
            sportsThemeTag: pendingPhotoRow?.sportsThemeTag,
            schedule: pendingPhotoRow?.schedule,
            destination: pendingPhotoRow?.destination,
            title: pendingPhotoRow?.title,
            countryKey: pendingPhotoRow?.countryKey,
          })
          if (!keywordVerify.ok) {
            return NextResponse.json(
              {
                error: '이미지 키워드 검증이 끝난 뒤 사진을 고르세요.',
                missing: { keywordsVerified: true, issues: keywordVerify.issues },
              },
              { status: 400 },
            )
          }
        }
      }
      const srcLower = String(body.primaryImageSource ?? '').trim().toLowerCase()
      const isPexelsSource = srcLower === 'pexels'

      const clearPexelsStorageMeta = () => {
        data.bgImageStoragePath = null
        data.bgImageStorageBucket = null
        data.bgImageRehostSearchLabel = null
        data.bgImagePlaceName = null
        data.bgImageCityName = null
        data.bgImageWidth = null
        data.bgImageHeight = null
        data.bgImageRehostedAt = null
        data.bgImageSourceType = null
      }

      let pexelsIdResolvedForDb: string | null = null

      if (!url) {
        clearPexelsStorageMeta()
      } else if (isPexelsSource) {
        const needRehost =
          url.includes('images.pexels.com') ||
          (url.toLowerCase().includes('pexels.com') && url.toLowerCase().includes('photo'))
        const idRaw = body.primaryImageExternalId
        const pidFromBody = idRaw != null ? Number(String(idRaw).trim()) : NaN
        const pidFromUrl = extractPexelsPhotoIdFromCdnUrl(url)
        const pid =
          Number.isInteger(pidFromBody) && pidFromBody > 0 ? pidFromBody : pidFromUrl != null ? pidFromUrl : NaN
        const isNumericPexelsId = Number.isInteger(pid) && pid > 0
        if (isNumericPexelsId) pexelsIdResolvedForDb = String(pid)

        if (needRehost) {
          if (!isNumericPexelsId) {
            return NextResponse.json(
              { error: 'Pexels 대표 이미지는 사진 ID(URL 경로 또는 primaryImageExternalId)가 필요합니다.' },
              { status: 400 }
            )
          }
          const prodShort = await prisma.product.findUnique({
            where: { id },
            select: {
              primaryDestination: true,
              destinationRaw: true,
              destination: true,
            },
          })
          const placeFromBody = strOrNull(body.primaryImagePlaceName, 200)
          const cityFromBody = strOrNull(body.primaryImageCityName, 200)
          const searchFromBody = strOrNull(body.primaryImageSearchKeyword, 300)
          const cityFallback =
            cityFromBody != null
              ? cityFromBody
              : prodShort?.primaryDestination?.trim() ||
                prodShort?.destinationRaw?.trim() ||
                prodShort?.destination?.trim() ||
                null
          const placeName = placeFromBody
          const cityName = cityFallback
          const searchLabel =
            searchFromBody != null
              ? searchFromBody
              : placeName != null
                ? placeName
                : cityName != null
                  ? cityName
                  : null

          const destLine =
            prodShort?.primaryDestination?.trim() ||
            prodShort?.destinationRaw?.trim() ||
            prodShort?.destination?.trim() ||
            'unknown'
          const pexelsRemoteUrl = url
          const photographer = strOrNull(body.primaryImagePhotographer, 200)
          const pexelsPageUrl = strOrNull(body.primaryImageSourceUrl, MAX_URL)
          const poolHit = await findPhotoPoolBySourcePhotoId(prisma, String(pid))
          if (poolHit?.filePath) {
            url = poolHit.filePath
            const key = tryParseObjectKeyFromPublicUrl(url)
            data.bgImageStoragePath = key
            data.bgImageStorageBucket = key ? getImageStorageBucket() : null
            data.bgImageRehostedAt = new Date()
            data.bgImageSourceType = toHeroStorageSourceTypeSegment('pexels')
            data.bgImageRehostSearchLabel = searchLabel
            data.bgImagePlaceName = placeName
            data.bgImageCityName = cityName
            data.bgImageWidth = null
            data.bgImageHeight = null
          } else {
            // REGRESSION-FREEZE[pexels-primary-single-ingest]: PhotoPool internalize only — no second CDN rehost — manifest
            // internalizeProductCoverImageUrl runs after() via rehostPendingCoverIfUnchanged
            data.bgImageStoragePath = null
            data.bgImageStorageBucket = null
            data.bgImageRehostedAt = null
            data.bgImageSourceType = toHeroStorageSourceTypeSegment('pexels')
            data.bgImageRehostSearchLabel = searchLabel
            data.bgImagePlaceName = placeName
            data.bgImageCityName = cityName
            data.bgImageWidth = null
            data.bgImageHeight = null
            pendingCoverRehost = {
              productId: id,
              expectedCdnUrl: pexelsRemoteUrl,
              destination: destLine,
              poolAttractionLabel: 'primary_cover',
              poolSource: 'pexels',
              pexelsPhotoId: pid,
              photographer,
              pexelsPageUrl,
              searchKeyword: searchLabel,
              placeName,
              cityName,
              sourceTypeSegment: toHeroStorageSourceTypeSegment('pexels'),
            }
          }
        }
        // 이미 우리 Storage URL이면 storage 메타는 PATCH에서 건드리지 않음(기존 행 유지)
      } else {
        clearPexelsStorageMeta()
        if (
          url &&
          /^https?:\/\//i.test(url) &&
          tryParseObjectKeyFromPublicUrl(url) == null &&
          isObjectStorageConfigured()
        ) {
          const prodShort = await prisma.product.findUnique({
            where: { id },
            select: { primaryDestination: true, destinationRaw: true, destination: true },
          })
          const destLine =
            prodShort?.primaryDestination?.trim() ||
            prodShort?.destinationRaw?.trim() ||
            prodShort?.destination?.trim() ||
            'unknown'
          const cityName = destLine.split(',')[0]?.trim() || destLine
          const photographer = strOrNull(body.primaryImagePhotographer, 200)
          const pexelsPageUrl = strOrNull(body.primaryImageSourceUrl, MAX_URL)
          data.bgImageStoragePath = null
          data.bgImageStorageBucket = null
          data.bgImageRehostSearchLabel = null
          data.bgImagePlaceName = null
          data.bgImageCityName = cityName
          data.bgImageWidth = null
          data.bgImageHeight = null
          data.bgImageRehostedAt = null
          data.bgImageSourceType = toHeroStorageSourceTypeSegment(srcLower || 'manual')
          pendingCoverRehost = {
            productId: id,
            expectedCdnUrl: url,
            destination: destLine,
            poolAttractionLabel: 'primary_cover',
            poolSource: srcLower || 'manual',
            pexelsPhotoId: null,
            photographer,
            pexelsPageUrl,
            searchKeyword: 'primary',
            placeName: null,
            cityName,
            sourceTypeSegment: toHeroStorageSourceTypeSegment(srcLower || 'manual'),
          }
        }
      }

      data.bgImageUrl = url
      data.bgImageSource = url ? strOrNull(body.primaryImageSource, 100) : null
      data.bgImagePhotographer = url ? strOrNull(body.primaryImagePhotographer, 200) : null
      data.bgImageSourceUrl = url ? strOrNull(body.primaryImageSourceUrl, MAX_URL) : null
      data.bgImageExternalId = url ? (strOrNull(body.primaryImageExternalId, 100) ?? pexelsIdResolvedForDb) : null
      if (!url) {
        data.bgImageIsGenerated = false
      } else if (body.primaryImageIsGenerated === undefined) {
        const s = String(data.bgImageSource ?? '').trim().toLowerCase()
        data.bgImageIsGenerated = s === 'gemini' || s === 'gemini_auto' || s === 'gemini_manual'
      }
    } else if (
      body.primaryImageSource !== undefined ||
      body.primaryImagePhotographer !== undefined ||
      body.primaryImageSourceUrl !== undefined ||
      body.primaryImageExternalId !== undefined
    ) {
      // 대표 이미지 URL 유지 — 출처·작가·원본 링크만 수정 (상품 상세에서 iStock 등 표기용)
      if (body.primaryImageSource !== undefined) {
        data.bgImageSource = strOrNull(body.primaryImageSource, 100)
        if (body.primaryImageIsGenerated === undefined) {
          const s = String(data.bgImageSource ?? '').trim().toLowerCase()
          data.bgImageIsGenerated = s === 'gemini' || s === 'gemini_auto' || s === 'gemini_manual'
        }
      }
      if (body.primaryImagePhotographer !== undefined) {
        data.bgImagePhotographer =
          body.primaryImagePhotographer == null ? null : strOrNull(body.primaryImagePhotographer, 200)
      }
      if (body.primaryImageSourceUrl !== undefined) {
        data.bgImageSourceUrl =
          body.primaryImageSourceUrl == null ? null : strOrNull(body.primaryImageSourceUrl, MAX_URL)
      }
      if (body.primaryImageExternalId !== undefined) {
        data.bgImageExternalId =
          body.primaryImageExternalId == null ? null : strOrNull(body.primaryImageExternalId, 100)
      }
    }
    if (body.primaryImageIsGenerated !== undefined) {
      data.bgImageIsGenerated = body.primaryImageIsGenerated === true
    }
    if (data.bgImageUrl && data.bgImageSource != null && String(data.bgImageSource).trim()) {
      const src = String(data.bgImageSource).trim().toLowerCase()
      const aiSource = src === 'gemini' || src === 'gemini_auto' || src === 'gemini_manual'
      if (!aiSource) {
        data.bgImageIsGenerated = false
      }
    }
    if (body.needsImageReview !== undefined) {
      data.needsImageReview = body.needsImageReview === true
      data.imageReviewRequestedAt = data.needsImageReview ? new Date() : null
    }
    // 이미지 출처를 확정하면 보강 검수 플래그 해제
    const knownSources = new Set([
      'pexels',
      'gemini',
      'gemini_auto',
      'gemini_manual',
      'manual',
      'destination-set',
      'photopool',
      'photo_owned',
      'city-asset',
      'attraction-asset',
      'istock',
      'other',
    ])
    if (data.bgImageSource != null && String(data.bgImageSource).trim() && knownSources.has(String(data.bgImageSource).trim().toLowerCase())) {
      data.needsImageReview = false
      data.imageReviewRequestedAt = null
    }
    if (Object.keys(data).length > 0) {
      if (registerFlipExpect) {
        // 문과장 1106 v4: 검증한 그 행 그대로일 때만 승인(equality updateMany) — 사이에 일정·사진·rawMeta·상태 변경 시 409
        const e = registerFlipExpect
        const flipped = await prisma.product.updateMany({
          where: {
            id,
            registrationStatus: e.registrationStatus,
            schedule: e.schedule,
            rawMeta: e.rawMeta,
            bgImageUrl: e.bgImageUrl,
            bgImageExternalId: e.bgImageExternalId,
            bgImageStoragePath: e.bgImageStoragePath,
            bgImageSourceUrl: e.bgImageSourceUrl,
          },
          data: data as Prisma.ProductUpdateManyMutationInput,
        })
        if (flipped.count !== 1) {
          return NextResponse.json(
            { error: '검수 이후 상품 내용이 바뀌어 등록하지 않았습니다. 새로 불러와 다시 검수하세요.', reason: 'aborted_concurrent' },
            { status: 409 },
          )
        }
      } else {
        await prisma.product.update({
          where: { id },
          data: data as Prisma.ProductUpdateInput,
        })
      }
      // 문과장 1106 v3: 일정·대표사진이 바뀐 편집은 기존 사람 검수 기록 무효화(재사용 금지)
      if (data.schedule !== undefined || Object.keys(data).some((k) => k.startsWith('bgImage'))) {
        const { clearHumanReviewAfterContentEdit } = await import('@/lib/register-pending-review-stamp')
        await clearHumanReviewAfterContentEdit(id)
      }
      // REGRESSION-FREEZE[admin-pending-queue-flags]: PATCH schedule/status/bg → queue flags — manifest
      if (
        data.schedule !== undefined ||
        data.registrationStatus !== undefined ||
        data.bgImageUrl !== undefined ||
        data.title !== undefined ||
        data.destinationRaw !== undefined
      ) {
        const { refreshRegisterPrePhotoQueueFlagsForProductId } = await import(
          '@/lib/register-pre-photo-queue-flags'
        )
        await refreshRegisterPrePhotoQueueFlagsForProductId(id)
      }
    }
    if (pendingCoverRehost) {
      // REGRESSION-FREEZE[pexels-primary-single-ingest]: PhotoPool internalize only — no second CDN rehost — manifest
      after(() => {
        void rehostPendingCoverIfUnchanged(prisma, pendingCoverRehost).catch((err) => {
          console.error('[PATCH product] cover PhotoPool rehost after', id, err)
        })
      })
      // REGRESSION-FREEZE[public-itinerary-route-map-removed]: 등록 전환 때 일정 동선 지도 생성 호출 금지 — manifest
    }
    if (
      body.firstPriceRow &&
      typeof body.firstPriceRow === 'object' &&
      (body.firstPriceRow as Record<string, unknown>).priceAdult != null
    ) {
      const row = body.firstPriceRow as Record<string, unknown>
      const first = await prisma.productPrice.findFirst({
        where: { productId: id },
        orderBy: { date: 'asc' },
        select: { id: true },
      })
      if (first) {
        await prisma.productPrice.update({
          where: { id: first.id },
          data: {
            ...(row.priceAdult != null && { adult: Number(row.priceAdult) }),
            ...(row.priceChildWithBed != null && { childBed: Number(row.priceChildWithBed) }),
            ...(row.priceChildNoBed != null && { childNoBed: Number(row.childNoBed) }),
            ...(row.priceInfant != null && { infant: Number(row.priceInfant) }),
          },
        })
        await updateLastPriceObservedAt(prisma, id)
      }
    }
    if (willChangeListing) {
      revalidateProductListingCaches()
    }
    const productMutated =
      Object.keys(data).length > 0 ||
      (body.firstPriceRow &&
        typeof body.firstPriceRow === 'object' &&
        (body.firstPriceRow as Record<string, unknown>).priceAdult != null)
    if (productMutated) {
      await revalidateProductDetailCaches(id)
    }
    // REGRESSION-FREEZE[seo-indexnow-skip-on-failure]: 공개 상태·내용 변경 → 사이트맵 무효화 + IndexNow(비차단, 실패 SKIP)
    if (willChangeListing || productMutated) {
      notifyProductPublicUrlChanged({ productId: id })
    }
    const product = await prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        originSource: true,
        brand: { select: { brandKey: true } },
        originCode: true,
        originUrl: true,
        title: true,
        originalTitle: true,
        rawTitle: true,
        destination: true,
        destinationRaw: true,
        primaryDestination: true,
        // REGRESSION-FREEZE[register-pre-photo-product-country-schedule]: admin detail returns countryKey — manifest
        countryKey: true,
        supplierGroupId: true,
        productType: true,
        airtelHotelInfoJson: true,
        airportTransferType: true,
        optionalToursStructured: true,
        priceFrom: true,
        priceCurrency: true,
        duration: true,
        airline: true,
        bgImageUrl: true,
        bgImageSource: true,
        bgImagePhotographer: true,
        bgImageSourceUrl: true,
        bgImageExternalId: true,
        bgImageIsGenerated: true,
        bgImageStoragePath: true,
        bgImageStorageBucket: true,
        bgImageRehostSearchLabel: true,
        bgImagePlaceName: true,
        bgImageCityName: true,
        bgImageWidth: true,
        bgImageHeight: true,
        bgImageRehostedAt: true,
        bgImageSourceType: true,
        schedule: true,
        isFuelIncluded: true,
        isGuideFeeIncluded: true,
        mandatoryLocalFee: true,
        mandatoryCurrency: true,
        includedText: true,
        excludedText: true,
        hotelSummaryRaw: true,
        criticalExclusions: true,
        shoppingCount: true,
        shoppingItems: true,
        shoppingShopOptions: true,
        registrationStatus: true,
        lastPriceObservedAt: true,
        autoUnpublishedAt: true,
        autoUnpublishedReason: true,
        primaryRegion: true,
        themeTags: true,
        displayCategory: true,
        targetAudience: true,
        rejectReason: true,
        rejectedAt: true,
        needsImageReview: true,
        imageReviewRequestedAt: true,
        createdAt: true,
        updatedAt: true,
        prices: { orderBy: { date: 'asc' } },
        itineraries: { orderBy: { day: 'asc' } },
        optionalTours: true,
        rawMeta: true,
        counselingNotes: true,
        benefitSummary: true,
        highlightPointsRaw: true,
        highlightPoints: true,
        travelScope: true,
        listingKind: true,
        localDepartureTag: true,
        sportsThemeTag: true,
        singleDepartureOnly: true,
        departures: { orderBy: { departureDate: 'asc' }, take: 1, select: { carrierName: true } },
      },
    })
    if (!product) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const firstDepCarrierPatch = product.departures?.[0]?.carrierName ?? null
    const supplierDerivPatch = computeAdminProductSupplierDerivatives({
      brandKey: product.brand?.brandKey ?? null,
      originSource: product.originSource,
    })
    return NextResponse.json({
      ...adminProductJsonWithPromotionRef(product),
      // 문과장 1106 v4: remat revision 상품 = 등록 전 3축 사람 검수 필요(관리자 화면 버튼 분기용, 읽기 전용)
      humanReviewRequired: Boolean(readMaterializedRevision(product.rawMeta ?? null)),
      ...supplierDerivPatch,
      structuredSignalsPreview: buildStructuredSignalsPreviewForAdmin(
        product.rawMeta ?? null,
        firstDepCarrierPatch,
        product.airline ?? null
      ),
      flightAdminJson: getFlightAdminJsonFromRawMeta(product.rawMeta ?? null),
      flightManualCorrection: pickFlightManualModule(
        supplierDerivPatch.canonicalBrandKey ?? product.brand?.brandKey,
        originForFlightManualModulePick(supplierDerivPatch, product.originSource)
      ).getFlightManualCorrectionFromRawMeta(product.rawMeta ?? null),
    })
  } catch (e) {
    console.error(e)
    return NextResponse.json(
      { error: '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 500 }
    )
  }
}

/**
 * DELETE /api/admin/products/[id]. 인증: 관리자.
 */
export async function DELETE(_request: Request, { params }: RouteParams) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 })
  try {
    const { id } = await params
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
    }
    const bookingCount = await prisma.booking.count({ where: { productId: id } })
    if (bookingCount > 0) {
      return NextResponse.json(
        { error: '예약이 있는 상품은 삭제할 수 없습니다.' },
        { status: 400 }
      )
    }
    const existing = await prisma.product.findUnique({ where: { id }, select: { slug: true, listingKind: true } })
    await prisma.product.delete({ where: { id } })
    await revalidateProductDetailCaches(id, existing?.slug)
    // REGRESSION-FREEZE[seo-indexnow-skip-on-failure]: 삭제 → 목록·사이트맵에서 즉시 빠지고 IndexNow 로 404 재크롤 유도
    revalidateProductListingCaches()
    notifyProductPublicUrlChanged({
      productId: id,
      slug: existing?.slug ?? null,
      listingKind: existing?.listingKind ?? null,
      skipLookup: true,
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'P2025') {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    console.error(e)
    return NextResponse.json(
      { error: '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 500 }
    )
  }
}
