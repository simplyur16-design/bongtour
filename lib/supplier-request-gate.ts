/**
 * 공급사 요청 관문 — 사장님 2026-12-12 08:42 「코드로 같은실수 안나오게해야지」「교정하라고」.
 * (12/12 08:11~08:13 로컬 회귀검사 --tier all 이 verify:register-facts-live 로 공급사에 실제 요청을 보낸 일)
 *
 * 공급사 호스트(아래 목록과 그 하위 도메인)로 가는 요청은 worker 의 02:00 정기 수집 창 안에서만 나간다.
 *  - 정기 창 표시는 환경변수가 아니라 코드 문맥(AsyncLocalStorage)이다. 문맥을 여는 곳은 02:00 cron 진입점
 *    (lib/instrumentation-price-window-0200-cron.ts) 한 곳뿐이고, 다른 파일이 열면 freeze 테스트가 실패한다.
 *  - 문맥이 없으면 소켓·fetch 를 만들기 전에 SupplierRequestBlockedError 를 던지고 이유를 출력한다(fail closed).
 *  - 덮는 길: 전역 fetch, node:http / node:https 의 request·get(axios 등 포함), 브라우저(playwright) 실행 직전 확인.
 *  - 1회성 예외: SUPPLIER_APPROVED_ONE_OFF_JOBS(사장님 승인 원문·요청 키·대상·허용 URL 고정). 지금은 cmx6 재수집 1건뿐(2026-12-12 08:55).
 *  - 이 모듈을 import 하면 바로 설치된다(한 번만). 설치하는 곳: instrumentation.ts, scripts/load-env-for-scripts.ts,
 *    공급사 코드를 쓰는 scripts, vitest setup.
 * REGRESSION-FREEZE[supplier-request-gate-1212]: manifest
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import http from 'node:http'
import https from 'node:https'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import pathMod from 'node:path'

/** 공급사 호스트 — 이 도메인과 하위 도메인(www·api·img·cdn…) 전부 */
export const SUPPLIER_HOST_SUFFIXES = [
  'modetour.com',
  'modetour.co.kr',
  'hanatour.com',
  'ybtour.co.kr',
  'verygoodtour.com',
  'lottetour.com',
  'kyowontour.com',
  'naeiltour.co.kr',
  'hanjintravel.com',
] as const

/** 공급사 요청을 열 수 있는 정기 작업(02:00 정기 수집 창 하나) */
export const SUPPLIER_REGULAR_JOB = 'price-window-0200' as const
export type SupplierRegularJob = typeof SUPPLIER_REGULAR_JOB

/** 1회성 작업이 받을 대상(상품 1건 단위) */
export type SupplierOneOffTarget = { readonly code: string; readonly productId: string; readonly originUrl: string }
/** 사장님이 따로 승인한 1회성 작업 — 요청 키·대상·허용 URL 이 전부 코드에 고정된다 */
export type SupplierOneOffJob = {
  /** 실행 id(= 요청 행 `<job>:request` 의 앞부분) */
  readonly job: string
  readonly requestKey: string
  /** 사장님 승인 원문·시각 */
  readonly approval: string
  /** 이 작업이 받을 수 있는 대상(정확히 이것만) */
  readonly targets: readonly SupplierOneOffTarget[]
  /** 가격 단계 끔 여부(true 만 허용) */
  readonly priceStepOff: true
  /** 허용 호스트(정확히 일치) */
  readonly hosts: readonly string[]
  /** 요청 URL 에 반드시 들어가야 하는 조각(대상 상품 번호) — 하나라도 들어 있어야 통과 */
  readonly urlMustIncludeAny: readonly string[]
}

/**
 * 사장님이 따로 승인한 1회성 작업 허용 목록(이 목록 밖 작업은 02:00 정기 창 밖에서 전부 막힌다).
 * 넣을 때는 사장님 승인 원문·시각을 approval 에 적고, 진입점에서 runInApprovedOneOffSupplierJob(항목, 실행 설정, …) 으로 연다.
 * 다른 재수집 키(1207 content3·pidcheck 등)는 목록에 없어 막힌다.
 */
