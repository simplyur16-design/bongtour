/**
 * 등록 파이프(parse-and-register preview→confirm) — 사진 수급 없음.
 * 워커는 HTTP/베어러 없이 기존 등록 핸들러를 같은 프로세스에서 돌린다.
 * 날짜별 가격 B2C(sweep·price-collect)는 여기서 건드리지 않는다.
 * confirm 직후 검증. 통과한 것만 등록대기(pending). 실패는 pre_photo_blocked.
 * REGRESSION-FREEZE[register-pre-photo-listing-ingest]: ingestLane travelScope · lane_mismatch — manifest
 * REGRESSION-FREEZE[register-pre-photo-pending-verify-gate]: 검증 실패는 pending 아님 — manifest
 * REGRESSION-FREEZE[register-pre-photo-dashboard-queue-origin-lane]: ingest origin 공개 URL — manifest
 * REGRESSION-FREEZE[register-listing-discover-human-pace]: in-process register · skipRequireAdmin — manifest
 * REGRESSION-FREEZE[register-pre-photo-ingest-all-canonical-suppliers]: canonical 7사 in-process confirm — manifest
 * REGRESSION-FREEZE[register-pre-photo-ingest-pkg-fit-theme-kind]: 팩트 kind·테마 태그 — manifest
 * REGRESSION-FREEZE[register-pre-photo-ingest-naeiltour-fit-first]: 내일투어 자유여행 우선 저장 — manifest
 * REGRESSION-FREEZE[register-pre-photo-naeiltour-unsellable-no-stub]: 판매불가·팩트없음은 confirm 안 함 — manifest
 * REGRESSION-FREEZE[register-ingest-same-title-dedupe]: 같은 상품명(항공사만 다른 코드) 수집 금지 — manifest
 * REGRESSION-FREEZE[register-ingest-theme-category-slots]: 테마 시드 → sportsThemeTag — manifest
 * REGRESSION-FREEZE[register-ingest-reject-domestic-korea]: 국내여행 수집 금지 — manifest
 */
import { isOneDayLocalTour, REGISTER_INGEST_DAY_TOUR_REJECT_REASON } from '@/lib/register-ingest-reject-day-tour'
import { inferProductKindFromFactScheduleDays } from '@/lib/register-kind-from-itinerary'
import { collectSupplierRegisterFacts } from '@/lib/register-facts/collect'
import { registerFactBundleToPasteText } from '@/lib/register-facts-to-paste-text'
import { resolveRegisterTravelScopeFromRequest } from '@/lib/register-admin-travel-category'
import { inferSportsThemeTagsFromListingHaystack } from '@/lib/product-listing-kind'
import {
  inferRegisterFactProductKindFromSupplierProductCode,
  parseRegisterFactProductKind,
} from '@/lib/register-facts/product-kind'
import {
  factKindMatchesIngestLane,
  travelScopeForIngestLane,
  type RegisterPrePhotoIngestLane,
} from '@/lib/register-pre-photo-ingest-geo-slots'
import type { CanonicalOverseasSupplierKey } from '@/lib/overseas-supplier-canonical-keys'
import { healPendingRegisterPrePhoto } from '@/lib/register-pending-pre-photo-self-heal'
import { isSupplierListingTitleUnacceptable } from '@/lib/supplier-listing-title-unacceptable'
import { readRegisterPrePhotoStampFromRawMeta } from '@/lib/register-pre-photo-verify'
import { findExistingProductBySameTitleForRegister } from '@/lib/register-product-duplicate-guard'
import {
  isRegisterIngestDomesticKoreaProduct,
  registerFactBundleRouteSegments,
  REGISTER_INGEST_DOMESTIC_KOREA_REJECT_REASON,
} from '@/lib/register-ingest-reject-domestic-korea'
import { prisma } from '@/lib/prisma'
import { handleParseAndRegisterHanatourRequest } from '@/lib/parse-and-register-hanatour-handler'
import { handleParseAndRegisterModetourRequest } from '@/lib/parse-and-register-modetour-handler'
import { handleParseAndRegisterYbtourRequest } from '@/lib/parse-and-register-ybtour-handler'
import { handleParseAndRegisterVerygoodtourRequest } from '@/lib/parse-and-register-verygoodtour-handler'
import { handleParseAndRegisterKyowontourRequest } from '@/lib/parse-and-register-kyowontour-handler'
import { handleParseAndRegisterLottetourRequest } from '@/lib/parse-and-register-lottetour-handler'
import { handleParseAndRegisterNaeiltourRequest } from '@/lib/parse-and-register-naeiltour-handler'

