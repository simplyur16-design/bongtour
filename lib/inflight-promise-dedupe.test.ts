import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInflightPromiseDedupe } from '@/lib/inflight-promise-dedupe'

function delayed<T>(ms: number, value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms))
}

function delayedReject(ms: number, err: Error): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(err), ms))
}

describe('createInflightPromiseDedupe', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('same key concurrent N calls share one start()', async () => {
    const d = createInflightPromiseDedupe<{ n: number }>()
    const start = vi.fn(() => delayed(10_000, { n: 1 }))
    const calls = Array.from({ length: 12 }, () => d.run('k', start))
    expect(start).toHaveBeenCalledTimes(1)
    expect(d.size()).toBe(1)
    await vi.advanceTimersByTimeAsync(10_000)
    const results = await Promise.all(calls)
    expect(new Set(results).size).toBe(1)
    expect(results[0]).toEqual({ n: 1 })
    expect(d.size()).toBe(0)
  })

  it('different keys run separately', async () => {
    const d = createInflightPromiseDedupe<string>()
    const start = vi.fn((v: string) => delayed(1_000, v))
    const a = d.run('a', () => start('a'))
    const b = d.run('b', () => start('b'))
    const a2 = d.run('a', () => start('a'))
    expect(start).toHaveBeenCalledTimes(2)
    expect(d.size()).toBe(2)
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(Promise.all([a, b, a2])).resolves.toEqual(['a', 'b', 'a'])
    expect(d.size()).toBe(0)
  })

  it('failure propagates to every joined caller, is not kept, next call starts fresh', async () => {
    const d = createInflightPromiseDedupe<string>()
    const boom = new Error('pool timeout')
    const failing = vi.fn(() => delayedReject(10_500, boom))
    const joined = Array.from({ length: 5 }, () => d.run('k', failing))
    const settled = Promise.allSettled(joined)
    await vi.advanceTimersByTimeAsync(10_500)
    const out = await settled
    expect(failing).toHaveBeenCalledTimes(1)
    expect(out.every((r) => r.status === 'rejected' && r.reason === boom)).toBe(true)
    expect(d.size()).toBe(0)

    const ok = vi.fn(() => delayed(100, 'fresh'))
    const next = d.run('k', ok)
    expect(ok).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    await expect(next).resolves.toBe('fresh')
  })

  it('synchronous throw becomes rejection and does not stick', async () => {
    const d = createInflightPromiseDedupe<string>()
    const err = new Error('sync')
    await expect(
      d.run('k', () => {
        throw err
      }),
    ).rejects.toBe(err)
    expect(d.size()).toBe(0)
    await expect(d.run('k', () => Promise.resolve('ok'))).resolves.toBe('ok')
  })
})
