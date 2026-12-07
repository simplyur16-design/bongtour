/**
 * modetour 일1회 sweep — API 수집 + SD1·0건 시 E2E(6개월) 검증 + ProductDeparture upsert.
 * instrumentation: `lib/instrumentation-modetour-sweep-cron.ts` (KST 04:00).
 *
 * REGRESSION-FREEZE[modetour-sweep-e2e-recheck]: API→E2E·7일 재확인·stale 미래출발 정리 — manifest
 * REGRESSION-FREEZE[supplier-sweep-due-last-price-observed]: due = lastPriceObservedAt — manifest
 * REGRESSION-FREEZE[supplier-sweep-pending-same-event]: pending·pre_photo_blocked 포함, 그 외 상태 제외 — manifest
 *
 * SD1/API 0건: E2E로 6개월 지평 재확인. 둘 다 실패 시 지평 내 출발 삭제 후 auto_unpublished(자유여행 제외).
 * 수집 성공 시 `rawMeta.modetourNextPriceRecheckYmd` = KST 오늘 + 7일.
 */
import type { PrismaClient } from '@prisma/client'
import { recomputeProductDepartureCacheSafe } from '@/lib/product-departure-cache'
import { createSupplierSweepPacer } from '@/lib/supplier-sweep-pacing'

import { prismaRead as defaultPrismaRead } from '@/lib/prisma'
import { isAirHotelProduct } from '@/lib/air-hotel-product-ssot'
import { reconcileRuleAMarkersWithDbFutureDepartures } from '@/lib/future-priced-departure-guard'
import {
  isModetourSd1AutoUnpublishEligible,
  ModetourB2cApiError,
  MODETOUR_SD1_AUTO_UNPUBLISH_REASON,
} from '@/lib/modetour-sd1-policy'
import { collectModetourPriceInputsWithE2eFallback } from '@/lib/modetour-price-collect'
import { assertPriceWindowCollectOk } from '@/lib/price-window-humanlike'
import {
  computeModetourNextPriceRecheckYmd,
  isModetourPriceRecheckDue,
  mergeModetourPriceRecheckIntoRawMeta,
  clearModetourPriceRecheckFromRawMeta,
} from '@/lib/modetour-price-recheck-meta'
import { parseModetourPackageProductNoFromUrl } from '@/lib/modetour-departures'
import {
  addDaysUtcYmd,
  computePriceFromFromDepartureInputs,
  computeRuleAMarkersFromDepartureInputs,
  kstTodayYmd,
  RULE_A_WINDOW_DAYS,
} from '@/lib/product-sales-policy'
import {
  syncModetourUrgentDealForProduct,
} from '@/lib/modetour-urgent-deal'
import { departureInputToYmd } from '@/lib/scrape-date-bounds'
import {
  upsertProductDepartures,
  type DepartureInput,
} from '@/lib/upsert-product-departures-modetour'
import { revalidateProductListingCaches } from '@/lib/revalidate-product-listing-caches'
import {
  supplierDailySweepDueCutoff,
  supplierDailySweepDueOr,
  supplierDailySweepDueOrderBy,
} from '@/lib/supplier-daily-sweep-due'

function safeRevalidateProductListingCaches(): void {
  try {
    revalidateProductListingCaches()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('static generation store missing')) {
      console.warn('[modetour-sweep] skip revalidate (not in Next.js runtime)')
      return
    }
    throw err
  }
}

const SWEEP_DEFAULT_LIMIT = 200

/**
 * 일일 sweep 대상. registered 에 pending·pre_photo_blocked 만 더한다.
 * 제외(스키마·코드에 있는 값): on_hold, rejected, auto_unpublished, null, ''.
 * deleted / inactive / hidden 은 Product.registrationStatus 값이 아니며 포함하지 않는다.
 * 호출 상한·간격·180일 창은 그대로. 추가 호출 수는 due 건수에 따름(DB 미측정).
 * REGRESSION-FREEZE[supplier-sweep-pending-same-event]: pending·pre_photo_blocked 포함 — manifest
 */
export const MODETOUR_SWEEP_REGISTRATION_STATUSES = ['registered', 'pending', 'pre_photo_blocked'] as const

