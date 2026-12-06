/**
 * 승인 재수집 전용 공급사 요청 가드 (사장님 2026-12-06 20:47 「API B2C용이라 미친듯치면 블락된다」 기준).
 * - 공급사 호스트로 가는 요청만 잡는다(DB·NCloud 등 다른 호출은 그대로 통과).
 * - 동시 1: 앞 요청이 끝나야 다음 요청을 보낸다.
 * - 요청 사이 4~8초(무작위) 대기.
 * - User-Agent 고정 1종(돌려쓰기 없음). 다른 헤더 위장·IP 변경 없음.
 * - 403·429·5xx·빈 응답이 1번 오면 즉시 멈춤: 그 뒤 공급사 요청은 네트워크로 보내지 않고 던진다(재시도 없음).
 * - HTTP 하드 상한(RECOLLECT_HTTP_HARD_CAP)에 닿으면 멈춤.
 * - 응답 원문은 메모리에 모았다가 작업 단위로 NCloud 에 저장한다(run-1206.ts).
 */

/** 승인 간격 4~8초 (봉실장 21:27 전달) */
export const RECOLLECT_GAP_MIN_MS = 4_000
export const RECOLLECT_GAP_MAX_MS = 8_000
/** HTTP 요청 하드 정지 상한 — 승인 범위(60~80회) 상단. 결정 오면 값만 바꾼다. */
export const RECOLLECT_HTTP_HARD_CAP = 80
/** 고정 UA 1종 — lib/hanjintour-http.ts 의 기존 값과 같은 문자열 */
export const RECOLLECT_FIXED_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

const SUPPLIER_HOST_RE = /(^|\.)(hanjintravel\.com|hanatour\.com|modetour\.com|ybtour\.co\.kr|verygoodtour\.com)$/i

export function isRecollectSupplierHost(url: string): boolean {
  try {
    return SUPPLIER_HOST_RE.test(new URL(url).hostname)
  } catch {
    return false
  }
}

export type RecollectStopReason = 'http_403' | 'http_429' | 'http_5xx' | 'empty_body' | 'network_error' | 'http_cap'

export class RecollectHardStopError extends Error {
  constructor(readonly reason: RecollectStopReason, readonly url: string) {
    super(`recollect_hard_stop reason=${reason}`)
    this.name = 'RecollectHardStopError'
  }
}

export type RecollectCapturedResponse = {
  url: string
  method: string
  status: number
  at: string
  body: string
}

export type RecollectHttpLogRow = { url: string; status: number | null; at: string; stop?: RecollectStopReason }

export type RecollectGuardDeps = {
  fetchImpl: typeof fetch
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  now?: () => Date
  httpCap?: number
  /**
   * 재수집 본 작업의 요청인지(lib/parse2/recollect/active-1206.ts AsyncLocalStorage). 없으면 모든 공급사 요청을 재수집 요청으로 본다.
   * false 인 요청(같은 시각에 이미 돌던 정기 수집)은 세지 않고 waitNonOwner() 가 풀릴 때까지 붙잡았다가 원래 fetch 로 보낸다.
   */
  isOwner?: () => boolean
  waitNonOwner?: () => Promise<void>
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return (input as Request).url
}

export function createRecollectGuard(deps: RecollectGuardDeps) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const random = deps.random ?? Math.random
  const now = deps.now ?? (() => new Date())
  const cap = deps.httpCap ?? RECOLLECT_HTTP_HARD_CAP
  let chain: Promise<unknown> = Promise.resolve()
  let calls = 0
  let held = 0
  let lastEndMs = 0
  let stopped: { reason: RecollectStopReason; url: string } | null = null
  const log: RecollectHttpLogRow[] = []
  let captured: RecollectCapturedResponse[] = []

  const stop = (reason: RecollectStopReason, url: string): never => {
    if (!stopped) stopped = { reason, url }
    log.push({ url, status: null, at: now().toISOString(), stop: reason })
    throw new RecollectHardStopError(reason, url)
  }

  const one = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const url = requestUrl(input)
    if (stopped) return stop(stopped.reason, url)
    if (calls >= cap) return stop('http_cap', url)
    if (lastEndMs > 0) {
      const gap = RECOLLECT_GAP_MIN_MS + Math.floor(random() * (RECOLLECT_GAP_MAX_MS - RECOLLECT_GAP_MIN_MS + 1))
      await sleep(gap)
    }
    calls += 1
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.set('User-Agent', RECOLLECT_FIXED_USER_AGENT)
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    let res: Response
    try {
      res = await deps.fetchImpl(input, { ...init, headers })
    } catch {
      lastEndMs = now().getTime()
      return stop('network_error', url)
    } finally {
      lastEndMs = now().getTime()
    }
    const at = now().toISOString()
    if (res.status === 403) return (log.push({ url, status: 403, at }), stop('http_403', url))
    if (res.status === 429) return (log.push({ url, status: 429, at }), stop('http_429', url))
    if (res.status >= 500) return (log.push({ url, status: res.status, at }), stop('http_5xx', url))
    const body = await res.text()
    log.push({ url, status: res.status, at })
    if (res.ok && !body.trim()) return stop('empty_body', url)
    captured.push({ url, method, status: res.status, at, body })
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })
  }

  /** 공급사 호스트만 가드를 거친다. 나머지는 원래 fetch 그대로. */
  const guardedFetch: typeof fetch = (input, init) => {
    const url = requestUrl(input)
    if (!isRecollectSupplierHost(url)) return deps.fetchImpl(input, init)
    if (deps.isOwner && !deps.isOwner()) {
      held += 1
      const wait = deps.waitNonOwner ?? (() => Promise.resolve())
      return wait().then(() => deps.fetchImpl(input, init))
    }
    const p = chain.then(() => one(input, init))
    chain = p.catch(() => undefined)
    return p
  }

  return {
    fetch: guardedFetch,
    callCount: () => calls,
    /** 실행 동안 붙잡았던 다른 정기 작업 요청 수(재수집 요청 수에 안 들어감) */
    heldCount: () => held,
    stopped: () => stopped,
    log: () => [...log],
    /** 작업 하나가 끝날 때 그 작업 동안 받은 원문을 넘기고 비운다 */
    takeCaptured: (): RecollectCapturedResponse[] => {
      const out = captured
      captured = []
      return out
    },
  }
}

export type RecollectGuard = ReturnType<typeof createRecollectGuard>
