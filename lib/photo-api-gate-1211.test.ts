/**
 * REGRESSION-FREEZE[photo-api-gate-1211]: 외부 사진 검색 공통 관문 — 사장님 2026-12-11 15:00 원문
 * "Pexels는 계속 꺼 두고, 남은 사진 호출은 한 관문에 모아 간격·하루 상한 걸고 페이지 열 때는 안 부르게 고쳐".
 * 실제 네트워크 0 — 모든 전송은 목(vi.fn)이다.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  emptyCounter,
  kstDayWindowStart,
  memoryPhotoApiGateStore,
  PHOTO_API_CAPS,
  PHOTO_API_MIN_INTERVAL_MS,
  PHOTO_API_RESULT_TTL_MS,
  PHOTO_API_STOP_MS,
  PhotoApiGate,
  photoApiResultKey,
  prismaPhotoApiGateStore,
  stripSecretParams,
} from '@/lib/photo-api-gate'

const T0 = Date.parse('2026-12-11T15:10:00+09:00')
const PB = (q: string) => `https://pixabay.com/api/?key=SECRET&q=${encodeURIComponent(q)}`
const ok = (body: unknown = { hits: [] }) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

function rig(opts: { worker?: boolean; store?: ReturnType<typeof memoryPhotoApiGateStore> } = {}) {
  const clock = { t: T0, sleeps: [] as number[], now: () => clock.t, sleep: async (ms: number) => void (clock.sleeps.push(ms), (clock.t += ms)) }
  const store = opts.store ?? memoryPhotoApiGateStore()
  const gate = new PhotoApiGate({ store, clock, isWorker: () => opts.worker ?? true })
  return { clock, store, gate }
}
const req = (q: string, transport: typeof fetch) => ({ url: PB(q), cacheKey: stripSecretParams(PB(q)), label: q, transport })

describe('photo-api-gate-1211: 상수(줄이는 옵션 없음)', () => {
  it('간격 5초 이상·멈춤 1시간·보관 7~30일·상한은 공식 한도보다 크게 낮다', () => {
    expect(PHOTO_API_MIN_INTERVAL_MS).toBeGreaterThanOrEqual(5000)
    expect(PHOTO_API_STOP_MS).toBe(60 * 60 * 1000)
    expect(PHOTO_API_RESULT_TTL_MS).toBeGreaterThanOrEqual(7 * 24 * 3600 * 1000)
    expect(PHOTO_API_RESULT_TTL_MS).toBeLessThanOrEqual(30 * 24 * 3600 * 1000)
    // Pixabay 공식 60초 100번 = 시간 6000, Openverse 익명 200/일, Wikimedia 200/분
    expect(PHOTO_API_CAPS.pixabay.perHour).toBeLessThanOrEqual(6000 / 10)
    expect(PHOTO_API_CAPS.openverse.perDay).toBeLessThan(200)
    expect(PHOTO_API_CAPS.wikimedia.perHour).toBeLessThan(200 * 60 / 10)
    expect(Object.isFrozen(PHOTO_API_CAPS) || PHOTO_API_CAPS.pixabay.perDay > 0).toBe(true)
  })
})

describe('photo-api-gate-1211: worker 만', () => {
  it('web(worker 아님)은 전송하지 않고 not_worker', async () => {
    const { gate } = rig({ worker: false })
    const f = vi.fn(async () => ok())
    const r = await gate.fetchJson('pixabay', req('blue mosque', f as never))
    expect(r).toMatchObject({ ok: false, reason: 'not_worker' })
    expect(f).not.toHaveBeenCalled()
    expect(gate.blockedReason('pixabay')).toBe('not_worker')
  })
  it('기본 역할은 BONGTOUR_INSTRUMENTATION_ROLE·RAILWAY_SERVICE_NAME 로 정한다(vitest = web → 거절)', async () => {
    const gate = new PhotoApiGate({ store: memoryPhotoApiGateStore() })
    const f = vi.fn(async () => ok())
    expect(await gate.fetchJson('openverse', { url: 'https://api.openverse.org/v1/images/?q=x', cacheKey: 'x', transport: f as never })).toMatchObject({ reason: 'not_worker' })
    expect(f).not.toHaveBeenCalled()
  })
  it('API 에 맞지 않는 호스트는 거절', async () => {
    const { gate } = rig()
    const f = vi.fn(async () => ok())
    expect(await gate.fetchJson('pixabay', { url: 'https://api.pexels.com/v1/search?query=x', transport: f as never })).toMatchObject({ reason: 'host_not_allowed' })
    expect(f).not.toHaveBeenCalled()
  })
})

describe('photo-api-gate-1211: 동시 1·5초 간격·재시도 0·즉시 멈춤', () => {
  it('동시에 불러도 한 번에 하나씩, 호출 사이 5초', async () => {
    const { gate, clock } = rig()
    let inFlight = 0
    let max = 0
    const at: number[] = []
    const f = vi.fn(async () => {
      inFlight++
      max = Math.max(max, inFlight)
      at.push(clock.t)
      await Promise.resolve()
      inFlight--
      return ok()
    })
    await Promise.all(['a', 'b', 'c'].map((q) => gate.fetchJson('pixabay', req(q, f as never))))
    expect(f).toHaveBeenCalledTimes(3)
    expect(max).toBe(1)
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(PHOTO_API_MIN_INTERVAL_MS)
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(PHOTO_API_MIN_INTERVAL_MS)
  })
  for (const status of [403, 429]) {
    it(`${status} 이면 다시 부르지 않고 1시간 멈춤(저장)`, async () => {
      const { gate, clock, store } = rig()
      const f = vi.fn(async () => new Response('{}', { status }))
      expect(await gate.fetchJson('pixabay', req('a', f as never))).toMatchObject({ ok: false, status })
      expect(await gate.fetchJson('pixabay', req('b', f as never))).toMatchObject({ ok: false, reason: 'stopped' })
      expect(f).toHaveBeenCalledTimes(1)
      expect(store.counters.get('pixabay')!.stoppedUntil).toBe(clock.t + PHOTO_API_STOP_MS)
      clock.t += PHOTO_API_STOP_MS + 1
      f.mockImplementation(async () => ok())
      expect(await gate.fetchJson('pixabay', req('c', f as never))).toMatchObject({ ok: true })
    })
  }
  it('시간초과·네트워크 오류도 즉시 멈춤, 재시도 0', async () => {
    const { gate } = rig()
    const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' })
    const f = vi.fn(async () => Promise.reject(timeout))
    expect(await gate.fetchJson('openverse', { url: 'https://api.openverse.org/v1/images/?q=a', cacheKey: 'a', transport: f as never })).toMatchObject({ ok: false, reason: 'timeout' })
    expect(await gate.fetchJson('openverse', { url: 'https://api.openverse.org/v1/images/?q=b', cacheKey: 'b', transport: f as never })).toMatchObject({ reason: 'stopped' })
    expect(f).toHaveBeenCalledTimes(1)
    const g2 = rig().gate
    const n = vi.fn(async () => Promise.reject(new TypeError('fetch failed')))
    expect(await g2.fetchJson('wikimedia', { url: 'https://commons.wikimedia.org/w/api.php?x=1', cacheKey: 'x', transport: n as never })).toMatchObject({ reason: 'network' })
    expect(g2.blockedReason('wikimedia')).toBe('stopped')
    expect(n).toHaveBeenCalledTimes(1)
  })
  it('한 API 가 멈춰도 다른 API 는 따로 센다', async () => {
    const { gate } = rig()
    await gate.fetchJson('pixabay', req('a', vi.fn(async () => new Response('{}', { status: 429 })) as never))
    expect(gate.blockedReason('pixabay')).toBe('stopped')
    expect(gate.blockedReason('openverse')).toBeNull()
  })
})

describe('photo-api-gate-1211: 시간·하루 상한(재시작해도 유지)', () => {
  it('시간 상한에 닿으면 다음 정시까지 부르지 않는다', async () => {
    const { gate, clock } = rig()
    clock.t = Date.parse('2026-12-11T15:00:00+09:00')
    const f = vi.fn(async () => ok())
    const cap = PHOTO_API_CAPS.openverse.perHour
    for (let i = 0; i < cap; i++) {
      expect(await gate.fetchJson('openverse', { url: `https://api.openverse.org/v1/images/?q=q${i}`, cacheKey: `q${i}`, transport: f as never })).toMatchObject({ ok: true })
    }
    const r = await gate.fetchJson('openverse', { url: 'https://api.openverse.org/v1/images/?q=over', cacheKey: 'over', transport: f as never })
    expect(r).toMatchObject({ ok: false, reason: 'hour_cap' })
    expect(f).toHaveBeenCalledTimes(cap)
    if (!r.ok) expect(r.retryAtMs).toBe(Date.parse('2026-12-11T16:00:00+09:00'))
    clock.t = Date.parse('2026-12-11T16:00:01+09:00')
    expect(await gate.fetchJson('openverse', { url: 'https://api.openverse.org/v1/images/?q=next', cacheKey: 'next', transport: f as never })).toMatchObject({ ok: true })
  })
  it('하루 상한은 KST 자정에 풀린다, 재시작(새 관문)해도 저장된 횟수를 이어 센다', async () => {
    const store = memoryPhotoApiGateStore()
    const day = kstDayWindowStart(T0)
    store.counters.set('wikimedia', { ...emptyCounter(), dayStart: day, dayCount: PHOTO_API_CAPS.wikimedia.perDay, hourStart: 0, hourCount: 0 })
    const { gate, clock } = rig({ store }) // 재시작 흉내: 메모리 0, 저장소만 있음
    const f = vi.fn(async () => ok({ query: { pages: {} } }))
    expect(await gate.fetchJson('wikimedia', { url: 'https://commons.wikimedia.org/w/api.php?q=a', cacheKey: 'a', transport: f as never })).toMatchObject({ reason: 'day_cap' })
    expect(f).not.toHaveBeenCalled()
    clock.t = day + 24 * 3600 * 1000 + 1000
    expect(await gate.fetchJson('wikimedia', { url: 'https://commons.wikimedia.org/w/api.php?q=a', cacheKey: 'a', transport: f as never })).toMatchObject({ ok: true })
    expect(store.counters.get('wikimedia')!.dayCount).toBe(1)
  })
  it('부르기 전에 횟수를 저장하고, 저장소를 못 쓰면 부르지 않는다(fail-closed)', async () => {
    const store = memoryPhotoApiGateStore()
    const broken = { ...store, saveCounter: async () => Promise.reject(new Error('db down')) }
    const g = new PhotoApiGate({ store: broken, clock: { now: () => T0, sleep: async () => {} }, isWorker: () => true })
    const f = vi.fn(async () => ok())
    expect(await g.fetchJson('pixabay', req('a', f as never))).toMatchObject({ reason: 'cap_store_unavailable' })
    const unreadable = { ...store, loadCounter: async () => Promise.reject(new Error('db down')) }
    const g2 = new PhotoApiGate({ store: unreadable, clock: { now: () => T0, sleep: async () => {} }, isWorker: () => true })
    expect(await g2.fetchJson('pixabay', req('b', f as never))).toMatchObject({ reason: 'cap_store_unavailable' })
    expect(f).not.toHaveBeenCalled()
  })
})

describe('photo-api-gate-1211: 결과 보관(빈 결과 포함, 14일)', () => {
  it('빈 결과도 보관해 같은 검색은 다시 부르지 않는다 — 재시작 뒤에도(저장소)·web 에서도(보관 읽기만)', async () => {
    const store = memoryPhotoApiGateStore()
    const a = rig({ store })
    const f = vi.fn(async () => ok({ hits: [] }))
    expect(await a.gate.fetchJson('pixabay', req('Nowhere Rock', f as never))).toMatchObject({ ok: true, cached: false, body: { hits: [] } })
    const b = rig({ store }) // 재시작
    expect(await b.gate.fetchJson('pixabay', req('Nowhere Rock', f as never))).toMatchObject({ ok: true, cached: true, body: { hits: [] } })
    const web = rig({ store, worker: false })
    expect(await web.gate.fetchJson('pixabay', req('Nowhere Rock', f as never))).toMatchObject({ ok: true, cached: true })
    expect(f).toHaveBeenCalledTimes(1)
    b.clock.t += PHOTO_API_RESULT_TTL_MS + 1
    await b.gate.fetchJson('pixabay', req('Nowhere Rock', f as never))
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('보관 키·행에는 키 파라미터가 없다', async () => {
    const { gate, store } = rig()
    await gate.fetchJson('pixabay', req('x', vi.fn(async () => ok()) as never))
    expect(stripSecretParams(PB('x'))).not.toContain('SECRET')
    expect([...store.results.keys()][0]).toBe(photoApiResultKey('pixabay', stripSecretParams(PB('x'))))
    expect(JSON.stringify([...store.results.values()])).not.toContain('SECRET')
  })
  it('실패 응답(4xx·5xx)은 보관하지 않는다', async () => {
    const { gate, store } = rig()
    await gate.fetchJson('pixabay', req('x', vi.fn(async () => new Response('{}', { status: 500 })) as never))
    expect(store.results.size).toBe(0)
  })
})

describe('photo-api-gate-1211: 운영 저장소는 기존 DestinationGalleryCache 표(스키마 변경 0)', () => {
  it('횟수·결과 행을 destinationName 키로 upsert/findUnique 한다', async () => {
    const rows = new Map<string, { imageUrls: string; keywords: string; fetchedAt: Date }>()
    const client = {
      destinationGalleryCache: {
        findUnique: async ({ where }: { where: { destinationName: string } }) => rows.get(where.destinationName) ?? null,
        upsert: async ({ where, update, create }: { where: { destinationName: string }; update: never; create: { imageUrls: string; keywords: string; fetchedAt: Date } }) => {
          rows.set(where.destinationName, rows.has(where.destinationName) ? { ...rows.get(where.destinationName)!, ...(update as object) } : create)
        },
      },
    }
    const store = prismaPhotoApiGateStore(client as never)
    const g = new PhotoApiGate({ store, clock: { now: () => T0, sleep: async () => {} }, isWorker: () => true })
    await g.fetchJson('pixabay', req('x', vi.fn(async () => ok({ hits: [] })) as never))
    expect(rows.has('pgate1:cap:pixabay')).toBe(true)
    expect(JSON.parse(rows.get('pgate1:cap:pixabay')!.imageUrls)).toMatchObject({ hourCount: 1, dayCount: 1 })
    expect([...rows.keys()].some((k) => k.startsWith('pgate1:q:pixabay:'))).toBe(true)
  })
})
