/**
 * 승인 재수집 전용 공급사 요청 가드 (사장님 2026-12-06 20:47 「API B2C용이라 미친듯치면 블락된다」 기준).
 * - 공급사 호스트로 가는 요청만 잡는다(DB·NCloud 등 다른 호출은 그대로 통과).
 * - 동시 1: 앞 요청이 끝나야 다음 요청을 보낸다.
 * - 요청 사이 4~8초(무작위) 대기.
 * - User-Agent 고정 1종(돌려쓰기 없음). 다른 헤더 위장·IP 변경 없음.
 * - 403·429·5xx·빈 응답이 1번 오면 즉시 멈춤: 그 뒤 공급사 요청은 네트워크로 보내지 않고 던진다(재시도 없음).
 * - 일시 연결 오류(시간 초과·ECONNRESET·UND_ERR_SOCKET 등, 봉실장 12/9 16:34): 30~60초(무작위) 쉬고 같은 요청을 딱 1번만 다시 보낸다.
 *   2번 연속 실패하면 network_error 로 멈춘다(403·429·5xx·빈 응답은 재시도 없이 지금처럼 즉시). 요청마다 30초 시간 초과.
 *   network_error 멈춤은 '거절'이 아니라 연결 문제라 resumeSupplier() 로 풀 수 있다(02시 창이 30~60분 쿨다운 뒤 이어서 수집).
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

const SUPPLIER_HOST_RE =
  /(^|\.)(hanjintravel\.com|hanatour\.com|modetour\.com|ybtour\.co\.kr|verygoodtour\.com|lottetour\.com|kyowontour\.com)$/i

/** 요청 1건 시간 초과(헤더·본문 포함) */
export const RECOLLECT_FETCH_TIMEOUT_MS = 30_000
/** 일시 연결 오류 재시도 전 대기 30~60초(무작위) — 재시도는 같은 요청 1번뿐 */
export const RECOLLECT_TRANSIENT_RETRY_WAIT_MIN_MS = 30_000
export const RECOLLECT_TRANSIENT_RETRY_WAIT_MAX_MS = 60_000

/** 공급사 코드(targets 의 supplier) ↔ 호스트 */
const SUPPLIER_BY_DOMAIN: Record<string, string> = {
  'hanjintravel.com': 'hanjintour',
  'hanatour.com': 'hanatour',
  'modetour.com': 'modetour',
  'ybtour.co.kr': 'ybtour',
  'verygoodtour.com': 'verygoodtour',
  // 02시 정기 가격 창(lib/price-window-0200.ts)이 롯데·교원 sweep 도 같은 가드로 보내기 위해 추가(재수집 대상 공급사는 그대로)
  'lottetour.com': 'lottetour',
  'kyowontour.com': 'kyowontour',
}

/** 공급사 요청이면 공급사 코드, 아니면 null */
export function recollectSupplierOfUrl(url: string): string | null {
  try {
    const m = new URL(url).hostname.match(SUPPLIER_HOST_RE)
    return m ? (SUPPLIER_BY_DOMAIN[m[2]!.toLowerCase()] ?? null) : null
  } catch {
    return null
  }
}

export function isRecollectSupplierHost(url: string): boolean {
  try {
    return SUPPLIER_HOST_RE.test(new URL(url).hostname)
  } catch {
    return false
  }
}

export type RecollectStopReason = 'http_403' | 'http_429' | 'http_5xx' | 'empty_body' | 'network_error' | 'http_cap'

/**
 * 연결 실패(network_error) 원인 기록 — 봉실장 04:29: 오류 code·name·요청 단계(DNS·연결·TLS·응답 대기)만 남긴다.
 * message 원문·헤더·값·키·URL 은 남기지 않는다(오류 메시지에 주소·토큰이 섞일 수 있어 아예 버린다).
 */
export type RecollectStopStage = 'dns' | 'connect' | 'tls' | 'response_wait' | 'unknown'
export type RecollectStopDetail = { name?: string; code?: string; stage: RecollectStopStage; cause?: { name?: string; code?: string } }

const SAFE_CODE_RE = /^[A-Za-z0-9_]{2,40}$/
const SAFE_NAME_RE = /^[A-Za-z0-9_]{1,40}$/