export const SUPPLIER_APPROVED_ONE_OFF_JOBS: readonly SupplierOneOffJob[] = [
  {
    job: 'parse2-recollect-1212-modetour-cmx6',
    requestKey: 'parse2-recollect-1212-modetour-cmx6:request',
    approval: '사장님 2026-12-12 08:55 KST(봉실장 전달) 「재수집 장치에 이 상품 1건 넣고 차단 예외로 허용해서 다시 읽어」',
    targets: [{ code: 'SWZQ18KE77', productId: 'cmx6ohrka1ynkrparrsb2kecs', originUrl: 'https://www.modetour.com/package/111108842' }],
    priceStepOff: true,
    hosts: ['b2c-api.modetour.com'],
    urlMustIncludeAny: ['productNo=111108842'],
  },
]

/** 실행 설정이 허용 목록 항목과 정확히 같은지(요청 키·대상 1건·가격 단계 끔) */
export function findApprovedOneOffJob(run: {
  runId: string
  requestKey: string
  targets: readonly SupplierOneOffTarget[]
  priceCheckCode: string
  priceTarget?: unknown
}): SupplierOneOffJob | null {
  const e = SUPPLIER_APPROVED_ONE_OFF_JOBS.find((j) => j.job === run.runId)
  if (!e) return null
  if (run.requestKey !== e.requestKey) return null
  if (run.priceCheckCode !== '' || run.priceTarget != null) return null
  if (run.targets.length !== e.targets.length) return null
  const same = e.targets.every((t, i) => {
    const r = run.targets[i]
    return !!r && r.code === t.code && r.productId === t.productId && r.originUrl === t.originUrl
  })
  return same ? e : null
}

export function isAllowedSupplierJob(job: string): boolean {
  return job === SUPPLIER_REGULAR_JOB
}

type GateContext = { job: string; startedAt: number; oneOff?: SupplierOneOffJob }
const store = new AsyncLocalStorage<GateContext>()

export class SupplierRequestBlockedError extends Error {
  readonly host: string
  readonly via: string
  constructor(host: string, via: string) {
    super(`supplier request blocked: outside 02:00 regular job (${via} → ${host})`)
    this.name = 'SupplierRequestBlockedError'
    this.host = host
    this.via = via
  }
}

