/**
 * 외부 사진 검색 API 공통 관문 (사장님 2026-12-11 15:00 원문:
 * "Pexels는 계속 꺼 두고, 남은 사진 호출은 한 관문에 모아 간격·하루 상한 걸고 페이지 열 때는 안 부르게 고쳐").
 *
 * REGRESSION-FREEZE[photo-api-gate-1211]: Pixabay·Openverse·Wikimedia 검색은 모두 이 관문(photoApiFetchJson)만 지난다 — manifest
 *  - worker 프로세스에서만 실제 호출(resolveInstrumentationProcessRole() === 'worker'). web·그 밖의 프로세스는 거절.
 *  - API 마다 동시 1개, 호출 사이 최소 5초(PHOTO_API_MIN_INTERVAL_MS, 줄이는 옵션 없음).
 *  - 403·429·시간초과·네트워크 오류면 그 API 를 즉시 1시간 멈춤(저장, 재시작해도 유지). 재시도 0.
 *  - API 별 시간당·하루 상한(PHOTO_API_CAPS). 횟수는 DB(기존 DestinationGalleryCache 표, 스키마 변경 0)에 저장해 재시작해도 유지.
 *    상한에 닿으면 그 창(정시 / KST 자정)이 바뀔 때까지 부르지 않는다.
 *  - 검색 결과는 빈 결과까지 14일 보관(같은 표). 보관 결과가 있으면 다시 부르지 않는다.
 *  - 횟수 저장소를 읽거나 쓰지 못하면 부르지 않는다(fail-closed).
 * 키·토큰·응답 본문은 기록하지 않는다. 보관 키에는 키 파라미터를 넣지 않는다.
 */
import { createHash } from 'node:crypto'
import { resolveInstrumentationProcessRole } from '@/lib/instrumentation-process-role'

export type PhotoApi = 'pixabay' | 'openverse' | 'wikimedia'
export const PHOTO_APIS: readonly PhotoApi[] = ['pixabay', 'openverse', 'wikimedia']
/**
 * 횟수 상한을 거는 API — 위 3개 + Pexels(횟수 상한만, PhotoApiGate.countCall).
 * Pexels 는 12/21 날짜 일시중지·Pexels 단일 관문(lib/pexels-service.ts)은 그대로 두고, 실제 호출 직전에 시간·하루 횟수만 센다
 * (사장님 2026-12-11 18:46~18:47 "Pexels에도 하루·시간당 상한 넣고 병합해", "Pexels 상한 시간 100, 하루 500").
 */
export type PhotoCapApi = PhotoApi | 'pexels'

/** 관문 밖에서 직접 부르면 안 되는 검색 API 호스트(guard 테스트가 같은 목록을 쓴다) */
export const PHOTO_API_HOSTS: Record<PhotoApi, readonly string[]> = {
  pixabay: ['pixabay.com'],
  openverse: ['api.openverse.org'],
  wikimedia: ['commons.wikimedia.org'],
}

/** 호출 사이 최소 간격 — 고정값(옵션으로 줄일 수 없음) */
export const PHOTO_API_MIN_INTERVAL_MS = 5000
/** 403·429·시간초과·네트워크 오류 뒤 멈춤 */
export const PHOTO_API_STOP_MS = 60 * 60 * 1000
/** 한 번 호출의 제한 시간(기존 각 서비스 값 20초 그대로) */
export const PHOTO_API_TIMEOUT_MS = 20_000
/** 검색 결과(빈 결과 포함) 보관 기간 */
export const PHOTO_API_RESULT_TTL_MS = 14 * 24 * 60 * 60 * 1000

/**
 * API 별 상한. 공식 한도(2026-12-11 확인)보다 크게 낮게 잡는다.
 *  - Pixabay: 공식 60초 100번(https://pixabay.com/api/docs/ "Rate Limit") = 시간당 6,000번 상당 → 시간 100 · 하루 500.
 *  - Openverse: 익명 20/분·200/일, 인증 100/분·10,000/일(https://docs.openverse.org/api/reference/authentication_and_throttling.html,
 *    openverse rest_framework 설정) → 더 낮은 익명 기준으로 시간 20 · 하루 100.
 *  - Wikimedia Commons Action API: User-Agent 있는 비인증 봇 200/분, 동시 1개(https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits,
 *    https://wikitech.wikimedia.org/wiki/Robot_policy) → 시간 30 · 하루 150 (현재 자동 채움은 Wikimedia 검색을 부르지 않음).
 */
