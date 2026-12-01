/**
 * 사진 작업 판정 루프의 이벤트 루프 양보(2026-12-01 09:35 무응답 대응).
 * 양보는 25개마다 한 번, 결과·순서는 그대로다.
 */
import { describe, expect, it, vi } from 'vitest'

const yieldCalls = vi.hoisted(() => ({ n: 0 }))
const siteRows = vi.hoisted(() => ({ rows: [] as unknown[] }))

vi.mock('@/lib/prisma', () => ({ prisma: { product: { findMany: async () => siteRows.rows } } }))
vi.mock('@/lib/mega-menu-live-counts', () => ({
  computeMegaMenuLiveCounts: async () => {
    throw new Error('not in unit test')
  },
}))
vi.mock('@/lib/register-pre-photo-pending-queue-query', () => ({ REGISTER_PRE_PHOTO_PENDING_QUEUE_WHERE: { registrationStatus: null } }))
vi.mock('@/lib/revalidate-product-detail-caches', () => ({ revalidateProductDetailCaches: async () => {} }))
vi.mock('@/lib/revalidate-product-listing-caches', () => ({ revalidateProductListingCaches: () => {} }))
vi.mock('@/lib/photo-autofill-public-usage', async (orig) => {
  const m = await orig<typeof import('@/lib/photo-autofill-public-usage')>()
  const { PublicPhotoUsage } = await import('@/lib/photo-autofill-gate')
  return { ...m, loadPublicPhotoUsageCached: async () => new PublicPhotoUsage() }
})
// 실제 양보(setImmediate)는 그대로 하고 횟수만 센다
vi.mock('@/lib/event-loop-yield-1201', async (orig) => {
  const m = await orig<typeof import('@/lib/event-loop-yield-1201')>()
  return {
    ...m,
    createEventLoopYielder: (every?: number) =>
      m.createEventLoopYielder(every, async () => {
        yieldCalls.n++
        await m.yieldToEventLoop()
      }),
  }
})

import type { PrismaClient } from '@prisma/client'
import { runPendingWrongPhotoReplaceLive, runPublicWrongPhotoReplaceLive } from '@/lib/photo-gate-runner'
import { runSiteHealthHourly } from '@/lib/site-health-run'

const loadReal = () => vi.importActual<typeof import('@/lib/event-loop-yield-1201')>('@/lib/event-loop-yield-1201')

describe('createEventLoopYielder', () => {
  it('간격은 25(20~50 범위)이고 25번째 호출마다 한 번만 양보한다', async () => {
    const real = await loadReal()
    expect(real.EVENT_LOOP_YIELD_EVERY).toBe(25)
    let n = 0
    const y = real.createEventLoopYielder(25, async () => void n++)
    for (let i = 0; i < 24; i++) await y()
    expect(n).toBe(0)
    await y()
    expect(n).toBe(1)
    for (let i = 0; i < 50; i++) await y()
    expect(n).toBe(3)
  })

  it('양보 사이에 미리 걸어 둔 macrotask(setImmediate)가 루프 도중에 실행된다', async () => {
    const real = await loadReal()
    const seen: number[] = []
    let i = 0
    setImmediate(() => seen.push(i))
    const y = real.createEventLoopYielder()
    const order: number[] = []
    for (i = 0; i < 100; i++) {
      await y()
      order.push(i)
    }
    // 양보 없으면 100 에서야 실행된다. 첫 양보(25번째 호출, i=24)에서 끼어든다.
    expect(seen).toEqual([24])
    expect(order).toEqual(Array.from({ length: 100 }, (_, k) => k))
  })
})

const products = (n: number) =>
  Array.from({ length: n }, (_, k) => ({
    id: `p-${String(k).padStart(3, '0')}`,
    title: '방콕 파타야 5일',
    countryKey: 'TH',
    destination: '방콕',
    primaryDestination: '방콕',
    schedule: null,
    bgImageUrl: null,
    bgImageExternalId: null,
    bgImageSource: null,
    bgImagePhotographer: null,
    bgImageSourceUrl: null,
    bgImageRehostSearchLabel: null,
    bgImagePlaceName: null,
    bgImageIsGenerated: null,
  }))
const fakePrisma = (rows: unknown[]) => ({ product: { findMany: async () => rows, findFirst: async () => null } }) as unknown as PrismaClient

describe('photo-gate-runner 판정 루프 양보', () => {
  it('공개 상품 60개 판정: 2번 양보하고 60개 모두 판정한다', async () => {
    yieldCalls.n = 0
    const r = await runPublicWrongPhotoReplaceLive(fakePrisma(products(60)), async () => ({ bytes: null, width: null }), { sleep: async () => {} })
    expect(r.scanned).toBe(60)
    expect(yieldCalls.n).toBe(2)
  })

  it('onlyProductIds 로 걸러도 양보 간격은 전체 순회 기준이고 결과는 같다', async () => {
    yieldCalls.n = 0
    const r = await runPublicWrongPhotoReplaceLive(fakePrisma(products(60)), async () => ({ bytes: null, width: null }), {
      onlyProductIds: ['p-001', 'p-030'],
      sleep: async () => {},
    })
    expect(r.scanned).toBe(2)
    expect(yieldCalls.n).toBe(2)
  })

  it('등록대기 60개 판정: 2번 양보하고 60개 모두 판정한다', async () => {
    yieldCalls.n = 0
    const r = await runPendingWrongPhotoReplaceLive(fakePrisma(products(60)), async () => null as never, {
      healOne: async () => ({ replaced: 0, exceptions: [] }),
      quotaResumeAtMs: () => null,
      sleep: async () => {},
    })
    expect(r.scanned).toBe(60)
    expect(yieldCalls.n).toBe(2)
  })
})

describe('site-health 사진 점검 루프 양보', () => {
  it('상품 60개×3일: probe·isMonochrome 호출 600번에 24번 양보하고 점검 결과는 그대로다', async () => {
    siteRows.rows = Array.from({ length: 60 }, (_, k) => ({
      id: `s-${String(k).padStart(3, '0')}`,
      slug: `s-${k}`,
      bgImageUrl: `https://cdn.example.com/cover-${k}.webp`,
      schedule: JSON.stringify([1, 2, 3].map((d) => ({ day: d, imageUrl: `https://cdn.example.com/${k}-${d}.webp` }))),
    }))
    yieldCalls.n = 0
    let fetched = 0
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      // 마감이 이미 지난 회차: 외부 호출·대기 없이 루프만 돈다(probe·isMonochrome 은 즉시 null)
      const r = await runSiteHealthHourly({
        origin: 'https://example.invalid',
        deadlineAtMs: 0,
        nowMs: () => 1_000,
        fetchImpl: (async () => {
          fetched++
          return new Response('', { status: 200 })
        }) as typeof fetch,
      })
      // probe: 일차 2종 점검 360 + 대표 60, isMonochrome: 일차 180 → 600번 / 25 = 24
      expect(yieldCalls.n).toBe(24)
      expect(fetched).toBe(0)
      expect(r.refillIds).toEqual([])
      expect(r.photo.find((c) => c.id === 'photo-broken-day')?.found).toBe(0)
    } finally {
      log.mockRestore()
    }
  })
})
