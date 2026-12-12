/**
 * 02시 가격 수집 창 '사람처럼 천천히' 설정 (사장님 2026-12-07 19:24 「사람하듯 천천히하라고」, 19:33 「가격가져오는것 차단안되게 셋팅」).
 *
 * - 요청 사이 8~20초 무작위, 상품 사이 20~45초 더. 간격을 줄이는 옵션·환경변수는 없다(상수만).
 * - 공급사별 하루 상품 수·하루 요청 예산 상한 — 닿으면 남은 상품은 다음 날로 넘긴다(due 는 마지막 수집이 오래된 순).
 * - 403·429·5xx·빈 응답은 즉시 그 공급사 멈춤. 멈춘 뒤 같은 sweep 이 다음 상품으로 넘어가거나
 *   브라우저(E2E) 폴백으로 공급사에 다시 가지 않는다.
 * - 연결 실패·시간 초과(network_error)·상품 하나의 코드 오류는 그 상품만 건너뛰고 다음 상품으로 간다
 *   (사장님 2026-12-12 11:19 「상품 하나 오류로 공급사 전체 멈추지 말고 그 상품만 건너뛰게 해」).
 * - 창 안 브라우저·파이썬 수집(사장님 2026-12-12 11:19 「02:00에 브라우저 수집 막히는 것 고쳐」): 막지 않고 runPythonInPriceWindow 로 띄운다.
 *   띄우기 전 사람 간격(8~20초)·공급사 멈춤 확인, 자식 안 공급사 요청은 scripts/calendar_e2e_common/price_window_run.py 가
 *   동시 1·5초 이상(이 창 값 8~20초)·403/429 즉시 멈춤·재시도 0 으로 감싼다. 창 밖에서는 이 모듈이 아무 일도 하지 않고,
 *   공급사 요청 관문(assertSupplierSpawnAllowed)이 02:00 문맥 밖 실행을 그대로 막는다.
 * - 공급사별 시간 예산(lib/price-window-0200.ts PRICE_WINDOW_SUPPLIER_BUDGET_MS): 다 쓰면 새 상품을 시작하지 않는다('time_budget').
 * - 창 안 재시도 1회(= 재시도 0).
 * 창 밖(관리자 수동·등록 등) 동작은 그대로다 — 이 모듈의 함수는 창 컨텍스트가 없으면 아무 일도 하지 않는다.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { RecollectHardStopError } from '@/lib/parse2/recollect/guard'

export const HUMANLIKE_REQUEST_GAP_MS = { minMs: 8_000, maxMs: 20_000 } as const
export const HUMANLIKE_PRODUCT_GAP_MS = { minMs: 20_000, maxMs: 45_000 } as const
/** 공급사별 시간당 상한(안전망) */
export const HUMANLIKE_HOURLY_CAP = 180

/** 공급사별 하루 처리 상품 수(왼쪽 due 순서대로) */
export const HUMANLIKE_DAILY_PRODUCT_CAP = {
  hanatour: 40,
  modetour: 30,
  verygoodtour: 30,
  ybtour: 20,
  lottetour: 10,
  kyowontour: 8,
  hanjintour: 25,
} as const

/** 공급사별 하루 요청 예산 — 상품 하나를 시작하기 전에 확인한다(넘으면 새 상품을 시작하지 않음, 막힘 아님). 한진은 화면 가드 별도. */
export const HUMANLIKE_DAILY_REQUEST_BUDGET = {
  hanatour: 260,
  modetour: 70,
  verygoodtour: 260,
  ybtour: 300,
  lottetour: 200,
  kyowontour: 200,
} as const

type StopInfo = ConstructorParameters<typeof RecollectHardStopError>
export type PriceWindowGuardView = {
  stoppedFor: (supplier: string) => { reason: StopInfo[0]; url: string; detail?: StopInfo[2]; info?: StopInfo[3] } | null
  callCountFor: (supplier: string) => number
  /** network_error 로 멈춘 공급사만 푼다(403·429·5xx·빈 응답은 풀지 않음) */
  resumeSupplier?: (supplier: string) => boolean
  /** 가드 밖(파이썬 자식)에서 온 막힘 신호로 이 공급사를 멈춘다 */
  stopSupplier?: (supplier: string, reason: StopInfo[0], url: string) => void
}
export type PriceWindowHumanlikeDeps = {
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  now?: () => Date
}
type Ctx = {
  guard: PriceWindowGuardView
  browserBlocked: number
  /** 공급사별 시간 예산 끝 시각(ms) */
  deadlines: Map<string, number>
  sleep: (ms: number) => Promise<void>
  random: () => number
  now: () => Date
}