export const PHOTO_API_CAPS: Readonly<Record<PhotoCapApi, { readonly perHour: number; readonly perDay: number }>> = {
  pixabay: { perHour: 100, perDay: 500 },
  // REGRESSION-FREEZE[pexels-cap-1211]: Pexels 공식 기본 한도 시간당 200·월 20,000 → 사장님 지정 시간 100 · 하루 500 — manifest
  pexels: { perHour: 100, perDay: 500 },
  openverse: { perHour: 20, perDay: 100 },
  wikimedia: { perHour: 30, perDay: 150 },
}

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const KST_OFFSET_MS = 9 * HOUR_MS

export function hourWindowStart(nowMs: number): number {
  return Math.floor(nowMs / HOUR_MS) * HOUR_MS
}
/** KST 자정 기준 하루 창 시작(ms) */
export function kstDayWindowStart(nowMs: number): number {
  return Math.floor((nowMs + KST_OFFSET_MS) / DAY_MS) * DAY_MS - KST_OFFSET_MS
}

export type PhotoApiCounter = {
  hourStart: number
  hourCount: number
  dayStart: number
  dayCount: number
  lastCallAt: number
  stoppedUntil: number
  stopReason: string | null
}

export function emptyCounter(): PhotoApiCounter {
  return { hourStart: 0, hourCount: 0, dayStart: 0, dayCount: 0, lastCallAt: 0, stoppedUntil: 0, stopReason: null }
}

/** 창이 바뀌었으면 그 창의 횟수를 0 으로 */
export function rollCounter(c: PhotoApiCounter, nowMs: number): PhotoApiCounter {
  const h = hourWindowStart(nowMs)
  const d = kstDayWindowStart(nowMs)
  return {
    ...c,
    hourStart: h,
    hourCount: c.hourStart === h ? c.hourCount : 0,
    dayStart: d,
    dayCount: c.dayStart === d ? c.dayCount : 0,
  }
}

export type PhotoApiGateStore = {
  loadCounter(api: PhotoCapApi): Promise<PhotoApiCounter | null>
  saveCounter(api: PhotoCapApi, c: PhotoApiCounter): Promise<void>
  getResult(key: string): Promise<{ at: number; body: string } | null>
  putResult(key: string, api: PhotoApi, label: string, body: string, at: number): Promise<void>
}

export type PhotoApiClock = { now: () => number; sleep: (ms: number) => Promise<void> }
export const realPhotoApiClock: PhotoApiClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
}

export type PhotoApiRefusal =
  | 'not_worker'
  | 'stopped'
  | 'hour_cap'
  | 'day_cap'
  | 'cap_store_unavailable'
  | 'host_not_allowed'

export type PhotoApiResult =
  | { ok: true; status: number; body: unknown; cached: boolean; headers: Headers | null }
  | {
      ok: false
      reason: PhotoApiRefusal | 'http' | 'timeout' | 'network' | 'bad_json'
      status: number | null
      headers: Headers | null
      /** 거절 사유가 창·멈춤이면 다시 부를 수 있는 시각(ms) */
      retryAtMs?: number
    }

export type PhotoCapRefusal = 'hour_cap' | 'day_cap' | 'cap_store_unavailable'
export type PhotoCapResult = { ok: true; hourCount: number; dayCount: number } | { ok: false; reason: PhotoCapRefusal; retryAtMs?: number }

export type PhotoApiRequest = {
  url: string
  init?: RequestInit
  /** 보관 키를 만드는 글(키·토큰 제외). 없으면 보관하지 않는다(예: 토큰 발급). */
  cacheKey?: string | null
  /** 보관 행 설명(검색어 등, 키 없음) */
  label?: string
  /** 실제 전송 함수(테스트 목). 관문 규칙은 그대로 적용된다. */
  transport?: typeof fetch
}

