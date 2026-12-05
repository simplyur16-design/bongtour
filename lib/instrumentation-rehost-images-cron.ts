/**
 * 매일 KST 03:30 — DB 잔여 외부 CDN URL 일괄 NCloud 재호스팅 (Memory #5 safety-net).
 * 러너 SSOT: `lib/rehost-all-external-cdn-runner.ts` (수동 실행은 `scripts/rehost-all-external-cdn-to-ncloud.ts`).
 *
 * production + DATABASE_URL (`instrumentation.ts` 가드).
 * 비활성화: `DISABLE_INSTRUMENTATION_REHOST_IMAGES_CRON=1`
 * Dry-run: `REHOST_IMAGES_CRON_DRY_RUN=1` (`--apply` 생략)
 */
import { prisma } from '@/lib/prisma'
import { prismaRunStateStore } from '@/lib/photo-run-state-1129'

const CRON_EXPR = '30 3 * * *'

/**
 * 회차 기록(스키마·env 변경 없음): ScraperSupplierState 의 시작·종료 시각만.
 *   'rehost-images:run'            lastStartedAt = 회차 시작, lastFinishedAt = 종료(진행 중·비정상 종료면 NULL)
 *   'rehost-images:result:ok'      마지막으로 정상 종료한 회차의 시작·종료
 *   'rehost-images:result:error'   마지막으로 예외로 끝난 회차의 시작·종료
 * 확인 SELECT: select "supplierKey","lastStartedAt","lastFinishedAt" from "ScraperSupplierState" where "supplierKey" like 'rehost-images:%';
 */
export const REHOST_RUN_STATE_KEY = 'rehost-images:run'
export const REHOST_RESULT_OK_KEY = 'rehost-images:result:ok'
export const REHOST_RESULT_ERROR_KEY = 'rehost-images:result:error'

type RehostRunner = (opts: { apply: boolean; pageSize: number; concurrency: number }) => Promise<{
  scanned: number
  changed: number
  failed: number
  elapsedMs: number
  failedUrls?: string[]
}>

type RunStateSave = (key: string, startedAt: Date, finishedAt: Date | null) => Promise<void>

let tickRunning = false

/**
 * REGRESSION-FREEZE[rehost-in-process-1205]: 03:30 재호스팅은 같은 프로세스에서 러너를 직접 부른다.
 * 예전에는 `npx tsx scripts/rehost-all-external-cdn-to-ncloud.ts` 자식 프로세스를 띄웠고(이 코드베이스에서 유일),
 * 결과가 콘솔에만 남아 DB로 확인할 수 없었다. 12-05 확인: 이미 NCLOUD 풀 사본이 있는 외부 Pexels 일차 사진 10칸이 그대로 — manifest
 */
export async function tickRehostImagesCron(deps?: {
  runner?: RehostRunner
  saveState?: RunStateSave
  now?: () => Date
  env?: NodeJS.ProcessEnv
}): Promise<'skipped' | 'ok' | 'error'> {
  const env = deps?.env ?? process.env
  if (env.NODE_ENV !== 'production') return 'skipped'
  if (!(env.DATABASE_URL ?? '').trim()) {
    console.warn('[rehost-images-cron] skip: DATABASE_URL')
    return 'skipped'
  }
  if (tickRunning) {
    console.warn('[rehost-images-cron] skip: previous tick still running')
    return 'skipped'
  }
  tickRunning = true
  const now = deps?.now ?? (() => new Date())
  const store = deps?.saveState ?? prismaRunStateStore(prisma as never).save
  const save = async (key: string, s: Date, f: Date | null) => {
    try {
      await store(key, s, f)
    } catch (e) {
      console.warn('[rehost-images-cron] run-state save failed', key, e instanceof Error ? e.message : String(e))
    }
  }
  const dryRun = env.REHOST_IMAGES_CRON_DRY_RUN === '1'
  const apply = !dryRun
  const startedAt = now()
  console.log('[rehost-images-cron] tick start', { dryRun, apply })
  await save(REHOST_RUN_STATE_KEY, startedAt, null)
  try {
    const runner: RehostRunner =
      deps?.runner ??
      (async (opts) => {
        const { runRehostAllExternalCdn } = await import('@/lib/rehost-all-external-cdn-runner')
        return runRehostAllExternalCdn(opts)
      })
    const r = await runner({ apply, pageSize: 200, concurrency: 1 })
    console.log(
      `[rehost-all] scanned=${r.scanned} changed=${r.changed} failed=${r.failed} elapsed=${Math.round(r.elapsedMs / 1000)}s`,
    )
    console.log('[rehost-images-cron] tick done', { scanned: r.scanned, changed: r.changed, failed: r.failed, dryRun })
    const finishedAt = now()
    await save(REHOST_RESULT_OK_KEY, startedAt, finishedAt)
    await save(REHOST_RUN_STATE_KEY, startedAt, finishedAt)
    return 'ok'
  } catch (e) {
    console.error('[rehost-images-cron] tick error', e)
    const finishedAt = now()
    await save(REHOST_RESULT_ERROR_KEY, startedAt, finishedAt)
    await save(REHOST_RUN_STATE_KEY, startedAt, finishedAt)
    return 'error'
  } finally {
    tickRunning = false
  }
}

export function startInstrumentationRehostImagesCron(): void {
  if (process.env.DISABLE_INSTRUMENTATION_REHOST_IMAGES_CRON === '1') {
    return
  }

  void import('node-cron')
    .then((m) => {
      const cron = m.default
      cron.schedule(
        CRON_EXPR,
        () => {
          void tickRehostImagesCron()
        },
        { timezone: 'Asia/Seoul' },
      )
      console.log(`[rehost-images-cron] registered: ${CRON_EXPR} (Asia/Seoul)`)
    })
    .catch((e) => {
      console.error('[rehost-images-cron] failed to load node-cron', e)
    })
}
