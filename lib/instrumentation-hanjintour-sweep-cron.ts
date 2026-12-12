/**
 * hanjintour 일 1회 신규 수집 — 매일 KST 02:00 정기 창 안(lib/price-window-0200-extras.ts)에서 돈다.
 * 예전 KST 10:30 별도 cron 은 없앴다(사장님 2026-12-12 09:09 「서버 크론 3개는 02:00 안으로 옮기고」, 공급사 요청은 02:00 창 안에서만).
 * 지역 필터 없이 목록 상품을 그대로 넘기며, 간격·재시도 1회·실패 SKIP은 한진 수집 모듈을 그대로 쓴다.
 * 끄기: `DISABLE_INSTRUMENTATION_HANJINTOUR_SWEEP_CRON=1`(02:00 창에서 이 단계만 건너뜀)
 * REGRESSION-FREEZE[hanjin-daily-ingest-1121]: 정기 수집 등록(02:00 창) — manifest
 */
export const HANJINTOUR_DAILY_INGEST_LIMIT = 50

/** 02:00 정기 창 단계 — lib/price-window-0200-extras.ts 에서만 부른다 */
export async function runHanjintourDailyIngestInPriceWindow(): Promise<void> {
  if (process.env.DISABLE_INSTRUMENTATION_HANJINTOUR_SWEEP_CRON === '1') return
  await tickHanjintourSweepCron()
}

async function tickHanjintourSweepCron() {
  let closeScreen: (() => Promise<void>) | null = null
  try {
    if (!(process.env.DATABASE_URL ?? '').trim()) {
      console.warn('[hanjintour-sweep-cron] skip: DATABASE_URL')
      return
    }
    const { prisma } = await import('@/lib/prisma')
    // 승인 재수집(parse2-recollect-1206) 실행 중이면 이번 회차는 건너뛰고 다음 정기 시각에 돈다(봉실장 21:56)
    const { deferIfRecollect1206Active } = await import('@/lib/parse2/recollect/active-1206')
    if (await deferIfRecollect1206Active('hanjintour-sweep-cron', prisma)) return
    // 한진은 화면 방식(사장님 22:37 '한진은 API가 안될거야 화면녹화형으로 변경해'): 사람처럼 화면을 열고 누른다. 화면 원문은 NCloud hanjintour/<코드>/<해시>.json
    const { createHanjintourScreenClient } = await import('@/lib/hanjintour-screen/screen-client')
    const { saveHanjintourScreenRaw, createHanjintourScreenBlockSink } = await import('@/lib/hanjintour-screen/raw-store')
    const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
    const client = createHanjintourScreenClient({
      // 막히면 그 화면 HTML·스크린샷을 hanjintour-screen-block/<코드>/<시각>.html·.png 로 남긴다
      blockSink: createHanjintourScreenBlockSink((objectKey, body, contentType) => uploadStorageObjectPrivate({ objectKey, body, contentType })),
      rawSink: async (raw) => {
        try {
          await saveHanjintourScreenRaw(raw, (objectKey, value) =>
            uploadStorageObjectPrivate({ objectKey, body: Buffer.from(JSON.stringify(value), 'utf8'), contentType: 'application/json; charset=utf-8' }),
          )
        } catch (e) {
          console.warn('[hanjintour-sweep-cron] screen raw save failed', e instanceof Error ? e.name : 'error')
        }
      },
    })
    closeScreen = client.close
    const { HANJINTOUR_EXISTING_SUPPLIERS } = await import('@/lib/hanjintour-region-filter')
    const { handleParseAndRegisterHanjintourRequest } = await import('@/lib/parse-and-register-hanjintour-handler')
    const { runHanjintourIngestPending } = await import('../scripts/hanjintour-ingest-pending')
    const summary = await runHanjintourIngestPending({
      client,
      apply: true,
      limit: HANJINTOUR_DAILY_INGEST_LIMIT,
      loadExistingRows: async () =>
        prisma.product.findMany({
          where: { originSource: { in: [...HANJINTOUR_EXISTING_SUPPLIERS] } },
          select: { originSource: true, title: true, destination: true, primaryDestination: true },
        }),
      register: (body) => handleParseAndRegisterHanjintourRequest(prisma, body),
    })
    console.log('[hanjintour-sweep-cron]', {
      listed: summary.listed,
      selected: summary.selected,
      applied: summary.applied,
      skipped: summary.skipped,
      skipReasons: summary.skipReasons,
      stoppedReason: summary.stoppedReason,
      screenBlockArtifacts: client.blockArtifacts(),
      held: summary.held,
      excluded: summary.excluded,
    })
  } catch (e) {
    console.error('[hanjintour-sweep-cron] skip', e instanceof Error ? e.name : 'error')
  } finally {
    if (closeScreen) await closeScreen().catch(() => undefined)
  }
}