const als = new AsyncLocalStorage<Ctx>()

export class PriceWindowBrowserE2eBlockedError extends Error {
  constructor() {
    super('price_window_browser_e2e_blocked')
    this.name = 'PriceWindowBrowserE2eBlockedError'
  }
}

export function runInPriceWindowHumanlike<T>(guard: PriceWindowGuardView, fn: () => Promise<T>, deps: PriceWindowHumanlikeDeps = {}): Promise<T> {
  return als.run(
    {
      guard,
      browserBlocked: 0,
      deadlines: new Map(),
      sleep: deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))),
      random: deps.random ?? Math.random,
      now: deps.now ?? (() => new Date()),
    },
    fn,
  )
}

/** 공급사 시간 예산 끝 시각을 정한다(02:00 창이 공급사 sweep 을 시작할 때). 창 밖이면 아무 일도 하지 않는다 */
export function setPriceWindowSupplierDeadline(supplier: string, atMs: number): void {
  als.getStore()?.deadlines.set(supplier, atMs)
}

export function isPriceWindowHumanlikeActive(): boolean {
  return als.getStore() != null
}

/** 상품 사이 대기(창 안일 때만). 창 밖이면 null → 기존 값 */
export function priceWindowProductGapMs(): { minMs: number; maxMs: number } | null {
  return als.getStore() ? { ...HUMANLIKE_PRODUCT_GAP_MS } : null
}

/** 새 상품을 시작하지 말아야 하는 이유(없으면 null). 막힘이면 'guard_stop:<사유>', 예산 초과면 'daily_request_budget' */
export function priceWindowShouldStopSupplier(supplier: string): string | null {
  const c = als.getStore()
  if (!c) return null
  const stop = c.guard.stoppedFor(supplier)
  if (stop) return `guard_stop:${stop.reason}`
  const deadline = c.deadlines.get(supplier)
  if (deadline != null && c.now().getTime() >= deadline) return 'time_budget'
  const budget = (HUMANLIKE_DAILY_REQUEST_BUDGET as Record<string, number>)[supplier]
  if (budget != null && c.guard.callCountFor(supplier) >= budget) return 'daily_request_budget'
  return null
}

/**
 * 수집 호출 직후(DB 쓰기 전) 호출: 이 상품을 모으는 동안 공급사가 막혔거나 브라우저 폴백이 차단됐으면 던져서 건너뛴다.
 * (월별·상세 요청 안쪽 catch 가 막힘 오류를 삼켜 부분 결과가 나와도 삭제·판매종료 판정이 나가지 않게 한다.)
 */
export function assertPriceWindowCollectOk(supplier: string): void {
  const c = als.getStore()
  if (!c) return
  const stop = c.guard.stoppedFor(supplier)
  if (stop) throw new RecollectHardStopError(stop.reason, stop.url, stop.detail, stop.info)
  if (c.browserBlocked > 0) {
    c.browserBlocked = 0
    throw new PriceWindowBrowserE2eBlockedError()
  }
}

/**
 * (예전 동작, 수집 경로에서는 더 이상 부르지 않음) 브라우저 실행 직전 호출 — 창 안이면 막고 표시한다.
 * 사장님 2026-12-12 11:19 이후 수집 경로는 runPythonInPriceWindow 를 쓴다.
 */
export function assertPriceWindowBrowserE2eAllowed(): void {
  const c = als.getStore()
  if (!c) return
  c.browserBlocked += 1
  throw new PriceWindowBrowserE2eBlockedError()
}

/** 재시도 횟수 상한 — 창 안에서는 1(재시도 없음) */
export function priceWindowMaxRetries(defaultRetries: number): number {
  return als.getStore() ? 1 : defaultRetries
}