function modetourSweepRegistrationWhere(): { registrationStatus: { in: string[] } } {
  return { registrationStatus: { in: [...MODETOUR_SWEEP_REGISTRATION_STATUSES] } }
}
/** 연속 e2e defer 이 횟수 이상이면 ingest-digest 집계에 포함 */
const MODETOUR_E2E_DEFER_DIGEST_THRESHOLD = 3

/** productId → 연속 e2e-modal-failed-defer 횟수 (프로세스 메모리) */
const modetourE2eDeferStreakByProduct = new Map<string, number>()

function recordModetourE2eModalDeferStreak(productId: string): number {
  const next = (modetourE2eDeferStreakByProduct.get(productId) ?? 0) + 1
  modetourE2eDeferStreakByProduct.set(productId, next)
  return next
}

function clearModetourE2eModalDeferStreak(productId: string): void {
  modetourE2eDeferStreakByProduct.delete(productId)
}

/** 테스트용 */
export function __modetourE2eDeferStreakForTest(productId: string): number {
  return modetourE2eDeferStreakByProduct.get(productId) ?? 0
}

export function __resetModetourE2eDeferStreakForTest(): void {
  modetourE2eDeferStreakByProduct.clear()
}

export { MODETOUR_E2E_DEFER_DIGEST_THRESHOLD, recordModetourE2eModalDeferStreak }

export type ModetourSweepResult = {
  processed: number
  updated: number
  retired: number
  skipped: number
  pruned: number
  e2eCollected: number
  e2eAttempted: number
  e2eModalOpenFailed: number
  urgentDealOn: number
  urgentDealOff: number
}

type SweepProductRow = {
  id: string
  originUrl: string | null
  originCode: string | null
  listingKind: string | null
  productType: string | null
  singleDepartureOnly: boolean
  rawMeta: string | null
}

function modetourOriginUrlNeedsRefresh(
  storedOriginUrl: string | null | undefined,
  resolvedDetailUrl: string | null | undefined,
  resolvedProductNo: string | null | undefined,
): boolean {
  const resolved = resolvedDetailUrl?.trim()
  if (!resolved) return false
  const storedNo = parseModetourPackageProductNoFromUrl(storedOriginUrl)
  const resolvedNo = resolvedProductNo?.trim() || parseModetourPackageProductNoFromUrl(resolved)
  if (!resolvedNo || resolvedNo === '0') return false
  if (storedNo && resolvedNo && storedNo !== resolvedNo) return true
  return (storedOriginUrl?.trim() || '') !== resolved
}

function modetourResolvedOriginPatch(
  product: SweepProductRow,
  collected: {
    resolvedDetailUrl: string | null
    resolvedProductNo: string | null
  },
): { originUrl?: string; supplierGroupId?: string } {
  if (
    !modetourOriginUrlNeedsRefresh(
      product.originUrl,
      collected.resolvedDetailUrl,
      collected.resolvedProductNo,
    )
  ) {
    return {}
  }
  const patch: { originUrl?: string; supplierGroupId?: string } = {}
  const resolvedNo =
    collected.resolvedProductNo?.trim() ||
    parseModetourPackageProductNoFromUrl(collected.resolvedDetailUrl)
  if (collected.resolvedDetailUrl?.trim() && resolvedNo && resolvedNo !== '0') {
    patch.originUrl = collected.resolvedDetailUrl.trim()
  }
  if (resolvedNo && resolvedNo !== '0') patch.supplierGroupId = resolvedNo
  return patch
}

