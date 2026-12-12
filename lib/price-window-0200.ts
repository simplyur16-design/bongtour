/**
 * 출발일별 가격 정기 수집 창 — 매일 KST 02:00 한 번, 공급사를 하나씩 순서대로.
 *
 * 사장님 2026-12-07 00:14 「상품별 출발일별 가격수집은 일정시간을 걸어두고하는것」,
 * 00:15 「정기수집은 매일 새벽 2시정도하는것으로 한다」. 오늘(12/7) 02:00 은 돌리지 않고 첫 실행은 12/8 02:00
 * (날짜 하드코딩 없음 — 이 PR 이 12/7 02:00 이후 병합·배포되므로 자연히 12/8 부터 돈다).
 *
 * 하는 일: 기존 일 1회 sweep(sweepDue*Products — 가격·출발일 DB 반영 로직은 그대로)을 한 창에서 하나씩 부른다.
 * 공급사 요청에는 승인된 가드(lib/parse2/recollect/guard.ts)를 씌운다.
 *  - 동시 1, 고정 UA 1종, 위장·IP 변경 없음
 *  - 간격(12/7 19:24 '사람하듯 천천히'): 요청 사이 8~20초 무작위, 상품 사이 20~45초 더(lib/price-window-humanlike.ts). 줄이는 옵션 없음
 *  - 공급사별 하루 상품 수·요청 예산 상한(HUMANLIKE_DAILY_*) — 닿으면 남은 상품은 다음 날(due 는 오래된 순)
 *  - 시간당 상한 180 — 닿으면 멈추지 않고 기다린다
 *  - 창 안 브라우저(E2E) 폴백 없음, 월·상세 요청은 상품당 꼭 필요한 것만(하나·참좋은은 아는 출발이 있는 달+다음 달)
 *  - 403·429 한 번이면 그 공급사는 즉시 멈춤(재시도 없음), 다음 공급사는 계속(stopScope 'supplier'). 6시간 일시정지·문자는 이 막힘 신호에만.
 *    5xx·빈 응답은 그 상품만 건너뛰고 같은 공급사 다음 상품 계속(serverErrorScope 'product', 사장님 2026-12-12 11:58).
 *  - 연결 실패(시간 초과·ECONNRESET 등)는 가드가 30~60초 뒤 같은 요청을 1번만 다시 보내고, 2번 연속 실패하면 그 공급사를 멈춘다.
 *    이 멈춤은 거절이 아니라 6시간 정지·문자 없이, 나머지 공급사를 마친 뒤 30~60분 쿨다운을 채우고 같은 날 남은 상품을 이어서 수집한다(공급사당 1회).
 *  - 창이 도는 동안 다른 정기 작업(판매정책 5분·야간 신규수집·힐·한진 10:30)은 active-1206 표시로 건너뛰고,
 *    이미 돌던 작업의 공급사 요청은 창이 끝날 때까지 붙잡아 같은 공급사에 동시에 두 요청이 나가지 않는다.
 *
 * 브라우저·파이썬 수집(12/12 11:19 사장님 「02:00에 브라우저 수집 막히는 것 고쳐」): 창 안에서 막지 않고
 *  lib/price-window-humanlike.ts runPythonInPriceWindow 로 띄운다(띄우기 전 8~20초·공급사 멈춤 확인, 자식 안 요청은
 *  scripts/calendar_e2e_common/price_window_run.py 가 동시 1·5초 이상·403/429 즉시 멈춤·재시도 0). 같은 sweep 안에서 한 상품씩 순서대로만 돈다.
 */
import type { PrismaClient } from '@prisma/client'
import {
  PRICE_WINDOW_RUN_STATE_KEY,
  isRecollect1206Active,
  isRecollect1206OwnerContext,
  markRecollect1206Active,
  runAsRecollect1206Owner,
  waitRecollect1206End,
} from '@/lib/parse2/recollect/active-1206'
import { createRecollectGuard, type RecollectStopReason } from '@/lib/parse2/recollect/guard'
import { withSupplierDailySweepDueSlack } from '@/lib/supplier-daily-sweep-due'
import {
  HUMANLIKE_DAILY_PRODUCT_CAP,
  HUMANLIKE_HOURLY_CAP,
  HUMANLIKE_REQUEST_GAP_MS,
  runInPriceWindowHumanlike,
  setPriceWindowSupplierDeadline,
} from '@/lib/price-window-humanlike'

