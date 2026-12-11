/**
 * REGRESSION-FREEZE[pexels-cap-1211]: 사장님 2026-12-11 18:46~18:47 원문 "Pexels에도 하루·시간당 상한 넣고 병합해",
 * "Pexels 상한 시간 100, 하루 500" — Pixabay 와 같은 방식(DestinationGalleryCache 의 pgate1:cap:pexels 행, 부르기 전에 셈,
 * 저장 못 하면 안 부름, 하루 창 = KST 자정). 12/21 날짜 일시중지·기존 Pexels 관문은 그대로. 실제 네트워크 0(목).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyCounter, kstDayWindowStart, memoryPhotoApiGateStore, PHOTO_API_CAPS, PhotoApiGate, prismaPhotoApiGateStore } from '@/lib/photo-api-gate'
import { pexelsSearch, resetPexelsSearchCacheForTest } from '@/lib/pexels-service'
import { fetchOnePhotoUrl } from '@/lib/pexels'
import { PexelsCallGuard } from '@/lib/register-photo-stock-rate-guard'

const T0 = Date.parse('2026-12-21T09:00:00+09:00')
const okPexels = (id = 1) =>
  new Response(JSON.stringify({ photos: [{ id, width: 4000, height: 2600, url: `https://www.pexels.com/photo/x-${id}/`, photographer: 'P', alt: 'x', src: { original: `https://images.pexels.com/photos/${id}/x.jpeg` } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json', 'x-ratelimit-remaining': '19000' },
  })

function capGate(store = memoryPhotoApiGateStore(), clock = { t: T0 }) {
  return { store, clock, gate: new PhotoApiGate({ store, clock: { now: () => clock.t, sleep: async (ms) => void (clock.t += ms) }, isWorker: () => false }) }
}

afterEach(() => {
  vi.restoreAllMocks()
  resetPexelsSearchCacheForTest()
})

describe('pexels-cap-1211: 상한 숫자', () => {
  it('Pexels 시간 100 · 하루 500 (Pixabay 와 같은 값)', () => {
    expect(PHOTO_API_CAPS.pexels).toEqual({ perHour: 100, perDay: 500 })
    expect(PHOTO_API_CAPS.pexels).toEqual(PHOTO_API_CAPS.pixabay)
  })
})

describe('pexels-cap-1211: countCall(pexels)', () => {
  it('시간 100번째까지 허용, 101번째는 hour_cap, 다음 정시에 풀린다', async () => {
    const { gate, clock } = capGate(undefined, { t: Date.parse('2026-12-21T10:00:00+09:00') })
    for (let i = 0; i < 100; i++) expect((await gate.countCall('pexels')).ok).toBe(true)
    const r = await gate.countCall('pexels')
    expect(r).toMatchObject({ ok: false, reason: 'hour_cap', retryAtMs: Date.parse('2026-12-21T11:00:00+09:00') })
    clock.t = Date.parse('2026-12-21T11:00:00+09:00')
    expect(await gate.countCall('pexels')).toMatchObject({ ok: true, hourCount: 1, dayCount: 101 })
  })
  it('하루 500번에 닿으면 day_cap, KST 자정에 풀린다', async () => {
    const { gate, clock } = capGate(undefined, { t: Date.parse('2026-12-21T00:30:00+09:00') })
    let ok = 0
    for (let h = 0; h < 6; h++) {
      clock.t = Date.parse('2026-12-21T00:30:00+09:00') + h * 3600_000
      for (let i = 0; i < 100; i++) if ((await gate.countCall('pexels')).ok) ok++
    }
    expect(ok).toBe(500)
    const r = await gate.countCall('pexels')
    expect(r).toMatchObject({ ok: false, reason: 'day_cap', retryAtMs: Date.parse('2026-12-22T00:00:00+09:00') })
    clock.t = Date.parse('2026-12-21T23:59:59+09:00')
    expect((await gate.countCall('pexels')).ok).toBe(false)
    clock.t = Date.parse('2026-12-22T00:00:01+09:00')
    expect(await gate.countCall('pexels')).toMatchObject({ ok: true, dayCount: 1 })
  })
  it('재시작(새 관문)해도 저장된 횟수를 이어 센다', async () => {
    const store = memoryPhotoApiGateStore()
    store.counters.set('pexels', { ...emptyCounter(), dayStart: kstDayWindowStart(T0), dayCount: 500 })
    const { gate } = capGate(store)
    expect(await gate.countCall('pexels')).toMatchObject({ ok: false, reason: 'day_cap' })
    const a = capGate(memoryPhotoApiGateStore())
    await a.gate.countCall('pexels')
    await a.gate.countCall('pexels')
    const b = capGate(a.store, a.clock) // 재시작
    expect(await b.gate.countCall('pexels')).toMatchObject({ ok: true, hourCount: 3, dayCount: 3 })
  })
  it('저장 못 하거나 읽지 못하면 세지 않고 거절(fail-closed)', async () => {
    const store = memoryPhotoApiGateStore()
    const noSave = new PhotoApiGate({ store: { ...store, saveCounter: async () => Promise.reject(new Error('db')) }, clock: { now: () => T0, sleep: async () => {} } })
    expect(await noSave.countCall('pexels')).toMatchObject({ ok: false, reason: 'cap_store_unavailable' })
    const noLoad = new PhotoApiGate({ store: { ...store, loadCounter: async () => Promise.reject(new Error('db')) }, clock: { now: () => T0, sleep: async () => {} } })
    expect(await noLoad.countCall('pexels')).toMatchObject({ ok: false, reason: 'cap_store_unavailable' })
  })
  it('동시에 불러도 한 줄로 세어 100을 넘지 않는다', async () => {
    const { gate } = capGate()
    const rs = await Promise.all(Array.from({ length: 130 }, () => gate.countCall('pexels')))
    expect(rs.filter((r) => r.ok)).toHaveLength(100)
  })
  it('운영 저장소: DestinationGalleryCache 의 pgate1:cap:pexels 행(스키마 변경 0)', async () => {
    const rows = new Map<string, { imageUrls: string; keywords: string; fetchedAt: Date }>()
    const client = {
      destinationGalleryCache: {
        findUnique: async ({ where }: { where: { destinationName: string } }) => rows.get(where.destinationName) ?? null,
        upsert: async ({ where, create, update }: { where: { destinationName: string }; create: { imageUrls: string; keywords: string; fetchedAt: Date }; update: object }) =>
          void rows.set(where.destinationName, rows.has(where.destinationName) ? { ...rows.get(where.destinationName)!, ...update } : create),
      },
    }
    const g = new PhotoApiGate({ store: prismaPhotoApiGateStore(client as never), clock: { now: () => T0, sleep: async () => {} } })
    expect((await g.countCall('pexels')).ok).toBe(true)
    expect(JSON.parse(rows.get('pgate1:cap:pexels')!.imageUrls)).toMatchObject({ hourCount: 1, dayCount: 1 })
    const g2 = new PhotoApiGate({ store: prismaPhotoApiGateStore(client as never), clock: { now: () => T0, sleep: async () => {} } })
    expect(await g2.countCall('pexels')).toMatchObject({ ok: true, hourCount: 2 })
  })
})

describe('pexels-cap-1211: Pexels 호출 경로는 상한을 지난다', () => {
  it('pexelsSearch: 상한에 닿으면 fetch 없이 pexels_stopped(다음 출처로), 보관 결과는 횟수를 쓰지 않는다', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const { gate, store } = capGate()
    const f = vi.fn(async () => okPexels())
    const deps = { apiKey: 'test-key-not-real', fetchImpl: f as never, guard: new PexelsCallGuard({ now: () => T0, sleep: async () => {} }, 0), now: () => T0, capGate: gate }
    for (let i = 0; i < 100; i++) expect(await pexelsSearch({ query: `place ${i}`, per_page: 5 }, deps)).toMatchObject({ photos: expect.any(Array) })
    expect(f).toHaveBeenCalledTimes(100)
    expect(await pexelsSearch({ query: 'place 0', per_page: 5 }, deps)).toMatchObject({ cached: true })
    expect(await pexelsSearch({ query: 'new place', per_page: 5 }, deps)).toEqual({ error: 'pexels_stopped' })
    expect(f).toHaveBeenCalledTimes(100)
    expect(store.counters.get('pexels')).toMatchObject({ hourCount: 100, dayCount: 100 })
  })
  it('pexelsSearch: 12/21 일시중지 중에는 횟수도 쓰지 않는다', async () => {
    vi.stubEnv('VITEST', '')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-20T12:00:00+09:00'))
    const { gate, store } = capGate()
    const f = vi.fn(async () => okPexels())
    expect(await pexelsSearch({ query: 'x', per_page: 5 }, { apiKey: 'k', fetchImpl: f as never, guard: new PexelsCallGuard(), capGate: gate })).toEqual({ error: 'pexels_stopped' })
    expect(f).not.toHaveBeenCalled()
    expect(store.counters.has('pexels')).toBe(false)
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })
  it('fetchOnePhotoUrl: 상한에 닿으면 fetch 없이 null', async () => {
    const store = memoryPhotoApiGateStore()
    store.counters.set('pexels', { ...emptyCounter(), dayStart: kstDayWindowStart(Date.now()), dayCount: 500 })
    const { gate } = capGate(store, { t: Date.now() })
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => okPexels())
    expect(await fetchOnePhotoUrl('Eiffel Tower', 'test-key-not-real', { capGate: gate })).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })
})
