/**
 * 공급사 응답 녹화·재생 — live gate 를 저장 원문(fixture) 테스트로 바꾸기 위한 도구
 * (사장님 2026-12-06 21:23 「실서버 호출은 저장 원문 테스트로 바꿔」, 봉실장 21:38 (a) 단언 유지·원문 1회 녹화).
 * - 재생: 공급사 호스트 요청은 fixture 에서만 답한다. fixture 에 없는 공급사 URL 은 던진다(네트워크로 가지 않음).
 *   공급사가 아닌 호스트는 원래 fetch 그대로(기존 CI 와 같은 동작).
 * - 녹화: 동시 1·간격·고정 UA·하드 상한·403/429/5xx/빈 응답 1회 즉시 정지. 같은 URL 은 다시 치지 않고 녹화본을 돌려준다.
 */
export const SUPPLIER_FIXTURE_HOST_RE = /(^|\.)(ybtour\.co\.kr|hanatour\.com|modetour\.com|verygoodtour\.com|hanjintravel\.com|lottetour\.com|kyowontour\.com)$/i

export type RecordedExchange = {
  method: string
  url: string
  /** POST 본문이 있으면 같이 맞춘다 */
  requestBody: string | null
  status: number
  contentType: string | null
  body: string
  recordedAt: string
}

export type SupplierFixtureFile = {
  description: string
  recordedAt: string
  calls: number
  /** 승인 시간대 밖 1회 녹화 사유(사장님 지시 원문) */
  windowOverride?: string
  exchanges: RecordedExchange[]
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return (input as Request).url
}

export function isSupplierFixtureHost(url: string): boolean {
  try {
    return SUPPLIER_FIXTURE_HOST_RE.test(new URL(url).hostname)
  } catch {
    return false
  }
}

function keyOf(method: string, url: string, body: string | null): string {
  return `${method.toUpperCase()} ${url} ${body ?? ''}`
}

function bodyText(init?: RequestInit): string | null {
  const b = init?.body
  if (b == null) return null
  return typeof b === 'string' ? b : String(b)
}

export class SupplierFixtureMissError extends Error {
  constructor(readonly url: string) {
    super(`supplier_fixture_miss ${url}`)
    this.name = 'SupplierFixtureMissError'
  }
}

/** 재생용 fetch. 공급사 요청이 fixture 에 없으면 던진다. */
export function createReplayFetch(fixture: SupplierFixtureFile, passthrough: typeof fetch) {
  const map = new Map<string, RecordedExchange>()
  for (const ex of fixture.exchanges) map.set(keyOf(ex.method, ex.url, ex.requestBody), ex)
  const served: string[] = []
  const f: typeof fetch = async (input, init) => {
    const url = urlOf(input)
    if (!isSupplierFixtureHost(url)) return passthrough(input, init)
    const method = (init?.method ?? 'GET').toUpperCase()
    const ex = map.get(keyOf(method, url, bodyText(init)))
    if (!ex) throw new SupplierFixtureMissError(url)
    served.push(url)
    return new Response(ex.body, {
      status: ex.status,
      headers: ex.contentType ? { 'content-type': ex.contentType } : undefined,
    })
  }
  return { fetch: f, served: () => [...served] }
}

export type RecordingStop = 'http_403' | 'http_429' | 'http_5xx' | 'empty_body' | 'network_error' | 'call_cap'

export class SupplierRecordingStopError extends Error {
  constructor(readonly reason: RecordingStop, readonly url: string) {
    super(`supplier_recording_stop reason=${reason}`)
    this.name = 'SupplierRecordingStopError'
  }
}

/** 녹화용 fetch (공급사 호스트만). 실제 호출은 상한(callCap)까지만. */
export function createRecordingFetch(opts: {
  fetchImpl: typeof fetch
  callCap: number
  gapMinMs: number
  gapMaxMs: number
  userAgent: string
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  now?: () => Date
  /** 앞 회차에서 이미 받은 응답(부분 녹화) — 같은 요청은 다시 치지 않고 이걸로 답한다(호출 수에 안 셈) */
  seed?: RecordedExchange[]
}) {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const random = opts.random ?? Math.random
  const now = opts.now ?? (() => new Date())
  const exchanges: RecordedExchange[] = []
  const byKey = new Map<string, RecordedExchange>()
  for (const ex of opts.seed ?? []) {
    exchanges.push(ex)
    byKey.set(keyOf(ex.method, ex.url, ex.requestBody ?? null), ex)
  }
  let calls = 0
  let stopped: { reason: RecordingStop; url: string } | null = null
  let chain: Promise<unknown> = Promise.resolve()

  const stop = (reason: RecordingStop, url: string): never => {
    if (!stopped) stopped = { reason, url }
    throw new SupplierRecordingStopError(reason, url)
  }

  const one = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const url = urlOf(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const reqBody = bodyText(init)
    const k = keyOf(method, url, reqBody)
    const hit = byKey.get(k)
    if (hit) return new Response(hit.body, { status: hit.status, headers: hit.contentType ? { 'content-type': hit.contentType } : undefined })
    if (stopped) return stop(stopped.reason, url)
    if (calls >= opts.callCap) return stop('call_cap', url)
    if (calls > 0) await sleep(opts.gapMinMs + Math.floor(random() * (opts.gapMaxMs - opts.gapMinMs + 1)))
    calls += 1
    const headers = new Headers(init?.headers)
    headers.set('User-Agent', opts.userAgent)
    let res: Response
    try {
      res = await opts.fetchImpl(input, { ...init, headers })
    } catch {
      return stop('network_error', url)
    }
    if (res.status === 403) return stop('http_403', url)
    if (res.status === 429) return stop('http_429', url)
    if (res.status >= 500) return stop('http_5xx', url)
    const body = await res.text()
    if (res.ok && !body.trim()) return stop('empty_body', url)
    const ex: RecordedExchange = {
      method,
      url,
      requestBody: reqBody,
      status: res.status,
      contentType: res.headers.get('content-type'),
      body,
      recordedAt: now().toISOString(),
    }
    exchanges.push(ex)
    byKey.set(k, ex)
    return new Response(body, { status: res.status, headers: ex.contentType ? { 'content-type': ex.contentType } : undefined })
  }

  const f: typeof fetch = (input, init) => {
    const url = urlOf(input)
    if (!isSupplierFixtureHost(url)) return opts.fetchImpl(input, init)
    const p = chain.then(() => one(input, init))
    chain = p.catch(() => undefined)
    return p
  }
  return { fetch: f, exchanges: () => [...exchanges], calls: () => calls, stopped: () => stopped }
}