export const PRICE_WINDOW_CRON = '0 2 * * *'
export const PRICE_WINDOW_TIMEZONE = 'Asia/Seoul'

/**
 * 순서: 하나 → 모두 → 참좋은 → 노랑 → 롯데 → 교원 → 한진(마지막).
 * 한진(봉실장 12/7 10:25 ①)은 화면 방식(lib/hanjintour-price-sweep.ts) — fetch 가 아니라 브라우저라 이 창의 fetch 가드 대신 화면 가드
 * (lib/hanjintour-screen/guard.ts: 동시 1·4~7초·시간당 300 동작·즉시 멈춤)를 받는다. 앞 공급사가 다 끝난 뒤 혼자 돈다.
 */
export const PRICE_WINDOW_SUPPLIER_ORDER = [
  'hanatour',
  'modetour',
  'verygoodtour',
  'ybtour',
  'lottetour',
  'kyowontour',
  'hanjintour',
] as const
export type PriceWindowSupplier = (typeof PRICE_WINDOW_SUPPLIER_ORDER)[number]

/**
 * 사람처럼 천천히: 모든 fetch 공급사 요청 사이 8~20초(무작위). 한진은 화면 방식이라 이 값을 쓰지 않고
 * 화면 가드 SCREEN_GAP_MIN/MAX_MS(4~7초)를 그대로 따른다(한진 화면 가드 변경은 별도 결정).
 */
export const PRICE_WINDOW_GAP_BY_SUPPLIER: Record<PriceWindowSupplier, { minMs: number; maxMs: number }> = {
  hanatour: { ...HUMANLIKE_REQUEST_GAP_MS },
  ybtour: { ...HUMANLIKE_REQUEST_GAP_MS },
  modetour: { ...HUMANLIKE_REQUEST_GAP_MS },
  verygoodtour: { ...HUMANLIKE_REQUEST_GAP_MS },
  lottetour: { ...HUMANLIKE_REQUEST_GAP_MS },
  kyowontour: { ...HUMANLIKE_REQUEST_GAP_MS },
  /** 한진 승인 4~7초 — 실제 간격은 화면 가드 SCREEN_GAP_MIN/MAX_MS(같은 값)가 지킨다 */
  hanjintour: { minMs: 4_000, maxMs: 7_000 },
}

/** 시간당 상한(fetch 공급사 180) — 닿으면 정지가 아니라 대기 */
export const PRICE_WINDOW_HOURLY_CAP_BY_SUPPLIER: Record<PriceWindowSupplier, number> = {
  hanatour: HUMANLIKE_HOURLY_CAP,
  modetour: HUMANLIKE_HOURLY_CAP,
  verygoodtour: HUMANLIKE_HOURLY_CAP,
  ybtour: HUMANLIKE_HOURLY_CAP,
  lottetour: HUMANLIKE_HOURLY_CAP,
  kyowontour: HUMANLIKE_HOURLY_CAP,
  /** 화면 동작 시간당 300(SCREEN_ACTIONS_PER_HOUR) */
  hanjintour: 300,
}

/** 공급사당 한 창(하루)에서 다루는 상품 수 — 예전 200 에서 공급사별 상한으로(남은 상품은 다음 날 due, 오래된 순) */
export const PRICE_WINDOW_LIMIT_BY_SUPPLIER: Record<PriceWindowSupplier, number> = { ...HUMANLIKE_DAILY_PRODUCT_CAP }
/** 다른 정기 작업이 끝나기를 기다리는 최대 시간(active-1206 의 3시간 기준과 같음)과 확인 간격 */
export const PRICE_WINDOW_WAIT_MAX_MS = 3 * 60 * 60 * 1000
export const PRICE_WINDOW_WAIT_STEP_MS = 5 * 60 * 1000
/**
 * 창이 몇 시간 걸려도 어제 늦게 처리된 상품이 오늘 02:00 에 '24시간 미만'으로 빠지지 않게 due 컷오프를 앞당기는 여유(6시간).
 * supplier-daily-sweep-due.ts 의 기본 컷오프(24시간)는 창 밖에서 그대로다.
 */
export const PRICE_WINDOW_DUE_SLACK_MS = 6 * 60 * 60 * 1000

