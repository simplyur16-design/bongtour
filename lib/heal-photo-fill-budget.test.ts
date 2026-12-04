import { describe, expect, it } from 'vitest'
import {
  DEFAULT_HEAL_PHOTO_PRODUCT_CAP,
  HEAL_PHOTO_PRODUCT_CAP_ENV,
  HEAL_PIXABAY_PACE_PER_MINUTE,
  HealPhotoFillRun,
  healPhotoProductCap,
  isPixabayRateLimitStatus,
} from '@/lib/heal-photo-fill-budget'

describe('heal photo fill budget', () => {
  it('defaults to 100 products (after 사장님 23:55:59 더 빨리; 23:54 was 20–30) and reads the env cap', () => {
    expect(healPhotoProductCap({})).toBe(DEFAULT_HEAL_PHOTO_PRODUCT_CAP)
    expect(DEFAULT_HEAL_PHOTO_PRODUCT_CAP).toBe(100)
    expect(healPhotoProductCap({ [HEAL_PHOTO_PRODUCT_CAP_ENV]: '25' })).toBe(25)
    expect(healPhotoProductCap({ [HEAL_PHOTO_PRODUCT_CAP_ENV]: '0' })).toBe(100)
    expect(healPhotoProductCap({ [HEAL_PHOTO_PRODUCT_CAP_ENV]: 'nope' })).toBe(100)
  })

  it('paces calls at ≤80 per 60s by waiting, without a retry storm', async () => {
    let now = 1_000_000
    const sleeps: number[] = []
    const clock = {
      now: () => now,
      sleep: async (ms: number) => {
        sleeps.push(ms)
        now += ms
      },
    }
    const run = new HealPhotoFillRun(clock, 10, HEAL_PIXABAY_PACE_PER_MINUTE, { gapMinMs: 0, gapMaxMs: 0 })
    for (let i = 0; i < HEAL_PIXABAY_PACE_PER_MINUTE; i++) {
      expect(await run.waitForNextCall()).toBe(true)
      now += 100
    }
    expect(sleeps).toEqual([])
    expect(await run.waitForNextCall()).toBe(true)
    expect(sleeps.length).toBe(1)
    expect(sleeps[0]).toBeGreaterThan(0)
    expect(sleeps[0]).toBeLessThanOrEqual(60_000)
  })

  it('on 429 defers remaining products this run (no further waits or starts)', async () => {
    const run = new HealPhotoFillRun()
    expect(run.canStartProduct()).toBe(true)
    run.noteProductStarted()
    run.noteHttpStatus(429)
    expect(isPixabayRateLimitStatus(429)).toBe(true)
    expect(run.deferred).toBe('rate_limited')
    expect(run.canStartProduct()).toBe(false)
    expect(await run.waitForNextCall()).toBe(false)
  })

  it('stops starting new products once the product cap is reached', () => {
    const run = new HealPhotoFillRun(undefined, 2)
    expect(run.canStartProduct()).toBe(true)
    run.noteProductStarted()
    run.noteProductStarted()
    expect(run.canStartProduct()).toBe(false)
    run.noteDeferred('product_cap')
    expect(run.deferred).toBe('product_cap')
  })
})
