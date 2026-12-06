/**
 * 7공급사 일 1회 가격 sweep cron 등록 — worker SSOT, web 단독 배포 시 fallback.
 *
 * REGRESSION-FREEZE[supplier-sweep-web-fallback]: web-only Railway — manifest
 */

export function isWebSupplierSweepCronDisabled(): boolean {
  return process.env.DISABLE_WEB_SUPPLIER_SWEEP_CRON === '1'
}

/**
 * modetour·hanatour·ybtour·lottetour·verygoodtour·kyowontour 일 1회 sweep.
 * SUPPLIER-SCHEDULE-RETIRED[naeiltour]: 사장님 2026-12-06 21:05 「내일투어는 버린다」·21:23 「내일투어 공개 60개 내려」 — 수집 일정에서 제외(코드 삭제는 정리 PR).
 */
export async function registerSupplierSweepCrons(): Promise<void> {
  const [
    { startInstrumentationModetourSweepCron },
    { startInstrumentationHanatourSweepCron },
    { startInstrumentationYbtourSweepCron },
    { startInstrumentationLottetourSweepCron },
    { startInstrumentationVerygoodtourSweepCron },
    { startInstrumentationKyowontourSweepCron },
    { startInstrumentationHanjintourSweepCron },
  ] = await Promise.all([
    import('@/lib/instrumentation-modetour-sweep-cron'),
    import('@/lib/instrumentation-hanatour-sweep-cron'),
    import('@/lib/instrumentation-ybtour-sweep-cron'),
    import('@/lib/instrumentation-lottetour-sweep-cron'),
    import('@/lib/instrumentation-verygoodtour-sweep-cron'),
    import('@/lib/instrumentation-kyowontour-sweep-cron'),
    import('@/lib/instrumentation-hanjintour-sweep-cron'),
  ])

  startInstrumentationModetourSweepCron()
  startInstrumentationHanatourSweepCron()
  startInstrumentationYbtourSweepCron()
  startInstrumentationLottetourSweepCron()
  startInstrumentationVerygoodtourSweepCron()
  startInstrumentationKyowontourSweepCron()
  // 한진관광 신규 수집은 7곳 가격 sweep과 따로 등록한다.
  startInstrumentationHanjintourSweepCron()
}
