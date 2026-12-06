import type { PrismaClient } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { fetchPexelsPhotoObject, isPexelsFallbackUrl, type PexelsPhotoObject } from '@/lib/pexels-service'
import { extractPexelsPhotoIdFromCdnUrl } from '@/lib/product-pexels-image-rehost'
import { buildImageCacheFromDb, getCachedPhoto, type CachedPhotoObject } from '@/lib/image-cache'
import { mapDestination } from '@/lib/pexels-keyword'
import {
  buildHeroKeywordInputsFromSchedule,
  selectProductHeroPlaceKeyword,
} from '@/lib/product-hero-image-keyword'
import { normalizeToPlaceName } from '@/lib/pexels-place-name-keyword'
import { getPreMadeImageSet } from '@/lib/destination-image-set'
import {
  getPoolPhotosForDestination,
  savePhotoFromUrl,
  savePhotoToPool,
  type PhotoPoolAttribution,
  type PoolPhotoRecord,
} from '@/lib/photo-pool'
import { photoCandidateText, photoSubjectBlockReason } from '@/lib/register-photo-subject-filter'
import { photoMatchGate, sortByMatchGateScore, type MatchGateContext } from '@/lib/register-photo-match-gate'
import {
  blocksAutomaticDayPhotoGeneration,
  dayConfirmedPlaceText,
  dayPhotoFactsFromScheduleFields,
  dayPoolOrHeroAllowed,
  explicitSameSightPlace,
  keptDayImagesWhenConfirmedPlaceSkipped,
  photoContextSearchQuery,
  pickDayStockCandidate,
  selectScheduleDayPhoto,
  type DayPhotoPick,
  routeDaySlotHero,
  daySelectionPersistSlice,
} from '@/lib/register-photo-day-confirmed-place'
import { preserveScheduleRouteText } from '@/lib/register-schedule-route-text-preserve'
import { parseStoredScheduleRows, preserveStoredScheduleDayEvidence } from '@/lib/schedule-stored-day-evidence-preserve'
import { isRegisterScheduleNoPlacePhotoDay } from '@/lib/register-schedule-day-summary-finalize'
import { registerScheduleDayIsCityOnlyPhotoSkip } from '@/lib/register-schedule-city-only-day'
import { registerTravelDayPhotoEligible } from '@/lib/register-day-photo-travel-day'
import { planDayPhotoSave } from '@/lib/photo-day-save-gate-1128'
import { logAutoPhotoAttempt } from '@/lib/auto-photo-attempt-log'
import {
  countNewlyFilledPhotoSlots,
  missingDayFillAction,
  photoFillHttpResult,
  processImagesProductUpdate,
  shouldBulkAssignUndistinctPool,
} from '@/lib/register-auto-photo-missing-day'
import { firstMatchingScheduleSpotEn } from '@/lib/schedule-poi-regex-ssot'
import { registerSupplierTripDays, trimRegisterScheduleToSupplierDays } from '@/lib/register-schedule-supplier-day-count'
import { normalizeSemanticPoiKey } from '@/lib/pexels-keyword'
import { recordAssetUsage } from '@/lib/asset-usage-log'
import { requireAdmin } from '@/lib/require-admin'
import {
  pickRepresentativeCoverScheduleDay,
  type ScheduleImageLike,
} from '@/lib/final-image-selection'
import { isObjectStorageConfigured } from '@/lib/object-storage'
import { rehostPexelsUrlsInScheduleEntries, type ScheduleEntryRecord } from '@/lib/schedule-day-image-rehost'
import {
  internalizeProductCoverImageUrl,
  isExternalHttpProductImageUrl,
} from '@/lib/travel-product-image-internalize'
import { jsonWithLeakGuard } from '@/lib/public-response-guard'
import {
  areScheduleImageKeywordsDistinct,
  finalizeRegisterScheduleImageKeywords,
  resolveScheduleImageKeywordForDb,
} from '@/lib/schedule-image-keyword-persist'
import { scheduleRouteTextFromRow } from '@/lib/register-schedule-image-keyword-prompt'
import { resolveProductBgImageFieldsFromPhoto } from '@/lib/product-image-source-attribution'
// REGRESSION-FREEZE[product-image-auto-register-gate]: 신규·등록대기 대표 사진만 정책 적용(기본 꺼짐) — manifest
import { gatedAutoCoverUpdateData } from '@/lib/product-image-auto-register-gate'
// REGRESSION-FREEZE[register-photo-source-chain]: v2 = Pexels 만(Unsplash 경로 없음, 12/05) → (CC0 없음) — manifest
import {
  findStockPhotoByChain,
  chainMainNotMonochrome,
  isPhotoChainV2Enabled,
  type ChainCandidate,
} from '@/lib/register-photo-source-chain'
// REGRESSION-FREEZE[register-photo-score]: v2 = 품질 점수 − 최근 사용 감점, 같은 도시 돌려쓰기, 대표≠일차 — manifest
import {
  dropDayPhotosDuplicatingMain,
  rankPhotosByScore,
  rotatePoolWithinCity,
  type RecentUseIndex,
} from '@/lib/register-photo-score'
import { loadRecentUseIndex } from '@/lib/register-photo-recent-use'
// REGRESSION-FREEZE[register-day-photo-policy]: v2 일차 사진 1200px·iStock 신규·CC BY·용량·도시 일치 — manifest
import {
  checkDayPhotoPolicy,
  dayCandidateCityMatch,
  type DayCityMatch,
} from '@/lib/register-day-photo-policy'
import { probeStoredImage } from '@/lib/register-auto-photo-register-job'
// REGRESSION-FREEZE[register-day-photo-ai-label]: v2 생성 일차 사진 AI 표시 기록 — manifest
import { dayPhotoAiLabel, type DayPhotoAiLabel } from '@/lib/register-day-photo-ai-label'
// REGRESSION-FREEZE[photo-autofill-route-strict]: 자동 채움(photoChain v2 + fillMissingOnly)은 검증된 방문지 사진만 — manifest
import { acquireVerifiedPhoto } from '@/lib/photo-autofill-acquire'
import { acquireOrRecordError, dayPolicyDropException } from '@/lib/autofill-silent-record-1122'
import { AUTOFILL_COVER_MAX_BYTES, AUTOFILL_DAY_MAX_BYTES, photoIdentityKeys } from '@/lib/photo-autofill-gate'
import { coverSearchSights, scheduleOtherDaysText, scheduleRowSupplierText, sightProfile, sightSearchQueries } from '@/lib/photo-autofill-sight'
import { isSupplierPhotoSource, isSupplierPhotoUrl } from '@/lib/thumbnail-pick'
import { createLiveAcquireDeps } from '@/lib/photo-autofill-live-deps'
import { dayPhotoGateTrial } from '@/lib/photo-gate-trial-1206'
import { createOwnedPhotoLookup } from '@/lib/photo-owned-reuse-1205'
import { loadPublicPhotoUsageCached } from '@/lib/photo-autofill-public-usage'
import { destinationTermsOf } from '@/lib/photo-gate-runner'
import { recordPhotoException, type PhotoException } from '@/lib/photo-exception-list'

/**
 * 이미지 톤: lib/image-style 공통 (실사·다큐, 건물 지현창조 금지).
 * 일정 슬롯: ItineraryDay POI·요약 → schedule 키워드 → city/destination landmark 순, 일차 간 semantic key·URL 중복 제거.
 */

const SCHEDULE_PHOTOS = 4
const LOG_PREFIX = '[DEBUG]'
// REGRESSION-FREEZE[public-itinerary-route-map-removed]: 이미지 처리 성공 뒤 일정 동선 지도 생성 호출 금지 — manifest

function replyWithFilledCount(filled: number, extra: Record<string, unknown>, tag: string) {
  const result = photoFillHttpResult(filled)
  return jsonWithLeakGuard(
    { ...extra, ...result.body },
    tag,
    result.httpStatus === 200 ? undefined : { status: result.httpStatus },
  )
}

/** schedule JSON 한 항목 — imageKeyword는 검색에 쓴 대표 명소/구문(캐시 키·추적용) */
type ScheduleEntry = {
  day: number
  title?: string | null
  description?: string | null
  routeText?: string | null
  hotelText?: string | null
  supplierOriginal?: { items?: Array<{ name?: string | null; text?: string | null }> } | null
  imageKeyword?: string
  imageKeyword2?: string
  imageUrl?: string | null
  imageUrl2?: string | null
  imageSource?: {
    source: string
    photographer: string
    originalLink: string
    externalId?: string
    /** v2: 도시 일치 근거 */
    cityMatch?: string
  } & Partial<DayPhotoAiLabel>
  imageSource2?: { source: string; photographer: string; originalLink: string; externalId?: string }
  imagePhotographer?: string | null
  imageSourcePageUrl?: string | null
  imageManualSelected?: boolean
  imageSelectionMode?: string | null
  imageCandidateOrigin?: string | null
}

type ProductRow = {
  id: string | number
  destination?: string | null
  title?: string | null
  schedule: string | null
  [k: string]: unknown
}

type PhotoResult = {
  url: string
  source: string
  photographer: string
  originalLink: string
  externalId?: string
  /** v2: 일차 사진 도시 일치 근거 */
  cityMatch?: DayCityMatch
  /** v2: 생성 이미지 AI 표시(생성 문장) */
  aiLabel?: DayPhotoAiLabel | null
  /** 자동 채움: 그날 방문지와 사진 설명이 일치한 근거(등록 전 사진 게이트가 읽는다) */
  sight?: string
  sightMatch?: string
  /** 자동 채움 내부 기록(화면 표기 없음): 라이선스·검색어·넣은 시각·찾은 단계(사장님 12/05 18:18) */
  license?: string
  query?: string
  filledAt?: string
  via?: string
  /** 후보 판정에 쓴 출처 메타(원본 제목·태그) — 등록 게이트가 같은 근거를 읽는다(12/06, 화면 표기 없음) */
  title?: string | null
  tags?: string[]
  alt?: string | null
}

type ItineraryRowLite = {
  day: number
  city: string | null
  poiNamesRaw: string | null
  summaryTextRaw: string | null
  rawBlock: string | null
}

function pexelsPoolAttribution(p: PexelsPhotoObject): PhotoPoolAttribution {
  return {
    photographer: p.photographer,
    sourceUrl: p.originalLink,
    sourcePhotoId: p.externalId ?? null,
  }
}

function normAssetUrl(u: string): string {
  try {
    const x = new URL(u)
    x.search = ''
    return x.href.toLowerCase()
  } catch {
    return (u ?? '').trim().toLowerCase()
  }
}