/**
 * 상품당 꼭 필요한 월만: 이미 아는 미래 출발이 있는 달 + 마지막 아는 달 다음 달 1개(새로 열린 출발 확인).
 * 아는 출발이 없으면 앞 3개월. 아는 출발이 있는 달은 빠뜨리지 않으므로 월 제한 때문에 기존 출발이 지워지지 않는다.
 * allMonths 는 오름차순 'YYYY-MM'.
 */
export function humanlikeMonthsForProduct(allMonths: readonly string[], knownDepartureYmds: readonly string[]): string[] {
  const all = [...allMonths]
  if (all.length === 0) return all
  const known = new Set(knownDepartureYmds.map((d) => d.slice(0, 7)))
  const knownInAll = all.filter((m) => known.has(m))
  if (knownInAll.length === 0) return all.slice(0, 3)
  const last = knownInAll[knownInAll.length - 1]!
  const next = all.find((m) => m > last)
  const out = new Set(knownInAll)
  if (next) out.add(next)
  return all.filter((m) => out.has(m))
}

/**
 * 상품 하나가 연결 실패(network_error)로 건너뛰어졌을 때(페이서 onError): 그 공급사의 network_error 멈춤만 풀어 다음 상품을 이어 간다.
 * 403·429·5xx·빈 응답 멈춤은 가드가 풀지 않는다(resumeSupplier 가 false). 창 밖이면 아무 일도 하지 않는다.
 */
export function priceWindowResumeAfterNetworkSkip(supplier: string): boolean {
  const c = als.getStore()
  if (!c) return false
  const stop = c.guard.stoppedFor(supplier)
  if (!stop || stop.reason !== 'network_error' || !c.guard.resumeSupplier) return false
  return c.guard.resumeSupplier(supplier)
}

/** 02:00 창 파이썬 자식 실행기(이 모듈이 argv 를 감싸 부른다) — scripts/calendar_e2e_common/price_window_run.py */
export const PRICE_WINDOW_PYTHON_RUNNER_MODULE = 'scripts.calendar_e2e_common.price_window_run'
/** 자식에게 '02:00 창 속도·멈춤 규칙을 켜라'고 알리는 표시(부모가 창 안에서만 넣는다. 배포 환경변수 아님) */
export const PRICE_WINDOW_CHILD_PACING_ENV = 'BONGTOUR_PRICE_WINDOW_CHILD_PACING'
export const PRICE_WINDOW_CHILD_GAP_MIN_ENV = 'BONGTOUR_PRICE_WINDOW_GAP_MIN_MS'
export const PRICE_WINDOW_CHILD_GAP_MAX_ENV = 'BONGTOUR_PRICE_WINDOW_GAP_MAX_MS'
/** 자식이 403·429 로 멈출 때 종료코드 — 공급사 전체 멈춤은 403·429 만(supplier-request-gate SUPPLIER_CHILD_STOP_EXIT_CODE 와 같은 값) */
export const PRICE_WINDOW_CHILD_STOP_EXIT = 97
/** 자식이 연결 실패(시간 초과·연결 끊김)·5xx·빈 응답으로 그 상품을 끝낼 때 종료코드 — 그 상품만 건너뜀(사장님 2026-12-12 11:19) */
export const PRICE_WINDOW_CHILD_NETWORK_EXIT = 98
const CHILD_STOP_REASONS = ['http_403', 'http_429'] as const
const CHILD_SKIP_REASONS = ['network_error', 'http_5xx', 'empty_body'] as const

function childStopReason(stderr: string): (typeof CHILD_STOP_REASONS)[number] {
  const m = stderr.match(/\[price-window-child-stop\]\s+(http_403|http_429)\b/)
  return (m?.[1] as (typeof CHILD_STOP_REASONS)[number] | undefined) ?? 'http_403'
}

function childSkipReason(stderr: string): (typeof CHILD_SKIP_REASONS)[number] {
  const m = stderr.match(/\[price-window-child-skip\]\s+(network_error|http_5xx|empty_body)\b/)
  return (m?.[1] as (typeof CHILD_SKIP_REASONS)[number] | undefined) ?? 'network_error'
}