export type IngestConfirmResult = {
  ok: boolean
  productId?: string
  reason?: string
}

export async function confirmRegisterPendingFromOriginUrl(args: {
  supplier: CanonicalOverseasSupplierKey
  originUrl: string
  dryRun?: boolean
  ingestLane?: RegisterPrePhotoIngestLane
  themeHintKeys?: readonly string[] | null
}): Promise<IngestConfirmResult> {
  const originUrl = args.originUrl.trim()
  if (!originUrl) return { ok: false, reason: 'originUrl_empty' }

  let productId: string | undefined
  try {
    const bundle = await collectSupplierRegisterFacts(args.supplier, originUrl)
    // REGRESSION-FREEZE[register-kind-supplier-code]: 공급사 상품코드 유형 글자가 있으면 슬롯·팩트 노트보다 우선 — manifest
    const codeKind = bundle
      ? inferRegisterFactProductKindFromSupplierProductCode(args.supplier, bundle.originCode)
      : null
    const factKind = codeKind ?? (bundle ? parseRegisterFactProductKind(bundle) : null)
    // 슬롯은 어떤 메뉴를 눌렀는지, 저장 kind는 상품 팩트. 내일투어처럼 목록에 자유여행이 섞이면 슬롯만 보면 패키지로 굳는다.
    // REGRESSION-FREEZE[register-pre-photo-ingest-pkg-fit-theme-kind]: 팩트 kind로 travelScope — manifest
    // REGRESSION-FREEZE[admin-register-kind-itinerary]: 원문 일자별 일정이 있으면 그것만으로 travelScope (신규·등록대기·등록 공통) — manifest
    const itineraryKind = bundle ? inferProductKindFromFactScheduleDays(bundle.scheduleDays) : null
    const travelScope = itineraryKind
      ? itineraryKind === 'package'
        ? 'overseas'
        : 'air_hotel_free'
      : codeKind
      ? codeKind === 'air_hotel_free'
        ? 'air_hotel_free'
        : 'overseas'
      : args.supplier === 'naeiltour' &&
      (args.ingestLane === 'air_hotel_free' || factKind === 'air_hotel_free')
        ? 'air_hotel_free'
        : factKind === 'air_hotel_free'
          ? 'air_hotel_free'
          : args.ingestLane
            ? travelScopeForIngestLane(args.ingestLane)
            : resolveRegisterTravelScopeFromRequest({
                bodyTravelScope: '',
                originSource: args.supplier,
                originUrl,
              })
    if (
      args.ingestLane &&
      factKind &&
      !factKindMatchesIngestLane(factKind, args.ingestLane)
    ) {
      console.error('[register-pre-photo-ingest-confirm] reclassify', args.supplier, factKind, originUrl)
    }
    // REGRESSION-FREEZE[register-pre-photo-naeiltour-unsellable-no-stub]: 판매종료·빈 본문은 stub 금지 — manifest
    if (args.supplier === 'naeiltour' && !bundle) {
      return { ok: false, reason: 'origin_unsellable' }
    }
    const text = bundle
      ? registerFactBundleToPasteText(bundle)
      : [`출처 URL: ${originUrl}`, `공급사: ${args.supplier}`].join('\n')
    const sportsThemeTag = inferSportsThemeTagsFromListingHaystack(
      bundle?.title ?? text,
      args.themeHintKeys,
    )

    // REGRESSION-FREEZE[register-ingest-reject-domestic-korea]: 국내여행 팩트 제목·본문으로 차단 — manifest
    if (
      isRegisterIngestDomesticKoreaProduct([bundle?.title, text].filter(Boolean).join('\n'), null, null, {
        // REGRESSION-FREEZE[domestic-korea-ingest-block-1201]: 저장 전 공급사 코드·일정 구간·항공 구간으로 국내 차단 — manifest
        originSource: args.supplier,
        originCode: bundle?.originCode ?? null,
        originUrl,
        routeSegments: registerFactBundleRouteSegments(bundle),
        flightLegs: bundle?.flights ?? [],
      })
    ) {
      console.error(
        '[register-pre-photo-ingest-confirm]',
        REGISTER_INGEST_DOMESTIC_KOREA_REJECT_REASON,
        args.supplier,
        originUrl,
        String(bundle?.title ?? '').slice(0, 80),
      )
      return { ok: false, reason: REGISTER_INGEST_DOMESTIC_KOREA_REJECT_REASON }
    }
    // REGRESSION-FREEZE[register-ingest-reject-day-tour-1212]: 1일 현지 투어(0박1일·당일)는 저장 전 차단 — 사장님 12/11 15:17 — manifest
    if (isOneDayLocalTour({ title: bundle?.title ?? null, tripNights: bundle?.nights ?? null, tripDays: bundle?.days ?? null })) {
      console.error('[register-pre-photo-ingest-confirm]', REGISTER_INGEST_DAY_TOUR_REJECT_REASON, args.supplier, originUrl, String(bundle?.title ?? '').slice(0, 80))
      return { ok: false, reason: REGISTER_INGEST_DAY_TOUR_REJECT_REASON }
    }
    // 패키지인데 공급사 일정 팩트가 비면 blocked stub을 만들지 않음 (ybtour PAPI scheduleDetail 공란 등)
    if (
      travelScope !== 'air_hotel_free' &&
      bundle &&
      (!Array.isArray(bundle.scheduleDays) || bundle.scheduleDays.length < 1)
    ) {
      console.error(
        '[register-pre-photo-ingest-confirm] schedule_facts_empty',
        args.supplier,
        originUrl,
        String(bundle.title ?? '').slice(0, 80),
      )
      return { ok: false, reason: 'schedule_facts_empty' }
    }

    // REGRESSION-FREEZE[register-ingest-same-title-dedupe]: 같은 상품명(항공사만 다른 코드) 수집 금지 — manifest
    if (bundle?.title) {
      const sameTitle = await findExistingProductBySameTitleForRegister(prisma, {
        originSource: args.supplier,
        title: bundle.title,
      })
      if (sameTitle) {
        console.error(
          '[register-pre-photo-ingest-confirm] duplicate-title',
          args.supplier,
          sameTitle.originCode,
          originUrl,
        )
        return { ok: false, reason: 'duplicate_title' }
      }
    }

    if (args.dryRun) {
      return { ok: Boolean(bundle), reason: bundle ? 'dry_run' : 'facts_missing_dry_run' }
    }

    const previewBody = {
      mode: 'preview' as const,
      brandKey: args.supplier,
      originSource: args.supplier,
      originUrl,
      travelScope,
      sportsThemeTag,
      text,
    }

    const preview = await postRegisterInProcess(args.supplier, previewBody)
    if (!preview.json.success || !preview.json.previewToken) {
      return { ok: false, reason: preview.json.error ?? 'preview_failed' }
    }

    const confirm = await postRegisterInProcess(args.supplier, {
      ...previewBody,
      mode: 'confirm',
      previewToken: preview.json.previewToken,
      previewContentDigest: preview.json.previewContentDigest,
      parsed: preview.json.parsed,
      ...(bundle?.flights?.length ? { registerFactFlights: bundle.flights } : {}),
    })
    if (!confirm.json.success || !confirm.json.productId) {
      return { ok: false, reason: confirm.json.error ?? 'confirm_failed' }
    }
    productId = confirm.json.productId
    const created = await prisma.product.findUnique({
      where: { id: productId },
      select: { title: true, originCode: true, destination: true, countryKey: true, schedule: true },
    })
    // REGRESSION-FREEZE[register-ingest-reject-domestic-korea]: confirm 후 제목·목적지·countryKey 재확인 — manifest
    if (
      created &&
      isRegisterIngestDomesticKoreaProduct(created.title, created.destination, created.countryKey, {
        originSource: args.supplier,
        originCode: created.originCode,
        scheduleJson: created.schedule,
      })
    ) {
      console.error(
        '[register-pre-photo-ingest-confirm]',
        REGISTER_INGEST_DOMESTIC_KOREA_REJECT_REASON,
        'after-confirm',
        args.supplier,
        created.originCode,
        originUrl,
      )
      await prisma.product.delete({ where: { id: productId } })
      return { ok: false, reason: REGISTER_INGEST_DOMESTIC_KOREA_REJECT_REASON }
    }
    // REGRESSION-FREEZE[register-ingest-same-title-dedupe]: confirm 후 저장 제목으로 재확인 — manifest
    if (created?.title) {
      const sameTitleAfter = await findExistingProductBySameTitleForRegister(prisma, {
        originSource: args.supplier,
        title: created.title,
        excludeProductId: productId,
      })
      if (sameTitleAfter) {
        console.error(
          '[register-pre-photo-ingest-confirm] duplicate-title-after-confirm',
          args.supplier,
          sameTitleAfter.originCode,
          created.originCode,
          originUrl,
        )
        await prisma.product.delete({ where: { id: productId } })
        return { ok: false, reason: 'duplicate_title' }
      }
    }
    const gate = await healPendingRegisterPrePhoto({ limit: 1, productId, dryRun: false })
    if (gate.verifyFailed > 0 || gate.verified < 1) {
      // REGRESSION-FREEZE[register-pre-photo-heal-keep-visit-city-keyword]: 제목 미입력 stub 저장 금지 — manifest
      const stub = await prisma.product.findUnique({
        where: { id: productId },
        select: { title: true, rawMeta: true },
      })
      // REGRESSION-FREEZE[register-pre-photo-poi-ko-own-route-gap]: confirm-fail에 stamp issues — manifest
      const stamp = readRegisterPrePhotoStampFromRawMeta(stub?.rawMeta)
      if (stamp?.issues?.length) {
        console.error(
          '[register-pre-photo-ingest-confirm] verify-issues',
          args.supplier,
          productId,
          stamp.issues.slice(0, 16).join(','),
        )
      }
      if (stub && isSupplierListingTitleUnacceptable(stub.title)) {
        await prisma.product.delete({ where: { id: productId } })
        return { ok: false, reason: 'title_placeholder_not_persisted' }
      }
      return { ok: false, reason: 'pre_photo_verify_failed', productId }
    }
    return { ok: true, productId }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[register-pre-photo-ingest-confirm] threw', args.supplier, originUrl, err)
    return { ok: false, reason: `confirm_threw:${msg.slice(0, 160)}`, productId }
  }
}