function ymdToUtcMidnight(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`)
}

async function findSweepProducts(
  prisma: PrismaClient,
  limit: number,
  options?: {
    productId?: string | null
    productNo?: string | null
    originCode?: string | null
  },
  todayYmd?: string,
): Promise<SweepProductRow[]> {
  const select = {
    id: true,
    originUrl: true,
    originCode: true,
    listingKind: true,
    productType: true,
    singleDepartureOnly: true,
    rawMeta: true,
  } as const
  const today = todayYmd ?? kstTodayYmd()

  if (options?.productId?.trim()) {
    const row = await prisma.product.findFirst({
      where: {
        id: options.productId.trim(),
        ...modetourSweepRegistrationWhere(),
        originSource: 'modetour',
      },
      select,
    })
    return row ? [row] : []
  }

  if (options?.originCode?.trim()) {
    const code = options.originCode.trim()
    const row = await prisma.product.findFirst({
      where: {
        ...modetourSweepRegistrationWhere(),
        originSource: 'modetour',
        originCode: { equals: code, mode: 'insensitive' },
      },
      select,
    })
    return row ? [row] : []
  }

  if (options?.productNo?.trim()) {
    const forcedNo = options.productNo.trim()
    const rows = await prisma.product.findMany({
      where: {
        ...modetourSweepRegistrationWhere(),
        originSource: 'modetour',
      },
      select,
    })
    return rows
      .filter((p) => parseModetourPackageProductNoFromUrl(p.originUrl) === forcedNo)
      .slice(0, 1)
  }

  const cutoff = supplierDailySweepDueCutoff()
  const rows = await prisma.product.findMany({
    where: {
      ...modetourSweepRegistrationWhere(),
      originSource: 'modetour',
      OR: [...supplierDailySweepDueOr(cutoff)],
    },
    orderBy: supplierDailySweepDueOrderBy(),
    take: limit * 3,
    select,
  })

  return rows
    .filter((p) => isModetourPriceRecheckDue(p.rawMeta, today))
    .slice(0, limit)
}

async function pruneDeparturesOutsideSourceDates(
  prisma: PrismaClient,
  productId: string,
  fromYmd: string,
  toYmd: string,
  sourceDates: string[],
): Promise<number> {
  if (sourceDates.length === 0) return 0
  const notIn = [...new Set(sourceDates)].map(ymdToUtcMidnight)
  const deleted = await prisma.productDeparture.deleteMany({
    where: {
      productId,
      departureDate: {
        gte: ymdToUtcMidnight(fromYmd),
        lte: ymdToUtcMidnight(toYmd),
        notIn,
      },
    },
  })
  return deleted.count
}

async function clearHorizonDepartures(
  prisma: PrismaClient,
  productId: string,
  fromYmd: string,
  toYmd: string,
): Promise<number> {
  const deleted = await prisma.productDeparture.deleteMany({
    where: {
      productId,
      departureDate: {
        gte: ymdToUtcMidnight(fromYmd),
        lte: ymdToUtcMidnight(toYmd),
      },
    },
  })
  return deleted.count
}

/**
 * modetour 등록 상품 일1회 sweep — API→E2E 가격 검증 + Rule A 마커·priceFrom 갱신.
 */
export async function sweepDueModetourProducts(
  prisma: PrismaClient,
  options?: {
    limit?: number
    productId?: string | null
    productNo?: string | null
    originCode?: string | null
    prismaRead?: PrismaClient
  },
): Promise<ModetourSweepResult> {
  const limit = Math.max(1, Math.min(500, options?.limit ?? SWEEP_DEFAULT_LIMIT))
  const todayYmd = kstTodayYmd()
  // REGRESSION-FREEZE[prisma-read-write-split]: due reads via prismaRead — manifest
  const products = await findSweepProducts(
    options?.prismaRead ?? defaultPrismaRead,
    limit,
    options,
    todayYmd,
  )

  const result: ModetourSweepResult = {
    processed: 0,
    updated: 0,
    retired: 0,
    skipped: 0,
    pruned: 0,
    e2eCollected: 0,
    e2eAttempted: 0,
    e2eModalOpenFailed: 0,
    urgentDealOn: 0,
    urgentDealOff: 0,
  }

  const fromYmd = todayYmd
  const toYmd = addDaysUtcYmd(todayYmd, RULE_A_WINDOW_DAYS)

  // REGRESSION-FREEZE[supplier-sweep-pacing]: 상품 간 딜레이 + 거절 연속 시 중단·알림
  const pacer = createSupplierSweepPacer('modetour')
  for (const product of products) {
    if (!(await pacer.beforeProduct())) break
    result.processed += 1
    const now = new Date()

    try {
      const collected = await collectModetourPriceInputsWithE2eFallback(
        product.originUrl,
        fromYmd,
        toYmd,
        { airHotel: isAirHotelProduct(product), singleDeparture: product.singleDepartureOnly === true, originCode: product.originCode },
      )

      // 02시 창: 막힘·E2E 차단이 있었으면 결과를 쓰기 전에 이 상품을 건너뜀(부분 결과로 삭제·판매종료 판정 금지)
      assertPriceWindowCollectOk('modetour')
      const refreshOriginUrl = modetourOriginUrlNeedsRefresh(
        product.originUrl,
        collected.resolvedDetailUrl,
        collected.resolvedProductNo,
      )
      if (refreshOriginUrl && collected.resolvedDetailUrl) {
        console.warn('[modetour-sweep] origin-url-refresh', {
          productId: product.id,
          originCode: product.originCode,
          from: product.originUrl,
          to: collected.resolvedDetailUrl,
          resolveSource: collected.detailResolveSource,
        })
      }
      const originPatch = modetourResolvedOriginPatch(product, collected)

      if (collected.source === 'e2e') {
        result.e2eCollected += 1
      }
      if (collected.e2eAttempted) {
        result.e2eAttempted += 1
      }

      if (collected.inputs.length === 0) {
        if (collected.e2eModalOpenFailed) {
          result.e2eModalOpenFailed += 1
          // lastPriceObservedAt 미갱신 + recheck meta clear → due 가 매일 다시 잡힐 수 있음.
          // 가격/공개 상태는 바꾸지 않고 연속 defer 만 로그·다이제스트에 드러낸다.
          const streak = recordModetourE2eModalDeferStreak(product.id)
          console.warn('[modetour-sweep] e2e-modal-failed-defer', {
            productId: product.id,
            consecutiveDefer: streak,
            apiFailedSd1: collected.apiFailedSd1,
            listingKind: product.listingKind,
            productType: product.productType,
          })
          if (streak === MODETOUR_E2E_DEFER_DIGEST_THRESHOLD) {
            void import('@/lib/register-pre-photo-ingest-digest').then((m) => {
              m.recordModetourE2eDeferHotForDigest(1)
            })
          }
          await prisma.product.update({
            where: { id: product.id },
            data: {
              lastSalesPolicyCheckedAt: now,
              rawMeta: clearModetourPriceRecheckFromRawMeta(product.rawMeta),
              ...originPatch,
            },
          })
          result.skipped += 1
          continue
        }

        // 달력·E2E 를 못 읽은 0건(2xx 아닌 본문 null, productNo 없음, E2E 예외 등)은 '출발 0건'이 아니다 —
        // 삭제·비공개를 건너뛰고 productNo·사유만 남긴다(값·헤더·본문은 남기지 않음). 진짜 빈 목록·SD1 은 아래 기존 동작.
        if (collected.collectFailure) {
          console.warn('[modetour-sweep] collect-failed-keep', {
            productId: product.id,
            productNo: collected.collectFailure.productNo ?? collected.resolvedProductNo,
            reason: collected.collectFailure.reason,
            httpStatus: collected.collectFailure.httpStatus ?? null,
          })
          await prisma.product.update({
            where: { id: product.id },
            data: {
              lastSalesPolicyCheckedAt: now,
              rawMeta: clearModetourPriceRecheckFromRawMeta(product.rawMeta),
              ...originPatch,
            },
          })
          result.skipped += 1
          continue
        }

        if (isModetourSd1AutoUnpublishEligible(product)) {
          const prunedOnFail = await clearHorizonDepartures(prisma, product.id, fromYmd, toYmd)
          result.pruned += prunedOnFail
        }

        if (!isModetourSd1AutoUnpublishEligible(product)) {
          console.warn('[modetour-sweep] collect-fail-skip-unpublish', {
            productId: product.id,
            apiFailedSd1: collected.apiFailedSd1,
            e2eAttempted: collected.e2eAttempted,
            e2eError: collected.e2eError,
            listingKind: product.listingKind,
            productType: product.productType,
          })
          await prisma.product.update({
            where: { id: product.id },
            data: {
              lastSalesPolicyCheckedAt: now,
              rawMeta: clearModetourPriceRecheckFromRawMeta(product.rawMeta),
              ...originPatch,
            },
          })
          result.skipped += 1
          continue
        }

        const liveMarkers = computeRuleAMarkersFromDepartureInputs([], todayYmd)
        const markers = await reconcileRuleAMarkersWithDbFutureDepartures(
          prisma,
          product.id,
          todayYmd,
          liveMarkers,
        )

        await prisma.product.update({
          where: { id: product.id },
          data: {
            registrationStatus: 'auto_unpublished',
            autoUnpublishedReason: MODETOUR_SD1_AUTO_UNPUBLISH_REASON,
            autoUnpublishedAt: now,
            noFutureDepartureConfirmedAt: markers.noFutureDepartureConfirmedAt,
            lastFutureDepartureDate: markers.lastFutureDepartureDate,
            lastSalesPolicyCheckedAt: now,
            rawMeta: clearModetourPriceRecheckFromRawMeta(product.rawMeta),
            ...originPatch,
          },
        })
        // REGRESSION-FREEZE[departure-cache-from-rows]: 출발 row 쓰기·마커 갱신 직후 캐시 재계산 — manifest
        await recomputeProductDepartureCacheSafe(prisma, product.id, 'modetour-sweep:retired')
        result.retired += 1
        continue
      }

      const inWindow = collected.inputs.filter((x) => {
        const dk = departureInputToYmd(x.departureDate)
        return dk != null && dk >= fromYmd && dk <= toYmd
      })

      await upsertProductDepartures(prisma, product.id, inWindow)
      clearModetourE2eModalDeferStreak(product.id)

      const prunedCount = await pruneDeparturesOutsideSourceDates(
        prisma,
        product.id,
        fromYmd,
        toYmd,
        collected.sourceDates,
      )
      result.pruned += prunedCount

      const liveMarkers = computeRuleAMarkersFromDepartureInputs(inWindow, todayYmd)
      const markers = await reconcileRuleAMarkersWithDbFutureDepartures(
        prisma,
        product.id,
        todayYmd,
        liveMarkers,
      )
      const priceFrom = computePriceFromFromDepartureInputs(inWindow, todayYmd)
      const urgentDeal = await syncModetourUrgentDealForProduct(prisma, product.id, {
        todayYmd,
        now,
      })
      if (urgentDeal.turnedOn) result.urgentDealOn += 1
      if (urgentDeal.turnedOff) result.urgentDealOff += 1

      const nextRecheckYmd = computeModetourNextPriceRecheckYmd(todayYmd)
      const rawMeta = mergeModetourPriceRecheckIntoRawMeta(product.rawMeta, {
        nextRecheckYmd,
        collectSource: collected.source!,
        horizonVerifiedAtIso: now.toISOString(),
      })

      await prisma.product.update({
        where: { id: product.id },
        data: {
          noFutureDepartureConfirmedAt: markers.noFutureDepartureConfirmedAt,
          lastFutureDepartureDate: markers.lastFutureDepartureDate,
          ...(priceFrom != null ? { priceFrom } : {}),
          lastSalesPolicyCheckedAt: now,
          rawMeta,
          ...originPatch,
        },
      })
      // REGRESSION-FREEZE[departure-cache-from-rows]: 출발 row 쓰기·마커 갱신 직후 캐시 재계산 — manifest
      await recomputeProductDepartureCacheSafe(prisma, product.id, 'modetour-sweep:updated')
      result.updated += 1
    } catch (err) {
      await pacer.onError(err)
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[modetour-sweep] skip', {
        productId: product.id,
        // 달력 비2xx(SD1 아닌 400·403·5xx 등)·예외는 여기로 와서 삭제 없이 건너뜀 — 상태 코드·productNo 를 따로 남긴다
        httpStatus: err instanceof ModetourB2cApiError ? err.status : null,
        productNo: parseModetourPackageProductNoFromUrl(product.originUrl),
        message: msg.slice(0, 400),
      })
      await prisma.product.update({
        where: { id: product.id },
        data: { lastSalesPolicyCheckedAt: now },
      })
      result.skipped += 1
    }
  }

  if (result.retired > 0) {
    safeRevalidateProductListingCaches()
  }

  return result
}
