import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const buildMock = vi.hoisted(() => vi.fn())
const cacheMock = vi.hoisted(() => vi.fn())

vi.mock('next/cache', () => ({
  // 캐시 계층은 통과만 — in-flight 합류만 검증 (실제 unstable_cache는 reject를 저장하지 않음)
  unstable_cache: (fn: () => Promise<unknown>, keyParts: string[]) => {
    cacheMock(keyParts)
    return () => fn()
  },
}))

vi.mock('@/lib/products-browse-build-payload', () => ({
  productsBrowseBuildPayload: (queryKey: string) => buildMock(queryKey),
}))

import { getCachedProductsBrowsePayload, productsBrowseInflightCount } from '@/lib/products-browse-cached'

function delayed<T>(ms: number, value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms))
}

describe('getCachedProductsBrowsePayload in-flight dedupe', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    buildMock.mockReset()
    cacheMock.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('same queryKey concurrent N calls → builder once (canonical key, order-insensitive)', async () => {
    buildMock.mockImplementation((k: string) => delayed(10_000, { ok: true, key: k }))
    const keys = [
      'scope=overseas&type=travel&country=italy&limit=500',
      'limit=500&country=italy&scope=overseas&type=travel',
      'type=travel&limit=500&scope=overseas&country=italy',
    ]
    const calls = Array.from({ length: 9 }, (_, i) => getCachedProductsBrowsePayload(keys[i % keys.length]!))
    expect(buildMock).toHaveBeenCalledTimes(1)
    expect(buildMock).toHaveBeenCalledWith('country=italy&limit=500&scope=overseas&type=travel')
    expect(productsBrowseInflightCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(10_000)
    const results = await Promise.all(calls)
    expect(new Set(results).size).toBe(1)
    expect(productsBrowseInflightCount()).toBe(0)
  })

  it('different queryKeys build separately', async () => {
    buildMock.mockImplementation((k: string) => delayed(1_000, { ok: true, key: k }))
    const a = getCachedProductsBrowsePayload('scope=overseas&country=italy&limit=500')
    const b = getCachedProductsBrowsePayload('scope=overseas&country=france&limit=500')
    expect(buildMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1_000)
    const [ra, rb] = await Promise.all([a, b])
    expect(ra).not.toBe(rb)
    expect(productsBrowseInflightCount()).toBe(0)
  })

  it('failure reaches all joined callers, is not retained, next call rebuilds', async () => {
    const boom = new Error('Timed out fetching a new connection from the connection pool')
    buildMock.mockImplementationOnce(
      () => new Promise((_, reject) => setTimeout(() => reject(boom), 10_600)),
    )
    const joined = Array.from({ length: 4 }, () =>
      getCachedProductsBrowsePayload('scope=overseas&region=europe-me&limit=500'),
    )
    const settled = Promise.allSettled(joined)
    await vi.advanceTimersByTimeAsync(10_600)
    const out = await settled
    expect(buildMock).toHaveBeenCalledTimes(1)
    expect(out.every((r) => r.status === 'rejected' && r.reason === boom)).toBe(true)
    expect(productsBrowseInflightCount()).toBe(0)

    buildMock.mockImplementationOnce(() => delayed(50, { ok: true, fresh: true }))
    const next = getCachedProductsBrowsePayload('scope=overseas&region=europe-me&limit=500')
    expect(buildMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(50)
    await expect(next).resolves.toEqual({ ok: true, fresh: true })
  })
})
