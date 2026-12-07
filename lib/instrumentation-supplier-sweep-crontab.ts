/**
 * 7공급사 일 1회 가격 sweep cron 등록 — worker SSOT, web 단독 배포 시 fallback.
 *
 * REGRESSION-FREEZE[supplier-sweep-web-fallback]: web-only Railway — manifest
 */

export function isWebSupplierSweepCronDisabled(): boolean {
  return process.env.DISABLE_WEB_SUPPLIER_SWEEP_CRON === '1'
}

/**
 * 출발일별 가격 정기 수집은 매일 KST 02:00 한 창(lib/price-window-0200.ts)에서 공급사를 하나씩 순서대로 돈다
 * (modetour·hanatour·ybtour·lottetour·verygoodtour·kyowontour 7공급사 일 1회 sweep 의 시각 이동 — 사장님 2026-12-07 00:15).
 * 예전 공급사별 cron(04:00·05:00·06:00·07:00·08:00·08:30)은 더 등록하지 않는다. 각 instrumentation-*-sweep-cron.ts 의
 * start 함수는 남아 있지만 여기서 부르지 않는다(02시 창과 같은 공급사를 중복으로 부르지 않기 위해).
 * SUPPLIER-SCHEDULE-RETIRED[kyowontour]: 사장님 2026-12-07 10:33 「교원삭제」 — 교원투어는 공급사에서 뺀다(내일투어와 같은 처리). 08:30 교원 sweep cron(start 함수는 코드에서 아무것도 등록하지 않게 막음)·02시 창 모두에서 제외(코드 삭제는 별도 결정).
 * SUPPLIER-SCHEDULE-RETIRED[naeiltour]: 사장님 2026-12-06 21:05 「내일투어는 버린다」·21:23 「내일투어 공개 60개 내려」 — 수집 일정에서 제외(코드 삭제는 정리 PR).
 */
export async function registerSupplierSweepCrons(): Promise<void> {
  const [{ startInstrumentationPriceWindowCron }, { startInstrumentationHanjintourSweepCron }] = await Promise.all([
    import('@/lib/instrumentation-price-window-0200-cron'),
    import('@/lib/instrumentation-hanjintour-sweep-cron'),
  ])

  startInstrumentationPriceWindowCron()
  // 한진관광 신규 수집은 7곳 가격 sweep과 따로 등록한다.
  startInstrumentationHanjintourSweepCron()
}
