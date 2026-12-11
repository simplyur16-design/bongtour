/**
 * 등록대기(사진 수급 전) Product.schedule 셀프힐 + 레인별 검증 — Pexels/Gemini 호출 없음.
 * 힐이 등록 SSOT로 고친 뒤 검증 통과만 pending. 실패는 재힐 루프 후 pre_photo_blocked.
 * REGRESSION-FREEZE[register-pre-photo-self-heal]: pending 사진 생성 금지 — manifest
 * REGRESSION-FREEZE[register-pre-photo-self-heal]: verify-fail retry clear — manifest
 * REGRESSION-FREEZE[register-admin-lane-pre-photo]: 등록화면 레인으로 힐·검증 — manifest
 * REGRESSION-FREEZE[pending-approve-photos-ready]: 사진 완료 skip photosReady SSOT — manifest
 * REGRESSION-FREEZE[pre-photo-keyword-verify-before-photos]: 키워드가 나와도 검증 스탬프 — manifest
 * REGRESSION-FREEZE[register-pre-photo-parser-fix]: 검증 실패는 등록대기 금지 — manifest
 * REGRESSION-FREEZE[register-pre-photo-pending-verify-gate]: pre_photo_blocked — manifest
 * REGRESSION-FREEZE[register-pre-photo-city-soft-dup-not-bleed]: dest 미지정은 제목에서만 추론 — manifest
 * REGRESSION-FREEZE[register-pre-photo-heal-prisma-retry]: pooler 끊김은 재시도 후 저장 — manifest
 * REGRESSION-FREEZE[register-pre-photo-la-vallee-not-los-angeles]: 힐이 고친 routeText 도 저장 — manifest
 * REGRESSION-FREEZE[supplier-title-no-sale-status-season]: 판매마감·잔여좌석 제목 힐 — manifest
 * REGRESSION-FREEZE[register-pre-photo-country-schedule-self-heal]: mismatch→geo rematerialize — manifest
 * REGRESSION-FREEZE[register-pending-quality-keyword-desc-departure]: pending 지방출발 재추론 — manifest
 * REGRESSION-FREEZE[register-pre-photo-heal-keep-hotel-meal]: 힐이 hotelText·식사 필드를 버리지 않음 — manifest
 * REGRESSION-FREEZE[register-pre-photo-lane-rematerialize]: FIT는 Fit master→schedule 동기화 후 heal — manifest
 * REGRESSION-FREEZE[register-ingest-theme-category-slots]: 제목 골프·러닝 → sportsThemeTag 힐 — manifest
 * REGRESSION-FREEZE[heal-never-write-product-title]: Product.title 힐 미기록 — manifest
 * REGRESSION-FREEZE[heal-write-guard-registered]: registered inferred 필드 skip·audit — manifest
 */
import { applyParse2PlaceKeywords } from '@/lib/parse2-day-keyword-1211'
import type { StoredScheduleDay } from '@/lib/parse2/common/stored'
import { buildRegisterParse2Geo, departureFieldsFromParse2 } from '@/lib/register-parse2-geo'
import { selectHealQueueOpenFirst } from '@/lib/register-pre-photo-heal-queue-order'
import { isRegisterIngestDomesticKoreaProduct } from '@/lib/register-ingest-reject-domestic-korea'
import {
  decideHealFieldWrite,
  logHealFieldAudit,
  mergeRegisteredHealNeedsReviewIntoRawMeta,
  truncateHealAuditValue,
  type HealWriteField,
} from '@/lib/register-pending-heal-write-guard'
import { sanitizeHighlightPointsIfNoisy } from '@/lib/highlight-points-supplier-noise'
import { prisma } from '@/lib/prisma'
import { auditIcnTerminalClaims, logIcnTerminalClaimAudit, logIcnTerminalClaimAuditBatch } from '@/lib/icn-terminal-claim-audit'
import {
  evaluateRegionConsistencyForProduct,
  REGION_MISMATCH_GATE_ENFORCE,
  scheduleJsonToRegionText,
} from '@/lib/register-region-consistency'
import { rematerializeRegisterPrePhotoByLane } from '@/lib/register-pre-photo-lane-rematerialize'
import { syncScheduleImageKeywordsFromFitMasterDb } from '@/lib/fit-itinerary-sync-schedule-image-keywords'
import { isScheduleSupplierOriginalLocked } from '@/lib/schedule-supplier-original-lock'
import { withPrismaRetry } from '@/lib/prisma-retry'
import {
  REGISTER_PRE_PHOTO_HEAL_ITINERARY_DAY_CAP,
  yieldRegisterPrePhotoHealBudget,
} from '@/lib/register-pre-photo-ingest-db-budget'
import { normalizeSupplierOrigin } from '@/lib/normalize-supplier-origin'
import {
  canonicalSportsThemeTags,
  resolveRegisterAdminLane,
  type RegisterAdminLane,
} from '@/lib/register-admin-lane'
import { inferSportsThemeTagsFromListingHaystack } from '@/lib/product-listing-kind'
import { isRegisterPendingPhotosReady } from '@/lib/register-pending-photos-ready'
import {
  clearRegisterPrePhotoKeywordsForVerifyIssues,
  healRegisterPrePhotoSchedule,
  isObviouslyBrokenScheduleImageUrl,
  probeRegisterScheduleImageUrl,
  registerPrePhotoVerifyIssuesAreHealRetryable,
  type RegisterPrePhotoHealNote,
} from '@/lib/register-pre-photo-self-heal'
import {
  pendingNeedsCountryScheduleGeoHeal,
  rematerializePendingProductCountryGeo,
  scrubPoisonedScheduleDayTitlesForCountryKey,
} from '@/lib/register-pre-photo-country-schedule-self-heal'
import {
  inferRegisterPendingDestinationFromTitle,
  mergeRegisterPrePhotoStampIntoRawMeta,
  verifyRegisterPrePhoto,
} from '@/lib/register-pre-photo-verify'
import {
  buildHealPendingDepartureResolveArgs,
  scheduleRowsToInferHaystack,
} from '@/lib/register-product-departure-airport-save'
import { isRegisterPrePhotoPlaceLikeDestination } from '@/lib/register-schedule-cross-continent-keyword-guard'
import { isSupplierListingTitleUnacceptable } from '@/lib/supplier-listing-title-unacceptable'
import { buildPlaceNameSpellingReview, mergePlaceNameSpellingReviewIntoRawMeta } from '@/lib/place-name-spelling'
import {
  hasSupplierHomepageForbiddenTitlePhrase,
  normalizeSupplierRegisterListingTitle,
  stripSupplierTitleUiNoise,
} from '@/lib/supplier-product-title-display'
import {
  REGISTER_PRE_PHOTO_BLOCKED_STATUS,
  formatPrePhotoBlockedReason,
  registrationStatusAfterPrePhotoVerify,
} from '@/lib/register-pre-photo-pending-queue'