export type PhotoApiGateOptions = {
  store: PhotoApiGateStore
  clock?: PhotoApiClock
  /** 기본: resolveInstrumentationProcessRole() === 'worker' */
  isWorker?: () => boolean
  transport?: typeof fetch
}

export function photoApiResultKey(api: PhotoApi, cacheKey: string): string {
  return `pgate1:q:${api}:${createHash('sha256').update(`${api}|${cacheKey}`).digest('hex').slice(0, 40)}`
}

/** 보관 키용: URL 에서 키·토큰 파라미터를 뺀 글 */
export function stripSecretParams(url: string): string {
  try {
    const u = new URL(url)
    for (const k of ['key', 'api_key', 'apikey', 'access_token', 'client_secret', 'token']) u.searchParams.delete(k)
    u.searchParams.sort()
    return u.toString()
  } catch {
    return url
  }
}

function hostAllowed(api: PhotoApi, url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return PHOTO_API_HOSTS[api].some((h) => host === h || host.endsWith(`.${h}`))
  } catch {
    return false
  }
}

function isTimeoutError(e: unknown): boolean {
  const name = e instanceof Error ? e.name : ''
  return name === 'TimeoutError' || name === 'AbortError'
}

export class PhotoApiGate {
  private readonly clock: PhotoApiClock
  private readonly isWorker: () => boolean
  private readonly lanes = new Map<PhotoCapApi, Promise<unknown>>()
  private readonly counters = new Map<PhotoCapApi, PhotoApiCounter>()
  private readonly mem = new Map<string, { at: number; body: string }>()
  private readonly loggedRefusal = new Set<string>()
  constructor(private readonly opts: PhotoApiGateOptions) {
    this.clock = opts.clock ?? realPhotoApiClock
    this.isWorker = opts.isWorker ?? (() => resolveInstrumentationProcessRole() === 'worker')
  }

  /** 마지막으로 아는 상태로 지금 부를 수 없는지(동기). 저장소를 읽지 않는다. */
  blockedReason(api: PhotoApi): PhotoApiRefusal | null {
    if (!this.isWorker()) return 'not_worker'
    const c = this.counters.get(api)
    if (!c) return null
    const now = this.clock.now()
    if (now < c.stoppedUntil) return 'stopped'
    const r = rollCounter(c, now)
    if (r.hourCount >= PHOTO_API_CAPS[api].perHour) return 'hour_cap'
    if (r.dayCount >= PHOTO_API_CAPS[api].perDay) return 'day_cap'
    return null
  }

  /** 테스트·보고용: 현재 횟수 */
  counterOf(api: PhotoCapApi): PhotoApiCounter | null {
    const c = this.counters.get(api)
    return c ? { ...c } : null
  }

  /** API 마다 한 줄로 세운다(동시 1개). */
  fetchJson(api: PhotoApi, req: PhotoApiRequest): Promise<PhotoApiResult> {
    const prev = this.lanes.get(api) ?? Promise.resolve()
    const run = prev.catch(() => {}).then(() => this.runOne(api, req))
    this.lanes.set(api, run.catch(() => {}))
    return run
  }

  /**
   * 횟수 상한만(Pexels 용): 시간·하루 상한을 보고, 부르기 전에 횟수를 저장한다. 저장 못 하면 부르지 않는다(fail-closed).
   * 하루 창 = KST 자정. 간격·멈춤·worker 판정·보관은 하지 않는다(Pexels 는 기존 Pexels 단일 관문이 맡음). API 마다 한 줄로 센다.
   * REGRESSION-FREEZE[pexels-cap-1211]: 사장님 2026-12-11 18:46~18:47 "Pexels 상한 시간 100, 하루 500" — manifest
   */
  countCall(api: PhotoCapApi): Promise<PhotoCapResult> {
    const prev = this.lanes.get(api) ?? Promise.resolve()
    const run = prev.catch(() => {}).then(() => this.countOne(api))
    this.lanes.set(api, run.catch(() => {}))
    return run
  }