/**
 * 공급사마다 시간 나눠서 02:00 창 안에 모두 돌게(사장님 2026-12-12 11:19 「공급사마다 시간 나눠서 02:00 안에 모두 돌게 해」).
 * 코드에 창 끝 시각은 따로 없고, 창이 기대는 기준은 3시간이다(실행 행 3시간 stale — active-1206 RECOLLECT_1206_ACTIVE_STALE_MS,
 * 다른 작업 대기 상한 PRICE_WINDOW_WAIT_MAX_MS). 그래서 가격 sweep 전체 3시간(02:00~05:00 KST)을 7곳에 나눈다.
 * 12/12 02:00 실제: 하나투어 혼자 약 85분 → 롯데·교원·한진 0.
 * 예산을 다 쓰면 그 공급사는 새 상품을 시작하지 않고(진행 중 상품은 끝까지) 다음 공급사로 넘어간다. 남은 상품은 다음 날 due(오래된 순).
 * 남은 시간은 다음 공급사로 넘기지 않는다(공급사마다 고정). 환경변수·옵션 없음. 간격·동시 1·하루 상한은 그대로.
 */
export const PRICE_WINDOW_TOTAL_BUDGET_MS = 3 * 60 * 60 * 1000
const MIN = 60 * 1000
export const PRICE_WINDOW_SUPPLIER_BUDGET_MS: Record<PriceWindowSupplier, number> = {
  hanatour: 40 * MIN,
  modetour: 25 * MIN,
  verygoodtour: 30 * MIN,
  ybtour: 25 * MIN,
  lottetour: 20 * MIN,
  kyowontour: 15 * MIN,
  hanjintour: 25 * MIN,
}

/** 연결 실패(network_error)로 멈춘 공급사의 쿨다운 30~60분(무작위) — 끝나면 같은 날 남은 상품을 이어서 수집(공급사당 1회) */
export const PRICE_WINDOW_NETWORK_COOLDOWN_MS = { minMs: 30 * 60 * 1000, maxMs: 60 * 60 * 1000 } as const

export type PriceWindowSweepFn = (prisma: PrismaClient, opts: { limit: number }) => Promise<unknown>
export type PriceWindowSweeps = Record<PriceWindowSupplier, PriceWindowSweepFn>

export type PriceWindowSupplierReport = {
  supplier: PriceWindowSupplier
  status: 'done' | 'stopped' | 'error' | 'skipped'
  /** fetch 가드 멈춤 사유, 한진은 화면 가드 멈춤 사유(http_403·block_page·nav_error 등) */
  stopReason: RecollectStopReason | string | null
  httpCalls: number
  result: unknown
  error: string | null
  /** 연결 실패 쿨다운 뒤 이어서 수집한 공급사(httpCalls·result 는 이어 받은 회차 기준, 처음 회차 호출 수는 httpCalls 에 더함) */
  resumed?: boolean
}

export type PriceWindowReport =
  | { ran: false; why: 'deferred_other_job_active' | 'already_running' }
  | { ran: true; startedAt: string; finishedAt: string; suppliers: PriceWindowSupplierReport[] }

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>

let running = false

async function liveSweeps(): Promise<PriceWindowSweeps> {
  const [m, h, v, y, l, k, hj] = await Promise.all([
    import('@/lib/modetour-sweep'),
    import('@/lib/hanatour-sweep'),
    import('@/lib/verygoodtour-sweep'),
    import('@/lib/ybtour-sweep'),
    import('@/lib/lottetour-sweep'),
    import('@/lib/kyowontour-sweep'),
    import('@/lib/hanjintour-price-sweep'),
  ])
  return {
    hanatour: (p, o) => h.sweepDueHanatourProducts(p, o),
    modetour: (p, o) => m.sweepDueModetourProducts(p, o),
    verygoodtour: (p, o) => v.sweepDueVerygoodtourProducts(p, o),
    ybtour: (p, o) => y.sweepDueYbtourProducts(p, o),
    lottetour: (p, o) => l.sweepDueLottetourProducts(p, o),
    kyowontour: (p, o) => k.sweepDueKyowontourProducts(p, o),
    hanjintour: async (p, o) => {
      const { getSharedScreenPacer } = await import('@/lib/hanjintour-screen/guard')
      const pacer = getSharedScreenPacer()
      const start = pacer.actionCount()
      return hj.sweepDueHanjintourProducts(p, o, { screenActions: () => pacer.actionCount() - start })
    },
  }
}