function createPhotoUsage() {
  const urls = new Set<string>()
  const links = new Set<string>()
  const ids = new Set<string>()
  const placeByKey = new Map<string, string>()
  const keysOf = (p: { url: string; originalLink?: string; externalId?: string }) => {
    const keys = [normAssetUrl(p.url)]
    const ol = p.originalLink ?? ''
    if (ol) keys.push(normAssetUrl(ol))
    if (p.externalId) keys.push(`id:${p.externalId}`)
    return keys
  }
  return {
    isUsed(p: { url: string; originalLink?: string; externalId?: string }): boolean {
      if (urls.has(normAssetUrl(p.url))) return true
      const ol = p.originalLink ?? ''
      if (ol && links.has(normAssetUrl(ol))) return true
      if (p.externalId && ids.has(p.externalId)) return true
      return false
    },
    mark(p: { url: string; originalLink?: string; externalId?: string }, confirmedText?: string) {
      urls.add(normAssetUrl(p.url))
      const ol = p.originalLink ?? ''
      if (ol) links.add(normAssetUrl(ol))
      if (p.externalId) ids.add(p.externalId)
      if (confirmedText) {
        for (const key of keysOf(p)) placeByKey.set(key, confirmedText)
      }
    },
    sameSight(p: { url: string; originalLink?: string; externalId?: string }, thisDay: string): boolean {
      for (const key of keysOf(p)) {
        const prev = placeByKey.get(key)
        if (prev && explicitSameSightPlace(prev, thisDay)) return true
      }
      return false
    },
  }
}

function confirmedTextForScheduleDay(sched: ScheduleEntry | undefined): string {
  const orig = (sched as { supplierOriginal?: { items?: Array<{ name?: string | null; text?: string | null }> } } | undefined)
    ?.supplierOriginal
  const supplierOriginalText =
    orig?.items
      ?.map((item) => [item.name, item.text].filter(Boolean).join(' '))
      .filter(Boolean)
      .join('\n') || null
  return dayConfirmedPlaceText({
    title: sched?.title,
    description: sched?.description,
    routeText: sched?.routeText,
    supplierOriginalText,
    imageKeyword: sched?.imageKeyword,
    imageKeyword2: sched?.imageKeyword2,
  })
}

function scheduleDayPhotoFacts(sched: ScheduleEntry | undefined) {
  return dayPhotoFactsFromScheduleFields({
    title: sched?.title,
    description: sched?.description,
    routeText: sched?.routeText,
    imageKeyword: sched?.imageKeyword,
    imageKeyword2: sched?.imageKeyword2,
    imageCandidateOrigin: sched?.imageCandidateOrigin,
    supplierOriginal: (sched as { supplierOriginal?: { items?: Array<{ name?: string | null; text?: string | null }> } } | undefined)
      ?.supplierOriginal,
  })
}

function scheduleMetaForProcessImages(
  day: number,
  row: ScheduleEntryRecord,
  destination: string,
  itineraryRows: ItineraryRowLite[]
) {
  const itRow = itineraryRows.find((r) => r.day === day) ?? null
  const kw = typeof row.imageKeyword === 'string' ? row.imageKeyword.trim() : ''
  const placeFromPoi = itRow?.poiNamesRaw?.split(/[|,\n]/)?.[0]?.trim() || null
  const placeGuess = placeFromPoi || (kw ? kw.split(/[|,]/)[0]?.trim() || null : null)
  const cityName =
    itRow?.city?.trim() ||
    destination.split(',')[0]?.trim() ||
    destination.trim() ||
    null
  return {
    placeName: placeGuess,
    cityName,
    searchKeyword: kw || placeGuess || cityName,
  }
}

async function stringifyScheduleWithPexelsRehost(
  productId: string,
  entries: ScheduleEntry[],
  destination: string,
  itineraryRows: ItineraryRowLite[]
): Promise<string> {
  if (!isObjectStorageConfigured()) {
    throw new Error('Object Storage(NCLOUD_*)가 설정되지 않았습니다.')
  }
  const rehosted = await rehostPexelsUrlsInScheduleEntries(
    prisma,
    productId,
    entries as ScheduleEntryRecord[],
    (day, row) => scheduleMetaForProcessImages(day, row, destination, itineraryRows)
  )
  return JSON.stringify(rehosted)
}

/** 일정 칸 imageSource 의 내부 기록 필드(문자열만). 다시 쓸 때 지우지 않는다. */
const KEPT_IMAGE_SOURCE_META_KEYS = ['cityMatch', 'sight', 'sightMatch', 'license', 'query', 'filledAt', 'via'] as const
function keptImageSourceMeta(src: Record<string, unknown> | null | undefined): Partial<Record<(typeof KEPT_IMAGE_SOURCE_META_KEYS)[number], string>> {
  const out: Partial<Record<(typeof KEPT_IMAGE_SOURCE_META_KEYS)[number], string>> = {}
  if (!src || typeof src !== 'object') return out
  for (const k of KEPT_IMAGE_SOURCE_META_KEYS) {
    const v = src[k]
    if (typeof v === 'string' && v.trim()) out[k] = v
  }
  return out
}

function parseSchedule(schedule: string | null): ScheduleEntry[] {
  if (!schedule || typeof schedule !== 'string') return []
  try {
    const parsed = JSON.parse(schedule) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.map((item: Record<string, unknown>) => ({
      day: Number(item.day) ?? 0,
      title: typeof item.title === 'string' ? item.title : undefined,
      description: typeof item.description === 'string' ? item.description : undefined,
      routeText: scheduleRouteTextFromRow(item),
      imageKeyword: typeof item.imageKeyword === 'string' ? item.imageKeyword : undefined,
      imageKeyword2: typeof item.imageKeyword2 === 'string' ? item.imageKeyword2 : undefined,
      imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : (item.imageUrl as null) ?? null,
      imageUrl2: typeof item.imageUrl2 === 'string' ? item.imageUrl2 : (item.imageUrl2 as null) ?? null,
      imageSource:
        item.imageSource && typeof item.imageSource === 'object'
          ? {
              source: String((item.imageSource as Record<string, unknown>).source ?? 'Pexels'),
              photographer: String((item.imageSource as Record<string, unknown>).photographer ?? 'Pexels'),
              originalLink: String((item.imageSource as Record<string, unknown>).originalLink ?? 'https://www.pexels.com'),
              ...(typeof (item.imageSource as Record<string, unknown>).externalId === 'string' ||
              (item.imageSource as Record<string, unknown>).externalId != null
                ? { externalId: String((item.imageSource as Record<string, unknown>).externalId) }
                : {}),
              // 기존 칸의 방문지 근거·내부 출처 기록(라이선스·검색어·넣은 시각)은 다시 쓸 때도 그대로 둔다(12/05 18:18)
              ...keptImageSourceMeta(item.imageSource as Record<string, unknown>),
            }
          : undefined,
      imagePhotographer:
        typeof item.imagePhotographer === 'string'
          ? item.imagePhotographer
          : (item.imagePhotographer as null) ?? null,
      imageSourcePageUrl:
        typeof item.imageSourcePageUrl === 'string'
          ? item.imageSourcePageUrl
          : (item.imageSourcePageUrl as null) ?? null,
      imageManualSelected: item.imageManualSelected === true,
      imageSelectionMode: typeof item.imageSelectionMode === 'string' ? item.imageSelectionMode : null,
      imageCandidateOrigin: typeof item.imageCandidateOrigin === 'string' ? item.imageCandidateOrigin : null,
    }))
  } catch {
    return []
  }
}

function toPoolResult(rec: PoolPhotoRecord): PhotoResult {
  return {
    url: rec.filePath,
    source: rec.source,
    photographer: rec.photographer?.trim() || (/^pexels$/i.test(rec.source) ? '' : rec.source),
    originalLink: rec.sourceUrl?.trim() || '',
    externalId: rec.sourcePhotoId ?? undefined,
  }
}

function cachedToResult(c: CachedPhotoObject): PhotoResult {
  return {
    url: c.url,
    source: c.source,
    photographer: c.photographer,
    originalLink: c.originalLink,
  }
}

function pexelsToResult(p: PexelsPhotoObject): PhotoResult {
  return {
    url: p.url,
    source: p.source,
    photographer: p.photographer,
    originalLink: p.originalLink,
    externalId: p.externalId,
  }
}

function photoFromPoolSave(saved: PoolPhotoRecord | null): PhotoResult | null {
  return saved ? toPoolResult(saved) : null
}

async function sealProductCoverPhoto(
  prisma: PrismaClient,
  destination: string,
  photo: PhotoResult,
  poolAttractionLabel: string,
  poolSource?: string
): Promise<PhotoResult> {
  if (!isObjectStorageConfigured()) {
    throw new Error('Object Storage(NCLOUD_*)가 설정되지 않았습니다.')
  }
  if (!isExternalHttpProductImageUrl(photo.url)) {
    return photo
  }
  const extId = photo.externalId != null ? Number(String(photo.externalId).trim()) : NaN
  const pidFromUrl = extractPexelsPhotoIdFromCdnUrl(photo.url)
  const pexelsPhotoId =
    Number.isInteger(extId) && extId > 0 ? extId : pidFromUrl != null && pidFromUrl > 0 ? pidFromUrl : null
  const cityLine = destination.split(',')[0]?.trim() || destination.trim() || null
  const url = await internalizeProductCoverImageUrl(prisma, {
    remoteUrl: photo.url,
    destination,
    poolAttractionLabel: poolAttractionLabel.slice(0, 80) || 'Landmark',
    poolSource: poolSource ?? photo.source,
    pexelsPhotoId,
    photographer: photo.photographer,
    pexelsPageUrl: photo.originalLink?.trim() || null,
    searchKeyword: poolAttractionLabel,
    placeName: null,
    cityName: cityLine,
  })
  return { ...photo, url }
}

async function sealPexelsPhotoObjectForScheduleSlot(
  prisma: PrismaClient,
  destination: string,
  p: PexelsPhotoObject,
  poolAttractionLabel: string
): Promise<PexelsPhotoObject> {
  if (!isObjectStorageConfigured() || !isExternalHttpProductImageUrl(p.url)) return p
  const extId = p.externalId != null ? Number(String(p.externalId).trim()) : NaN
  const pidFromUrl = extractPexelsPhotoIdFromCdnUrl(p.url)
  const pexelsPhotoId =
    Number.isInteger(extId) && extId > 0 ? extId : pidFromUrl != null && pidFromUrl > 0 ? pidFromUrl : null
  const cityLine = destination.split(',')[0]?.trim() || destination.trim() || null
  const url = await internalizeProductCoverImageUrl(prisma, {
    remoteUrl: p.url,
    destination,
    poolAttractionLabel: poolAttractionLabel.slice(0, 80) || 'day',
    poolSource: p.source,
    pexelsPhotoId,
    photographer: p.photographer,
    pexelsPageUrl: p.originalLink?.trim() || null,
    searchKeyword: poolAttractionLabel,
    placeName: poolAttractionLabel,
    cityName: cityLine,
  })
  return { ...p, url }
}

