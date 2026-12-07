import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addCalendarDaysToYmd, scrapeCalendarTodayYmd } from '@/lib/scrape-date-bounds'

// 02:00 방어(2026-12-07): sweep 이 달력 실패와 '출발 0건'을 구분한다. 공급사 요청 0, DB 는 가짜 prisma 만.
const collect = vi.fn()
vi.mock('@/lib/modetour-price-collect', () => ({ collectModetourPriceInputsWithE2eFallback: (...a: unknown[]) => collect(...a) }))
vi.mock('@/lib/prisma', () => ({ prismaRead: {}, prisma: {} }))
vi.mock('@/lib/product-departure-cache', () => ({ recomputeProductDepartureCacheSafe: async () => undefined }))
vi.mock('@/lib/modetour-urgent-deal', () => ({ syncModetourUrgentDealForProduct: async () => ({ turnedOn: false, turnedOff: false }) }))
vi.mock('@/lib/future-priced-departure-guard', () => ({
  futurePricedDepartureWhere: () => ({}),
  productHasFuturePricedDeparture: async () => false,
  reconcileRuleAMarkersWithDbFutureDepartures: async (_p: unknown, _id: string, _t: string, live: unknown) => live,
}))
vi.mock('@/lib/upsert-product-departures-modetour', () => ({ upsertProductDepartures: async () => undefined }))
vi.mock('@/lib/revalidate-product-listing-caches', () => ({ revalidateProductListingCaches: () => undefined }))

import { sweepDueModetourProducts } from '@/lib/modetour-sweep'

const base = (over: Record<string, unknown> = {}) => ({
  inputs: [],
  sourceDates: [],
  source: null,
  apiFailedSd1: false,
  e2eAttempted: true,
  e2eModalOpenFailed: false,
  e2eError: null,
  resolvedDetailUrl: 'https://www.modetour.com/package/12345',
  resolvedProductNo: '12345',
  detailResolveSource: 'stored-origin-url',
  ...over,
})

function fakePrisma() {
  const calls = { deleteMany: 0, updates: [] as Array<Record<string, unknown>> }
  const prisma = {
    product: {
      findFirst: async () => ({ id: 'p1', originUrl: 'https://www.modetour.com/package/12345', originCode: 'X', listingKind: 'travel', productType: 'travel', singleDepartureOnly: false, rawMeta: null }),
      update: async ({ data }: { data: Record<string, unknown> }) => void calls.updates.push(data),
    },
    productDeparture: { deleteMany: async () => (calls.deleteMany += 1, { count: 3 }) },
  }
  return { prisma: prisma as never, calls }
}

describe('modetour sweep: 달력 실패 vs 진짜 빈 목록', () => {
  beforeEach(() => collect.mockReset())

  it('실패(result_not_array)면 출발 삭제 0건·비공개 0건, 건너뜀으로 기록', async () => {
    collect.mockResolvedValueOnce(base({ collectFailure: { reason: 'result_not_array', productNo: '12345', httpStatus: 200 } }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { prisma, calls } = fakePrisma()
    const r = await sweepDueModetourProducts(prisma, { productId: 'p1', prismaRead: prisma })
    expect(calls.deleteMany).toBe(0)
    expect(calls.updates.some((d) => d.registrationStatus === 'auto_unpublished')).toBe(false)
    expect(r.retired).toBe(0)
    expect(r.pruned).toBe(0)
    expect(r.skipped).toBe(1)
    const logged = warn.mock.calls.find((c) => c[0] === '[modetour-sweep] collect-failed-keep')
    expect(logged?.[1]).toMatchObject({ productId: 'p1', productNo: '12345', reason: 'result_not_array', httpStatus: 200 })
    warn.mockRestore()
  })
  it('E2E 예외(e2e_error)·주소 없음(no_url) 도 삭제·비공개 0건', async () => {
    for (const reason of ['e2e_error', 'no_url'] as const) {
      collect.mockResolvedValueOnce(base({ collectFailure: { reason, productNo: '12345' } }))
      const { prisma, calls } = fakePrisma()
      vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const r = await sweepDueModetourProducts(prisma, { productId: 'p1', prismaRead: prisma })
      expect(calls.deleteMany).toBe(0)
      expect(calls.updates.some((d) => d.registrationStatus === 'auto_unpublished')).toBe(false)
      expect(r.skipped).toBe(1)
    }
  })
  it('수집이 던지면(비2xx·연결 예외) 삭제 0건·비공개 0건, 상태 코드·productNo 를 로그에 남김', async () => {
    const { ModetourB2cApiError } = await import('@/lib/modetour-sd1-policy')
    collect.mockRejectedValueOnce(new ModetourB2cApiError(503, 'https://b2c-api.modetour.com/x', 'unavailable', null))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { prisma, calls } = fakePrisma()
    const r = await sweepDueModetourProducts(prisma, { productId: 'p1', prismaRead: prisma })
    expect(calls.deleteMany).toBe(0)
    expect(calls.updates.some((d) => d.registrationStatus === 'auto_unpublished')).toBe(false)
    expect(r.skipped).toBe(1)
    const logged = warn.mock.calls.find((c) => c[0] === '[modetour-sweep] skip')
    expect(logged?.[1]).toMatchObject({ productId: 'p1', httpStatus: 503, productNo: '12345' })
    warn.mockRestore()
  })
  it('2xx 진짜 빈 목록(실패 표시 없음)이면 기존 동작: 지평 출발 삭제 + 비공개', async () => {
    collect.mockResolvedValueOnce(base())
    const { prisma, calls } = fakePrisma()
    const r = await sweepDueModetourProducts(prisma, { productId: 'p1', prismaRead: prisma })
    expect(calls.deleteMany).toBe(1)
    expect(calls.updates.some((d) => d.registrationStatus === 'auto_unpublished')).toBe(true)
    expect(r.retired).toBe(1)
    expect(r.pruned).toBe(3)
  })
  it('정상 목록이면 변화 없음: 비공개 0건, 갱신 1건', async () => {
    const d = addCalendarDaysToYmd(scrapeCalendarTodayYmd(), 20)
    collect.mockResolvedValueOnce(base({ inputs: [{ departureDate: d, adultPrice: 1200000 }], sourceDates: [d], source: 'api' }))
    const { prisma, calls } = fakePrisma()
    const r = await sweepDueModetourProducts(prisma, { productId: 'p1', prismaRead: prisma })
    expect(calls.updates.some((u) => u.registrationStatus === 'auto_unpublished')).toBe(false)
    expect(r.updated).toBe(1)
    expect(r.retired).toBe(0)
  })
})