export type RunPriceWindowDeps = {
  sweeps?: PriceWindowSweeps
  fetchImpl?: typeof fetch
  swapGlobalFetch?: boolean
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  now?: () => Date
  limit?: number
}

type PendingResume = { supplier: PriceWindowSupplier; processed: number; stoppedAtMs: number; index: number }

/**
 * 창 1회 실행. 다른 재수집·정기 가격 창이 돌고 있으면 최대 3시간(5분 간격 확인) 기다렸다가 시작하고,
 * 그래도 끝나지 않으면 오늘 창은 건너뛴다(다음 02:00).
 */
export async function runPriceWindow(
  prisma: PrismaClient & StateClient,
  deps: RunPriceWindowDeps = {},
): Promise<PriceWindowReport> {
  if (running) return { ran: false, why: 'already_running' }
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const now = deps.now ?? (() => new Date())
  running = true
  try {
    let waited = 0
    while (await isRecollect1206Active(prisma, now())) {
      if (waited >= PRICE_WINDOW_WAIT_MAX_MS) {
        console.log('[price-window-0200] deferred: 다른 정기·재수집 작업이 끝나지 않아 오늘 창은 건너뜀 → 다음 02:00')
        return { ran: false, why: 'deferred_other_job_active' }
      }
      await sleep(PRICE_WINDOW_WAIT_STEP_MS)
      waited += PRICE_WINDOW_WAIT_STEP_MS
    }

    const sweeps = deps.sweeps ?? (await liveSweeps())
    const original = deps.fetchImpl ?? globalThis.fetch.bind(globalThis)
    const guard = createRecollectGuard({
      fetchImpl: original,
      isOwner: isRecollect1206OwnerContext,
      waitNonOwner: waitRecollect1206End,
      stopScope: 'supplier',
      // 5xx·빈 응답은 그 상품만 건너뜀(사장님 2026-12-12 11:58). 403·429 는 즉시 공급사 정지 그대로
      serverErrorScope: 'product',
      httpCap: Number.POSITIVE_INFINITY,
      gapBySupplier: PRICE_WINDOW_GAP_BY_SUPPLIER,
      hourlyCapBySupplier: PRICE_WINDOW_HOURLY_CAP_BY_SUPPLIER,
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      ...(deps.random ? { random: deps.random } : {}),
    })

    const startedAt = now()
    const touch = (finished: boolean) =>
      prisma.scraperSupplierState.upsert({
        where: { supplierKey: PRICE_WINDOW_RUN_STATE_KEY },
        create: { supplierKey: PRICE_WINDOW_RUN_STATE_KEY, lastStartedAt: now(), lastFinishedAt: finished ? now() : null },
        update: finished ? { lastFinishedAt: now() } : { lastStartedAt: now(), lastFinishedAt: null },
      })
    await touch(false)
    const endActive = markRecollect1206Active()
    const swap = deps.swapGlobalFetch !== false
    const prevGlobal = globalThis.fetch
    if (swap) globalThis.fetch = guard.fetch
    const suppliers: PriceWindowSupplierReport[] = []
    const pendingResume: PendingResume[] = []
    const random = deps.random ?? Math.random
    try {
      await runAsRecollect1206Owner(() =>
        runInPriceWindowHumanlike(guard, () =>
        withSupplierDailySweepDueSlack(PRICE_WINDOW_DUE_SLACK_MS, async () => {
          for (const supplier of PRICE_WINDOW_SUPPLIER_ORDER) {
            const before = guard.callCount()
            if (guard.stoppedFor(supplier)) {
              suppliers.push({ supplier, status: 'skipped', stopReason: guard.stoppedFor(supplier)!.reason, httpCalls: 0, result: null, error: null })
              continue
            }
            // 공급사마다 실행 행 갱신 — 다른 프로세스(web)가 3시간 stale 로 오판하지 않게
            await touch(false).catch(() => undefined)
            // 공급사 시간 예산: 이 시각부터 PRICE_WINDOW_SUPPLIER_BUDGET_MS 가 지나면 새 상품을 시작하지 않는다(페이서 'time_budget')
            setPriceWindowSupplierDeadline(supplier, now().getTime() + PRICE_WINDOW_SUPPLIER_BUDGET_MS[supplier])
            let result: unknown = null
            let error: string | null = null
            try {
              result = await sweeps[supplier](prisma, { limit: deps.limit ?? PRICE_WINDOW_LIMIT_BY_SUPPLIER[supplier] })
            } catch (e) {
              error = e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300)
            }
            const stop = guard.stoppedFor(supplier)
            // 화면 방식(한진)은 fetch 가드 밖이라 sweep 결과의 멈춤 사유를 본다
            const screenStop = (result as { stoppedReason?: unknown } | null)?.stoppedReason
            const screenStopReason = typeof screenStop === 'string' && screenStop ? screenStop : null
            suppliers.push({
              supplier,
              status: stop || screenStopReason ? 'stopped' : error ? 'error' : 'done',
              stopReason: stop?.reason ?? screenStopReason,
              httpCalls: guard.callCount() - before,
              result,
              error,
            })
            // 연결 실패 멈춤은 거절이 아니다 — 처리한 상품 수를 알 때만 쿨다운 뒤 이어서 수집 대상으로 올린다
            const processedNow = (result as { processed?: unknown } | null)?.processed
            if (stop?.reason === 'network_error' && typeof processedNow === 'number') {
              pendingResume.push({ supplier, processed: processedNow, stoppedAtMs: now().getTime(), index: suppliers.length - 1 })
            }
            console.log('[price-window-0200]', supplier, stop ? `stopped:${stop.reason}` : screenStopReason ? `stopped:${screenStopReason}` : error ? 'error' : 'done')
          }
          // 연결 실패로 멈춘 공급사: 30~60분 쿨다운을 채운 뒤 같은 날 남은 상품(하루 상한 − 이미 처리한 수)만 이어서 수집. 공급사당 1회.
          for (const p of pendingResume) {
            const remaining = PRICE_WINDOW_LIMIT_BY_SUPPLIER[p.supplier] - p.processed
            if (remaining <= 0) continue
            const cd = PRICE_WINDOW_NETWORK_COOLDOWN_MS
            const cooldown = cd.minMs + Math.floor(random() * (cd.maxMs - cd.minMs + 1))
            const wait = Math.max(0, cooldown - (now().getTime() - p.stoppedAtMs))
            // 창 전체 시간(3시간)을 넘기면 이어서 수집하지 않는다(남은 상품은 다음 날)
            if (now().getTime() + wait >= startedAt.getTime() + PRICE_WINDOW_TOTAL_BUDGET_MS) {
              console.log('[price-window-0200]', p.supplier, 'network cooldown 건너뜀: 창 시간 3시간 초과')
              continue
            }
            console.log('[price-window-0200]', p.supplier, `network cooldown ${Math.round(wait / 60000)}분 후 이어서(남은 한도 ${remaining})`)
            if (wait > 0) await sleep(wait)
            if (!guard.resumeSupplier(p.supplier)) continue
            await touch(false).catch(() => undefined)
            setPriceWindowSupplierDeadline(
              p.supplier,
              Math.min(now().getTime() + PRICE_WINDOW_SUPPLIER_BUDGET_MS[p.supplier], startedAt.getTime() + PRICE_WINDOW_TOTAL_BUDGET_MS),
            )
            const before = guard.callCount()
            const prev = suppliers[p.index]!
            let result: unknown = null
            let error: string | null = null
            try {
              result = await sweeps[p.supplier](prisma, { limit: deps.limit ?? remaining })
            } catch (e) {
              error = e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300)
            }
            const stop = guard.stoppedFor(p.supplier)
            suppliers[p.index] = {
              supplier: p.supplier,
              status: stop ? 'stopped' : error ? 'error' : 'done',
              stopReason: stop?.reason ?? null,
              httpCalls: prev.httpCalls + (guard.callCount() - before),
              result,
              error,
              resumed: true,
            }
            console.log('[price-window-0200]', p.supplier, 'resumed', stop ? `stopped:${stop.reason}` : error ? 'error' : 'done')
          }
        }),
        { ...(deps.sleep ? { sleep: deps.sleep } : {}), ...(deps.random ? { random: deps.random } : {}), now },
        ),
      )
    } finally {
      if (swap) globalThis.fetch = prevGlobal
      endActive()
      await touch(true).catch(() => undefined)
    }
    return { ran: true, startedAt: startedAt.toISOString(), finishedAt: now().toISOString(), suppliers }
  } finally {
    running = false
  }
}
