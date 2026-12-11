/**
 * 공급사 요청 관문 — 사장님 2026-12-12 08:42 「코드로 같은실수 안나오게해야지」「교정하라고」.
 * (12/12 08:11~08:13 로컬 회귀검사 --tier all 이 verify:register-facts-live 로 공급사에 실제 요청을 보낸 일)
 *
 * 공급사 호스트(아래 목록과 그 하위 도메인)로 가는 요청은 worker 의 02:00 정기 수집 창 안에서만 나간다.
 *  - 정기 창 표시는 환경변수가 아니라 코드 문맥(AsyncLocalStorage)이다. 문맥을 여는 곳은 02:00 cron 진입점
 *    (lib/instrumentation-price-window-0200-cron.ts) 한 곳뿐이고, 다른 파일이 열면 freeze 테스트가 실패한다.
 *  - 문맥이 없으면 소켓·fetch 를 만들기 전에 SupplierRequestBlockedError 를 던지고 이유를 출력한다(fail closed).
 *  - 덮는 길: 전역 fetch, node:http / node:https 의 request·get(axios 등 포함), 브라우저(playwright) 실행 직전 확인.
 *  - 이 모듈을 import 하면 바로 설치된다(한 번만). 설치하는 곳: instrumentation.ts, scripts/load-env-for-scripts.ts,
 *    공급사 코드를 쓰는 scripts, vitest setup.
 * REGRESSION-FREEZE[supplier-request-gate-1212]: manifest
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import http from 'node:http'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'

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

/**
 * 사장님이 따로 승인한 1회성 작업 허용 목록 — 지금은 비어 있다.
 * 넣을 때는 작업 이름 + 사장님 승인 원문·시각을 주석으로 같이 적고, 그 작업 진입점에서 runInSupplierRegularJob(이름, …) 으로 연다.
 * (예: 5분 cron 재수집 lib/parse2/recollect/trigger-1207-modetour-content.ts 는 승인 전이라 막힌다)
 */
export const SUPPLIER_APPROVED_ONE_OFF_JOBS: readonly string[] = []

export function isAllowedSupplierJob(job: string): boolean {
  return job === SUPPLIER_REGULAR_JOB || SUPPLIER_APPROVED_ONE_OFF_JOBS.includes(job)
}

type GateContext = { job: string; startedAt: number }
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

/** 지금 02:00 정기 창 문맥 안인지 */
export function insideSupplierRegularJob(): boolean {
  const job = store.getStore()?.job
  return typeof job === 'string' && isAllowedSupplierJob(job)
}

/**
 * 공급사 호스트면 02:00 정기 창 문맥이 있어야 한다. 없으면 이유를 출력하고 던진다(네트워크 I/O 전).
 * 공급사가 아닌 호스트는 그대로 통과.
 */
export function assertSupplierRequestAllowed(target: string | URL | null | undefined, via: string): void {
  const host = target instanceof URL ? target.hostname : typeof target === 'string' && /^[a-z]+:\/\//i.test(target) ? hostOfUrlLike(target) : target ?? null
  if (!isSupplierHost(host)) return
  if (insideSupplierRegularJob()) return
  const err = new SupplierRequestBlockedError(String(host), via)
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

const INSTALLED = Symbol.for('bongtour.supplierRequestGate.installed')

/** 전역 fetch·node:http(s) 에 관문을 건다(한 번만). */
export function installSupplierRequestGate(): void {
  const g = globalThis as unknown as Record<symbol, unknown>
  if (g[INSTALLED]) return
  g[INSTALLED] = true

  const origFetch = globalThis.fetch
  if (typeof origFetch === 'function') {
    const gatedFetch = function gatedFetch(this: unknown, input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) {
      try {
        assertSupplierRequestAllowed(hostOfUrlLike(input), 'fetch')
      } catch (e) {
        return Promise.reject(e)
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
      assertSupplierRequestAllowed(hostOfHttpArgs(args), `${name}.request`)
      return origRequest.apply(this, args)
    }
    m.get = function gatedGet(this: unknown, ...args: unknown[]) {
      assertSupplierRequestAllowed(hostOfHttpArgs(args), `${name}.get`)
      return origGet.apply(this, args)
    }
  }
  // `import { request } from 'node:https'` 같은 이름 import 에도 반영
  syncBuiltinESMExports()
}

installSupplierRequestGate()
