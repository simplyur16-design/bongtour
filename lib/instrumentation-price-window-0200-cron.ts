/**
 * 출발일별 가격 정기 수집 창 — 매일 KST 02:00 (lib/price-window-0200.ts).
 * 공급사 6곳(하나→모두→참좋은→노랑→롯데→교원)의 기존 일 1회 sweep 을 이 한 창에서 하나씩 돌린다.
 * 이전에는 공급사별 cron 이 04:00·05:00·06:00·07:00·08:00·08:30 에 따로 돌았다.
 * 한진 신규 수집(10:30)은 가격 sweep 이 아니라 이 창 밖이다.
 * 비활성화: `DISABLE_INSTRUMENTATION_PRICE_WINDOW_0200_CRON=1`
 */
export function startInstrumentationPriceWindowCron(): void {
  if (process.env.DISABLE_INSTRUMENTATION_PRICE_WINDOW_0200_CRON === '1') return
  void import('@/lib/price-window-0200')
    .then(async ({ PRICE_WINDOW_CRON, PRICE_WINDOW_TIMEZONE }) => {
      const m = await import('node-cron')
      m.default.schedule(
        PRICE_WINDOW_CRON,
        () => {
          void tickPriceWindowCron()
        },
        { timezone: PRICE_WINDOW_TIMEZONE },
      )
      console.log(`[price-window-0200-cron] registered: ${PRICE_WINDOW_CRON} (${PRICE_WINDOW_TIMEZONE})`)
    })
    .catch((e) => {
      console.error('[price-window-0200-cron] failed to load', e)
    })
}

async function tickPriceWindowCron() {
  try {
    if (!(process.env.DATABASE_URL ?? '').trim()) {
      console.warn('[price-window-0200-cron] skip: DATABASE_URL')
      return
    }
    const { prisma } = await import('@/lib/prisma')
    const { runPriceWindow } = await import('@/lib/price-window-0200')
    const r = await runPriceWindow(prisma)
    console.log('[price-window-0200-cron]', r.ran ? { ran: true, suppliers: r.suppliers.map((s) => `${s.supplier}:${s.status}`) } : r)
  } catch (e) {
    console.error('[price-window-0200-cron] error', e instanceof Error ? e.message : String(e))
  }
}