/** 오류 code 로 요청 단계를 가른다(코드가 없거나 모르는 값이면 unknown — 지어내지 않는다) */
export function recollectStageOfCode(code: string | undefined): RecollectStopStage {
  if (!code) return 'unknown'
  if (/^(ENOTFOUND|EAI_AGAIN|EAI_FAIL|EAI_NODATA|EAI_NONAME)$/.test(code)) return 'dns'
  if (/^(ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EADDRNOTAVAIL|UND_ERR_CONNECT_TIMEOUT)$/.test(code)) return 'connect'
  if (/^(ERR_TLS_|ERR_SSL_|CERT_|UNABLE_TO_|DEPTH_ZERO|SELF_SIGNED|HOSTNAME_MISMATCH|ERR_OSSL)/.test(code) || /^EPROTO$/.test(code)) return 'tls'
  if (/^(ECONNRESET|EPIPE|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|UND_ERR_SOCKET|UND_ERR_ABORTED|ERR_STREAM_PREMATURE_CLOSE)$/.test(code)) return 'response_wait'
  return 'unknown'
}

function describeOne(e: unknown): { name?: string; code?: string } {
  if (!e || typeof e !== 'object') return {}
  const o = e as { name?: unknown; code?: unknown }
  const out: { name?: string; code?: string } = {}
  if (typeof o.name === 'string' && SAFE_NAME_RE.test(o.name)) out.name = o.name
  if (typeof o.code === 'string' && SAFE_CODE_RE.test(o.code)) out.code = o.code
  return out
}

/** fetch 가 던진 오류에서 name·code·단계만 뽑는다(Node fetch 는 `TypeError: fetch failed` 의 cause 에 실제 코드가 있다) */
export function describeRecollectFetchError(e: unknown): RecollectStopDetail {
  const top = describeOne(e)
  const c = e && typeof e === 'object' ? (e as { cause?: unknown }).cause : undefined
  const cause = c != null ? describeOne(c) : undefined
  const stage = recollectStageOfCode(cause?.code ?? top.code)
  return { ...top, stage, ...(cause && Object.keys(cause).length > 0 ? { cause } : {}) }
}

const TRANSIENT_CODE_RE =
  /^(ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EAI_AGAIN|EPIPE|ENETUNREACH|EHOSTUNREACH|UND_ERR_SOCKET|UND_ERR_CLOSED|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|ERR_STREAM_PREMATURE_CLOSE)$/
const TRANSIENT_NAME_RE = /^(TimeoutError|AbortError|ConnectTimeoutError|HeadersTimeoutError|BodyTimeoutError|SocketError)$/

/**
 * 한 번 더 시도해 볼 만한 일시 연결 오류인지. 오류 code(본체·cause)와 name(TimeoutError·AbortError 등)만 본다.
 * 코드를 모르는 오류·DNS 없음(ENOTFOUND)·TLS 오류는 일시 오류로 보지 않는다(재시도 없이 바로 멈춤 — 지어내지 않는다).
 */
export function isTransientRecollectFetchError(e: unknown): boolean {
  const d = describeRecollectFetchError(e)
  const codes = [d.code, d.cause?.code]
  const names = [d.name, d.cause?.name]
  return codes.some((c) => c != null && TRANSIENT_CODE_RE.test(c)) || names.some((n) => n != null && TRANSIENT_NAME_RE.test(n))
}

/**
 * 멈춘 요청 기록(봉실장 05:13 「실패 로그 저장」): 첫 실패 요청의 순번·엔드포인트 경로(쿼리 값 없음)·시각.
 * 헤더·키·쿠키·쿼리 값·응답 본문은 남기지 않는다.
 */
export type RecollectStopInfo = { seq: number; path: string; at: string }

/** 주소에서 호스트+경로만 남기고 쿼리·해시는 버린다 */
export function recollectEndpointPath(url: string): string {
  try {
    const u = new URL(url)
    return `${u.hostname}${u.pathname}`.slice(0, 200)
  } catch {
    return ''
  }
}

