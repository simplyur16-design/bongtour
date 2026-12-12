/**
 * 7곳 빈 칸 채우기 요청 확인 — 5분마다 DB 요청 행만 본다(lib/register-supplier7-fill-tick.ts). 요청 행이 없으면 DB 조회 1번으로 끝.
 * 한진 수집 등 오래 도는 다른 작업을 기다리지 않도록 따로 돈다(자기 실행 중에만 다음 확인을 건너뜀).
 * 같은 5분 확인에서 출발공항 칸 채우기 요청 행(lib/departure-airport-fill-1211-tick.ts)도 본다.
 * 비활성화: `DISABLE_INSTRUMENTATION_SUPPLIER7_FILL_CRON=1`
 */
let running = false

export function startInstrumentationSupplier7FillCron(): void {
  if (process.env.DISABLE_INSTRUMENTATION_SUPPLIER7_FILL_CRON === '1') return
  void import('node-cron')
    .then((m) => {
      m.default.schedule(
        '*/5 * * * *',
        () => {
          void tickSupplier7FillCron()
        },
        { timezone: 'Asia/Seoul' },
      )
      console.log('[supplier7-fill-cron] registered: */5 * * * * (Asia/Seoul)')
    })
    .catch((e) => console.error('[supplier7-fill-cron] failed to load node-cron', e))
}

async function tickSupplier7FillCron() {
  if (running) return
  running = true
  try {
    if (!(process.env.DATABASE_URL ?? '').trim()) return
    const { prisma } = await import('@/lib/prisma')
    const { tickSupplier7Fill1208 } = await import('@/lib/register-supplier7-fill-tick')
    const r = await tickSupplier7Fill1208(prisma)
    if (r.ran) console.log('[supplier7-fill-cron] done', { prefix: r.prefix, products: r.products, errors: r.errors })
    // 출발공항 칸 채우기(사장님 2026-12-11 19:24) — 자기 요청 행 `departure-airport-fill-1211:request` 이 있을 때만(배포만으로는 안 돈다)
    await tickDepartureAirportFillCron(prisma)
    await tickFixAll1212Cron(prisma)
    await tickFixAll1212AuditCron(prisma)
    // 출발공항 충돌 5개 → 항공편 기준 인천(사장님 2026-12-11 22:18) — 자기 요청 행이 있을 때만 한 번
    await tickDepartureAirportIncheon5Cron(prisma)
    // 차단 상태만 남은 9개 → 등록대기(사장님 2026-12-11 22:48 ⑤) — 자기 요청 행이 있을 때만 한 번
    await tickPrePhotoBlocked9PendingCron(prisma)
  } catch (e) {
    console.error('[supplier7-fill-cron] error', e instanceof Error ? e.message : String(e))
  } finally {
    running = false
  }
}

async function tickDepartureAirportFillCron(prisma: import('@prisma/client').PrismaClient) {
  try {
    const { tickDepartureAirportFill1211 } = await import('@/lib/departure-airport-fill-1211-tick')
    const d = await tickDepartureAirportFill1211(prisma)
    if (d.ran) console.log('[departure-airport-fill-1211] done', { prefix: d.prefix, products: d.products, errors: d.errors })
  } catch (e) {
    console.error('[departure-airport-fill-1211] error', e instanceof Error ? e.message : String(e))
  }
}

async function tickFixAll1212AuditCron(prisma: import('@prisma/client').PrismaClient) {
  try {
    const { tickFixAll1212Audit } = await import('@/lib/fix-all-1212-tick')
    const d = await tickFixAll1212Audit(prisma)
    if (d.ran) console.log('[fix-all-1212-audit] done', { prefix: d.prefix, total: d.total })
  } catch (e) {
    console.error('[fix-all-1212-audit] error', e instanceof Error ? e.message : String(e))
  }
}

async function tickFixAll1212Cron(prisma: import('@prisma/client').PrismaClient) {
  try {
    const { tickFixAll1212 } = await import('@/lib/fix-all-1212-tick')
    const d = await tickFixAll1212(prisma)
    if (d.ran) console.log('[fix-all-1212] done', { prefix: d.prefix, dryRun: d.dryRun, products: d.products, errors: d.errors })
  } catch (e) {
    console.error('[fix-all-1212] error', e instanceof Error ? e.message : String(e))
  }
}

async function tickDepartureAirportIncheon5Cron(prisma: import('@prisma/client').PrismaClient) {
  try {
    const { tickDepartureAirportIncheon5 } = await import('@/lib/departure-airport-incheon5-1211-tick')
    const d = await tickDepartureAirportIncheon5(prisma)
    if (d.ran) console.log('[departure-airport-incheon5-1211] done', { prefix: d.prefix, status: d.result.status, written: d.result.written })
  } catch (e) {
    console.error('[departure-airport-incheon5-1211] error', e instanceof Error ? e.message : String(e))
  }
}

async function tickPrePhotoBlocked9PendingCron(prisma: import('@prisma/client').PrismaClient) {
  try {
    const { tickPrePhotoBlocked9Pending } = await import('@/lib/pre-photo-blocked9-pending-1211-tick')
    const d = await tickPrePhotoBlocked9Pending(prisma)
    if (d.ran) console.log('[pre-photo-blocked9-pending-1211] done', { prefix: d.prefix, status: d.result.status, written: d.result.written })
  } catch (e) {
    console.error('[pre-photo-blocked9-pending-1211] error', e instanceof Error ? e.message : String(e))
  }
}