function childStopHost(stderr: string): string {
  const m = stderr.match(/\[price-window-child-(?:stop|skip)\]\s+\S+\s+([a-z0-9.-]+)/i)
  return m?.[1] ?? 'python-child'
}

/**
 * 공급사 수집 파이썬(브라우저·HTTP)을 띄운다. 창 밖이면 exec(argv, env) 그대로(관문은 호출 쪽 assertSupplierSpawnAllowed 가 지킨다).
 * 창 안이면:
 *  - 그 공급사가 이미 멈췄으면 띄우지 않고 막힘 오류(RecollectHardStopError)
 *  - 띄우기 전 사람 간격 8~20초(이 창 요청 간격과 같음, 줄이는 옵션 없음) — 동시 1(호출이 await 로 한 줄)
 *  - argv '-m <모듈> …' 을 '-m scripts.calendar_e2e_common.price_window_run <모듈> …' 로 감싸 자식 안 공급사 요청을
 *    동시 1·5초 이상·403/429 즉시 종료(97)·연결 실패/5xx/빈 응답 즉시 종료(98)·재시도 0 으로 만든다
 *  - 97(403·429) 이면 가드에 그 공급사 멈춤을 남기고(이후 상품 시작 안 함),
 *    98(연결 실패·5xx·빈 응답) 이면 network_error 와 같은 상품 단위 멈춤으로 남겨 그 상품만 건너뛴다(페이서가 풀고 다음 상품 계속)
 */
export async function runPythonInPriceWindow<T, E extends Record<string, string | undefined>>(
  supplier: string,
  argv: readonly string[],
  env: E,
  exec: (argv: string[], env: E) => Promise<T>,
): Promise<T> {
  const c = als.getStore()
  if (!c) return exec([...argv], env)
  const stop = c.guard.stoppedFor(supplier)
  if (stop) throw new RecollectHardStopError(stop.reason, stop.url, stop.detail, stop.info)
  const i = argv.indexOf('-m')
  const mod = i >= 0 ? argv[i + 1] : undefined
  if (i < 0 || !mod) throw new Error('price_window_python_argv_unsupported')
  const g = HUMANLIKE_REQUEST_GAP_MS
  await c.sleep(g.minMs + Math.floor(c.random() * (g.maxMs - g.minMs + 1)))
  const wrapped = [...argv.slice(0, i), '-m', PRICE_WINDOW_PYTHON_RUNNER_MODULE, mod, ...argv.slice(i + 2)]
  const childEnv = {
    ...env,
    [PRICE_WINDOW_CHILD_PACING_ENV]: '1',
    [PRICE_WINDOW_CHILD_GAP_MIN_ENV]: String(g.minMs),
    [PRICE_WINDOW_CHILD_GAP_MAX_ENV]: String(g.maxMs),
  } as E
  try {
    return await exec(wrapped, childEnv)
  } catch (e) {
    const err = e as { code?: unknown; stderr?: unknown }
    const stderr = err.stderr == null ? '' : String(err.stderr)
    if (err.code === PRICE_WINDOW_CHILD_STOP_EXIT) {
      const reason = childStopReason(stderr)
      const url = `https://${childStopHost(stderr)}/`
      console.warn('[price-window-humanlike] python-child-stop', { supplier, reason, host: childStopHost(stderr) })
      c.guard.stopSupplier?.(supplier, reason, url)
      throw new RecollectHardStopError(reason, url)
    }
    if (err.code === PRICE_WINDOW_CHILD_NETWORK_EXIT) {
      const reason = childSkipReason(stderr)
      const url = `https://${childStopHost(stderr)}/`
      console.warn('[price-window-humanlike] python-child-product-skip', { supplier, reason, host: childStopHost(stderr) })
      // 상품 단위 멈춤(network_error 와 같은 길): 이 상품 결과는 쓰지 않고, 페이서 onError 가 풀어 다음 상품을 계속한다
      c.guard.stopSupplier?.(supplier, 'network_error', url)
      throw new RecollectHardStopError('network_error', url, { name: `PythonChildSkip:${reason}`, stage: 'unknown' })
    }
    throw e
  }
}