export class RecollectHardStopError extends Error {
  constructor(
    readonly reason: RecollectStopReason,
    readonly url: string,
    readonly detail?: RecollectStopDetail,
    readonly info?: RecollectStopInfo,
  ) {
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

export type RecollectHttpLogRow = { url: string; status: number | null; at: string; stop?: RecollectStopReason; detail?: RecollectStopDetail }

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
  /**
   * 'all'(기본, 1차 실행 1206): 어느 공급사든 막힘 신호 1번이면 전체 정지.
   * 'supplier'(2차 실행 1206b, 봉실장 22:35): 막힌 공급사만 정지, 다른 공급사는 계속.
   */
  stopScope?: 'all' | 'supplier'
  /**
   * 5xx·빈 응답 처리. 'supplier'(기본): 지금처럼 그 공급사 정지 사유 http_5xx·empty_body.
   * 'product'(02시 정기 가격 창, 사장님 2026-12-12 11:58 「일반 요청 경로도 그 상품만 건너뛰게 시험 기준 바꿔」):
   * 연결 실패(network_error)와 같은 길 — network_error 로 기록해 이 상품만 건너뛰고 페이서가 풀어 다음 상품을 계속한다(재시도 없음).
   * 403·429 는 어느 쪽이든 즉시 공급사 정지.
   */
  serverErrorScope?: 'supplier' | 'product'
  /** 공급사별 요청 간격(ms) — 없으면 RECOLLECT_GAP_MIN/MAX_MS */
  gapBySupplier?: Record<string, { minMs: number; maxMs: number }>
  /** 공급사별 시간당 상한 — 닿으면 멈추지 않고 가장 오래된 요청이 1시간을 넘길 때까지 기다린다 */
  hourlyCapBySupplier?: Record<string, number>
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
  type StopRec = { reason: RecollectStopReason; url: string; detail?: RecollectStopDetail; info?: RecollectStopInfo }
  let stopped: StopRec | null = null
  const stoppedBySupplier = new Map<string, StopRec>()
  const sentAtBySupplier = new Map<string, number[]>()
  const callsBySupplier = new Map<string, number>()
  const perSupplier = deps.stopScope === 'supplier'
  const log: RecollectHttpLogRow[] = []
  let captured: RecollectCapturedResponse[] = []

  const stopOf = (url: string) => (perSupplier ? stoppedBySupplier.get(recollectSupplierOfUrl(url) ?? '') ?? null : stopped)

  const stop = (reason: RecollectStopReason, url: string, detail?: RecollectStopDetail, firstInfo?: RecollectStopInfo): never => {
    // 첫 실패 요청의 순번·경로·시각을 기억한다(멈춘 뒤 들어온 요청은 첫 기록을 그대로 돌려준다)
    const info: RecollectStopInfo = firstInfo ?? { seq: calls, path: recollectEndpointPath(url), at: now().toISOString() }
    if (!stopped) stopped = { reason, url, ...(detail ? { detail } : {}), info }
    const sup = recollectSupplierOfUrl(url) ?? ''
    if (!stoppedBySupplier.has(sup)) stoppedBySupplier.set(sup, { reason, url, ...(detail ? { detail } : {}), info })
    log.push({ url, status: null, at: now().toISOString(), stop: reason, ...(detail ? { detail } : {}) })
    throw new RecollectHardStopError(reason, url, detail, info)
  }

  const waitHourly = async (sup: string) => {
    const limit = deps.hourlyCapBySupplier?.[sup]
    if (!limit) return
    const list = sentAtBySupplier.get(sup) ?? []
    for (;;) {
      const t = now().getTime()
      while (list.length > 0 && t - list[0]! >= 3_600_000) list.shift()
      if (list.length < limit) break
      await sleep(list[0]! + 3_600_000 - t + 1_000)
    }
    sentAtBySupplier.set(sup, list)
  }

  const one = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const url = requestUrl(input)
    const sup = recollectSupplierOfUrl(url) ?? ''
    const already = stopOf(url)
    if (already) return stop(already.reason, url, already.detail, already.info)
    if (calls >= cap) return stop('http_cap', url)
    await waitHourly(sup)
    if (lastEndMs > 0) {
      const g = deps.gapBySupplier?.[sup] ?? { minMs: RECOLLECT_GAP_MIN_MS, maxMs: RECOLLECT_GAP_MAX_MS }
      const gap = g.minMs + Math.floor(random() * (g.maxMs - g.minMs + 1))
      await sleep(gap)
    }
    calls += 1
    callsBySupplier.set(sup, (callsBySupplier.get(sup) ?? 0) + 1)
    if (deps.hourlyCapBySupplier?.[sup]) sentAtBySupplier.set(sup, [...(sentAtBySupplier.get(sup) ?? []), now().getTime()])
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.set('User-Agent', RECOLLECT_FIXED_USER_AGENT)
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    // 요청 1건 30초 시간 초과(호출자가 준 signal 이 있으면 함께 건다)
    const withTimeout = (): RequestInit => {
      const t = AbortSignal.timeout(RECOLLECT_FETCH_TIMEOUT_MS)
      return { ...init, headers, signal: init?.signal ? AbortSignal.any([init.signal, t]) : t }
    }
    const firstSeq = calls // 멈춘 요청 기록의 순번은 처음 보낸 요청 기준(재시도는 같은 요청)
    let res!: Response
    let body = ''
    let failure: { e: unknown } | null = null
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      failure = null
      try {
        res = await deps.fetchImpl(input, withTimeout())
        // 403·429·5xx 는 본문을 읽지 않고 아래에서 즉시 멈춘다
        if (res.status !== 403 && res.status !== 429 && res.status < 500) body = await res.text()
      } catch (e) {
        failure = { e }
      } finally {
        lastEndMs = now().getTime()
      }
      if (!failure) break
      const detail = describeRecollectFetchError(failure.e)
      // 같은 요청 1번만 다시: 일시 오류이고, 호출자가 직접 취소한 게 아니고, 아직 재시도 전일 때
      if (attempt === 2 || init?.signal?.aborted || !isTransientRecollectFetchError(failure.e)) break
      const wait =
        RECOLLECT_TRANSIENT_RETRY_WAIT_MIN_MS +
        Math.floor(random() * (RECOLLECT_TRANSIENT_RETRY_WAIT_MAX_MS - RECOLLECT_TRANSIENT_RETRY_WAIT_MIN_MS + 1))
      console.warn('[recollect-guard] transient-retry', { supplier: sup, path: recollectEndpointPath(url), attempt, waitMs: wait, ...detail })
      await sleep(wait)
      await waitHourly(sup)
      calls += 1
      callsBySupplier.set(sup, (callsBySupplier.get(sup) ?? 0) + 1)
      if (deps.hourlyCapBySupplier?.[sup]) sentAtBySupplier.set(sup, [...(sentAtBySupplier.get(sup) ?? []), now().getTime()])
    }
    if (failure) {
      const detail = describeRecollectFetchError(failure.e)
      console.warn('[recollect-guard] network_error-stop', { supplier: sup, path: recollectEndpointPath(url), seq: calls, ...detail })
      return stop('network_error', url, detail, { seq: firstSeq, path: recollectEndpointPath(url), at: now().toISOString() })
    }
    const at = now().toISOString()
    if (res.status === 403) return (log.push({ url, status: 403, at }), stop('http_403', url))
    if (res.status === 429) return (log.push({ url, status: 429, at }), stop('http_429', url))
    const productSkip = deps.serverErrorScope === 'product'
    const skipProduct = (kind: 'http_5xx' | 'empty_body'): never => {
      console.warn('[recollect-guard] product-skip', { supplier: sup, path: recollectEndpointPath(url), seq: calls, kind, status: res.status })
      return stop('network_error', url, { name: kind, stage: 'response_wait' }, { seq: firstSeq, path: recollectEndpointPath(url), at })
    }
    if (res.status >= 500) return (log.push({ url, status: res.status, at }), productSkip ? skipProduct('http_5xx') : stop('http_5xx', url))
    log.push({ url, status: res.status, at })
    if (res.ok && !body.trim()) return productSkip ? skipProduct('empty_body') : stop('empty_body', url)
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
    /** 공급사별로 실제 네트워크에 보낸 요청 수(하루 요청 예산·보고용) */
    callCountFor: (supplier: string) => callsBySupplier.get(supplier) ?? 0,
    /** 실행 동안 붙잡았던 다른 정기 작업 요청 수(재수집 요청 수에 안 들어감) */
    heldCount: () => held,
    stopped: () => stopped,
    /** 이 공급사가 막혔는지(stopScope 'all' 이면 전체 정지 여부와 같음) */
    stoppedFor: (supplier: string) => (perSupplier ? stoppedBySupplier.get(supplier) ?? null : stopped),
    /**
     * 연결 문제(network_error)로 멈춘 공급사만 다시 풀어 같은 날 남은 상품을 이어 받게 한다(02시 창이 30~60분 쿨다운 뒤 호출).
     * 403·429·5xx·빈 응답·http_cap 으로 멈춘 공급사는 풀지 않는다(false). 요청 수·시간당 기록은 그대로 이어진다.
     */
    resumeSupplier: (supplier: string): boolean => {
      const rec = stoppedBySupplier.get(supplier)
      if (!rec || rec.reason !== 'network_error') return false
      stoppedBySupplier.delete(supplier)
      if (stopped && stopped.reason === 'network_error' && (recollectSupplierOfUrl(stopped.url) ?? '') === supplier) stopped = null
      return true
    },
    /**
     * 가드 밖(02:00 창 파이썬 자식: lib/price-window-humanlike.ts runPythonInPriceWindow)에서 온 막힘 신호로 이 공급사를 멈춘다.
     * 요청은 보내지 않는다. 이미 멈춘 공급사는 첫 기록을 그대로 둔다(network_error 는 resumeSupplier 로만 풀림).
     */
    stopSupplier: (supplier: string, reason: RecollectStopReason, url: string): void => {
      const info: RecollectStopInfo = { seq: calls, path: recollectEndpointPath(url), at: now().toISOString() }
      const rec: StopRec = { reason, url, info }
      if (!stopped) stopped = rec
      if (!stoppedBySupplier.has(supplier)) stoppedBySupplier.set(supplier, rec)
      log.push({ url, status: null, at: info.at, stop: reason })
    },
    /** 막힌 공급사별 정지 사유 */
    stops: () => Object.fromEntries(stoppedBySupplier),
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