  private async countOne(api: PhotoCapApi): Promise<PhotoCapResult> {
    const loaded = await this.counter(api)
    if (!loaded) return this.refuseCap(api, 'cap_store_unavailable')
    const now = this.clock.now()
    let c = rollCounter(loaded, now)
    const cap = PHOTO_API_CAPS[api]
    if (c.hourCount >= cap.perHour) return this.refuseCap(api, 'hour_cap', c.hourStart + HOUR_MS)
    if (c.dayCount >= cap.perDay) return this.refuseCap(api, 'day_cap', c.dayStart + DAY_MS)
    c = { ...c, hourCount: c.hourCount + 1, dayCount: c.dayCount + 1, lastCallAt: now }
    if (!(await this.persist(api, c))) return this.refuseCap(api, 'cap_store_unavailable')
    return { ok: true, hourCount: c.hourCount, dayCount: c.dayCount }
  }

  private refuseCap(api: PhotoCapApi, reason: PhotoCapRefusal, retryAtMs?: number): PhotoCapResult {
    const k = `${api}:${reason}`
    if (!this.loggedRefusal.has(k)) {
      this.loggedRefusal.add(k)
      console.log(JSON.stringify({ kind: 'photo-api-gate', api, refused: reason, retryAt: retryAtMs ? new Date(retryAtMs).toISOString() : null }))
    }
    return { ok: false, reason, ...(retryAtMs ? { retryAtMs } : {}) }
  }

  private refuse(api: PhotoApi, reason: PhotoApiRefusal, retryAtMs?: number): PhotoApiResult {
    const k = `${api}:${reason}`
    if (!this.loggedRefusal.has(k)) {
      this.loggedRefusal.add(k)
      console.log(JSON.stringify({ kind: 'photo-api-gate', api, refused: reason, retryAt: retryAtMs ? new Date(retryAtMs).toISOString() : null }))
    }
    return { ok: false, reason, status: null, headers: null, ...(retryAtMs ? { retryAtMs } : {}) }
  }

  private async readCache(key: string): Promise<string | null> {
    const now = this.clock.now()
    const m = this.mem.get(key)
    if (m && now - m.at < PHOTO_API_RESULT_TTL_MS) return m.body
    try {
      const row = await this.opts.store.getResult(key)
      if (row && now - row.at < PHOTO_API_RESULT_TTL_MS) {
        this.remember(key, row)
        return row.body
      }
    } catch {
      /* 보관 읽기 실패 — 아래 상한·간격 규칙으로 진행 */
    }
    return null
  }

  private remember(key: string, row: { at: number; body: string }): void {
    if (this.mem.size >= 500) {
      const first = this.mem.keys().next().value
      if (first !== undefined) this.mem.delete(first)
    }
    this.mem.set(key, row)
  }

  private async counter(api: PhotoCapApi): Promise<PhotoApiCounter | null> {
    const have = this.counters.get(api)
    if (have) return have
    try {
      const loaded = (await this.opts.store.loadCounter(api)) ?? emptyCounter()
      this.counters.set(api, loaded)
      return loaded
    } catch {
      return null
    }
  }

  private async persist(api: PhotoCapApi, c: PhotoApiCounter): Promise<boolean> {
    this.counters.set(api, c)
    try {
      await this.opts.store.saveCounter(api, c)
      return true
    } catch {
      return false
    }
  }

  private async stop(api: PhotoApi, c: PhotoApiCounter, reason: string): Promise<void> {
    const now = this.clock.now()
    await this.persist(api, { ...c, stoppedUntil: Math.max(c.stoppedUntil, now + PHOTO_API_STOP_MS), stopReason: reason })
  }