export type HealPendingPrePhotoOpts = {
  limit?: number
  probeImageUrls?: boolean
  dryRun?: boolean
  productId?: string
  /** 문과장 1106 v4: 패키지 thin remat 실패 관찰용(테스트 probe·운영 보고). 입력값은 넘기지 않음. */
  onRematError?: (e: RegisterPrePhotoHealRematError) => void
}

/** 문과장 1106 v4: remat 실패 — 상품 id 와 오류 종류만(본문·URL·자격증명 등 민감 입력 없음) */
export type RegisterPrePhotoHealRematError = { productId: string; errorName: string; errorCode: string | null }

export function summarizeRegisterPrePhotoHealRematError(productId: string, e: unknown): RegisterPrePhotoHealRematError {
  const o = e && typeof e === 'object' ? (e as { name?: unknown; code?: unknown }) : {}
  const name = typeof o.name === 'string' && o.name ? o.name.slice(0, 60) : typeof e
  const code = typeof o.code === 'string' || typeof o.code === 'number' ? String(o.code).slice(0, 40) : null
  return { productId, errorName: name, errorCode: code }
}

export type HealPendingPrePhotoResult = {
  scanned: number
  healed: number
  verified: number
  verifyFailed: number
  blocked: number
  promoted: number
  skippedPhotosReady: number
  skippedUnchanged: number
  failed: number
  /** 문과장 1106 v4: thin remat 예외 수(예전엔 .catch(() => null) 로 조용히 삼킴) — 힐 자체는 기존처럼 계속 */
  rematFailed: number
  rematErrorsSample: RegisterPrePhotoHealRematError[]
  ingestPerGeo: 1
  ingestSkipped: 'listing_collect_not_in_this_job'
  notesSample: RegisterPrePhotoHealNote[]
  byLane: Record<RegisterAdminLane, number>
}

/** pending·차단·등록완료 모두 일정 scrub. registered는 상태 강등 금지. */
const GATEABLE_STATUSES = new Set(['', 'pending', REGISTER_PRE_PHOTO_BLOCKED_STATUS, 'registered'])
/** 검증 실패 시 키워드 비움→재힐→재검증 최대 횟수 */
const VERIFY_FAIL_HEAL_RETRY_MAX = 4

function parseScheduleRows(raw: string | null): Array<Record<string, unknown>> {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : []
  } catch {
    return []
  }
}

const HEAL_SCAN_SELECT = {
  id: true,
  title: true,
  originalTitle: true,
  rawTitle: true,
  summary: true,
  highlightPoints: true,
  highlightPointsRaw: true,
  hotelSummaryText: true,
  themeTags: true,
  destination: true,
  originSource: true,
  originUrl: true,
  countryKey: true,
  schedule: true,
  bgImageUrl: true,
  listingKind: true,
  productType: true,
  sportsThemeTag: true,
  rawMeta: true,
  registrationStatus: true,
  localDepartureTag: true,
  departureAirportLabel: true,
  airline: true,
  includedText: true,
  rejectReason: true,
  rejectedAt: true,
  autoRegisterBlockReason: true,
  registerPrePhotoQueueReady: true,
  registerPhotosReady: true,
  brand: { select: { brandKey: true } },
  departures: { select: { outboundDepartureAirport: true, carrierName: true }, take: 20 },
} as const