export function isSupplierHost(host: string | null | undefined): boolean {
  const h = String(host ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
  if (!h) return false
  return SUPPLIER_HOST_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`))
}

function hostOfUrlLike(u: unknown): string | null {
  try {
    if (u == null) return null
    if (typeof u === 'string') return new URL(u).hostname
    if (u instanceof URL) return u.hostname
    const o = u as { url?: unknown; href?: unknown }
    if (typeof o.url === 'string') return new URL(o.url).hostname
    if (typeof o.href === 'string') return new URL(o.href).hostname
  } catch {
    return null
  }
  return null
}

/** fetch 입력 → 전체 URL(호스트만 알면 null) */
function urlOfUrlLike(u: unknown): string | null {
  try {
    if (typeof u === 'string') return new URL(u).href
    if (u instanceof URL) return u.href
    const o = u as { url?: unknown; href?: unknown } | null
    if (o && typeof o.url === 'string') return new URL(o.url).href
    if (o && typeof o.href === 'string') return new URL(o.href).href
  } catch {
    return null
  }
  return null
}

/** node:http(s).request/get 인자 → 전체 URL(가능할 때). 관문 판정용 */
export function targetOfHttpArgs(args: readonly unknown[], scheme: 'http' | 'https'): string | null {
  const host = hostOfHttpArgs(args)
  if (!host) return null
  const [a, b] = args
  const opts = (a && typeof a === 'object' && !(a instanceof URL) ? a : b && typeof b === 'object' && !(b instanceof URL) ? b : null) as { path?: unknown } | null
  if (typeof a === 'string' || a instanceof URL) {
    const base = urlOfUrlLike(a)
    if (base && !(opts && typeof opts.path === 'string')) return base
  }
  const path = opts && typeof opts.path === 'string' ? opts.path : '/'
  return `${scheme}://${host.replace(/:\d+$/, '')}${path.startsWith('/') ? path : `/${path}`}`
}

/** node:http(s).request/get 인자 → 호스트 */
export function hostOfHttpArgs(args: readonly unknown[]): string | null {
  const [a, b] = args
  const fromOpts = (o: unknown): string | null => {
    if (!o || typeof o !== 'object' || o instanceof URL) return null
    const r = o as { hostname?: unknown; host?: unknown }
    if (typeof r.hostname === 'string' && r.hostname) return r.hostname
    if (typeof r.host === 'string' && r.host) return r.host
    return null
  }
  if (typeof a === 'string' || a instanceof URL) return fromOpts(b) ?? hostOfUrlLike(a)
  return fromOpts(a)
}

// ── 02:00 창이 띄운 자식 프로세스(실시간 검사 스크립트 등) ──
// 환경변수 하나로는 열리지 않는다: 부모가 02:00 문맥 안에서만 만드는 1회용 표(임의 32바이트)의 해시 이름 파일이
// 임시 폴더에 있고 만료 전이어야 한다. 부모는 자식이 끝나면 표 파일을 지운다.
export const SUPPLIER_CHILD_TICKET_ENV = 'BONGTOUR_SUPPLIER_WINDOW_TICKET'
const TICKET_DIR = pathMod.join(os.tmpdir(), 'bongtour-supplier-window-tickets')
/** 자식 프로세스 공급사 요청 속도: 동시 1, 요청 사이 5초 이상(줄이는 옵션 없음) */
export const SUPPLIER_CHILD_MIN_GAP_MS = 5_000
/** 자식이 403·429·빈 응답으로 멈출 때 쓰는 종료코드(부모는 남은 검사를 돌리지 않는다) */
export const SUPPLIER_CHILD_STOP_EXIT_CODE = 97
const ticketPath = (token: string) => pathMod.join(TICKET_DIR, createHash('sha256').update(token).digest('hex'))
type Ticket = { job: string; expiresAt: number; stopFile: string }
let inheritedTicket: Ticket | null = null

function readInheritedTicket(): Ticket | null {
  const token = process.env[SUPPLIER_CHILD_TICKET_ENV]
  if (!token || token.length < 32) return null
  try {
    const t = JSON.parse(fs.readFileSync(ticketPath(token), 'utf8')) as Ticket
    if (t.job !== SUPPLIER_REGULAR_JOB || !(t.expiresAt > Date.now())) return null
    return t
  } catch {
    return null
  }
}

/**
 * 02:00 정기 창 문맥 안에서만: 자식 프로세스에 넘길 1회용 표를 만든다. 표 파일은 cleanup 으로 지운다.
 * stopped() 는 자식이 403·429·빈 응답으로 멈췄는지.
 */
export function issueSupplierChildTicket(ttlMs: number): { env: Record<string, string>; cleanup: () => void; stopped: () => string | null } {
  if (!insideSupplierRegularJob()) throw new SupplierRequestBlockedError('child-process', 'issueSupplierChildTicket')
  const token = randomBytes(32).toString('hex')
  fs.mkdirSync(TICKET_DIR, { recursive: true, mode: 0o700 })
  const file = ticketPath(token)
  const stopFile = `${file}.stop`
  fs.writeFileSync(file, JSON.stringify({ job: SUPPLIER_REGULAR_JOB, expiresAt: Date.now() + ttlMs, stopFile } satisfies Ticket), { mode: 0o600 })
  return {
    env: { [SUPPLIER_CHILD_TICKET_ENV]: token },
    cleanup: () => {
      for (const f of [file, stopFile]) fs.rmSync(f, { force: true })
    },
    stopped: () => {
      try {
        return fs.readFileSync(stopFile, 'utf8').slice(0, 300)
      } catch {
        return null
      }
    },
  }
}

/** 지금 02:00 정기 창 문맥 안인지(02:00 창이 띄운 자식 프로세스 포함) */
export function insideSupplierRegularJob(): boolean {
  if (inheritedTicket && inheritedTicket.expiresAt > Date.now()) return true
  const ctx = store.getStore()
  return !!ctx && !ctx.oneOff && isAllowedSupplierJob(ctx.job)
}

/** 승인된 1회성 작업 문맥이면 그 항목(호스트·대상 URL 까지 맞을 때만 요청 허용) */
function oneOffAllows(host: string, url: string | null): boolean {
  const ctx = store.getStore()
  const e = ctx?.oneOff
  if (!e || !SUPPLIER_APPROVED_ONE_OFF_JOBS.includes(e)) return false
  const h = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
  if (!e.hosts.includes(h)) return false
  return !!url && e.urlMustIncludeAny.some((frag) => url.includes(frag))
}

/**
 * 공급사 호스트면 02:00 정기 창 문맥이 있어야 한다. 없으면 이유를 출력하고 던진다(네트워크 I/O 전).
 * 공급사가 아닌 호스트는 그대로 통과.
 */
export function assertSupplierRequestAllowed(target: string | URL | null | undefined, via: string): void {
  const url = target instanceof URL ? target.href : typeof target === 'string' && /^[a-z]+:\/\//i.test(target) ? target : null
  const host = target instanceof URL ? target.hostname : url ? hostOfUrlLike(url) : (target as string | null | undefined) ?? null
  if (!isSupplierHost(host)) return
  if (insideSupplierRegularJob()) return
  if (oneOffAllows(String(host), url)) return
  const err = new SupplierRequestBlockedError(String(host), via)
  console.error(`[supplier-request-gate] ${err.message}`)
  throw err
}

/**
 * 공급사에 요청하는 파이썬·브라우저 자식 프로세스를 띄우기 직전 확인(Node 관문이 자식 안 요청은 못 보므로 띄우는 곳에서 막는다).
 * 02:00 정기 창 문맥(또는 그 창이 띄운 자식) 밖이면 이유를 출력하고 던진다.
 */
export function assertSupplierSpawnAllowed(via: string): void {
  if (insideSupplierRegularJob()) return
  const err = new SupplierRequestBlockedError('child-process', via)
  console.error(`[supplier-request-gate] ${err.message}`)
  throw err
}

/**
 * 02:00 정기 수집 창 문맥을 연다. 부르는 곳은 lib/instrumentation-price-window-0200-cron.ts 의 02:00 cron 틱뿐이다
 * (freeze 테스트 lib/supplier-request-gate-1212.test.ts 가 다른 호출을 막는다).
 */
export function runInSupplierRegularJob<T>(job: string, fn: () => Promise<T>): Promise<T> {
  if (!isAllowedSupplierJob(job)) throw new Error(`supplier job not allowed: ${String(job)} (02:00 정기 창 또는 승인 목록만)`)
  return store.run({ job, startedAt: Date.now() }, fn)
}

/**
 * 승인된 1회성 작업 문맥을 연다. 실행 설정이 허용 목록 항목과 정확히 같아야 하고(요청 키·대상·가격 단계 끔),
 * 문맥 안에서도 그 항목의 호스트·대상 상품 번호가 든 URL 만 나간다. 부르는 곳은
 * lib/parse2/recollect/trigger-1207-modetour-content.ts 한 곳(freeze 테스트).
 */
export function runInApprovedOneOffSupplierJob<T>(
  run: Parameters<typeof findApprovedOneOffJob>[0],
  fn: () => Promise<T>,
): Promise<T> {
  const e = findApprovedOneOffJob(run)
  if (!e) throw new Error(`supplier job not allowed: ${String(run.runId)} (02:00 정기 창 또는 승인 목록만)`)
  return store.run({ job: e.job, startedAt: Date.now(), oneOff: e }, fn)
}

const INSTALLED = Symbol.for('bongtour.supplierRequestGate.installed')

/** 전역 fetch·node:http(s) 에 관문을 건다(한 번만). */
export function installSupplierRequestGate(): void {
  const g = globalThis as unknown as Record<symbol, unknown>
  if (g[INSTALLED]) return
  g[INSTALLED] = true

  inheritedTicket = readInheritedTicket()
  const origFetch = globalThis.fetch
  // 02:00 창이 띄운 자식이면 공급사 요청을 한 줄로 세우고(동시 1) 5초 이상 띄우며, 403·429·빈 응답이면 표시를 남기고 바로 끝낸다(재시도 0)
  let childChain: Promise<unknown> = Promise.resolve()
  let childLastAt = 0
  const childStop = (why: string): never => {
    const t = inheritedTicket
    if (t) {
      try {
        fs.writeFileSync(t.stopFile, why)
      } catch {
        /* 종료코드로도 알린다 */
      }
    }
    console.error(`[supplier-request-gate] child stop: ${why}`)
    process.exit(SUPPLIER_CHILD_STOP_EXIT_CODE)
  }
  const pacedChildFetch = (input: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1], host: string): Promise<Response> => {
    const run = async () => {
      const wait = childLastAt + SUPPLIER_CHILD_MIN_GAP_MS - Date.now()
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      childLastAt = Date.now()
      const res = await origFetch.call(globalThis, input, init)
      if (res.status === 403 || res.status === 429) childStop(`${res.status} ${host}`)
      if (res.status === 200) {
        const body = await res.clone().text().catch(() => 'x')
        if (body.trim().length === 0) childStop(`empty 200 ${host}`)
      }
      return res
    }
    const p = childChain.then(run, run)
    childChain = p.catch(() => undefined)
    return p
  }
  if (typeof origFetch === 'function') {
    const gatedFetch = function gatedFetch(this: unknown, input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) {
      try {
        assertSupplierRequestAllowed(urlOfUrlLike(input) ?? hostOfUrlLike(input), 'fetch')
      } catch (e) {
        return Promise.reject(e)
      }
      if (inheritedTicket) {
        const host = hostOfUrlLike(input)
        if (host && isSupplierHost(host)) return pacedChildFetch(input, init, host)
      }
      return origFetch.call(this ?? globalThis, input, init)
    } as typeof fetch
    globalThis.fetch = gatedFetch
  }

  for (const [mod, name] of [
    [http, 'http'],
    [https, 'https'],
  ] as const) {
    const m = mod as unknown as Record<'request' | 'get', (...a: unknown[]) => unknown>
    const origRequest = m.request
    const origGet = m.get
    m.request = function gatedRequest(this: unknown, ...args: unknown[]) {
      assertSupplierRequestAllowed(targetOfHttpArgs(args, name), `${name}.request`)
      // 자식 프로세스에서는 공급사 요청을 fetch(속도 조절)로만 — node:http(s) 직접은 막는다
      if (inheritedTicket && isSupplierHost(hostOfHttpArgs(args))) throw new SupplierRequestBlockedError(String(hostOfHttpArgs(args)), `${name}.request(02:00 자식: fetch 만 허용)`)
      return origRequest.apply(this, args)
    }
    m.get = function gatedGet(this: unknown, ...args: unknown[]) {
      assertSupplierRequestAllowed(targetOfHttpArgs(args, name), `${name}.get`)
      // 자식 프로세스에서는 공급사 요청을 fetch(속도 조절)로만 — node:http(s) 직접은 막는다
      if (inheritedTicket && isSupplierHost(hostOfHttpArgs(args))) throw new SupplierRequestBlockedError(String(hostOfHttpArgs(args)), `${name}.get(02:00 자식: fetch 만 허용)`)
      return origGet.apply(this, args)
    }
  }
  // `import { request } from 'node:https'` 같은 이름 import 에도 반영
  syncBuiltinESMExports()
}

installSupplierRequestGate()
