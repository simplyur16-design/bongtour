/**
 * kyowontour 일1회 sweep — KST 08:30 `sweepDueKyowontourProducts` 직접 호출.
 *
 * SUPPLIER-SCHEDULE-RETIRED[kyowontour]: 사장님 2026-12-07 10:33 「교원삭제」 — 교원투어는 공급사에서 뺀다. env 플래그와 무관하게 이 함수는
 * 아무 cron 도 등록하지 않는다(코드 삭제는 별도 결정). 아래 등록 코드는 되살릴 때 참고용으로만 남긴다.
 */
export const KYOWONTOUR_SWEEP_CRON_RETIRED = true

export function startInstrumentationKyowontourSweepCron(): void {
  if (KYOWONTOUR_SWEEP_CRON_RETIRED) return

  void import('node-cron')
    .then((m) => {
      const cron = m.default
      cron.schedule(
        '30 8 * * *',
        () => {
          void tickKyowontourSweepCron()
        },
        { timezone: 'Asia/Seoul' },
      )
      console.log('[kyowontour-sweep-cron] registered: 30 8 * * * (Asia/Seoul)')
    })
    .catch((e) => {
      console.error('[kyowontour-sweep-cron] failed to load node-cron', e)
    })
}

async function tickKyowontourSweepCron() {
  if (KYOWONTOUR_SWEEP_CRON_RETIRED) return
  try {
    if (!(process.env.DATABASE_URL ?? '').trim()) {
      console.warn('[kyowontour-sweep-cron] skip: DATABASE_URL')
      return
    }
    const { prisma } = await import('@/lib/prisma')
    // 승인 재수집(parse2-recollect-1206) 실행 중이면 이번 회차는 건너뛰고 다음 정기 시각에 돈다(봉실장 21:56)
    const { deferIfRecollect1206Active } = await import('@/lib/parse2/recollect/active-1206')
    if (await deferIfRecollect1206Active('kyowontour-sweep-cron', prisma)) return
    const { sweepDueKyowontourProducts } = await import('@/lib/kyowontour-sweep')
    const result = await sweepDueKyowontourProducts(prisma, { limit: 200 })
    console.log('[kyowontour-sweep-cron]', result)
  } catch (e) {
    console.error('[kyowontour-sweep-cron] error', e)
  }
}
