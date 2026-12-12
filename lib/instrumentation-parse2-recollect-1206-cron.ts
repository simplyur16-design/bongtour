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
    // 3차 한진 화면(1206c): 첫 1건 → (그 실행이 끝난 뒤) 나머지 38건. 각각 요청 행이 있을 때만, 평생 1번(trigger-1206c-hanjin.ts)
    const { tickRecollect1206c, RECOLLECT_1206C_HANJIN1, RECOLLECT_1206C_HANJIN1B, RECOLLECT_1206C_HANJIN_REST } = await import('@/lib/parse2/recollect/trigger-1206c-hanjin')
    for (const run of [RECOLLECT_1206C_HANJIN1, RECOLLECT_1206C_HANJIN1B, RECOLLECT_1206C_HANJIN_REST]) {
      const r3 = await tickRecollect1206c(run, prisma, (screen) => createLiveRecollectOps(prisma, { hanjinScreen: screen }))
      if (r3.ran) {
        console.log('[parse2-recollect-1206-cron] 1206c done', {
          runId: run.runId,
          jobsRun: r3.report.jobsRun,
          stopsBySupplier: r3.report.stopsBySupplier ?? null,
          counts: r3.report.counts,
        })
      }
    }
    // 한진 내용 전용(요청 행 parse2-recollect-1206c-hanjin-content5:request 가 있고 hanjin1 실행이 끝난 뒤에만, 평생 1번, DB 는 실행 행만)
    const { tickRecollect1206cContent } = await import('@/lib/parse2/recollect/trigger-1206c-hanjin-content')
    const { createLiveHanjinContentOps } = await import('@/lib/parse2/recollect/ops-live-1206c-content')
    const r4 = await tickRecollect1206cContent(prisma, () => createLiveHanjinContentOps(prisma))
    if (r4.ran) {
      console.log('[parse2-recollect-1206-cron] 1206c content done', { jobsRun: r4.report.jobsRun, stop: r4.report.stop?.reason ?? null, counts: r4.report.counts })
    }
    // 일차 글 채우기(1207, 요청 행 register-day-text-fill-1207:request — Gemini, 공급사 요청 0)
    // 한진 화면 수집과 따로 돈다(기다리지 않음 — 실행 행 선점이 중복 실행을 막는다)
    const { tickDayTextFill1207 } = await import('@/lib/register-day-text-fill-tick')
    void tickDayTextFill1207(prisma)
      .then((rDay) => {
        if (rDay.ran) console.log('[parse2-recollect-1206-cron] 1207 day-text fill done', { prefix: rDay.prefix, ...rDay.report, rows: undefined })
      })
      .catch((e) => console.error('[parse2-recollect-1206-cron] 1207 day-text fill failed', e))
    // 에어텔 추천일정 현지 통화 금액(1208, 요청 행 fit-local-cost-fill-1208:request — Gemini 검색 그라운딩, 공급사 요청 0)
    const { tickLocalCostFill1208 } = await import('@/lib/fit-local-cost-fill')
    void tickLocalCostFill1208(prisma)
      .then((rCost) => {
        if (rCost.ran) console.log('[parse2-recollect-1206-cron] 1208 local-cost fill done', { prefix: rCost.prefix, ...rCost.report, rows: undefined })
      })
      .catch((e) => console.error('[parse2-recollect-1206-cron] 1208 local-cost fill failed', e))
    // 한진 내용 전체(1207, 요청 행 parse2-recollect-1207-hanjin-content-all:request — 다시 요청하면 이어서, 01:45 KST 정지, DB 는 실행 행만)
    const { tickRecollect1207HanjinAll, liveHanjinAllDeps } = await import('@/lib/parse2/recollect/trigger-1207-hanjin-content-all')
    const rHjAll = await tickRecollect1207HanjinAll(liveHanjinAllDeps(prisma), () => createLiveHanjinContentOps(prisma))
    if (rHjAll.ran) {
      console.log('[parse2-recollect-1206-cron] 1207 hanjin content-all done', { jobsRun: rHjAll.report.jobsRun, stop: rHjAll.report.stop?.reason ?? null, counts: rHjAll.report.counts })
    }
    // 노랑풍선 내용 전용(요청 행 parse2-recollect-1207-ybtour-content:request 가 있을 때만, 평생 1번, DB 는 실행 행만)
    const { tickRecollect1207YbtourContent } = await import('@/lib/parse2/recollect/trigger-1207-ybtour-content')
    const { createLiveYbtourContentOps } = await import('@/lib/parse2/recollect/ops-live-1207-ybtour-content')
    const r5 = await tickRecollect1207YbtourContent(prisma, (httpCalls) => createLiveYbtourContentOps(prisma, httpCalls))
    if (r5.ran) {
      console.log('[parse2-recollect-1206-cron] 1207 ybtour content done', { jobsRun: r5.report.jobsRun, httpCalls: r5.report.httpCalls, stop: r5.report.stop?.reason ?? null, counts: r5.report.counts })
    }
    // 모두투어 내용 전용(요청 행 parse2-recollect-1207-modetour-content3:request 가 있을 때만, 평생 1번, DB 는 실행 행만)
    const { tickRecollect1207ModetourContent } = await import('@/lib/parse2/recollect/trigger-1207-modetour-content')
    const { createLiveModetourContentOps } = await import('@/lib/parse2/recollect/ops-live-1207-modetour-content')
    const r6 = await tickRecollect1207ModetourContent(prisma, (httpCalls) => createLiveModetourContentOps(prisma, httpCalls))
    if (r6.ran) {
      console.log('[parse2-recollect-1206-cron] 1207 modetour content done', { jobsRun: r6.report.jobsRun, httpCalls: r6.report.httpCalls, stop: r6.report.stop?.reason ?? null, counts: r6.report.counts })
    }
    // 모두투어 출발별 상세 요청 확인(요청 행 parse2-recollect-1207-modetour-pidcheck:request 가 있을 때만, 평생 1번, DB 는 실행 행만)
    const { RECOLLECT_1207_MODETOUR_PIDCHECK } = await import('@/lib/parse2/recollect/trigger-1207-modetour-content')
    const r6b = await tickRecollect1207ModetourContent(prisma, (httpCalls) => createLiveModetourContentOps(prisma, httpCalls), undefined, RECOLLECT_1207_MODETOUR_PIDCHECK)
    if (r6b.ran) {
      console.log('[parse2-recollect-1206-cron] 1207 modetour pidcheck done', { httpCalls: r6b.report.httpCalls, stop: r6b.report.stop?.reason ?? null, price: r6b.report.priceCheck?.status ?? null })
    }
    // 모두투어 cmx6 1건 다시 읽기(요청 행 parse2-recollect-1212-modetour-cmx6:request 가 있을 때만, 평생 1번, 가격 단계 끔, DB 는 실행 행만 — 사장님 2026-12-12 08:55)
    const { RECOLLECT_1212_MODETOUR_CMX6 } = await import('@/lib/parse2/recollect/trigger-1207-modetour-content')
    const r6c = await tickRecollect1207ModetourContent(prisma, (httpCalls) => createLiveModetourContentOps(prisma, httpCalls), undefined, RECOLLECT_1212_MODETOUR_CMX6)
    if (r6c.ran) {
      console.log('[parse2-recollect-1206-cron] 1212 modetour cmx6 done', { jobsRun: r6c.report.jobsRun, httpCalls: r6c.report.httpCalls, stop: r6c.report.stop?.reason ?? null, counts: r6c.report.counts })
    }
    // 참좋은 가격 확인(요청 행 parse2-recollect-1207-verygoodtour-content2:request 가 있을 때만, 평생 1번, DB 는 실행 행만)
    const { tickRecollect1207VerygoodPrice } = await import('@/lib/parse2/recollect/trigger-1207-verygoodtour-price')
    const { createLiveVerygoodPriceOps } = await import('@/lib/parse2/recollect/ops-live-1207-verygoodtour-price')
    const r7 = await tickRecollect1207VerygoodPrice(prisma, (httpCalls) => createLiveVerygoodPriceOps(prisma, httpCalls))
    if (r7.ran) {
      console.log('[parse2-recollect-1206-cron] 1207 verygoodtour price done', { state: r7.report.state, httpCalls: r7.report.httpCalls, stop: r7.report.stop?.reason ?? null })
    }
    // 교원이지 내용 전용(요청 행 parse2-recollect-1207-kyowontour-content2:request 가 있을 때만, 평생 1번, DB 는 실행 행만)
    const { tickRecollect1207KyowontourContent } = await import('@/lib/parse2/recollect/trigger-1207-kyowontour-content')
    const { createLiveKyowonContentOps } = await import('@/lib/parse2/recollect/ops-live-1207-kyowontour-content')
    const r8 = await tickRecollect1207KyowontourContent(prisma, (httpCalls) => createLiveKyowonContentOps(prisma, httpCalls))
    if (r8.ran) {
      console.log('[parse2-recollect-1206-cron] 1207 kyowontour content done', { jobsRun: r8.report.jobsRun, httpCalls: r8.report.httpCalls, stop: r8.report.stop?.reason ?? null, counts: r8.report.counts })
    }
    // 롯데관광 내용 전용(요청 행 parse2-recollect-1207-lottetour-content:request 가 있을 때만, 평생 1번, DB 는 실행 행만)
    const { tickRecollect1207LottetourContent } = await import('@/lib/parse2/recollect/trigger-1207-lottetour-content')
    const { createLiveLotteContentOps } = await import('@/lib/parse2/recollect/ops-live-1207-lottetour-content')
    const r9 = await tickRecollect1207LottetourContent(prisma, (httpCalls) => createLiveLotteContentOps(prisma, httpCalls))
    if (r9.ran) {
      console.log('[parse2-recollect-1206-cron] 1207 lottetour content done', { jobsRun: r9.report.jobsRun, httpCalls: r9.report.httpCalls, stop: r9.report.stop?.reason ?? null, counts: r9.report.counts })
    }
    // 교원이지 목록 HTTP 확인(요청 행 parse2-recollect-1207-kyowontour-listing-http:request 가 있을 때만, 평생 1번, HTML 1회, DB 는 실행 행만)
    const { tickRecollect1207KyowontourListingHttp, createLiveKyowonListingHttpOps } = await import('@/lib/parse2/recollect/trigger-1207-kyowontour-listing-http')
    const r10 = await tickRecollect1207KyowontourListingHttp(prisma, (httpCalls) => createLiveKyowonListingHttpOps(httpCalls))
    if (r10.ran) {
      console.log('[parse2-recollect-1206-cron] 1207 kyowontour listing-http done', { status: r10.report.status, httpCalls: r10.report.httpCalls, stop: r10.report.stop?.reason ?? null, candidates: r10.report.probe?.endpointCandidates.length ?? 0 })
    }
  } catch (e) {
    console.error('[parse2-recollect-1206-cron] error', e instanceof Error ? e.message : String(e))
  } finally {
    running = false
  }
}
