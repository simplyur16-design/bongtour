/**
 * 승인 재수집 1회 실행 확인 — 5분마다 DB 요청 플래그만 본다(lib/parse2/recollect/trigger-1206.ts).
 * 요청 행이 없으면 DB 조회 1번으로 끝. 실행은 평생 1번(실행 행 선점).
 * 비활성화: `DISABLE_INSTRUMENTATION_PARSE2_RECOLLECT_1206_CRON=1`
 */
let running = false

export function startInstrumentationParse2Recollect1206Cron(): void {
  if (process.env.DISABLE_INSTRUMENTATION_PARSE2_RECOLLECT_1206_CRON === '1') return
  void import('node-cron')
    .then((m) => {
      m.default.schedule(
        '*/5 * * * *',
        () => {
          void tickParse2Recollect1206Cron()
        },
        { timezone: 'Asia/Seoul' },
      )
      console.log('[parse2-recollect-1206-cron] registered: */5 * * * * (Asia/Seoul)')
    })
    .catch((e) => {
      console.error('[parse2-recollect-1206-cron] failed to load node-cron', e)
    })
}

async function tickParse2Recollect1206Cron() {
  if (running) return
  running = true
  try {
    if (!(process.env.DATABASE_URL ?? '').trim()) return
    const { prisma } = await import('@/lib/prisma')
    const { tickRecollect1206 } = await import('@/lib/parse2/recollect/trigger-1206')
    const { createLiveRecollectOps } = await import('@/lib/parse2/recollect/ops-live-1206')
    const r = await tickRecollect1206(prisma, () => createLiveRecollectOps(prisma))
    if (r.ran) {
      console.log('[parse2-recollect-1206-cron] done', {
        jobsRun: r.report.jobsRun,
        httpCalls: r.report.httpCalls,
        stop: r.report.stop?.reason ?? null,
        counts: r.report.counts,
      })
    }
    // 2차 실행(공급사별 정지, 한진 제외 21건) — 요청 행이 있을 때만, 평생 1번(trigger-1206b.ts)
    const { tickRecollect1206b } = await import('@/lib/parse2/recollect/trigger-1206b')
    const r2 = await tickRecollect1206b(prisma, () => createLiveRecollectOps(prisma))
    if (r2.ran) {
      console.log('[parse2-recollect-1206-cron] 1206b done', {
        jobsRun: r2.report.jobsRun,
        httpCalls: r2.report.httpCalls,
        stopsBySupplier: r2.report.stopsBySupplier ?? null,
        counts: r2.report.counts,
      })
    }
  } catch (e) {
    console.error('[parse2-recollect-1206-cron] error', e instanceof Error ? e.message : String(e))
  } finally {
    running = false
  }
}
