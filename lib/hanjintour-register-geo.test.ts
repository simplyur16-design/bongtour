import { beforeEach, describe, expect, it, vi } from 'vitest'

const resolveMock = vi.fn()
const syncMock = vi.fn()

vi.mock('@/lib/register-resolve-mega-menu-geo', async (orig) => {
  const actual = await orig<typeof import('@/lib/register-resolve-mega-menu-geo')>()
  return { ...actual, resolveMegaMenuGeoForRegister: (...a: unknown[]) => resolveMock(...a) }
})
vi.mock('@/lib/sync-product-geo-tags', async (orig) => {
  const actual = await orig<typeof import('@/lib/sync-product-geo-tags')>()
  return { ...actual, syncProductGeoTagsForRegister: (...a: unknown[]) => syncMock(...a) }
})
vi.mock('@/lib/product-departure-cache', () => ({ recomputeProductDepartureCacheSafe: async () => undefined }))

import {
  applyHanjintourPendingPlan,
  hanjintourGeoScheduleRows,
  planHanjintourPendingEnqueue,
} from '@/lib/hanjintour-register'
import type { HanjintourScheduleDay } from '@/lib/hanjintour-parse'

const day: HanjintourScheduleDay = {
  day: 1,
  cities: ['발레타', '음디나'],
  spots: ['발레타 구시가지'],
  descriptions: ['발레타 구시가지 도보'],
  hotels: ['발레타 호텔'],
  meals: { breakfast: '호텔식', lunch: null, dinner: null },
}

const plan = planHanjintourPendingEnqueue({
  gdsNo: 'KWWEU0048',
  title: '몰타 일주 4일',
  categoryPaths: [['유럽', '몰타']],
  existingRows: [],
  todayIso: '2026-11-15',
  days: [day],
  departures: [{ evtNo: 'OP1', date: '2027-03-21', rawDate: '20270321', status: '예약가능', adultPrice: 1990000 }],
})

const GEO = { countryKey: 'malta', nodeKey: 'malta', groupKey: 'europe-me-africa', country: '몰타', city: '발레타' }

function fakePrisma(existing: { id: string; registrationStatus: string } | null) {
  const writes: Array<Record<string, unknown>> = []
  return {
    writes,
    prisma: {
      brand: { upsert: async () => ({ id: 'brand-hanjin', brandKey: 'hanjintour', displayName: '한진관광' }) },
      product: {
        findUnique: async () => existing,
        update: async ({ data }: { data: Record<string, unknown> }) => {
          writes.push(data)
          return { id: existing!.id }
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          writes.push(data)
          return { id: 'new-id' }
        },
      },
      productDeparture: { upsert: async () => ({}) },
    },
  }
}

describe('hanjintour 등록대기 — 다른 공급사와 같은 나라·도시 태그 동기화', () => {
  beforeEach(() => {
    resolveMock.mockReset()
    syncMock.mockReset()
  })

  it('저장 일정 JSON(description·cities) → geo 일정 행(title·description·routeText)', () => {
    const rows = hanjintourGeoScheduleRows(JSON.stringify([{ description: '발레타 도보', cities: ['발레타', ' 음디나 '] }, {}]))
    expect(rows[0]).toEqual({ title: '발레타 · 음디나', description: '발레타 도보', routeText: '발레타 - 음디나' })
    expect(rows[1]).toEqual({ title: null, description: null, routeText: null })
    expect(hanjintourGeoScheduleRows('not json')).toEqual([])
  })

  it('신규 pending 상품: geo를 저장하고 태그 동기화를 부른다. 상태·가격·제목은 계획 그대로', async () => {
    resolveMock.mockResolvedValue({ geo: GEO })
    syncMock.mockResolvedValue({})
    const { prisma, writes } = fakePrisma(null)
    const res = await applyHanjintourPendingPlan(prisma as never, plan)
    expect(res).toEqual({ ok: true, productId: 'new-id', registrationStatus: 'pending' })
    expect(writes[0]).toMatchObject({ registrationStatus: 'pending', priceFrom: 1990000, title: '몰타 일주 4일', countryKey: 'malta' })
    expect(resolveMock).toHaveBeenCalledTimes(1)
    expect(resolveMock.mock.calls[0]![1]).toMatchObject({ title: '몰타 일주 4일', originSource: 'hanjintour' })
    expect(String(resolveMock.mock.calls[0]![1].bodyText)).toContain('발레타')
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(syncMock.mock.calls[0]![1]).toBe('new-id')
    expect(syncMock.mock.calls[0]![2]).toBe(GEO)
  })

  it('기존 pending 상품 갱신도 같은 방식', async () => {
    resolveMock.mockResolvedValue({ geo: GEO })
    syncMock.mockResolvedValue({})
    const { prisma, writes } = fakePrisma({ id: 'old', registrationStatus: 'pending' })
    await applyHanjintourPendingPlan(prisma as never, plan)
    expect(writes[0]).toMatchObject({ registrationStatus: 'pending', countryKey: 'malta' })
    expect(syncMock.mock.calls[0]![1]).toBe('old')
  })

  it('이미 공개된 상품은 geo도 태그도 건드리지 않는다', async () => {
    const { prisma, writes } = fakePrisma({ id: 'pub', registrationStatus: 'registered' })
    const res = await applyHanjintourPendingPlan(prisma as never, plan)
    expect(res).toEqual({ ok: false, reason: 'already_public' })
    expect(writes).toHaveLength(0)
    expect(resolveMock).not.toHaveBeenCalled()
    expect(syncMock).not.toHaveBeenCalled()
  })

  it('geo 판정·태그 동기화가 실패해도 pending 적재는 그대로 진행', async () => {
    resolveMock.mockRejectedValue(new Error('boom'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { prisma, writes } = fakePrisma(null)
    const res = await applyHanjintourPendingPlan(prisma as never, plan)
    expect(res).toMatchObject({ ok: true, registrationStatus: 'pending' })
    expect(writes[0]).not.toHaveProperty('countryKey')
    expect(syncMock).not.toHaveBeenCalled()

    resolveMock.mockResolvedValue({ geo: GEO })
    syncMock.mockRejectedValue(new Error('sync boom'))
    const again = fakePrisma(null)
    await expect(applyHanjintourPendingPlan(again.prisma as never, plan)).resolves.toMatchObject({ ok: true })
    warn.mockRestore()
  })
})