/** 일정 슬롯 수를 ItineraryDay/최소 4일 중 큰 값으로 맞춤 */
function padSchedule(entries: ScheduleEntry[], minSlots: number): ScheduleEntry[] {
  const out = [...entries]
  let maxDay = out.reduce((m, e) => Math.max(m, Number(e.day) || 0), 0)
  while (out.length < minSlots) {
    maxDay += 1
    out.push({ day: maxDay })
  }
  return out
}

export const maxDuration = 60

/**
 * Phase 2: productId 기반 이미지 수확.
 * 메인 1 = 상품 대표(landmark). 일정 1~4 = 일차별 POI 우선, 메인·타 일차와 URL/출처/id 중복 제외.
 */
export async function POST(req: Request) {
  const admin = await requireAdmin()
  if (!admin)
    return jsonWithLeakGuard({ success: false, error: '인증이 필요합니다.' }, 'travel.process-images.auth', {
      status: 401,
    })
  try {
    const body = await req.json().catch(() => ({}))
    const productId = body.productId ?? body.id
    const debugMode = body.debug === true
    const photoChainV2 = isPhotoChainV2Enabled(body)
    const fillMissingOnly = body.fillMissingOnly === true
    const preserveHeroRequested = body.preserveHero === true
    const strictAutofill = photoChainV2 && fillMissingOnly
    const strictExceptions: PhotoException[] = []
    if (productId == null) {
      return jsonWithLeakGuard({ success: false, error: 'productId 필요' }, 'travel.process-images.no-id', {
        status: 400,
      })
    }

    const product = (await prisma.product.findUnique({
      where: { id: productId as string },
      select: {
        id: true,
        destination: true,
        primaryDestination: true,
        countryKey: true,
        title: true,
        schedule: true,
        duration: true,
        bgImageRehostSearchLabel: true,
        registrationStatus: true,
        bgImageUrl: true,
        bgImageSource: true,
      },
    })) as ProductRow | null

    if (!product) {
      return jsonWithLeakGuard({ success: false, error: '상품을 찾을 수 없습니다.' }, 'travel.process-images.not-found', {
        status: 404,
      })
    }

    const destination = (product.destination ?? '').trim() || '미지정'
    const scheduleArrRaw = parseSchedule(product.schedule)
    // REGRESSION-FREEZE[schedule-photo-step-keeps-supplier-original]: 저장된 일차 원문·숙소·식사 유지 — manifest
    const storedScheduleRows = parseStoredScheduleRows(product.schedule)
    const scheduleArr = finalizeRegisterScheduleImageKeywords(
      scheduleArrRaw.map((item) => ({
        day: item.day,
        title: item.title ?? '',
        description: item.description ?? '',
        routeText: item.routeText ?? null,
        imageKeyword: item.imageKeyword ?? '',
        imageKeyword2: item.imageKeyword2 ?? null,
        imageUrl: item.imageUrl ?? null,
        imageUrl2: item.imageUrl2 ?? null,
      })),
    ).map((row, i) => ({
      ...scheduleArrRaw[i]!,
      routeText: row.routeText ?? scheduleArrRaw[i]?.routeText ?? null,
      imageKeyword: row.imageKeyword,
      imageKeyword2: row.imageKeyword2 ?? scheduleArrRaw[i]?.imageKeyword2,
    }))
    if (scheduleArr.length === 0) {
      return jsonWithLeakGuard({ success: false, error: '일정 데이터 없음' }, 'travel.process-images.no-schedule', {
        status: 400,
      })
    }

    const itineraryRows: ItineraryRowLite[] = await prisma.itineraryDay.findMany({
      where: { productId: product.id as string },
      orderBy: { day: 'asc' },
      select: { day: true, city: true, poiNamesRaw: true, summaryTextRaw: true, rawBlock: true },
    })

    console.log(`[STEP 3] productId ${product.id} 기반 사진 수확/재사용 시작`)
    console.log(`${LOG_PREFIX} productId: ${product.id} 로딩 완료`)

    const recentIndex: RecentUseIndex | null = photoChainV2
      ? await loadRecentUseIndex(prisma, { productId: String(product.id), destination })
      : null
    // REGRESSION-FREEZE[register-photo-subject-filter]: 풀 사진도 이름표로 얼굴·간판·무관 사물·다른 도시 탈락 — manifest
    const subjectCtx = {
      destination,
      destinationEn: mapDestination((product as { primaryDestination?: string | null }).primaryDestination ?? destination),
      productText: [product.title, destination, ...scheduleArr.map((r) => `${r.title ?? ''} ${r.routeText ?? ''} ${r.imageKeyword ?? ''}`)].join(' '),
    }
    const poolListRaw = (await getPoolPhotosForDestination(prisma, destination)).filter((rec) => {
      const why = photoSubjectBlockReason(photoCandidateText([rec.attractionName, rec.filePath]), subjectCtx)
      if (why) console.log(`[FILTER] 풀 사진 제외 ${why}`)
      if (why) return false
      if (!photoChainV2) return true
      // REGRESSION-FREEZE[register-photo-match-gate]: v2 풀 사진도 장소 일치·출처·AI 표시 확인 — manifest
      const g = photoMatchGate(
        {
          label: `${rec.attractionName ?? ''} ${rec.cityName ?? ''}`,
          pageUrl: rec.sourceUrl,
          photographer: rec.photographer,
          originalLink: rec.sourceUrl,
          externalId: rec.sourcePhotoId,
          isGenerated: /gemini|generated|\bai\b/i.test(rec.source ?? ''),
          aiLabel: null,
        },
        {
          placeTerms: [rec.cityName, mapDestination(rec.cityName ?? null)],
          destinationTerms: [destination, subjectCtx.destinationEn],
          slotText: subjectCtx.productText,
          slot: 'day',
        }
      )
      if (!g.ok) console.log(`[GATE] 풀 사진 제외 ${g.reason}`)
      return g.ok
    })
    // v2: 같은 도시 상품끼리 같은 사진을 쓰지 않게 최근에 덜 쓴 풀 사진부터
    const poolList = photoChainV2 ? rotatePoolWithinCity(poolListRaw, recentIndex) : poolListRaw

    /**
     * 풀 5장 이상: 메인 1 + 일정 4 일괄 배정.
     * 일차별 랜드마크 imageKeyword가 이미 구분돼 있으면 스킵 — 아래 hero 경로가 키워드별 이미지를 쓴다.
     */
    // REGRESSION-FREEZE[photo-fill-route-sight-1114]: 겹친 키워드의 풀 일괄 배정은 빈 상품만. 빈 칸 채움·기존 사진은 일차별 경로 — manifest
    if (
      !strictAutofill &&
      !areScheduleImageKeywordsDistinct(scheduleArr) &&
      shouldBulkAssignUndistinctPool({
        poolCount: poolList.length,
        fillMissingOnly,
        storedDayPhotoCount: scheduleArr.filter((item) => String(item.imageUrl ?? '').trim()).length,
      })
    ) {
      console.log(`[POOL] ${destination} 풀 사진 5장 사용 (중복 제외)`)
      const usage = createPhotoUsage()
      const mainRec = poolList[0]
      const mainUrl = mainRec.filePath
      usage.mark(toPoolResult(mainRec))
      const picked: PoolPhotoRecord[] = []
      for (let i = 1; i < poolList.length && picked.length < SCHEDULE_PHOTOS; i++) {
        const rec = poolList[i]
        const pr = toPoolResult(rec)
        if (!usage.isUsed(pr)) {
          usage.mark(pr)
          picked.push(rec)
        }
      }

      const updatedSchedule: ScheduleEntry[] = preserveStoredScheduleDayEvidence(preserveScheduleRouteText(scheduleArr.map((item, i) => {
        const rec = picked[i]
        const poolKw = rec?.attractionName?.trim() || `day_${item.day ?? i + 1}`
        return {
          day: item.day,
          title: item.title,
          description: item.description,
          imageKeyword: resolveScheduleImageKeywordForDb(item.imageKeyword, poolKw, `day_${item.day ?? i + 1}`),
          imageKeyword2: item.imageKeyword2,
          imageUrl: rec?.filePath ?? item.imageUrl ?? null,
          imageSource: rec
            ? { source: rec.source, photographer: rec.source, originalLink: '' }
            : item.imageSource,
        }
      }), scheduleArr), storedScheduleRows)
      const scheduleStr = await stringifyScheduleWithPexelsRehost(
        product.id as string,
        updatedSchedule,
        destination,
        itineraryRows
      )
      await prisma.product.update({
        where: { id: product.id as string },
        data: await gatedAutoCoverUpdateData(product, toPoolResult(mainRec), null, {
          bgImageUrl: mainUrl,
          schedule: scheduleStr,
        }),
      })
      return replyWithFilledCount(
        countNewlyFilledPhotoSlots({
          beforeDayUrls: scheduleArr.map((item) => item.imageUrl),
          afterDayUrls: updatedSchedule.map((item) => item.imageUrl),
          beforeCover: product.bgImageUrl as string | null,
          afterCover: mainUrl,
          coverCounts: true,
        }),
        { source: 'pool', cacheHit: 5, newFetch: 0 },
        'travel.process-images.pool',
      )
    }

    const poolBySlot = new Map<number, PoolPhotoRecord>()
    poolList.forEach((rec, i) => {
      if (i === 0) poolBySlot.set(-1, rec)
      else poolBySlot.set(i - 1, rec)
    })

    const preMade = poolList.length === 0 && !strictAutofill ? await getPreMadeImageSet(prisma, destination) : null
    if (preMade) {
      console.log(`[PRE-MADE] ${destination} 미리 저장 세트 사용 (메인·일정 URL 중복 제외)`)
      const usage = createPhotoUsage()
      usage.mark({ url: preMade.mainPhoto.url, originalLink: preMade.mainPhoto.originalLink })
      const schedPhotos: typeof preMade.schedulePhotos = []
      for (const ph of preMade.schedulePhotos) {
        if (schedPhotos.length >= SCHEDULE_PHOTOS) break
        const pr = { url: ph.url, originalLink: ph.originalLink }
        if (!usage.isUsed(pr)) {
          usage.mark(pr)
          schedPhotos.push(ph)
        }
      }
      let pad = 0
      while (schedPhotos.length < SCHEDULE_PHOTOS && preMade.schedulePhotos.length > 0 && pad < 32) {
        schedPhotos.push(preMade.schedulePhotos[pad % preMade.schedulePhotos.length])
        pad++
      }
      const mainSealed = await sealPexelsPhotoObjectForScheduleSlot(
        prisma,
        destination,
        preMade.mainPhoto,
        'premade_main'
      )
      const schedSealed: PexelsPhotoObject[] = []
      for (let i = 0; i < schedPhotos.length; i++) {
        schedSealed.push(
          await sealPexelsPhotoObjectForScheduleSlot(prisma, destination, schedPhotos[i]!, `premade_${i + 1}`)
        )
      }
      const updatedSchedule: ScheduleEntry[] = preserveStoredScheduleDayEvidence(preserveScheduleRouteText(scheduleArr.map((item, i) => {
        const photo = schedSealed[i] ?? null
        const premadeKw = photo ? `premade_${i + 1}` : `day_${item.day ?? i + 1}`
        return {
          day: item.day,
          title: item.title,
          description: item.description,
          imageKeyword: resolveScheduleImageKeywordForDb(item.imageKeyword, premadeKw, `day_${item.day ?? i + 1}`),
          imageKeyword2: item.imageKeyword2,
          imageUrl: photo?.url ?? item.imageUrl ?? null,
          imageSource: photo
            ? { source: photo.source, photographer: photo.photographer, originalLink: photo.originalLink }
            : item.imageSource,
        }
      }), scheduleArr), storedScheduleRows)
      const scheduleStrPre = await stringifyScheduleWithPexelsRehost(
        product.id as string,
        updatedSchedule,
        destination,
        itineraryRows
      )
      await prisma.product.update({
        where: { id: product.id as string },
        data: await gatedAutoCoverUpdateData(product, mainSealed, null, {
          bgImageUrl: mainSealed.url,
          schedule: scheduleStrPre,
        }),
      })
      return replyWithFilledCount(
        countNewlyFilledPhotoSlots({
          beforeDayUrls: scheduleArr.map((item) => item.imageUrl),
          afterDayUrls: updatedSchedule.map((item) => item.imageUrl),
          beforeCover: product.bgImageUrl as string | null,
          afterCover: mainSealed.url,
          coverCounts: true,
        }),
        { source: 'pre-made', cacheHit: 5, newFetch: 0 },
        'travel.process-images.premade',
      )
    }

    const cache = await buildImageCacheFromDb(prisma, destination)
    let cacheHitCount = 0
    let newFetchCount = 0

    const usage = createPhotoUsage()
    const usedSemanticKeys = new Set<string>()
    const chainTrace: Array<{ slot: string; tried: string[]; picked: string | null }> = []
    /** v2: 출처 순서 후보 → Pexels 는 풀 저장(재호스팅). Unsplash 경로 없음(12/05) */
    const adoptChainPhoto = async (c: ChainCandidate, label: string, maxBytes: number): Promise<PhotoResult | null> => {
      const saved = await savePhotoFromUrl(prisma, c.url, destination, label, 'Pexels', {
        photographer: c.photographer,
        sourceUrl: c.originalLink,
        sourcePhotoId: c.externalId,
      }, maxBytes)
      return photoFromPoolSave(saved)
    }
    const chainAccept = (extra?: (c: ChainCandidate) => boolean, gateCtx?: MatchGateContext) => (c: ChainCandidate) => {
      // 관문 없는 슬롯은 이미 쓴 URL을 다시 고르지 않는다. 관문이 있는 날은 pick에서 같은 관광지일 때만 재사용한다.
      if (!gateCtx && usage.isUsed({ url: c.url, originalLink: c.originalLink, externalId: c.externalId })) return false
      // REGRESSION-FREEZE[register-photo-subject-filter]: 약한 일치·얼굴·간판·무관 사물·다른 도시 후보 탈락 — manifest
      const why = photoSubjectBlockReason(
        photoCandidateText([c.altText, c.pageUrl ?? c.originalLink]),
        { ...subjectCtx, query: c.queryUsed },
        // v2 관문이 있으면 장소 일치는 관문(한글 목적지 → 영문 확장)이 본다
        { requirePlaceMatch: !gateCtx },
      )
      if (why) {
        console.log(`[FILTER] 후보 제외 ${why}`)
        return false
      }
      if (gateCtx) {
        // REGRESSION-FREEZE[register-photo-match-gate]: 장소 일치 + 인물·사물·차량·홍보·타국 명소 탈락 — manifest
        const g = photoMatchGate(
          {
            altText: c.altText,
            pageUrl: c.pageUrl ?? c.originalLink,
            width: c.width,
            height: c.height,
            photographer: c.photographer,
            originalLink: c.originalLink,
            externalId: c.externalId,
          },
          gateCtx
        )
        if (!g.ok) {
          console.log(`[GATE] 후보 제외 ${g.reason}`)
          return false
        }
      }
      return extra ? extra(c) : true
    }
    const runChain = async (
      slot: string,
      query: string,
      label: string,
      extra?: (c: ChainCandidate) => boolean,
      cityMatch?: DayCityMatch,
      gateCtx?: MatchGateContext,
      reuseDayText?: string
    ): Promise<PhotoResult | null> => {
      const isMainSlot = slot === 'main'
      const r = await findStockPhotoByChain(query, {
        accept: chainAccept(extra, gateCtx),
        // 사장님 11/22: 대표·일차 모두 흑백 금지(11/01 은 대표만) — 고른 뒤 미리보기 화소로 확인
        slot: isMainSlot ? 'main' : 'day',
        verify: chainMainNotMonochrome,
        // 품질 점수 우선 − 최근 사용 감점 − 같은 도시 사용 감점
        pick: (cands) => {
          const ranked = rankPhotosByScore(cands, { keywords: [query, mapDestination(destination)], recent: recentIndex })
          // v2 관문: 일차 장소명 일치·풍경/명소 사진을 먼저, 같은 점수대에서는 이 상품에서 아직 안 쓴 사진 먼저
          if (!gateCtx) return ranked[0] ?? null
          const sorted = sortByMatchGateScore(ranked, gateCtx)
          return pickDayStockCandidate(
            sorted,
            (c) => usage.isUsed({ url: c.url, originalLink: c.originalLink, externalId: c.externalId }),
            (c) =>
              Boolean(
                reuseDayText &&
                  usage.sameSight(
                    { url: c.url, originalLink: c.originalLink, externalId: c.externalId },
                    reuseDayText,
                  ),
              ),
          )
        },
      })
      newFetchCount++
      const adoptedRaw = r.photo
        ? await adoptChainPhoto(r.photo, label, isMainSlot ? AUTOFILL_COVER_MAX_BYTES : AUTOFILL_DAY_MAX_BYTES)
        : null
      const adopted = adoptedRaw && cityMatch ? { ...adoptedRaw, cityMatch } : adoptedRaw
      chainTrace.push({ slot, tried: r.tried, picked: adopted ? adopted.source : null })
      return adopted
    }
    const slotDebug: Array<{
      day: number
      imageUrl: string
      imageSource: string
      candidateOrigin: string
      semanticKey: string
      fallbackUsed: boolean
      fallbackReason?: string
    }> = []

    const heroPick = await selectProductHeroPlaceKeyword({
      productId: String(product.id),
      itineraryDays: buildHeroKeywordInputsFromSchedule(product.schedule, itineraryRows),
      destinationKr: destination,
      cityEn: mapDestination((product as { primaryDestination?: string | null }).primaryDestination ?? destination),
      cachedHeroPlaceKeyword: (product as { bgImageRehostSearchLabel?: string | null }).bgImageRehostSearchLabel,
    })
    // REGRESSION-FREEZE[hero-keyword-rules-1128]: 대표사진 검색어는 일정 원문 규칙(Gemini 없음) — 상품마다 한 줄 기록 — manifest
    console.log(
      JSON.stringify({
        kind: 'hero-keyword',
        productId: String(product.id),
        keyword: heroPick.keyword,
        source: heroPick.source,
        candidates: (heroPick.candidates ?? []).slice(0, 6),
        ...(heroPick.reasoning ? { reason: heroPick.reasoning } : {}),
      }),
    )
    const mainQuery =
      heroPick.keyword ||
      normalizeToPlaceName(
        mapDestination((product as { primaryDestination?: string | null }).primaryDestination ?? destination),
      ) ||
      destination

    let mainPhoto: PhotoResult
    const existingHeroUrl = String(product.bgImageUrl ?? '').trim()
    // REGRESSION-FREEZE[auto-photo-missing-day-fill]: 기존 대표 URL·출처는 유지 — manifest
    let preserveHero = preserveHeroRequested && existingHeroUrl.length > 0
    let poolMain = preserveHero ? undefined : poolBySlot.get(-1)
    let coverCompressRefused = false
    if (poolMain) {
      const measured = await probeStoredImage(poolMain.filePath)
      if (measured.bytes != null && measured.bytes > AUTOFILL_COVER_MAX_BYTES) {
        const compressed = await savePhotoFromUrl(
          prisma,
          poolMain.filePath,
          destination,
          poolMain.attractionName || 'cover',
          poolMain.source || 'PhotoPool',
          {
            photographer: poolMain.photographer,
            sourceUrl: poolMain.sourceUrl,
            sourcePhotoId: poolMain.sourcePhotoId,
          },
          AUTOFILL_COVER_MAX_BYTES,
        )
        if (compressed?.filePath) poolMain = compressed
        else {
          console.warn('[process-images] 대표 풀 사진을 기준 용량 이하로 줄이지 못해 저장하지 않습니다.', {
            url: poolMain.filePath,
            bytes: measured.bytes,
          })
          await recordPhotoException({
            productId: String(product.id),
            day: null,
            kind: 'cover',
            sight: poolMain.attractionName || null,
            query: null,
            reason: 'photo_over_bytes',
            detail: '사진이 기준 용량 이하로 줄지 않아 저장하지 않습니다.',
            origin: 'autofill',
            at: new Date().toISOString(),
          })
          poolMain = undefined
          coverCompressRefused = true
        }
      }
    }

    // 자동 채움: 방문지 검증 + 공개 상품과 중복 금지. 검색은 순차·간격+지터, 읽기 재시도 1회, AI 생성 없음.
    const strictTerms = destinationTermsOf({
      destination,
      primaryDestination: (product as { primaryDestination?: string | null }).primaryDestination ?? null,
    })
    const strictDeps = strictAutofill
      ? createLiveAcquireDeps({
          prisma,
          destination,
          probe: (u) => probeStoredImage(u),
          countryKey: (product as { countryKey?: string | null }).countryKey ?? null,
          // ① 가진 사진: 풀 다음 다른 상품 일정의 같은 방문지 저장본(R03-28, 12/05 18:06)
          lookupOwned: createOwnedPhotoLookup({ prisma, probe: (u) => probeStoredImage(u), excludeProductId: String(product.id) }),
          // ④ 그래도 없을 때만 Wikimedia(CC0·PD, 고해상도) — 등록대기만(사장님 2026-12-06 13:41 순서 확정, 공개 상품 제외). 구글 스토리지 연결 없음
          wikimediaLastResort: String((product as { registrationStatus?: string | null }).registrationStatus ?? '') !== 'registered',
        })
      : null
    const strictPublicUsage = strictAutofill ? await loadPublicPhotoUsageCached(prisma) : null
    const heroSourceUrl = (product as { bgImageSourceUrl?: string | null }).bgImageSourceUrl
    const supplierHero =
      isSupplierPhotoUrl(existingHeroUrl) ||
      isSupplierPhotoUrl(heroSourceUrl) ||
      isSupplierPhotoSource((product as { bgImageSource?: string | null }).bgImageSource)
    let sharedHero = false
    if (preserveHero && strictPublicUsage && existingHeroUrl && !supplierHero) {
      const heroKeys = photoIdentityKeys({
        url: existingHeroUrl,
        externalId: (product as { bgImageExternalId?: string | null }).bgImageExternalId,
        originalLink: heroSourceUrl,
      })
      sharedHero = strictPublicUsage.coverUseCount(heroKeys, String(product.id)) > 0
    }
    // REGRESSION-FREEZE[thumbnail-least-used-1121]: 공급사 대표와 이미 쓰인 대표는 다시 고른다 — manifest
    if (strictAutofill && preserveHero && (supplierHero || sharedHero)) {
      preserveHero = false
      poolMain = undefined
    }
    const strictOwnKeys = new Set<string>()
    // REGRESSION-FREEZE[autofill-own-photo-exclude-1122]: 같은 상품의 대표·기존 일차 사진(1·2칸)은 새 후보에서 뺀다(채운 뒤 '대표≠일차·앞 일차 중복'으로 조용히 지워지던 칸) — manifest
    if (strictAutofill) {
      if (preserveHero && existingHeroUrl) {
        for (const k of photoIdentityKeys({
          url: existingHeroUrl,
          externalId: (product as { bgImageExternalId?: string | null }).bgImageExternalId,
          originalLink: heroSourceUrl,
        })) strictOwnKeys.add(k)
      }
      for (const row of scheduleArr) {
        for (const [u, src] of [
          [row.imageUrl, row.imageSource],
          [row.imageUrl2, row.imageSource2],
        ] as const) {
          if (!String(u ?? '').trim()) continue
          for (const k of photoIdentityKeys({ url: String(u), externalId: src?.externalId, originalLink: src?.originalLink })) strictOwnKeys.add(k)
        }
      }
    }
    const strictAdopt = (p: PhotoResult, kind: 'cover' | 'day') => {
      const keys = photoIdentityKeys({ url: p.url, externalId: p.externalId, originalLink: p.originalLink })
      for (const k of keys) strictOwnKeys.add(k)
      strictPublicUsage?.add(String(product.id), kind, keys)
    }
    const strictRecord = async (e: PhotoException) => {
      strictExceptions.push(e)
      await recordPhotoException(e)
    }
    if (coverCompressRefused) {
      mainPhoto = { url: '', source: '', photographer: '', originalLink: '' }
      preserveHero = true
    } else if (strictAutofill && !preserveHero && !poolMain) {
      // REGRESSION-FREEZE[place-dict-1128] cover-own-text: 사장님 08:55 — 대표사진도 일정 원문 관광지(규칙 후보, 일차 순)만. 원문 확인 안 된 imageKeyword 는 쓰지 않는다 — manifest
      const dayKeywords = heroPick.candidates ?? []
      // REGRESSION-FREEZE[photo-cover-day-sight]: 도시만 있는 대표 검색어는 빼고 일차 명소를 쓴다 — manifest
      // 핵심 방문지(규칙 대표 검색어)를 먼저, 그다음 일차 명소 — 도시 이름만인 검색어는 coverSearchSights 가 뺀다
      const sights = coverSearchSights([mainQuery], [heroPick.keyword, ...dayKeywords])
      const res = await acquireVerifiedPhoto(
        {
          productId: String(product.id),
          kind: 'cover',
          day: null,
          sights,
          cityTerms: strictTerms.cityTerms,
          destinationText: strictTerms.terms.join(' '),
          usage: strictPublicUsage!,
          origin: 'autofill',
        },
        strictDeps!,
      )
      if (res.ok) {
        mainPhoto = {
          url: res.photo.url,
          source: res.photo.source,
          photographer: res.photo.photographer,
          originalLink: res.photo.originalLink,
          ...(res.photo.externalId ? { externalId: res.photo.externalId } : {}),
          sight: res.photo.sight,
          sightMatch: res.photo.matched,
        }
        strictAdopt(mainPhoto, 'cover')
        console.log(`[AUTOFILL] 대표 ${res.photo.source} ${res.photo.sight}`)
        console.log(JSON.stringify({ kind: 'hero-keyword-result', productId: String(product.id), keyword: heroPick.keyword, sights, result: 'filled', source: res.photo.source, sight: res.photo.sight, sourceUrl: res.photo.originalLink || res.photo.url }))
      } else {
        console.log(JSON.stringify({ kind: 'hero-keyword-result', productId: String(product.id), keyword: heroPick.keyword, sights, result: res.skipped ? 'skipped' : 'empty', reason: res.exception.reason }))
        if (!res.skipped) await strictRecord(res.exception)
        mainPhoto = { url: '', source: '', photographer: '', originalLink: '' }
        preserveHero = true
      }
    } else if (preserveHero) {
      mainPhoto = {
        url: existingHeroUrl,
        source: String(product.bgImageSource ?? 'existing'),
        photographer: '',
        originalLink: '',
      }
    } else if (poolMain) {
      mainPhoto = toPoolResult(poolMain)
      cacheHitCount++
      console.log(`[POOL] 메인 사진 사용`)
    } else {
      // v2: 캐시 사진은 설명·출처를 확인할 수 없어 쓰지 않는다(장소 일치 관문 통과분만)
      const cachedMain = photoChainV2 ? null : await getCachedPhoto(cache, destination, mainQuery, true)
      if (cachedMain) {
        mainPhoto = cachedToResult(cachedMain)
        cacheHitCount++
      } else {
        const chainMain = photoChainV2
          ? await runChain('main', mainQuery, mainQuery, undefined, undefined, {
              placeTerms: [mainQuery, heroPick.keyword],
              destinationTerms: [destination, subjectCtx.destinationEn],
              slotText: subjectCtx.productText,
              slot: 'main',
            })
          : null
        // v2: 재고 사진이 없으면 실패 사유만 남긴다(AI 생성 없음, 2026-11-27 22:44)
        const pexelsMain = photoChainV2 ? null : await fetchPexelsPhotoObject(mainQuery)
        if (!photoChainV2) newFetchCount++
        if (chainMain) {
          mainPhoto = chainMain
          console.log(`[CHAIN] 메인 ${chainMain.source}`)
        } else if (!pexelsMain || isPexelsFallbackUrl(pexelsMain.url)) {
          // REGRESSION-FREEZE[no-ai-photo-1127]: PHOTO-RULES 22:44 — 대표사진도 AI·Gemini 생성 금지. 실사진이 없으면 생성하지 않고 실패 사유만 남긴다 — manifest
          throw new Error('메인 실사진 없음(no_real_photo): 재고 사진 후보가 없어 대표사진을 비워 둡니다(AI 생성 안 함).')
        } else {
          const saved = await savePhotoFromUrl(
            prisma,
            pexelsMain.url,
            destination,
            mainQuery,
            'Pexels',
            pexelsPoolAttribution(pexelsMain),
            AUTOFILL_COVER_MAX_BYTES,
          )
          const fromPool = photoFromPoolSave(saved)
          if (!fromPool) {
            throw new Error('메인 Pexels 이미지를 PhotoPool에 저장하지 못했습니다.')
          }
          mainPhoto = fromPool
          console.log(`[POOL] 메인 Pexels → 풀 저장`)
        }
      }
    }
    if (!preserveHero) {
      mainPhoto = await sealProductCoverPhoto(prisma, destination, mainPhoto, mainQuery, mainPhoto.source)
    }
    if (mainPhoto.url) usage.mark(mainPhoto)

    const maxItineraryDay =
      itineraryRows.length > 0 ? Math.max(...itineraryRows.map((r) => r.day)) : 0
    // REGRESSION-FREEZE[register-schedule-supplier-day-count]: 원문 일수보다 많은 일차(빈 칸 채우기 포함)를 만들지 않는다 — manifest
    const supplierDays = registerSupplierTripDays({ duration: typeof product.duration === "string" ? product.duration : null, title: typeof product.title === "string" ? product.title : null })
    const slotCountRaw = Math.max(scheduleArr.length, SCHEDULE_PHOTOS, maxItineraryDay)
    const slotCount = supplierDays ? Math.min(slotCountRaw, Math.max(supplierDays, scheduleArr.length)) : slotCountRaw
    const workingSchedule = trimRegisterScheduleToSupplierDays(padSchedule(scheduleArr, slotCount), supplierDays).rows
    const schedulePhotos: { photo: PhotoResult; imageKeyword: string }[] = []
    const manualSlotIdx = new Set<number>()
    const preserveExistingPhotoIdx = new Set<number>()
    /** v2: 일차 칸 번호에 맞춰 넣는다(빈 일차가 있어도 뒤 일차 사진이 당겨지지 않게) */
    const putSlot = (n: number, x: { photo: PhotoResult; imageKeyword: string }) => {
      if (photoChainV2) schedulePhotos[n] = x
      else schedulePhotos.push(x)
    }

    const scheduleMaxDay = workingSchedule.reduce((m, e) => Math.max(m, Number(e?.day) || 0), 0)
    for (let n = 0; n < workingSchedule.length; n++) {
      const sched = workingSchedule[n]
      const dayNum = typeof sched?.day === 'number' && sched.day > 0 ? sched.day : n + 1
      if (sched?.imageManualSelected === true && sched?.imageUrl) {
        const manualPhoto = await sealProductCoverPhoto(
          prisma,
          destination,
          {
            url: String(sched.imageUrl),
            source: sched.imageSource?.source || 'manual',
            photographer: sched.imageSource?.photographer || 'manual',
            originalLink: sched.imageSource?.originalLink || '',
            externalId:
              sched.imageSource && typeof (sched.imageSource as { externalId?: string }).externalId === 'string'
                ? (sched.imageSource as { externalId: string }).externalId
                : (sched.imageSource as { externalId?: string })?.externalId != null
                  ? String((sched.imageSource as { externalId: unknown }).externalId)
                  : undefined,
          },
          sched.imageKeyword || `day_${dayNum}`,
          sched.imageSource?.source || 'manual'
        )
        manualSlotIdx.add(n)
        putSlot(n, {
          photo: manualPhoto,
          imageKeyword: sched.imageKeyword || `day_${dayNum}`,
        })
        slotDebug.push({
          day: dayNum,
          imageUrl: manualPhoto.url,
          imageSource: manualPhoto.source,
          candidateOrigin: 'manual-lock',
          semanticKey: normalizeSemanticPoiKey(sched.imageKeyword || `day_${dayNum}`),
          fallbackUsed: false,
        })
        continue
      }
      if (fillMissingOnly && sched) {
        const action = missingDayFillAction(sched, scheduleMaxDay)
        if (action === 'keep') {
          const src = sched.imageSource
          usage.mark(
            {
              url: String(sched.imageUrl),
              originalLink: src?.originalLink || sched.imageSourcePageUrl || '',
              ...(src?.externalId ? { externalId: src.externalId } : {}),
            },
            confirmedTextForScheduleDay(sched),
          )
          putSlot(n, {
            photo: {
              url: String(sched.imageUrl),
              source: src?.source || 'existing',
              photographer: src?.photographer || sched.imagePhotographer || '',
              originalLink: src?.originalLink || sched.imageSourcePageUrl || '',
              ...(src?.externalId ? { externalId: src.externalId } : {}),
              ...(keptImageSourceMeta(src as Record<string, unknown> | undefined) as Partial<PhotoResult>),
            },
            imageKeyword: sched.imageKeyword || `day_${dayNum}`,
          })
          continue
        }
        if (action === 'skip') {
          logAutoPhotoAttempt({
            productId: String(product.id),
            day: dayNum,
            gate: 'missing-day-skip',
            providerErrorClass: null,
            attemptAt: new Date().toISOString(),
            result: 'skipped',
          })
          continue
        }
      }
      const itRow = itineraryRows.find((r) => r.day === dayNum) ?? itineraryRows[n] ?? null

      // REGRESSION-FREEZE[register-photo-no-place-day]: v2 — 장소 없는 날(공항 이동·숙박 없는 귀국일)은 사진을 붙이지 않는다 — manifest
      // REGRESSION-FREEZE[register-photo-travel-day-1121]: 출국(첫 목적지)·귀국(마지막 체류지)·이동일(교통 느낌)은 키워드로 검색 — manifest
      const travelDay = !!sched && registerTravelDayPhotoEligible(sched, scheduleMaxDay)
      if (photoChainV2 && sched && !travelDay && isRegisterScheduleNoPlacePhotoDay(sched, scheduleMaxDay)) {
        console.log(`[GATE] day ${dayNum} 장소 없는 날 — 사진 비움`)
        slotDebug.push({
          day: dayNum,
          imageUrl: '',
          imageSource: '',
          candidateOrigin: 'v2-no-place-day',
          semanticKey: normalizeSemanticPoiKey(`day_${dayNum}`),
          fallbackUsed: false,
          fallbackReason: 'v2-no-place-day',
        })
        continue
      }
      // 사장님 11/01: 도시 이름만 있는 날(경유·이동)은 사진 비움 — 도시=명소(우유니·이과수·카르타고·마트마타 …)는 제외
      if (photoChainV2 && sched && !travelDay && registerScheduleDayIsCityOnlyPhotoSkip(sched)) {
        console.log(`[GATE] day ${dayNum} 도시만 있는 날 — 사진 비움`)
        slotDebug.push({
          day: dayNum,
          imageUrl: '',
          imageSource: '',
          candidateOrigin: 'v2-city-only-day',
          semanticKey: normalizeSemanticPoiKey(`day_${dayNum}`),
          fallbackUsed: false,
          fallbackReason: 'v2-city-only-day',
        })
        continue
      }

      const confirmedDayText = confirmedTextForScheduleDay(sched)
      // 제목·설명·동선·supplierOriginal·자유일 키워드는 입력만 읽는다. 문장은 고치지 않는다.
      // 방향이 없는 날만 검색을 건너뛰고 기존 사진을 유지한다. 예정지·체류지·교통 구간은 아래에서 조건부 검색한다.
      // REGRESSION-FREEZE[autofill-kept-gate-defer-1122]: 자동 채움(strict)은 여기서 건너뛰지 않고 strictDayPick 이 문맥·명소 키워드를 다시 판단한다(일차 명소 키워드가 있어도 조용히 비워 두던 칸) — manifest
      const keptExisting = sched && !travelDay && !strictAutofill ? keptDayImagesWhenConfirmedPlaceSkipped(sched) : null
      if (keptExisting?.skipped) {
        console.log(`[GATE] day ${dayNum} 확인된 관광 없음 — 기존 사진 유지, 풀·hero 생략`)
        preserveExistingPhotoIdx.add(n)
        continue
      }

      const poolRec = poolBySlot.get(n)
      /** v2 관문: 이 일차 장소(키워드·도시) 또는 상품 목적지 도시가 설명에 있어야 하고, 다른 도시 판정은 이 일차 글 기준 */
      const dayGateCtx: MatchGateContext = {
        placeTerms: [sched?.imageKeyword ?? null, itRow?.city ?? null, mapDestination(itRow?.city ?? null)],
        destinationTerms: [destination, subjectCtx.destinationEn],
        slotText: [sched?.title, sched?.routeText, sched?.description, itRow?.city, itRow?.poiNamesRaw, destination]
          .map((x) => String(x ?? ''))
          .join(' '),
        slot: 'day',
        // 문과장 10/31: 그날 일정 요약(제목·설명, 설명 없으면 동선)에 실제로 있는 장소만 일치로 인정
        daySummary: [sched?.title, sched?.description?.trim() ? sched.description : sched?.routeText].map((x) => String(x ?? '')).join(' '),
      }
      /** v2: 후보 설명·주소가 이 일차 도시 또는 명소를 가리키는지 */
      const dayCityOk = (c: ChainCandidate) =>
        dayCandidateCityMatch(c, [itRow?.city ?? null, destination], [sched?.imageKeyword ?? null, c.queryUsed]) != null ||
        photoMatchGate(
          { altText: c.altText, pageUrl: c.pageUrl ?? c.originalLink, width: c.width, height: c.height, photographer: c.photographer, originalLink: c.originalLink, externalId: c.externalId },
          dayGateCtx
        ).ok
      let photo: PhotoResult | null = null
      let keywordUsed = `day ${dayNum}`
      let selectedOrigin = 'itinerary_hero'
      let selectedSemanticKey = normalizeSemanticPoiKey(keywordUsed)
      let fallbackUsed = false
      let fallbackReason: string | undefined
      const dayFacts = scheduleDayPhotoFacts(sched)

      const strictDayPick = async (): Promise<DayPhotoPick<PhotoResult>> => {
        const keep = (unresolvedReason: string): DayPhotoPick<PhotoResult> => {
          logAutoPhotoAttempt({
            productId: String(product.id),
            day: dayNum,
            gate: `autofill-keep:${unresolvedReason}`.slice(0, 80),
            providerErrorClass: null,
            attemptAt: new Date().toISOString(),
            result: 'skipped',
          })
          return {
          photo: null,
          stage: 'kept',
          imageUrl: sched?.imageUrl ?? null,
          imageUrl2: sched?.imageUrl2 ?? null,
          title: sched?.title ?? null,
          description: sched?.description ?? null,
          routeText: sched?.routeText ?? null,
          unresolvedReason,
          generateInvoked: false,
          }
        }
        // REGRESSION-FREEZE[photo-day-keyword-fill]: 그날 원문으로 확인된 키워드만 쓰고, 다른 날 키워드는 버린다 — manifest
        // REGRESSION-FREEZE[photo-keyword-own-day-1127]: 다른 일차 키워드는 쓰지 않고 그날 원문 명소만 — manifest
        // REGRESSION-FREEZE[photo-wrong-path-1128]: 원문 명소 1순위·도시 대표는 머무는 날만·출국/귀국/공항만은 빈칸. 저장된 키워드·travelRep 우회 금지 — manifest
        const dayFactsForPlan = {
          day: dayNum,
          title: sched?.title ?? null,
          routeText: sched?.routeText ?? null,
          description: sched?.description ?? null,
          hotelText: sched?.hotelText ?? null,
          imageKeyword: sched?.imageKeyword ?? null,
          imageKeyword2: sched?.imageKeyword2 ?? null,
          supplierText: scheduleRowSupplierText(sched as never),
          otherDaysText: scheduleOtherDaysText(workingSchedule as never, dayNum),
        }
        const plan = planDayPhotoSave(dayFactsForPlan, {
          destinationText: [destination, itRow?.city ?? ''].join(' '),
          maxDay: scheduleMaxDay,
          allRows: workingSchedule as never,
        })
        if (plan.action !== 'search') return keep(plan.action === 'empty' ? plan.reason : plan.reason)
        const exclude = new Set(strictOwnKeys)
        // REGRESSION-FREEZE[autofill-silent-record-1122]: 찾기 중 예외는 상품 전체 500(무기록) 대신 이 칸 예외로 남긴다 — manifest
        const res = await acquireOrRecordError(() => acquireVerifiedPhoto(
          {
            productId: String(product.id),
            kind: 'day',
            day: dayNum,
            dayFacts: dayFactsForPlan,
            sights: plan.sights,
            maxDay: scheduleMaxDay,
            allRows: workingSchedule as never,
            cityTerms: strictTerms.cityTerms,
            destinationText: [...strictTerms.terms, itRow?.city ?? ''].join(' ').trim(),
            usage: strictPublicUsage!,
            exclude,
            origin: 'autofill',
            // REGRESSION-FREEZE[pending-heal-gate-trial-1206]: 넣은 뒤 등록 게이트가 다시 불일치로 막을 사진은 채우지 않는다 — manifest
            gateTrial: (ph) =>
              dayPhotoGateTrial({ productId: String(product.id), destinationTerms: strictTerms.terms, schedule: JSON.stringify(workingSchedule), day: dayNum, photo: ph }).map((b) => b.reason),
          },
          strictDeps!,
        ), { productId: String(product.id), day: dayNum, kind: 'day', sight: plan.sights[0] ?? (sched?.imageKeyword?.trim() || null), origin: 'autofill' })
        if (!res.ok) {
          if (!res.skipped) await strictRecord(res.exception)
          return keep(res.exception.reason.slice(0, 120))
        }
        const adopted: PhotoResult = {
          url: res.photo.url,
          source: res.photo.source,
          photographer: res.photo.photographer,
          originalLink: res.photo.originalLink,
          ...(res.photo.externalId ? { externalId: res.photo.externalId } : {}),
          // REGRESSION-FREEZE[pool-citymatch-1127]: 풀 채택은 cityMatch 'pool', 새로 찾은 사진은 'meta' 로 근거를 남긴다 — manifest
          cityMatch: res.photo.via === 'pool' ? 'pool' : 'meta',
          sight: res.photo.sight,
          sightMatch: res.photo.matched,
          license: res.photo.license,
          query: res.photo.query,
          filledAt: res.photo.filledAt,
          via: res.photo.via,
          title: res.photo.title,
          tags: res.photo.tags,
          alt: res.photo.alt,
        }
        strictAdopt(adopted, 'day')
        keywordUsed = res.photo.sight
        return { photo: adopted, stage: 'chain', imageUrl: adopted.url, imageUrl2: null, title: null, description: null, routeText: null, unresolvedReason: null, generateInvoked: false }
      }

      const picked = strictAutofill ? await strictDayPick() : await selectScheduleDayPhoto({
        facts: dayFacts,
        existing: {
          imageUrl: sched?.imageUrl ?? null,
          imageUrl2: sched?.imageUrl2 ?? null,
          title: sched?.title ?? null,
          description: sched?.description ?? null,
          routeText: sched?.routeText ?? null,
        },
        isUsed: (candidate) => usage.isUsed(candidate),
        sameSightReuse: (candidate) => usage.sameSight(candidate, confirmedDayText),
        loadPool: async () => {
          if (!poolRec) return null
          const cand = toPoolResult(poolRec)
          return {
            ...cand,
            altText: [poolRec.attractionName, poolRec.cityName].filter(Boolean).join(' '),
            label: poolRec.attractionName,
            pageUrl: poolRec.sourceUrl,
          }
        },
        loadHero: async () => routeDaySlotHero(),
        loadChain: async () => {
          // REGRESSION-FREEZE[register-photo-no-city-substitute]: v2 일차 사진은 그날 키워드로만 — 상품 도시(mainQuery) 대체 검색 금지 — manifest
          const scopedQuery = photoContextSearchQuery(dayFacts)
          const chainKw =
            scopedQuery ||
            normalizeToPlaceName(sched?.imageKeyword ?? '') ||
            (/^day \d+$/.test(keywordUsed) ? '' : normalizeToPlaceName(keywordUsed)) ||
            normalizeToPlaceName(firstMatchingScheduleSpotEn(String(sched?.routeText ?? '')) ?? '')
          if (!chainKw || !photoChainV2 || sightSearchQueries(chainKw).length === 0) return null
          const stock = await runChain(
            `day${dayNum}`,
            chainKw,
            `${destination}_${dayNum}`,
            (c) => normAssetUrl(c.url) !== normAssetUrl(mainPhoto.url) && dayCityOk(c),
            'meta',
            dayGateCtx,
            confirmedDayText,
          )
          if (!stock) return null
          return { ...stock, altText: stock.originalLink, pageUrl: stock.originalLink, label: chainKw }
        },
      })
      photo = picked.photo
      if (picked.stage === 'pool' && photo) {
        keywordUsed = poolRec?.attractionName?.trim() || keywordUsed
        selectedOrigin = 'pool'
        if (photoChainV2) photo.cityMatch = 'pool'
        selectedSemanticKey = normalizeSemanticPoiKey(poolRec?.attractionName || `pool_${n}`)
        usage.mark(photo, confirmedDayText)
        usedSemanticKeys.add(selectedSemanticKey)
      } else if (picked.stage === 'chain' && photo) {
        fallbackUsed = true
        selectedOrigin = `chain-${photo.source.toLowerCase()}`
        usage.mark(photo, confirmedDayText)
      } else if (picked.stage === 'kept') {
        fallbackReason = picked.unresolvedReason ?? 'no_verified_real_photo'
      }

      if (!photo && photoChainV2 && !blocksAutomaticDayPhotoGeneration(dayFacts)) {
        // v2: 설명 없는 대체 검색·풀 재사용(장소 확인 불가)은 쓰지 않는다 → '사진 필요'로 비워 둔다
        fallbackReason = picked.stage === 'kept' ? picked.unresolvedReason ?? 'v2-no-verified-candidate' : 'v2-no-verified-candidate'
      }
      if (!photo && !photoChainV2 && !blocksAutomaticDayPhotoGeneration(dayFacts)) {
        const fallbackKw =
          photoContextSearchQuery(dayFacts) ||
          normalizeToPlaceName(keywordUsed) ||
          normalizeToPlaceName(sched?.imageKeyword ?? '') ||
          mainQuery
        const pexelsPhoto = await fetchPexelsPhotoObject(fallbackKw)
        const attractionLabel = `${destination}_${dayNum}`
        const pexelsResult = pexelsToResult(pexelsPhoto)
        const sameAsHero = normAssetUrl(pexelsResult.url) === normAssetUrl(mainPhoto.url)
        const alreadyUsed = usage.isUsed(pexelsResult)
        const fallbackUrl = isPexelsFallbackUrl(pexelsPhoto.url)
        if (!fallbackUrl && !sameAsHero && !alreadyUsed) {
          newFetchCount++
          const saved = await savePhotoFromUrl(
            prisma,
            pexelsPhoto.url,
            destination,
            attractionLabel,
            'Pexels',
            pexelsPoolAttribution(pexelsPhoto),
            AUTOFILL_DAY_MAX_BYTES,
          )
          photo = photoFromPoolSave(saved)
          fallbackReason = photo ? 'fallback-pexels' : 'fallback-pool-save-failed'
        } else {
          const fallbackCity = (itRow?.city ?? destination).split(',')[0].trim()
          const poolFallbackList = await prisma.photoPool.findMany({
            where: {
              OR: [
                { attractionName: { contains: keywordUsed } },
                { cityName: { contains: fallbackCity } },
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 30,
          })
          const poolFallbackOrdered = photoChainV2
            ? rotatePoolWithinCity(poolFallbackList as PoolPhotoRecord[], recentIndex)
            : poolFallbackList
          for (const rec of poolFallbackOrdered) {
            const fromPool = toPoolResult(rec as PoolPhotoRecord)
            if (!usage.isUsed(fromPool) && normAssetUrl(fromPool.url) !== normAssetUrl(mainPhoto.url)) {
              photo = fromPool
              fallbackReason = 'fallback-pool-reuse'
              if (photoChainV2) photo.cityMatch = 'pool'
              break
            }
          }
          if (!photo) {
            fallbackReason = fallbackUrl
              ? 'fallback-pexels-placeholder-skipped'
              : sameAsHero
                ? 'fallback-hero-overlap-skipped'
                : 'fallback-duplicate-url-skipped'
          }
        }
        if (
          photo &&
          !dayPoolOrHeroAllowed(
            {
              altText: photo.originalLink,
              pageUrl: photo.originalLink,
              originalLink: photo.originalLink,
              externalId: photo.externalId,
              photographer: photo.photographer,
            },
            confirmedDayText,
          ).ok
        ) {
          photo = null
        }
        if (photo) {
          fallbackUsed = true
          selectedOrigin = 'fallback'
          selectedSemanticKey = normalizeSemanticPoiKey(keywordUsed)
          usage.mark(photo, confirmedDayText)
          usedSemanticKeys.add(normalizeSemanticPoiKey(keywordUsed))
        }
      }

      if (!photo) {
        slotDebug.push({
          day: dayNum,
          imageUrl: '',
          imageSource: '',
          candidateOrigin: selectedOrigin,
          semanticKey: selectedSemanticKey,
          fallbackUsed,
          fallbackReason,
        })
        continue
      }

      if (photoChainV2 && photo.aiLabel === undefined) {
        // 풀에 있던 생성 이미지 재사용 등: 생성 문장을 모르면 키워드로 기록
        photo = { ...photo, aiLabel: dayPhotoAiLabel(photo, null, keywordUsed) }
      }
      let sealedSlot = await sealProductCoverPhoto(prisma, destination, photo, keywordUsed, photo.source)
      if (photoChainV2) {
        // 일차 사진 정책: 측정해서 1200px·출처·용량을 보고, 걸리면 다음 후보 한 번 → 그래도 안 되면 '사진 필요'
        const verdictOf = async (ph: PhotoResult) => {
          const pr = await probeStoredImage(ph.url)
          return checkDayPhotoPolicy({
            url: ph.url,
            source: ph.source,
            photographer: ph.photographer,
            originalLink: ph.originalLink,
            isGenerated: ph.aiLabel?.isGenerated === true,
            prompt: ph.aiLabel?.prompt ?? null,
            width: pr.width,
            bytes: pr.bytes,
          })
        }
        let verdict = await verdictOf(sealedSlot)
        if (!verdict.ok) {
          const first = verdict.reasons.join(',')
          const retry = strictAutofill ? null : await runChain(
            `day${dayNum}-policy-retry`,
            normalizeToPlaceName(keywordUsed) || keywordUsed,
            `${destination}_${dayNum}`,
            (c) =>
              normAssetUrl(c.url) !== normAssetUrl(mainPhoto.url) &&
              normAssetUrl(c.url) !== normAssetUrl(sealedSlot.url) &&
              dayCityOk(c),
            'meta',
            // 정책 재시도도 같은 관문(그날 일정 요약 장소·사람 주인공·차량)
            dayGateCtx,
            confirmedDayText,
          )
          if (retry && dayPoolOrHeroAllowed(
            { altText: retry.originalLink, pageUrl: retry.originalLink, originalLink: retry.originalLink, externalId: retry.externalId, photographer: retry.photographer },
            confirmedDayText,
          ).ok) {
            usage.mark(retry, confirmedDayText)
            const sealedRetry = await sealProductCoverPhoto(prisma, destination, retry, keywordUsed, retry.source)
            verdict = await verdictOf(sealedRetry)
            if (verdict.ok) {
              sealedSlot = sealedRetry
              photo = retry
              selectedOrigin = `policy-retry-${retry.source.toLowerCase()}`
            }
          }
          if (!verdict.ok) {
            if (strictAutofill) {
              await strictRecord(
                dayPolicyDropException({ productId: String(product.id), day: dayNum, kind: 'day', sight: keywordUsed, origin: 'autofill' }, verdict.reasons),
              )
            }
            slotDebug.push({
              day: dayNum,
              imageUrl: '',
              imageSource: '',
              candidateOrigin: selectedOrigin,
              semanticKey: selectedSemanticKey,
              fallbackUsed,
              fallbackReason: `day-photo-policy:${first}`.slice(0, 200),
            })
            continue
          }
        }
      }
      putSlot(n, { photo: sealedSlot, imageKeyword: keywordUsed })
      slotDebug.push({
        day: dayNum,
        imageUrl: photo.url,
        imageSource: photo.source,
        candidateOrigin: selectedOrigin,
        semanticKey: selectedSemanticKey,
        fallbackUsed,
        fallbackReason,
      })
    }

    if (photoChainV2) {
      // 대표≠일차: 자동으로 고른 일차 사진이 대표 사진(또는 앞 일차)과 같으면 비운다(관리자 고정 사진은 유지)
      const autoOnly = workingSchedule.map((_, i) =>
        manualSlotIdx.has(i) || !schedulePhotos[i] ? null : { url: schedulePhotos[i]!.photo.url, i }
      )
      const kept = dropDayPhotosDuplicatingMain(mainPhoto.url, autoOnly)
      autoOnly.forEach((a, i) => {
        if (a && !kept[i]) delete schedulePhotos[i]
      })
    }

    const scheduleSecondaryPhotos: ({ photo: PhotoResult; imageKeyword: string } | null)[] = new Array(
      workingSchedule.length,
    ).fill(null)
    for (let n = 0; n < workingSchedule.length; n++) {
      const sched = workingSchedule[n]
      const kw2 = typeof sched?.imageKeyword2 === 'string' ? sched.imageKeyword2.trim() : ''
      if (!kw2) continue
      if (strictAutofill) continue
      if (preserveExistingPhotoIdx.has(n)) continue
      if (photoChainV2 && sched && (isRegisterScheduleNoPlacePhotoDay(sched, scheduleMaxDay) || registerScheduleDayIsCityOnlyPhotoSkip(sched))) continue
      const existing2 = sched?.imageUrl2 ? String(sched.imageUrl2).trim() : ''
      if (existing2) continue
      const primaryUrl = schedulePhotos[n]?.photo?.url ?? sched?.imageUrl ?? null
      const query = normalizeToPlaceName(kw2) || kw2
      if (photoChainV2) {
        const dayNum2 = typeof sched?.day === 'number' && sched.day > 0 ? sched.day : n + 1
        const stock2 = await runChain(`day${dayNum2}-slot2`, query, `${destination}_${dayNum2}_slot2`, (c) =>
          primaryUrl == null || normAssetUrl(c.url) !== normAssetUrl(String(primaryUrl))
        )
        if (!stock2) continue
        if (
          !dayPoolOrHeroAllowed(
            {
              altText: stock2.originalLink,
              pageUrl: stock2.originalLink,
              originalLink: stock2.originalLink,
              externalId: stock2.externalId,
              photographer: stock2.photographer,
            },
            confirmedTextForScheduleDay(sched),
          ).ok
        ) {
          continue
        }
        usage.mark(stock2, confirmedTextForScheduleDay(sched))
        const sealed2 = await sealProductCoverPhoto(prisma, destination, stock2, kw2, stock2.source)
        scheduleSecondaryPhotos[n] = { photo: sealed2, imageKeyword: kw2 }
        continue
      }
      const pexelsPhoto = await fetchPexelsPhotoObject(query)
      const pexelsResult = pexelsToResult(pexelsPhoto)
      const sameAsPrimary =
        primaryUrl != null && normAssetUrl(pexelsResult.url) === normAssetUrl(String(primaryUrl))
      const alreadyUsed = usage.isUsed(pexelsResult)
      if (isPexelsFallbackUrl(pexelsPhoto.url) || sameAsPrimary || alreadyUsed) continue
      newFetchCount++
      const dayNum = typeof sched?.day === 'number' && sched.day > 0 ? sched.day : n + 1
      const attractionLabel = `${destination}_${dayNum}_slot2`
      const saved = await savePhotoFromUrl(
        prisma,
        pexelsPhoto.url,
        destination,
        attractionLabel,
        'Pexels',
        pexelsPoolAttribution(pexelsPhoto),
        AUTOFILL_DAY_MAX_BYTES,
      )
      const fromPool = photoFromPoolSave(saved)
      if (!fromPool) continue
      let photo: PhotoResult = fromPool
      if (
        !dayPoolOrHeroAllowed(
          {
            altText: photo.originalLink,
            pageUrl: photo.originalLink,
            originalLink: photo.originalLink,
            externalId: photo.externalId,
            photographer: photo.photographer,
          },
          confirmedTextForScheduleDay(sched),
        ).ok
      ) {
        continue
      }
      usage.mark(photo, confirmedTextForScheduleDay(sched))
      photo = await sealProductCoverPhoto(prisma, destination, photo, kw2, photo.source)
      scheduleSecondaryPhotos[n] = { photo, imageKeyword: kw2 }
    }

    console.log(`${LOG_PREFIX} 최종 5장: 재사용 ${cacheHitCount} / 신규 ${newFetchCount}`)

    const prevByDay = new Map<number, ScheduleEntry>()
    for (const it of workingSchedule) prevByDay.set(Number(it.day), it)
    const updatedSchedule: ScheduleEntry[] = preserveStoredScheduleDayEvidence(preserveScheduleRouteText(workingSchedule.map((item, i) => {
      const slot = schedulePhotos[i]
      const photo = slot?.photo
      const secondary = scheduleSecondaryPhotos[i]
      const photo2 = secondary?.photo
      const keepExisting = preserveExistingPhotoIdx.has(i)
      const persisted = daySelectionPersistSlice(item, { imageUrl: photo?.url ?? null, imageUrl2: photo2?.url ?? null }, keepExisting)
      return {
        day: item.day,
        title: persisted.title,
        description: persisted.description,
        routeText: persisted.routeText,
        supplierOriginal: persisted.supplierOriginal,
        imageKeyword: resolveScheduleImageKeywordForDb(
          item.imageKeyword,
          slot?.imageKeyword,
          `day_${item.day ?? i + 1}`,
        ),
        imageKeyword2: item.imageKeyword2,
        imageUrl: persisted.imageUrl,
        imageUrl2: persisted.imageUrl2,
        imagePhotographer: photo?.photographer ?? item.imagePhotographer ?? null,
        imageSourcePageUrl: photo?.originalLink ?? item.imageSourcePageUrl ?? null,
        imageSource: photo
          ? {
              source: photo.source,
              photographer: photo.photographer,
              originalLink: photo.originalLink,
              ...(photo.externalId ? { externalId: photo.externalId } : {}),
              ...(photo.cityMatch ? { cityMatch: photo.cityMatch } : {}),
              ...(photo.sight ? { sight: photo.sight, sightMatch: photo.sightMatch ?? '' } : {}),
              ...(photo.license ? { license: photo.license } : {}),
              ...(photo.query ? { query: photo.query } : {}),
              ...(photo.filledAt ? { filledAt: photo.filledAt } : {}),
              ...(photo.via ? { via: photo.via } : {}),
              ...(photo.title ? { title: photo.title } : {}),
              ...(photo.tags && photo.tags.length > 0 ? { tags: photo.tags } : {}),
              ...(photo.alt ? { alt: photo.alt } : {}),
              ...(photo.aiLabel ? photo.aiLabel : {}),
            }
          : item.imageSource,
        imageSource2: photo2
          ? {
              source: photo2.source,
              photographer: photo2.photographer,
              originalLink: photo2.originalLink,
              ...(photo2.externalId ? { externalId: photo2.externalId } : {}),
            }
          : item.imageSource2,
        imageManualSelected: item.imageManualSelected === true,
        imageSelectionMode: item.imageSelectionMode ?? null,
        imageCandidateOrigin: slotDebug[i]?.candidateOrigin ?? item.imageCandidateOrigin ?? null,
      }
    }), workingSchedule), storedScheduleRows)

    const coverCandidates = schedulePhotos
      .map((sp, i) => {
        const sched = workingSchedule[i]
        if (!sched?.day || !sp?.photo?.url) return null
        const meta: ScheduleImageLike = {
          day: sched.day,
          imageUrl: sp.photo.url,
          title: sched.title,
          description: sched.description,
          imageKeyword: sp.imageKeyword ?? sched.imageKeyword,
        }
        return { meta, photo: sp.photo }
      })
      .filter((x): x is { meta: ScheduleImageLike; photo: PhotoResult } => x != null)
    const bestCover = photoChainV2 ? null : pickRepresentativeCoverScheduleDay(coverCandidates.map((c) => c.meta))
    // v2: 대표 사진은 메인 사진 그대로(일차 사진을 대표로 올리지 않음 → 대표≠일차)
    let bgPhoto =
      bestCover && bestCover.imageUrl
        ? coverCandidates.find((c) => c.meta === bestCover)?.photo ?? mainPhoto
        : mainPhoto
    if (!preserveHero) {
      bgPhoto = await sealProductCoverPhoto(
        prisma,
        destination,
        bgPhoto,
        (bestCover?.imageKeyword || 'cover').toString().slice(0, 80),
        bgPhoto.source
      )
    }

    const scheduleStrFinal = await stringifyScheduleWithPexelsRehost(
      product.id as string,
      updatedSchedule,
      destination,
      itineraryRows
    )
    const bgMeta = resolveProductBgImageFieldsFromPhoto(bgPhoto)
    const strictNoCover = strictAutofill && !existingHeroUrl && !bgPhoto.url
    if (strictNoCover) {
      await prisma.product.update({ where: { id: product.id as string }, data: { schedule: scheduleStrFinal } })
    } else await prisma.product.update({
      where: { id: product.id as string },
      data: await gatedAutoCoverUpdateData(product, bgPhoto, mainQuery, {
        ...processImagesProductUpdate(preserveHero, scheduleStrFinal, {
          bgImageUrl: bgPhoto.url,
          bgImageRehostSearchLabel: mainQuery.slice(0, 120),
          ...bgMeta,
        }),
      }),
    })

    for (const row of updatedSchedule) {
      const prev = prevByDay.get(Number(row.day))
      const prevUrl = prev?.imageUrl ? String(prev.imageUrl) : ''
      const nextUrl = row.imageUrl ? String(row.imageUrl) : ''
      if (!nextUrl) continue
      if (row.imageManualSelected === true) continue
      if (prevUrl === nextUrl) continue
      await recordAssetUsage({
        assetPath: nextUrl,
        productId: String(product.id),
        day: Number(row.day),
        selectionMode: 'auto',
        sourceType: row.imageSource?.source || 'auto-selected',
        actorType: 'system',
        actorId: null,
        notes: prevUrl ? `replaced:${prevUrl}` : 'auto-initial',
      })
    }

    console.log(`${LOG_PREFIX} 최종 DB 업데이트 성공`)
    console.log(`[STEP 4] 최종 업데이트 완료`)

    const filledCount = countNewlyFilledPhotoSlots({
      beforeDayUrls: scheduleArr.map((item) => item.imageUrl),
      afterDayUrls: updatedSchedule.map((item) => item.imageUrl),
      beforeCover: typeof product.bgImageUrl === 'string' ? product.bgImageUrl : null,
      afterCover: preserveHero ? (typeof product.bgImageUrl === 'string' ? product.bgImageUrl : null) : bgPhoto.url,
      coverCounts: !preserveHero,
    })
    const response: Record<string, unknown> = {
      cacheHit: cacheHitCount,
      newFetch: newFetchCount,
      ...(strictAutofill
        ? { exceptions: strictExceptions.map((e) => ({ productId: e.productId, day: e.day, kind: e.kind, sight: e.sight, query: e.query, reason: e.reason, detail: e.detail })) }
        : {}),
    }
    if (debugMode) {
      response.processImagesTrace = {
        productId: product.id,
        hero: {
          imageUrl: mainPhoto.url,
          imageSource: mainPhoto.source,
          semanticKey: normalizeSemanticPoiKey(mainQuery),
          heroKeywordSource: heroPick.source,
        },
        slots: slotDebug,
        ...(photoChainV2 ? { photoChain: 'v2', chain: chainTrace } : {}),
      }
    }
    return replyWithFilledCount(filledCount, response, 'travel.process-images.ok')
  } catch (error) {
    const message = error instanceof Error ? error.message : '이미지 처리 실패'
    console.error('[DEBUG] process-images 예외:', error instanceof Error ? (error as Error).stack : error)
    return jsonWithLeakGuard({ success: false, error: message }, 'travel.process-images.catch', { status: 500 })
  }
}