export async function healPendingRegisterPrePhoto(
  opts?: HealPendingPrePhotoOpts,
): Promise<HealPendingPrePhotoResult> {
  const limit = Math.min(500, Math.max(1, Math.floor(opts?.limit ?? 80)))
  const probeImageUrls = opts?.probeImageUrls === true
  const dryRun = opts?.dryRun === true
  const notesSample: RegisterPrePhotoHealNote[] = []
  const byLane: Record<RegisterAdminLane, number> = {
    package: 0,
    air_hotel_free: 0,
    theme: 0,
  }

  // REGRESSION-FREEZE[register-schedule-terms-penalty-not-place]: registered도 일정 scrub — manifest
  // 대기·차단만 넣는다(사장님 16:44). 공개(registrationStatus: 'registered')는 큐에 넣지 않는다 — lib/register-pre-photo-heal-queue-order.ts
  const products = await withPrismaRetry(
    'heal-pending-scan',
    async () => {
      if (opts?.productId) {
        return prisma.product.findMany({
          where: { id: opts.productId },
          orderBy: { updatedAt: 'asc' },
          take: 1,
          select: HEAL_SCAN_SELECT,
        })
      }
      const picked = await selectHealQueueOpenFirst(
        (args) => prisma.product.findMany({ ...args, select: HEAL_SCAN_SELECT }),
        limit,
      )
      return picked.rows
    },
    8,
  )

  let healed = 0
  let verified = 0
  let verifyFailed = 0
  let blocked = 0
  let promoted = 0
  let skippedPhotosReady = 0
  let skippedUnchanged = 0
  let failed = 0
  let rematFailed = 0
  const rematErrorsSample: RegisterPrePhotoHealRematError[] = []
  const icnTerminalAudits: ReturnType<typeof auditIcnTerminalClaims>[] = []

  for (const product of products) {
    try {
      // 터미널 문구 검사: 로그 전용(DB 본문·rawMeta 불변). 화면은 상세 출력 경로가 자동 판정 값으로 교정.
      const icnAudit = auditIcnTerminalClaims({
        id: product.id,
        title: product.title,
        airline: product.airline,
        departureAirportLabel: product.departureAirportLabel,
        localDepartureTag: product.localDepartureTag,
        schedule: product.schedule,
        rawMeta: product.rawMeta,
        airports: product.departures.map((d) => d.outboundDepartureAirport),
        carriers: product.departures.map((d) => d.carrierName),
      })
      icnTerminalAudits.push(icnAudit)
      logIcnTerminalClaimAudit(icnAudit, 'register-pre-photo-self-heal')

      const currentStatus = String(product.registrationStatus ?? '').trim()
      if (currentStatus && !GATEABLE_STATUSES.has(currentStatus)) {
        skippedUnchanged += 1
        continue
      }
      // REGRESSION-FREEZE[hanjintour-itinerary-day-rows]: 한진 대기 상품은 힐 전에 일차 title·routeText·ItineraryDay 를 저장된 원문(cities·spots)으로 채운다 — manifest
      if (!dryRun && String(product.originSource ?? '').trim() === 'hanjintour') {
        try {
          const { backfillHanjintourPendingItinerary } = await import('@/lib/hanjintour-itinerary-backfill')
          const bf = await backfillHanjintourPendingItinerary(prisma as never, {
            id: product.id,
            originSource: product.originSource,
            registrationStatus: product.registrationStatus,
            schedule: product.schedule,
            rawMeta: product.rawMeta,
          })
          if (bf.scheduleWritten) product.schedule = bf.schedule
        } catch (e) {
          console.warn('[register-pre-photo-self-heal] hanjintour itinerary backfill skipped', product.id, e)
        }
      }
      const lane = resolveRegisterAdminLane({
        listingKind: product.listingKind,
        productType: product.productType,
        sportsThemeTag: product.sportsThemeTag,
      })
      // REGRESSION-FREEZE[register-pre-photo-lane-rematerialize]: FIT 추천일정 master → schedule — manifest
      let scheduleRaw = product.schedule
      // REGRESSION-FREEZE[schedule-supplier-original-lock]: 원문 잠금 상품은 일정 문장·ItineraryDay 쓰기 금지 — manifest
      const scheduleLocked = isScheduleSupplierOriginalLocked(product.rawMeta)
      if (lane === 'air_hotel_free' && !scheduleLocked) {
        const synced = await syncScheduleImageKeywordsFromFitMasterDb(product.id)
        if (synced.updated) {
          const reloaded = await prisma.product.findUnique({
            where: { id: product.id },
            select: { schedule: true },
          })
          scheduleRaw = reloaded?.schedule ?? scheduleRaw
        }
      }
      // 패키지 thin(템플릿/빈제목) → 공급사 재수집 remat (pending/pre_photo_blocked만, title 미기록)
      if (lane === 'package' && !scheduleLocked) {
        const thinProbe = parseScheduleRows(scheduleRaw).map((row) => ({
          day: Number(row.day) || 0,
          title: row.title != null ? String(row.title) : null,
          description: row.description != null ? String(row.description) : null,
          routeText: row.routeText != null ? String(row.routeText) : null,
        }))
        const { registerPrePhotoPackageScheduleLooksThin } = await import(
          '@/lib/register-pre-photo-package-supplier-rematerialize'
        )
        if (registerPrePhotoPackageScheduleLooksThin(thinProbe)) {
          const remat = await rematerializeRegisterPrePhotoByLane(product.id).catch((e: unknown) => {
            // 문과장 1106 v4: 조용히 삼키지 않음 — 집계·로그(id·오류 종류만)·probe. 이전과 같이 remat 없이 힐 계속(상품 실패로 승격하지 않음).
            rematFailed += 1
            const info = summarizeRegisterPrePhotoHealRematError(product.id, e)
            if (rematErrorsSample.length < 24) rematErrorsSample.push(info)
            console.error('[register-pre-photo-self-heal] package remat failed', JSON.stringify(info))
            try {
              opts?.onRematError?.(info)
            } catch {
              /* probe 오류는 힐에 영향 없음 */
            }
            return null
          })
          if (remat?.updated) {
            const reloaded = await prisma.product.findUnique({
              where: { id: product.id },
              select: { schedule: true },
            })
            scheduleRaw = reloaded?.schedule ?? scheduleRaw
          }
        }
      }
      const rows = parseScheduleRows(scheduleRaw)
      const photosReady = isRegisterPendingPhotosReady(product.bgImageUrl, scheduleRaw)
      const supplierKey =
        normalizeSupplierOrigin(String(product.originSource ?? product.brand?.brandKey ?? '').trim()) ??
        String(product.originSource ?? '').trim()
      const mapped = rows.map((row) => ({
        // REGRESSION-FREEZE[register-pre-photo-heal-keep-hotel-meal]: hotel·식사 필드 유지 — manifest
        ...row,
        day: Number(row.day) || 0,
        title: row.title != null ? String(row.title) : null,
        description: row.description != null ? String(row.description) : null,
        routeText: row.routeText != null ? String(row.routeText) : null,
        imageKeyword: row.imageKeyword != null ? String(row.imageKeyword) : null,
        imageKeyword2: row.imageKeyword2 != null ? String(row.imageKeyword2) : null,
        imageUrl: row.imageUrl != null ? String(row.imageUrl) : null,
        hotelText: row.hotelText != null ? String(row.hotelText) : null,
        breakfastText: row.breakfastText != null ? String(row.breakfastText) : null,
        lunchText: row.lunchText != null ? String(row.lunchText) : null,
        dinnerText: row.dinnerText != null ? String(row.dinnerText) : null,
        mealSummaryText: row.mealSummaryText != null ? String(row.mealSummaryText) : null,
        meals: row.meals != null ? String(row.meals) : null,
        accommodation: row.accommodation != null ? String(row.accommodation) : null,
      }))

      const destLine = String(product.destination ?? '').split(/\n/)[0]?.trim() ?? ''
      const rawTitle = String(product.title ?? '')
      // REGRESSION-FREEZE[heal-never-write-product-title]: 클린 제목은 dest·일정 추론용 in-memory 만 — Product.title 미기록 — manifest
      const cleanedTitle = normalizeSupplierRegisterListingTitle(rawTitle)
      const titleForInfer =
        cleanedTitle && !isSupplierListingTitleUnacceptable(cleanedTitle) ? cleanedTitle : rawTitle
      // dest 항공권·석식·하이라이트 나열도 제목 지명으로만 채운다 (그랜드월드 ≠ 푸꾸옥)
      // REGRESSION-FREEZE[register-pre-photo-heal-keep-visit-city-keyword]: 힐 전에 dest 추론 — manifest
      // REGRESSION-FREEZE[supplier-title-no-sale-status-season]: 판매마감·잔여좌석 dest 추론 — manifest
      // REGRESSION-FREEZE[register-pre-photo-heal-blocked-geo-dest]: 입국안내 dest·제목↔dest 나라 충돌 추론 — manifest
      const titleInferredDest = inferRegisterPendingDestinationFromTitle(titleForInfer)
      const destNeedsInfer =
        /^(?:미입력|미지정|미정|상품명 없음)$/i.test(destLine) ||
        !isRegisterPrePhotoPlaceLikeDestination(destLine) ||
        hasSupplierHomepageForbiddenTitlePhrase(destLine) ||
        /왕복\s*항공|항공권|비즈니스|대기예약|판매마감|잔여좌석|잔여석|단풍시즌|왜 이제 왔을까|SNS맛집|완전일주|HIGH&|그랜드월드|호국사\s*외|한시장|로망!|여행일정|비자|미팅\s*관련|예약\s*시\s*참고|선착순|특가|추석연휴|챔피언십|월드투어|●|○|셔틀(?:\s*버스)?|레아레아|왕복\s*\d*\s*회|회권|포함권|입국신고|여행\s*전\s*준비\s*안내|사전\s*입국|안내\s*외|\bUPGRADE\b|최다모객|모객상품|실시간\s*항공|폭포뷰|뷰\s*UP|퍼펙트\s*일주/i.test(
          destLine,
        ) ||
        (Boolean(titleInferredDest) &&
          /라트비아|리투아니아|에스토니아|latvia|lithuania|estonia|nordic|발틱|일본|japan|^튀르키(?!예)|\bUPGRADE\b|최다모객/i.test(
            destLine,
          ) &&
          /연태|나트랑|달랏|그리스|튀르키|터키|중국|베트남|남미|중남미|파타고니아|다낭/i.test(titleForInfer))
      const inferredDest = destNeedsInfer
        ? titleInferredDest ||
          firstCleanTitlePlaceToken(titleForInfer)
        : ''
      const destScrubbed = destLine
        ? stripSupplierTitleUiNoise(normalizeSupplierRegisterListingTitle(destLine))
        : ''
      const destFromScrub =
        destScrubbed &&
        destScrubbed !== destLine &&
        isRegisterPrePhotoPlaceLikeDestination(destScrubbed)
          ? destScrubbed
          : ''
      // REGRESSION-FREEZE[register-pre-photo-heal-pending-fail2]: dest ●○·프로모 제거 후 저장 — manifest
      // REGRESSION-FREEZE[heal-write-guard-registered]: unknown stays unknown — no empty default fill — manifest
      const nextDestination = stripSupplierTitleUiNoise(inferredDest || destFromScrub)
      const productDestination = nextDestination || (destNeedsInfer ? '' : product.destination)
      // REGRESSION-FREEZE[register-parse2-geo-single-path]: Product.destination 은 새 파서(parse2) 경로만 쓴다.
      // 제목·dest 추론값(nextDestination·productDestination)은 힐 판정용 메모리 값일 뿐 DB 에 쓰지 않는다 — manifest
      const destinationToPersist: string | null = null
      const destinationChanged = false

      // REGRESSION-FREEZE[register-pending-quality-keyword-desc-departure]: [부산] 제목 → 지방출발 — manifest
      // REGRESSION-FREEZE[local-departure-detect-explicit]: 원 제목·rawTitle(힐 머리말 무시)·출발공항 — tag만 기록 — manifest
      // REGRESSION-FREEZE[local-departure-new-product-path]: 등록 confirm 과 같은 명시 신호 빌더 — manifest
      // REGRESSION-FREEZE[register-parse2-geo-single-path]: 출발공항 칸은 새 파서 출력만 쓴다(값이 없으면 기존 값 유지) — manifest
      const healParse2Departure = departureFieldsFromParse2(
        buildRegisterParse2Geo({
          originSource: String(product.originSource ?? ''),
          originCode: product.id,
          title: titleForInfer,
          airline: product.airline ?? null,
          schedule: mapped as ReadonlyArray<unknown>,
          departureResolverArgs: buildHealPendingDepartureResolveArgs({
            product,
            titleForInfer,
            scheduleText: scheduleRowsToInferHaystack(mapped),
          }),
        }),
      )
      const prevDepTags = Array.isArray(product.localDepartureTag)
        ? product.localDepartureTag.map((t) => String(t))
        : []
      const nextDepTags = healParse2Departure.localDepartureTag
        ? healParse2Departure.localDepartureTag.map((t) => String(t))
        : prevDepTags
      const nextDepLabel: string | null = healParse2Departure.localDepartureTag
        ? (healParse2Departure.departureAirportLabel ?? null)
        : (product.departureAirportLabel ?? null)
      const departureChanged =
        JSON.stringify(prevDepTags) !== JSON.stringify(nextDepTags) ||
        String(product.departureAirportLabel ?? '') !== String(nextDepLabel ?? '')

      // REGRESSION-FREEZE[register-ingest-theme-category-slots]: 제목 골프·러닝 → sportsThemeTag — manifest
      const prevThemeTags = canonicalSportsThemeTags(product.sportsThemeTag)
      const inferredThemeTags = inferSportsThemeTagsFromListingHaystack(titleForInfer)
      const nextThemeTags = canonicalSportsThemeTags([...prevThemeTags, ...inferredThemeTags])
      const themeChanged = JSON.stringify(prevThemeTags) !== JSON.stringify(nextThemeTags)

      let next = rows
      let imageUrlCleared = 0
      let healNotes: RegisterPrePhotoHealNote[] = []
      let verifyRows = mapped
      let scheduleChanged = false

      if (rows.length) {
        byLane[lane] += 1
        const result = healRegisterPrePhotoSchedule(mapped, {
          supplierKey,
          productDestination,
          productTitle: titleForInfer,
          lane,
          countryKey: product.countryKey,
          // REGRESSION-FREEZE[register-ocean-cruise-at-sea-description]: 힐 haystack — manifest
          productHaystack: [
            product.includedText,
            String(product.rawMeta ?? '').slice(0, 24000),
            mapped.map((r) => [r.title, r.routeText, r.description].join(' ')).join('\n'),
          ]
            .filter(Boolean)
            .join('\n'),
        })
        healNotes = result.notes
        const mappedByDay = new Map(mapped.map((r) => [Number(r.day), r]))
        verifyRows = result.rows.map((h) => {
          const prev = mappedByDay.get(Number(h.day))
          return {
            day: Number(h.day),
            title: h.title ?? null,
            description: h.description ?? null,
            routeText: h.routeText ?? null,
            imageKeyword: h.imageKeyword ?? null,
            imageKeyword2: h.imageKeyword2 ?? null,
            imageUrl: h.imageUrl ?? null,
            hotelText: prev?.hotelText ?? null,
            breakfastText: prev?.breakfastText ?? null,
            lunchText: prev?.lunchText ?? null,
            dinnerText: prev?.dinnerText ?? null,
            mealSummaryText: prev?.mealSummaryText ?? null,
            meals: prev?.meals ?? null,
            accommodation: prev?.accommodation ?? null,
          }
        })
        const byDay = new Map(result.rows.map((r) => [Number(r.day), r]))
        next = rows.map((row) => {
          const h = byDay.get(Number(row.day))
          if (!h) return row
          let imageUrl = row.imageUrl
          const rawUrl = imageUrl != null ? String(imageUrl) : ''
          if (!photosReady && isObviouslyBrokenScheduleImageUrl(rawUrl)) {
            imageUrl = null
            imageUrlCleared += 1
          }
          return {
            ...row,
            // REGRESSION-FREEZE[register-pre-photo-la-vallee-not-los-angeles]: 힐이 고친 routeText 도 저장 — manifest
            // REGRESSION-FREEZE[register-ocean-cruise-at-sea-description]: 전일해상 title scrub 저장 — manifest
            // null title = hub poison scrub — ?? 로 복원하지 않음
            // null/'' route·title은 의도적 비움 — ?? 로 오염값 복원 금지
            // REGRESSION-FREEZE[register-schedule-terms-penalty-not-place]: heal persist no resurrect — manifest
            title: h.title !== undefined ? h.title : row.title,
            routeText: h.routeText !== undefined ? h.routeText : row.routeText,
            imageKeyword: h.imageKeyword ?? '',
            imageKeyword2: h.imageKeyword2 ?? null,
            description: h.description !== undefined ? h.description : row.description,
            imageUrl,
          }
        })
        if (photosReady) {
          skippedPhotosReady += 1
        } else if (probeImageUrls) {
          let probed = 0
          for (const row of next) {
            if (probed >= 8) break
            const url = row.imageUrl != null ? String(row.imageUrl).trim() : ''
            if (!url) continue
            probed += 1
            const status = await probeRegisterScheduleImageUrl(url)
            if (status === 'broken') {
              row.imageUrl = null
              imageUrlCleared += 1
            }
          }
        }
        scheduleChanged = registerPendingScheduleJsonChanged(next, scheduleRaw) || imageUrlCleared > 0
      }

      let countryKeyForVerify = product.countryKey ?? null
      let geoRematerialized = false

      const applyHealRowsOntoSchedule = (
        healed: ReturnType<typeof healRegisterPrePhotoSchedule>['rows'],
      ) => {
        const mealByDay = new Map(verifyRows.map((r) => [Number(r.day), r]))
        // REGRESSION-FREEZE[register-pre-photo-heal-keep-hotel-meal]: heal row → verifyRows null coalesce — manifest
        verifyRows = healed.map((h) => {
          const prev = mealByDay.get(Number(h.day))
          return {
            day: Number(h.day),
            title: h.title ?? null,
            description: h.description ?? null,
            routeText: h.routeText ?? null,
            imageKeyword: h.imageKeyword ?? null,
            imageKeyword2: h.imageKeyword2 ?? null,
            imageUrl: h.imageUrl ?? null,
            hotelText: prev?.hotelText ?? null,
            breakfastText: prev?.breakfastText ?? null,
            lunchText: prev?.lunchText ?? null,
            dinnerText: prev?.dinnerText ?? null,
            mealSummaryText: prev?.mealSummaryText ?? null,
            meals: prev?.meals ?? null,
            accommodation: prev?.accommodation ?? null,
          }
        })
        const byDay = new Map(healed.map((r) => [Number(r.day), r]))
        next = next.map((row) => {
          const h = byDay.get(Number(row.day))
          if (!h) return row
          return {
            ...row,
            // REGRESSION-FREEZE[register-schedule-terms-penalty-not-place]: heal persist no resurrect — manifest
            title: h.title !== undefined ? h.title : row.title,
            routeText: h.routeText !== undefined ? h.routeText : row.routeText,
            imageKeyword: h.imageKeyword ?? '',
            imageKeyword2: h.imageKeyword2 ?? null,
            description: h.description !== undefined ? h.description : row.description,
          }
        })
        scheduleChanged = true
      }

      const scrubDayTitlePoison = () => {
        // REGRESSION-FREEZE[register-pre-photo-day-title-hub-poison]: 쿠알라·상세보기 scrub — manifest
        const scrub = scrubPoisonedScheduleDayTitlesForCountryKey({
          countryKey: countryKeyForVerify,
          rows: verifyRows.map((r) => ({
            day: r.day,
            title: r.title,
            description: r.description,
            routeText: r.routeText,
            imageKeyword: r.imageKeyword,
            imageKeyword2: r.imageKeyword2,
            imageUrl: r.imageUrl,
          })),
        })
        if (scrub.scrubbedDays.length === 0) return
        const byDay = new Map(scrub.rows.map((r) => [Number(r.day), r]))
        next = next.map((row) => {
          const h = byDay.get(Number(row.day))
          if (!h) return row
          return { ...row, title: h.title }
        })
        verifyRows = scrub.rows.map((h) => {
          const prev = verifyRows.find((r) => Number(r.day) === Number(h.day))
          return {
            day: Number(h.day),
            title: h.title ?? null,
            description: h.description ?? null,
            routeText: h.routeText ?? null,
            imageKeyword: h.imageKeyword ?? null,
            imageKeyword2: h.imageKeyword2 ?? null,
            imageUrl: h.imageUrl ?? null,
            hotelText: prev?.hotelText ?? null,
            breakfastText: prev?.breakfastText ?? null,
            lunchText: prev?.lunchText ?? null,
            dinnerText: prev?.dinnerText ?? null,
            mealSummaryText: prev?.mealSummaryText ?? null,
            meals: prev?.meals ?? null,
            accommodation: prev?.accommodation ?? null,
          }
        })
        scheduleChanged = true
        healNotes.push({
          day: scrub.scrubbedDays[0] ?? 0,
          field: 'title',
          reason: 'country_schedule_day_title_poison_scrub',
        })
      }

      const maybeRematerializeCountryGeo = async () => {
        // REGRESSION-FREEZE[register-pre-photo-country-schedule-self-heal]: mismatch→geo rematerialize — manifest
        // REGRESSION-FREEZE[heal-write-guard-registered]: registered는 geo inferred write 금지 — manifest
        if (currentStatus === 'registered') {
          if (
            pendingNeedsCountryScheduleGeoHeal({
              countryKey: countryKeyForVerify,
              productTitle: titleForInfer,
              productDestination,
              rows: verifyRows,
            })
          ) {
            logHealFieldAudit({
              productId: product.id,
              field: 'countryKey',
              before: truncateHealAuditValue(countryKeyForVerify),
              after: truncateHealAuditValue('(inferred)'),
              reason: 'geo_rematerialize',
              action: 'skip',
              logReason: 'skipped-registered-needs-review',
            })
          }
          return
        }
        // REGRESSION-FREEZE[ingest-region-guard-1204]: 지역 태그 불일치(R6 등)도 재계산 대상 — 보류 전환(ENFORCE) 때만. 시험 모드(기본)는 기존 동작 그대로
        const regionTagsNeedHeal = REGION_MISMATCH_GATE_ENFORCE
          ? await (async () => {
              const rc = await evaluateRegionConsistencyForProduct(prisma, {
                id: product.id,
                title: titleForInfer,
                primaryDestination: productDestination || null,
                destinationRaw: null,
                countryKey: countryKeyForVerify,
                scheduleText: scheduleJsonToRegionText(
                  verifyRows.map((r) => ({ title: r.title, routeText: r.routeText, description: r.description })),
                ),
              })
              return rc != null && !rc.ok && rc.fixable
            })()
          : false
        if (
          !regionTagsNeedHeal &&
          !pendingNeedsCountryScheduleGeoHeal({
            countryKey: countryKeyForVerify,
            productTitle: titleForInfer,
            productDestination,
            rows: verifyRows,
          })
        ) {
          return
        }
        const remat = await rematerializePendingProductCountryGeo(prisma, {
          productId: product.id,
          title: titleForInfer,
          originSource: product.originSource,
          productDestination,
          previousCountryKey: countryKeyForVerify,
          rows: verifyRows,
          dryRun,
        })
        countryKeyForVerify = remat.geo.countryKey
        geoRematerialized = remat.changed || Boolean(remat.geo.countryKey) || geoRematerialized
      }

      await maybeRematerializeCountryGeo()
      scrubDayTitlePoison()

      // 2026-12-11 ④ (사장님 22:48 "키워드 새 파서 장소로 바꿔"): 일차 키워드 출처 = 새 파서 일차별 장소(사전 영어 이름). 검사는 그대로.
      const applyParse2DayKeywords = () => {
        if (!rows.length || !verifyRows.length) return
        const verifyIssuesFor = (rs: typeof verifyRows) =>
          verifyRegisterPrePhoto({
            lane,
            listingKind: product.listingKind,
            productType: product.productType,
            sportsThemeTag: product.sportsThemeTag,
            productDestination,
            productTitle: titleForInfer,
            countryKey: countryKeyForVerify,
            rows: rs,
          }).issues
        const p2 = applyParse2PlaceKeywords(verifyRows, rows as unknown as StoredScheduleDay[], {
          countryKey: countryKeyForVerify,
          productTitle: titleForInfer,
          verifyIssues: verifyIssuesFor,
        })
        if (p2.changedDays.length === 0) return
        verifyRows = p2.rows
        const kwByDay = new Map(p2.rows.map((r) => [Number(r.day), r]))
        next = next.map((row) => {
          const h = kwByDay.get(Number(row.day))
          if (!h || !p2.changedDays.includes(Number(row.day))) return row
          return { ...row, imageKeyword: h.imageKeyword ?? '', imageKeyword2: h.imageKeyword2 ?? null }
        })
        scheduleChanged = true
        healNotes.push({ day: p2.changedDays[0] ?? 0, field: 'imageKeyword', reason: 'parse2_day_places_keyword' })
      }
      applyParse2DayKeywords()

      let verify = verifyRegisterPrePhoto({
        lane,
        listingKind: product.listingKind,
        productType: product.productType,
        sportsThemeTag: product.sportsThemeTag,
        productDestination,
        productTitle: titleForInfer,
        countryKey: countryKeyForVerify,
        rows: verifyRows,
      })

      // REGRESSION-FREEZE[register-pre-photo-self-heal]: verify-fail retry clear — manifest
      // lodging / own_route / wrong_country 등은 비움→재힐→재검증으로 pending까지 끌어올린다.
      for (
        let retry = 0;
        !verify.ok &&
        retry < VERIFY_FAIL_HEAL_RETRY_MAX &&
        registerPrePhotoVerifyIssuesAreHealRetryable(verify.issues) &&
        verifyRows.length > 0;
        retry += 1
      ) {
        const cleared = clearRegisterPrePhotoKeywordsForVerifyIssues(verifyRows, verify.issues)
        if (cleared.clearedDays.length > 0) {
          verifyRows = cleared.rows
          const clearByDay = new Map(cleared.rows.map((r) => [Number(r.day), r]))
          next = next.map((row) => {
            const h = clearByDay.get(Number(row.day))
            if (!h) return row
            return {
              ...row,
              imageKeyword: h.imageKeyword ?? '',
              imageKeyword2: h.imageKeyword2 ?? null,
            }
          })
          scheduleChanged = true
        }
        await maybeRematerializeCountryGeo()
        const retryHeal = healRegisterPrePhotoSchedule(verifyRows, {
          supplierKey,
          productDestination,
          productTitle: titleForInfer,
          lane,
          countryKey: countryKeyForVerify,
          productHaystack: [
            product.includedText,
            String(product.rawMeta ?? '').slice(0, 24000),
            verifyRows.map((r) => [r.title, r.routeText, r.description].join(' ')).join('\n'),
          ]
            .filter(Boolean)
            .join('\n'),
        })
        healNotes = [...healNotes, ...retryHeal.notes, {
          day: cleared.clearedDays[0] ?? 0,
          field: 'imageKeyword',
          reason: `verify_fail_retry_${retry + 1}`,
        }]
        applyHealRowsOntoSchedule(retryHeal.rows)
        scrubDayTitlePoison()
        // 2026-12-11 ④: 재힐 뒤에도 새 파서 장소가 있는 날은 그 장소 키워드로 둔다(옛 생성기 키워드로 돌아가지 않게)
        applyParse2DayKeywords()
        verify = verifyRegisterPrePhoto({
          lane,
          listingKind: product.listingKind,
          productType: product.productType,
          sportsThemeTag: product.sportsThemeTag,
          productDestination,
          productTitle: titleForInfer,
          countryKey: countryKeyForVerify,
          rows: verifyRows,
        })
      }

      if (verify.ok) verified += 1
      else {
        verifyFailed += 1
        // REGRESSION-FREEZE[register-pre-photo-poi-ko-own-route-gap]: verify 실패 이슈 로그 — manifest
        console.error(
          '[register-pre-photo-self-heal] verify-fail',
          product.id,
          verify.issues.slice(0, 16).join(','),
        )
      }
      // registered는 라이브 상품 — 검증 실패해도 pre_photo_blocked로 강등하지 않음 (일정만 scrub)
      const nextStatus =
        currentStatus === 'registered'
          ? 'registered'
          : registrationStatusAfterPrePhotoVerify(verify)
      const statusChanged = currentStatus !== nextStatus
      // REGRESSION-FREEZE[register-pre-photo-blocked-reason]: 차단이면 사유를 남기고, 대기로 돌아오면 비운다 — manifest
      // REGRESSION-FREEZE[register-after-photo-1205]: 대기→대기는 사유를 건드리지 않는다(자동등록 판정 사유를 지우면 '사유 없는 사진완결 대기'가 생김). 차단→대기로 올릴 때만 비운다 — manifest
      const desiredBlockReason =
        nextStatus === REGISTER_PRE_PHOTO_BLOCKED_STATUS
          ? formatPrePhotoBlockedReason(verify.issues)
          : nextStatus === 'pending' && currentStatus === REGISTER_PRE_PHOTO_BLOCKED_STATUS
            ? null
            : undefined
      const reasonChanged =
        desiredBlockReason !== undefined &&
        (product.autoRegisterBlockReason ?? null) !== desiredBlockReason
      if (statusChanged && nextStatus === REGISTER_PRE_PHOTO_BLOCKED_STATUS) blocked += 1
      if (statusChanged && nextStatus === 'pending' && currentStatus === REGISTER_PRE_PHOTO_BLOCKED_STATUS) {
        promoted += 1
      }
      const nextJson = JSON.stringify(next)
      // 상품 핵심 포인트: 공급사 URL·브랜드 프로그램·자사 홍보 줄 제거(등록·등록대기만; registered는 표시 필터로 처리, DB 무변경)
      // highlightPointsRaw(공급사 원문)는 건드리지 않음. 남는 줄의 문구·숫자 무변경.
      const highlightBefore = typeof product.highlightPoints === 'string' ? product.highlightPoints : null
      const highlightAfter =
        currentStatus !== 'registered' && highlightBefore?.trim()
          ? (sanitizeHighlightPointsIfNoisy(highlightBefore) ?? null)
          : highlightBefore
      const highlightChanged = (highlightAfter ?? null) !== (highlightBefore ?? null)
      // REGRESSION-FREEZE[place-name-spelling-n1]: 지명 표기 검토 결과를 rawMeta(derived_ops)에만 기록 — 원문·title 은 쓰지 않음
      const nextRawMeta = mergePlaceNameSpellingReviewIntoRawMeta(
        mergeRegisterPrePhotoStampIntoRawMeta(product.rawMeta, verify),
        buildPlaceNameSpellingReview({
          title: product.title,
          originalTitle: product.originalTitle,
          rawTitle: product.rawTitle,
          summary: product.summary,
          highlightPoints: product.highlightPoints,
          highlightPointsRaw: product.highlightPointsRaw,
          hotelSummaryText: product.hotelSummaryText,
          themeTags: product.themeTags,
          schedule: typeof product.schedule === 'string' ? product.schedule : null,
        }),
      )
      const stampChanged = nextRawMeta !== String(product.rawMeta ?? '')
      if (
        !scheduleChanged &&
        !stampChanged &&
        !statusChanged &&
        !destinationChanged &&
        !departureChanged &&
        !themeChanged &&
        !geoRematerialized &&
        !highlightChanged &&
        !reasonChanged &&
        healNotes.length === 0
      ) {
        skippedUnchanged += 1
        continue
      }
      if (!dryRun) {
        // REGRESSION-FREEZE[register-pre-photo-heal-prisma-retry]: 수집과 겹쳐도 저장 재시도 — manifest
        // REGRESSION-FREEZE[admin-pending-queue-flags]: heal persist queue+photos flags — manifest
        // REGRESSION-FREEZE[heal-never-write-product-title]: update data에 title 키 금지 — manifest
        // REGRESSION-FREEZE[heal-write-guard-registered]: per-field audit + registered inferred skip — manifest
        const scheduleForFlags = scheduleChanged ? nextJson : String(product.schedule ?? '')
        const data: Record<string, unknown> = {}
        const skippedRegisteredFields: string[] = []

        const consider = (
          field: HealWriteField,
          before: unknown,
          after: unknown,
          reason: string,
          provenance: 'supplier_direct' | 'inferred' | 'derived_ops',
          apply: () => void,
        ) => {
          const decision = decideHealFieldWrite({
            registrationStatus: currentStatus,
            field,
            before,
            after,
            reason,
            provenance,
          })
          logHealFieldAudit({
            productId: product.id,
            field,
            before: truncateHealAuditValue(before),
            after: truncateHealAuditValue(after),
            reason,
            action: decision.action,
            logReason: decision.logReason,
          })
          if (decision.action === 'write') apply()
          else if (decision.logReason === 'skipped-registered-needs-review') {
            skippedRegisteredFields.push(field)
          }
        }

        if (scheduleChanged && scheduleLocked) {
          logHealFieldAudit({
            productId: product.id,
            field: 'schedule',
            before: truncateHealAuditValue(product.schedule),
            after: truncateHealAuditValue(nextJson),
            reason: 'schedule_heal',
            action: 'skip',
            logReason: 'schedule-supplier-original-locked',
          })
        } else if (scheduleChanged) {
          consider(
            'schedule',
            product.schedule,
            nextJson,
            'schedule_heal',
            'derived_ops',
            () => {
              data.schedule = nextJson
            },
          )
        }
        if (statusChanged) {
          consider(
            'registrationStatus',
            currentStatus,
            nextStatus,
            'verify_gate',
            'derived_ops',
            () => {
              data.registrationStatus = nextStatus
            },
          )
        }
        if (reasonChanged && desiredBlockReason !== undefined) {
          consider(
            'autoRegisterBlockReason',
            product.autoRegisterBlockReason ?? null,
            desiredBlockReason,
            'verify_gate_reason',
            'derived_ops',
            () => {
              data.autoRegisterBlockReason = desiredBlockReason
            },
          )
        }
        if (destinationChanged) {
          consider(
            'destination',
            product.destination,
            destinationToPersist,
            destNeedsInfer ? 'title_inferred_dest' : 'dest_scrub',
            destNeedsInfer ? 'inferred' : 'derived_ops',
            () => {
              data.destination = destinationToPersist
            },
          )
        }
        if (departureChanged) {
          consider(
            'localDepartureTag',
            prevDepTags,
            nextDepTags,
            'departure_airport_infer',
            'inferred',
            () => {
              data.localDepartureTag = nextDepTags
            },
          )
          consider(
            'departureAirportLabel',
            product.departureAirportLabel,
            nextDepLabel,
            'departure_airport_infer',
            'inferred',
            () => {
              data.departureAirportLabel = nextDepLabel
            },
          )
        }
        if (themeChanged) {
          consider(
            'sportsThemeTag',
            prevThemeTags,
            nextThemeTags,
            'theme_from_title',
            'inferred',
            () => {
              data.sportsThemeTag = nextThemeTags
            },
          )
        }
        if (statusChanged && nextStatus === 'pending' && data.registrationStatus === 'pending') {
          consider('rejectReason', product.rejectReason, null, 'promote_pending', 'derived_ops', () => {
            data.rejectReason = null
          })
          consider('rejectedAt', product.rejectedAt, null, 'promote_pending', 'derived_ops', () => {
            data.rejectedAt = null
          })
        }

        let rawMetaOut = nextRawMeta
        if (skippedRegisteredFields.length) {
          rawMetaOut = mergeRegisteredHealNeedsReviewIntoRawMeta(nextRawMeta, skippedRegisteredFields)
        }
        consider(
          'rawMeta',
          product.rawMeta,
          rawMetaOut,
          'prephoto_stamp',
          'derived_ops',
          () => {
            data.rawMeta = rawMetaOut
          },
        )
        // REGRESSION-FREEZE[domestic-pending-exclude-1127]: 셀프힐도 국내여행 큐 플래그를 다시 켜지 않는다 — manifest
        const nextQueueReady =
          verify.ok &&
          (data.registrationStatus ?? nextStatus) === 'pending' &&
          !isRegisterIngestDomesticKoreaProduct(product.title ?? null, product.destination ?? null, product.countryKey ?? null, {
            // REGRESSION-FREEZE[domestic-korea-ingest-block-1201]: 국가 태그 오류 국내도 일정 구간·공급사 코드로 제외 — manifest
            originSource: product.originSource ?? null,
            originUrl: product.originUrl ?? null,
            scheduleJson: typeof product.schedule === 'string' ? product.schedule : null,
          })
        consider(
          'registerPrePhotoQueueReady',
          product.registerPrePhotoQueueReady,
          nextQueueReady,
          'queue_flag',
          'derived_ops',
          () => {
            data.registerPrePhotoQueueReady = nextQueueReady
          },
        )
        if (highlightChanged) {
          consider(
            'highlightPoints',
            highlightBefore,
            highlightAfter,
            'highlight_supplier_noise',
            'derived_ops',
            () => {
              data.highlightPoints = highlightAfter
            },
          )
        }
        const nextPhotosReady = isRegisterPendingPhotosReady(product.bgImageUrl, scheduleForFlags)
        consider(
          'registerPhotosReady',
          product.registerPhotosReady,
          nextPhotosReady,
          'photos_flag',
          'derived_ops',
          () => {
            data.registerPhotosReady = nextPhotosReady
          },
        )

        if (Object.keys(data).length > 0) {
          await withPrismaRetry(`heal-pending:${product.id}`, () =>
            prisma.product.update({
              where: { id: product.id },
              data,
            }),
          )
        }
        if (scheduleChanged && !scheduleLocked && data.schedule !== undefined && lane !== 'air_hotel_free') {
          try {
            // REGRESSION-FREEZE[register-pre-photo-ingest-db-budget]: itinerary sync 일 수 상한 — manifest
            let itinerarySynced = 0
            for (const h of verifyRows) {
              if (!h.description) continue
              if (itinerarySynced >= REGISTER_PRE_PHOTO_HEAL_ITINERARY_DAY_CAP) break
              itinerarySynced += 1
              await withPrismaRetry(`heal-itinerary:${product.id}:${h.day}`, () =>
                prisma.itineraryDay.updateMany({
                  where: { productId: product.id, day: Number(h.day) },
                  data: { summaryTextRaw: String(h.description) },
                }),
              )
            }
          } catch (itineraryErr) {
            console.error('[register-pre-photo-self-heal] itinerary sync skipped', product.id, itineraryErr)
          }
        }
        // REGRESSION-FREEZE[register-pre-photo-ingest-db-budget]: 상품 간 yield — manifest
        await yieldRegisterPrePhotoHealBudget()
      }
      if (
        scheduleChanged ||
        healNotes.length > 0 ||
        destinationChanged ||
        departureChanged ||
        geoRematerialized
      ) {
        healed += 1
      }
      else if (!stampChanged && !statusChanged) skippedUnchanged += 1
      for (const n of healNotes.slice(0, 4)) {
        if (notesSample.length < 24) notesSample.push(n)
      }
    } catch (e) {
      failed += 1
      console.error('[register-pre-photo-self-heal] product failed', product.id, e)
      if (!dryRun) {
        await holdOffPendingQueueIfNotPublic(product.id, '검증 중 오류')
      }
    }
  }

  logIcnTerminalClaimAuditBatch(icnTerminalAudits, 'register-pre-photo-self-heal')

  return {
    scanned: products.length,
    healed,
    verified,
    verifyFailed,
    blocked,
    promoted,
    skippedPhotosReady,
    skippedUnchanged,
    failed,
    rematFailed,
    rematErrorsSample,
    ingestPerGeo: 1,
    ingestSkipped: 'listing_collect_not_in_this_job',
    notesSample,
    byLane,
  }
}