  private async runOne(api: PhotoApi, req: PhotoApiRequest): Promise<PhotoApiResult> {
    if (!hostAllowed(api, req.url)) return this.refuse(api, 'host_not_allowed')
    const key = req.cacheKey ? photoApiResultKey(api, req.cacheKey) : null
    if (key) {
      const body = await this.readCache(key)
      if (body != null) {
        try {
          return { ok: true, status: 200, body: JSON.parse(body), cached: true, headers: null }
        } catch {
          /* 깨진 보관 — 무시 */
        }
      }
    }
    if (!this.isWorker()) return this.refuse(api, 'not_worker')
    const loaded = await this.counter(api)
    if (!loaded) return this.refuse(api, 'cap_store_unavailable')
    let now = this.clock.now()
    if (now < loaded.stoppedUntil) return this.refuse(api, 'stopped', loaded.stoppedUntil)
    let c = rollCounter(loaded, now)
    const cap = PHOTO_API_CAPS[api]
    if (c.hourCount >= cap.perHour) return this.refuse(api, 'hour_cap', c.hourStart + HOUR_MS)
    if (c.dayCount >= cap.perDay) return this.refuse(api, 'day_cap', c.dayStart + DAY_MS)
    const waitMs = c.lastCallAt + PHOTO_API_MIN_INTERVAL_MS - now
    if (waitMs > 0) {
      await this.clock.sleep(waitMs)
      now = this.clock.now()
      c = rollCounter(c, now)
      if (c.hourCount >= cap.perHour) return this.refuse(api, 'hour_cap', c.hourStart + HOUR_MS)
      if (c.dayCount >= cap.perDay) return this.refuse(api, 'day_cap', c.dayStart + DAY_MS)
    }
    // 부르기 전에 횟수를 먼저 저장한다 — 저장 못 하면 부르지 않는다(재시작 뒤 횟수가 사라지지 않게)
    c = { ...c, hourCount: c.hourCount + 1, dayCount: c.dayCount + 1, lastCallAt: now }
    if (!(await this.persist(api, c))) return this.refuse(api, 'cap_store_unavailable')
    const f = req.transport ?? this.opts.transport ?? fetch
    let res: Response
    try {
      res = await f(req.url, { ...(req.init ?? {}), signal: AbortSignal.timeout(PHOTO_API_TIMEOUT_MS) })
    } catch (e) {
      const reason = isTimeoutError(e) ? 'timeout' : 'network'
      await this.stop(api, c, reason)
      console.log(JSON.stringify({ kind: 'photo-api-gate', api, error: reason, hourCount: c.hourCount, dayCount: c.dayCount }))
      return { ok: false, reason, status: null, headers: null }
    }
    const headers = (res.headers ?? null) as Headers | null
    console.log(JSON.stringify({ kind: 'photo-api-gate', api, status: res.status, hourCount: c.hourCount, dayCount: c.dayCount }))
    if (res.status === 403 || res.status === 429) {
      await this.stop(api, c, `http_${res.status}`)
      return { ok: false, reason: 'http', status: res.status, headers }
    }
    if (!res.ok) return { ok: false, reason: 'http', status: res.status, headers }
    let text: string
    let body: unknown
    try {
      if (typeof (res as { text?: unknown }).text === 'function') {
        text = await res.text()
        body = JSON.parse(text)
      } else {
        body = await res.json()
        text = JSON.stringify(body)
      }
    } catch (e) {
      if (isTimeoutError(e)) {
        await this.stop(api, c, 'timeout')
        return { ok: false, reason: 'timeout', status: res.status, headers }
      }
      return { ok: false, reason: 'bad_json', status: res.status, headers }
    }
    if (key) {
      const row = { at: this.clock.now(), body: text }
      this.remember(key, row)
      try {
        await this.opts.store.putResult(key, api, String(req.label ?? '').slice(0, 200), text, row.at)
      } catch {
        /* 보관 쓰기 실패 — 결과는 그대로 쓴다 */
      }
    }
    return { ok: true, status: res.status, body, cached: false, headers }
  }
}

/* ---------- 저장소 ---------- */

/** 테스트용 메모리 저장소 */
export function memoryPhotoApiGateStore(): PhotoApiGateStore & {
  counters: Map<PhotoCapApi, PhotoApiCounter>
  results: Map<string, { at: number; body: string }>
} {
  const counters = new Map<PhotoCapApi, PhotoApiCounter>()
  const results = new Map<string, { at: number; body: string }>()
  return {
    counters,
    results,
    loadCounter: async (api) => (counters.has(api) ? { ...counters.get(api)! } : null),
    saveCounter: async (api, c) => void counters.set(api, { ...c }),
    getResult: async (key) => results.get(key) ?? null,
    putResult: async (key, _api, _label, body, at) => void results.set(key, { at, body }),
  }
}

