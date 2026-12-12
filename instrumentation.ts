/**
 * Next.js instrumentation: 서버 기동 시 한 번 실행.
 * 개발: BONGTOUR_DEV_ADMIN_BYPASS + DEV_ADMIN_BYPASS_SECRET(또는 구 ADMIN_BYPASS_SECRET).
 *
 * Cron 역할: `lib/instrumentation-process-role.ts` — production 기본 `web`(HTTP 전용).
 *
 * 주의: `@next/env` 는 instrumentation 번들(일부 타깃)에서 Node 내장 모듈 해석이 깨져
 * `Can't resolve 'crypto'|'fs'` 로 프로덕션 빌드가 실패할 수 있다. Node 런타임에서만
 * 동적 import 로 로드한다.
 */
import { isDevAdminBypassRuntimeAllowed } from '@/lib/admin-bypass'
import { getDevAdminBypassSecret } from '@/lib/admin-secrets'
import {
  logInstrumentationProcessRole,
  shouldRunBackgroundCrons,
  shouldRunFulfillmentCrons,
  shouldRunWebCriticalCrons,
} from '@/lib/instrumentation-process-role'
import { assertProductionServerEnv } from '@/lib/server-env'

export async function register() {
  // PM2·systemd 등에서 cwd가 앱 루트일 때도, instrumentation이 일반 서버 부팅보다 빨리 돌면
  // `.env` / `.env.production` 이 아직 process.env에 없는 경우가 있다. Next와 동일 규칙으로 한 번 더 로드한다.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // REGRESSION-FREEZE[supplier-request-gate-1212]: 공급사 요청은 02:00 정기 창 문맥 안에서만 — 다른 모든 일보다 먼저 건다 — manifest
    const { installSupplierRequestGate } = await import('@/lib/supplier-request-gate')
    installSupplierRequestGate()
    const { loadEnvConfig } = await import('@next/env')
    loadEnvConfig(process.cwd())
    logInstrumentationProcessRole()

    const dbUrl = (process.env.DATABASE_URL ?? '').trim()
    const hasDb = Boolean(dbUrl)

    if (dbUrl.startsWith('postgresql://') || dbUrl.startsWith('postgres://')) {
      // REGRESSION-FREEZE[bongsim-pg-dns-ipv4-first]: boot ipv4first before pool — manifest
      // REGRESSION-FREEZE[bongsim-request-path-no-pg-probe]: boot-time TLS probe only — manifest
      const { ensureBongsimPgDnsIpv4First, probePgPoolTlsOrFallback } = await import(
        '@/lib/bongsim/db/pool'
      )
      ensureBongsimPgDnsIpv4First()
      await probePgPoolTlsOrFallback()
    }
    const { bootstrapHomeHubActiveFromDb } = await import('@/lib/home-hub-active-bootstrap')
    await bootstrapHomeHubActiveFromDb()

    // REGRESSION-FREEZE[season-curation-keep-orphan-product-cards]: post-deploy home warm — manifest
    if (hasDb && process.env.NODE_ENV === 'production' && shouldRunWebCriticalCrons()) {
      const { startInstrumentationSeasonHomeWarm } = await import(
        '@/lib/instrumentation-season-home-warm'
      )
      startInstrumentationSeasonHomeWarm()
    }

    // REGRESSION-FREEZE[bongsim-fulfill-owner-split]: fulfill cron on web — manifest
    // REGRESSION-FREEZE[bongsim-sms-drain-on-web]: SMS drain on web, not worker — manifest
    if (hasDb && shouldRunFulfillmentCrons()) {
      const { startInstrumentationBongsimOrderPaidOutboxCron } = await import(
        '@/lib/instrumentation-bongsim-order-paid-outbox-cron'
      )
      startInstrumentationBongsimOrderPaidOutboxCron()
    }

    if (hasDb && shouldRunBackgroundCrons()) {
      const { startInstrumentationSeasonCurationCron } = await import(
        '@/lib/instrumentation-season-curation-cron'
      )
      startInstrumentationSeasonCurationCron()

      const { canRegisterCalendarCron, isCalendarCronDisabled } = await import('@/lib/calendar-batch-env')
      if (canRegisterCalendarCron()) {
        const { startInstrumentationCalendarCron } = await import('@/lib/instrumentation-calendar-cron')
        startInstrumentationCalendarCron()
      } else if (!isCalendarCronDisabled()) {
        console.log(
          '[calendar-cron] not registered: daily supplier sweep is API SSOT (ENABLE_INSTRUMENTATION_CALENDAR_CRON=1 to opt in 3h batch)',
        )
      }
    } else if (hasDb && shouldRunWebCriticalCrons()) {
      const { canRegisterCalendarCron, isWebCalendarCronDisabled, isCalendarCronDisabled } =
        await import('@/lib/calendar-batch-env')
      if (!isWebCalendarCronDisabled() && canRegisterCalendarCron()) {
        const { startInstrumentationCalendarCron } = await import('@/lib/instrumentation-calendar-cron')
        startInstrumentationCalendarCron({ webFallback: true })
        console.log(
          '[calendar-cron] web-fallback: worker 없음 — 3h 달력 배치를 web 프로세스에 등록 (worker 추가 시 web에 DISABLE_WEB_CALENDAR_CRON=1)',
        )
      } else if (!isWebCalendarCronDisabled() && !isCalendarCronDisabled()) {
        console.log(
          '[calendar-cron] web-fallback skipped: daily supplier sweep is API SSOT (ENABLE_INSTRUMENTATION_CALENDAR_CRON=1 to opt in 3h batch)',
        )
      }

      if (process.env.NODE_ENV === 'production' && process.env.DISABLE_INSTRUMENTATION_PRODUCT_DETAIL_PAYLOAD_CRON !== '1') {
        const { startInstrumentationProductDetailPayloadCron } = await import(
          '@/lib/instrumentation-product-detail-payload-cron'
        )
        startInstrumentationProductDetailPayloadCron({ webFallback: true })
        console.log(
          '[product-detail-payload-cron] web-fallback: worker 없음 — KST 00:05 stale payload rebuild를 web 프로세스에 등록 (DISABLE_INSTRUMENTATION_PRODUCT_DETAIL_PAYLOAD_CRON=1 로 비활성)',
        )
      }

      if (process.env.NODE_ENV === 'production') {
        const { isWebSupplierSweepCronDisabled, registerSupplierSweepCrons } = await import(
          '@/lib/instrumentation-supplier-sweep-crontab'
        )
        if (!isWebSupplierSweepCronDisabled()) {
          await registerSupplierSweepCrons()
          console.log(
            '[supplier-sweep-cron] web-fallback: worker 없음 — 7공급사 일 1회 API sweep을 web에 등록 (worker 추가 시 web에 DISABLE_WEB_SUPPLIER_SWEEP_CRON=1)',
          )
        }
        const { isRegisterPrePhotoHealOnlyCronEnabled } = await import(
          '@/lib/register-listing-ingest-cron-gate'
        )
        const { startInstrumentationRegisterPrePhotoSelfHealCron } = await import(
          '@/lib/instrumentation-register-pre-photo-self-heal-cron'
        )
        if (isRegisterPrePhotoHealOnlyCronEnabled()) {
          startInstrumentationRegisterPrePhotoSelfHealCron()
        }
        // REGRESSION-FREEZE[register-auto-photo-web-when-heal-disabled]: 매시 사진 회차는 web 에 등록하지 않는다(12/01 worker 이전) — 아래 background 블록에서만 — manifest
      }
    }

    if (process.env.NODE_ENV === 'production' && hasDb && shouldRunBackgroundCrons()) {
      const { startInstrumentationCurationCron } = await import('@/lib/instrumentation-curation-cron')
      startInstrumentationCurationCron()
      const { startInstrumentationMasterIntegrityCron } = await import(
        '@/lib/instrumentation-master-integrity-cron'
      )
      startInstrumentationMasterIntegrityCron()
      const { startInstrumentationPriceFreshnessCron } = await import(
        '@/lib/instrumentation-price-freshness-cron'
      )
      startInstrumentationPriceFreshnessCron()
      const { startInstrumentationCouponCron } = await import('@/lib/instrumentation-coupon-cron')
      startInstrumentationCouponCron()
      const { registerSupplierSweepCrons } = await import('@/lib/instrumentation-supplier-sweep-crontab')
      await registerSupplierSweepCrons()
      // 승인 재수집 1회(사장님 2026-12-06 21:23 「서버에서 재수집 실행해」) — DB 요청 플래그가 있을 때만, 평생 1번
      const { startInstrumentationParse2Recollect1206Cron } = await import(
        '@/lib/instrumentation-parse2-recollect-1206-cron'
      )
      startInstrumentationParse2Recollect1206Cron()
      // 7곳 빈 칸 채우기(사장님 2026-12-08 00:37 「서버로하게해야지」) — DB 요청 행이 있을 때만, 다시 요청하면 다시 돈다
      const { startInstrumentationSupplier7FillCron } = await import('@/lib/instrumentation-supplier7-fill-cron')
      startInstrumentationSupplier7FillCron()
      // REGRESSION-FREEZE[register-pre-photo-heal-cron-always]: ingest off여도 heal-only — manifest
      const { isRegisterPrePhotoHealOnlyCronEnabled } = await import(
        '@/lib/register-listing-ingest-cron-gate'
      )
      const {
        startInstrumentationRegisterPrePhotoSelfHealCron,
        startInstrumentationRegisterAutoPhotoHourlyCron,
      } = await import('@/lib/instrumentation-register-pre-photo-self-heal-cron')
      if (isRegisterPrePhotoHealOnlyCronEnabled()) {
        startInstrumentationRegisterPrePhotoSelfHealCron()
      }
      // REGRESSION-FREEZE[register-auto-photo-web-when-heal-disabled]: 매시 30분 사진 회차는 worker(background)에서만 등록 — manifest
      startInstrumentationRegisterAutoPhotoHourlyCron()
      const { startInstrumentationMonthlyPublishCron } = await import(
        '@/lib/instrumentation-monthly-publish-cron'
      )
      startInstrumentationMonthlyPublishCron()
      const { startInstrumentationAirHotelSeasonCron } = await import(
        '@/lib/instrumentation-air-hotel-season-cron'
      )
      startInstrumentationAirHotelSeasonCron()
      const { startInstrumentationProductSalesPolicyCron } = await import(
        '@/lib/instrumentation-product-sales-policy-cron'
      )
      startInstrumentationProductSalesPolicyCron()
      const { startInstrumentationFitItineraryBackfillCron } = await import(
        '@/lib/instrumentation-fit-itinerary-backfill'
      )
      startInstrumentationFitItineraryBackfillCron()
      const { startInstrumentationCacheWarmCron } = await import(
        '@/lib/instrumentation-cache-warm-cron'
      )
      startInstrumentationCacheWarmCron()
      const { startInstrumentationRehostImagesCron } = await import(
        '@/lib/instrumentation-rehost-images-cron'
      )
      startInstrumentationRehostImagesCron()
      const { startInstrumentationSyncBookableDerivedCron } = await import(
        '@/lib/instrumentation-sync-bookable-derived-cron'
      )
      startInstrumentationSyncBookableDerivedCron()
      const { startInstrumentationDepartureCacheReconcileCron } = await import(
        '@/lib/instrumentation-departure-cache-reconcile-cron'
      )
      startInstrumentationDepartureCacheReconcileCron()
      const { startInstrumentationProductDetailPayloadCron } = await import(
        '@/lib/instrumentation-product-detail-payload-cron'
      )
      startInstrumentationProductDetailPayloadCron()
      const { startInstrumentationCurationEventCron } = await import(
        '@/lib/instrumentation-curation-event-cron'
      )
      startInstrumentationCurationEventCron()
      const { startInstrumentationIcnTerminalOfficialTableCheckCron } = await import(
        '@/lib/instrumentation-icn-terminal-official-table-check-cron'
      )
      startInstrumentationIcnTerminalOfficialTableCheckCron()
    }
  }
  assertProductionServerEnv()
  if (process.env.NODE_ENV === 'development' && process.env.NEXT_RUNTIME === 'nodejs') {
    console.warn(
      '[Bong투어] ChunkLoadError·layout.js timeout: `next dev -p 3000` 고정. 브라우저·NEXTAUTH_URL·NEXT_PUBLIC_*는 모두 http://localhost:3000 로 맞추세요.'
    )
    if (!isDevAdminBypassRuntimeAllowed()) {
      console.log(
        '\n[Bong투어] 관리자 임시 접속(URL)은 비활성입니다. `.env.local` 에 BONGTOUR_DEV_ADMIN_BYPASS=true 와 DEV_ADMIN_BYPASS_SECRET(또는 구 ADMIN_BYPASS_SECRET)을 설정하세요.\n'
      )
      return
    }
    const port = process.env.PORT || '3000'
    const base = (process.env.NEXTAUTH_URL || `http://localhost:${port}`).replace(/\/$/, '')
    const nurl = process.env.NEXTAUTH_URL
    if (nurl && nurl.includes('localhost')) {
      const m = nurl.match(/:(\d+)(?:\/|$)/)
      if (m && m[1] !== port) {
        console.warn(
          `[Bong투어] NEXTAUTH_URL 포트(${m[1]})와 PORT(${port}) 불일치. ChunkLoadError 시 브라우저 주소·NEXTAUTH_URL·PORT를 맞추세요.`
        )
      }
    }
    const secret = getDevAdminBypassSecret()
    if (!secret) {
      console.log(
        '\n[Bong투어] DEV_ADMIN_BYPASS_SECRET(또는 구 ADMIN_BYPASS_SECRET)이 비어 있습니다. 임시 접속 URL을 표시하지 않습니다.\n'
      )
      return
    }
    const url = `${base}/admin?auth=${secret}`
    console.log('\n[Bong투어] 관리자 임시 접속 URL:', url)
    console.log(
      `[Bong투어] dev 서버 PORT env=${port}. 로컬은 npm run dev가 -p 3000으로만 리슨합니다(3000 점유 시 Next가 다른 포트로 넘어가지 않고 기동 실패).`
    )
    console.log(
      '[Bong투어] 브라우저는 터미널 Local URL과 동일한 호스트·포트로 접속하세요. stylesheet·static chunk 오류는 `.next` 꼬임일 수 있어 `npm run dev:clean` 을 권장합니다.\n'
    )
  }
}