function firstCleanTitlePlaceToken(title: string): string {
  const t = stripSupplierTitleUiNoise(normalizeSupplierRegisterListingTitle(title))
    .replace(/\[비즈니스\]/g, ' ')
    .replace(/\d+\s*(?:박\s*\d+\s*)?일/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/#[^\s#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const part = t.split(/[/／·+,]/)[0]?.trim() ?? ''
  if (part.length < 2 || part.length > 24) return ''
  if (hasSupplierHomepageForbiddenTitlePhrase(part)) return ''
  if (/^(?:미입력|미지정|미정|상품명 없음)$/i.test(part)) return ''
  // REGRESSION-FREEZE[register-pre-photo-heal-pending-fail2]: fallback dest도 placeLike만 — manifest
  if (!isRegisterPrePhotoPlaceLikeDestination(part)) return ''
  return part
}

function registerPendingScheduleJsonChanged(
  next: Array<Record<string, unknown>>,
  raw: string | null | undefined,
): boolean {
  const nextNorm = JSON.stringify(next)
  try {
    const prev = JSON.parse(String(raw ?? ''))
    if (!Array.isArray(prev)) return nextNorm !== String(raw ?? '')
    return nextNorm !== JSON.stringify(prev)
  } catch {
    return nextNorm !== String(raw ?? '')
  }
}

async function holdOffPendingQueueIfNotPublic(productId: string, reason: string): Promise<void> {
  try {
    await withPrismaRetry(`heal-hold-off:${productId}`, () =>
      prisma.product.updateMany({
        where: {
          id: productId,
          OR: [{ registrationStatus: null }, { registrationStatus: '' }, { registrationStatus: 'pending' }],
        },
        data: {
          registrationStatus: REGISTER_PRE_PHOTO_BLOCKED_STATUS,
          registerPrePhotoQueueReady: false,
          autoRegisterBlockReason: formatPrePhotoBlockedReason([reason]),
        },
      }),
    )
  } catch (err) {
    console.error('[register-pre-photo-self-heal] hold-off pending failed', productId, err)
  }
}

/** 수동·수집 confirm 저장 직후 — 힐+검증 통과만 pending. 실패·예외는 등록대기에 안 남긴다. */
export async function applyRegisterPrePhotoQueueGateAfterSave(
  productId: string,
): Promise<HealPendingPrePhotoResult | null> {
  const id = String(productId ?? '').trim()
  if (!id) return null
  try {
    const result = await healPendingRegisterPrePhoto({ productId: id, limit: 1, probeImageUrls: false })
    if (result.failed > 0 || result.scanned < 1) {
      await holdOffPendingQueueIfNotPublic(id, '검증을 마치지 못함')
    }
    return result
  } catch (err) {
    console.error('[register-pre-photo-self-heal] gate threw', id, err)
    await holdOffPendingQueueIfNotPublic(id, '검증 중 오류')
    return null
  }
}