type GalleryCacheRow = { imageUrls: string; fetchedAt: Date }
type GalleryCacheClient = {
  destinationGalleryCache: {
    findUnique(args: { where: { destinationName: string }; select: { imageUrls: true; fetchedAt: true } }): Promise<GalleryCacheRow | null>
    upsert(args: {
      where: { destinationName: string }
      update: { imageUrls: string; keywords: string; fetchedAt: Date }
      create: { destinationName: string; imageUrls: string; keywords: string; fetchedAt: Date }
    }): Promise<unknown>
  }
}

export const PHOTO_API_COUNTER_KEY_PREFIX = 'pgate1:cap:'
const STORE_TIMEOUT_MS = 5000

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('photo_api_gate_store_timeout')), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    )
  })
}

function parseCounter(raw: string): PhotoApiCounter | null {
  try {
    const j = JSON.parse(raw) as Partial<PhotoApiCounter>
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    return {
      hourStart: n(j.hourStart),
      hourCount: n(j.hourCount),
      dayStart: n(j.dayStart),
      dayCount: n(j.dayCount),
      lastCallAt: n(j.lastCallAt),
      stoppedUntil: n(j.stoppedUntil),
      stopReason: typeof j.stopReason === 'string' ? j.stopReason : null,
    }
  } catch {
    return null
  }
}

/**
 * 운영 저장소: 기존 `DestinationGalleryCache` 표(스키마 변경 0, 다른 코드가 쓰지 않는 표).
 *  - 횟수 행: destinationName = `pgate1:cap:<api>`, imageUrls = 횟수 JSON
 *  - 결과 행: destinationName = `pgate1:q:<api>:<해시>`, imageUrls = 응답 JSON 글, keywords = 검색어 설명, fetchedAt = 받은 시각
 */
export function prismaPhotoApiGateStore(client: GalleryCacheClient | (() => Promise<GalleryCacheClient>)): PhotoApiGateStore {
  const db = async () => (typeof client === 'function' ? await client() : client)
  return {
    loadCounter: (api) =>
      withTimeout(
        db().then(async (c) => {
          const row = await c.destinationGalleryCache.findUnique({
            where: { destinationName: `${PHOTO_API_COUNTER_KEY_PREFIX}${api}` },
            select: { imageUrls: true, fetchedAt: true },
          })
          return row ? parseCounter(row.imageUrls) : null
        }),
        STORE_TIMEOUT_MS,
      ),
    saveCounter: (api, counter) =>
      withTimeout(
        db().then(async (c) => {
          const name = `${PHOTO_API_COUNTER_KEY_PREFIX}${api}`
          const data = { imageUrls: JSON.stringify(counter), keywords: `photo-api-gate counter ${api}`, fetchedAt: new Date() }
          await c.destinationGalleryCache.upsert({ where: { destinationName: name }, update: data, create: { destinationName: name, ...data } })
        }),
        STORE_TIMEOUT_MS,
      ),
    getResult: (key) =>
      withTimeout(
        db().then(async (c) => {
          const row = await c.destinationGalleryCache.findUnique({ where: { destinationName: key }, select: { imageUrls: true, fetchedAt: true } })
          return row ? { at: row.fetchedAt.getTime(), body: row.imageUrls } : null
        }),
        STORE_TIMEOUT_MS,
      ),
    putResult: (key, api, label, body, at) =>
      withTimeout(
        db().then(async (c) => {
          const data = { imageUrls: body, keywords: `${api} ${label}`.trim().slice(0, 240), fetchedAt: new Date(at) }
          await c.destinationGalleryCache.upsert({ where: { destinationName: key }, update: data, create: { destinationName: key, ...data } })
        }),
        STORE_TIMEOUT_MS,
      ),
  }
}

const g = globalThis as unknown as { __btPhotoApiGate?: PhotoApiGate }

/** 운영 공용 관문(프로세스당 1개). */
export function sharedPhotoApiGate(): PhotoApiGate {
  return (g.__btPhotoApiGate ??= new PhotoApiGate({
    store: prismaPhotoApiGateStore(async () => (await import('@/lib/prisma')).prisma as unknown as GalleryCacheClient),
  }))
}

/** 테스트용: 공용 관문 비우기 */
export function __resetSharedPhotoApiGateForTest(): void {
  g.__btPhotoApiGate = undefined
}