async function postRegisterInProcess(
  supplier: CanonicalOverseasSupplierKey,
  body: unknown,
): Promise<{
  status: number
  json: {
    success?: boolean
    previewToken?: string
    previewContentDigest?: string
    parsed?: unknown
    productId?: string
    error?: string
  }
}> {
  const request = new Request('http://127.0.0.1/register-pre-photo-ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const skip = { skipRequireAdmin: true as const }
  const res =
    supplier === 'hanatour'
      ? await handleParseAndRegisterHanatourRequest(request, skip)
      : supplier === 'modetour'
        ? await handleParseAndRegisterModetourRequest(request, skip)
        : supplier === 'ybtour'
          ? await handleParseAndRegisterYbtourRequest(request, skip)
          : supplier === 'verygoodtour'
            ? await handleParseAndRegisterVerygoodtourRequest(request, skip)
            : supplier === 'kyowontour'
              ? await handleParseAndRegisterKyowontourRequest(request, skip)
              : supplier === 'lottetour'
                ? await handleParseAndRegisterLottetourRequest(request, skip)
                : await handleParseAndRegisterNaeiltourRequest(request, skip)
  const json = (await res.json()) as {
    success?: boolean
    previewToken?: string
    previewContentDigest?: string
    parsed?: unknown
    productId?: string
    error?: string
  }
  return { status: res.status, json }
}
