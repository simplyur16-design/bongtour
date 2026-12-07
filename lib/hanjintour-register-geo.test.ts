import { beforeEach, describe, expect, it, vi } from 'vitest'

const syncMock = vi.fn()

vi.mock('@/lib/sync-product-geo-tags', async (orig) => {
  const actual = await orig<typeof import('@/lib/sync-product-geo-tags')>()
  return { ...actual, syncProductGeoTagsForRegister: (...a: unknown[]) => syncMock(...a) }
})
vi.mock('@/lib/product-departure-cache', () => ({ recomputeProductDepartureCacheSafe: async () => undefined }))

import {
  applyHanjintourPendingPlan,
  hanjintourTitleHasPlaceName,
  planHanjintourPendingEnqueue,
} from '@/lib/hanjintour-register'
import type { HanjintourScheduleDay } from '@/lib/hanjintour-parse'

const day: HanjintourScheduleDay = {
  day: 1,
  cities: ['인천', '빈'],
  spots: ['쇤브룬 궁전'],
  descriptions: ['빈 시내 관광'],
  hotels: ['호텔'],
  meals: { breakfast: '호텔식', lunch: null, dinner: null },
}

const day2: HanjintourScheduleDay = {
  day: 2,
  cities: ['빈', '부다페스트'],
  spots: ['국회의사당'],
  descriptions: ['부다페스트 시내 관광'],
  hotels: ['호텔'],
  meals: { breakfast: '호텔식', lunch: null, dinner: null },
}

function planFor(title: string) {
  return planHanjintourPendingEnqueue({
    gdsNo: 'KWWEU0048',
    title,
    categoryPaths: [['유럽', '몰타']],
    existingRows: [],
    todayIso: '2026-11-15',
    days: [day, day2],
    departures: [{ evtNo: 'OP1', date: '2027-03-21', rawDate: '20270321', status: '예약가능', adultPrice: 1990000 }],
  })
}

function fakePrismaBase(existing: { id: string; registrationStatus: string } | null) {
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

describe('hanjintourTitleHasPlaceName', () => {
  it('독립 표기만 인정(「남프랑스」「파리와」 허용, 「인도네시아」 속 「인도」 불허)', () => {
    expect(hanjintourTitleHasPlaceName('남프랑스 일주 9일', '프랑스')).toBe(true)
    expect(hanjintourTitleHasPlaceName('파리와 남프랑스 7일', '파리')).toBe(true)
    expect(hanjintourTitleHasPlaceName('인도네시아 발리 5일', '인도')).toBe(false)
    expect(hanjintourTitleHasPlaceName('몰타 일주 4일', null)).toBe(false)
  })
})

const MASTER_COUNTRIES = [
  { countryKey: 'austria', continentKey: 'europe', koreanLabel: '오스트리아' },
  { countryKey: 'hungary', continentKey: 'europe', koreanLabel: '헝가리' },
  { countryKey: 'malta', continentKey: 'europe', koreanLabel: '몰타' },
]
const MASTER_CITIES = [
  { cityKey: 'at', countryKey: 'austria', koreanLabel: '오스트리아' },
  { cityKey: 'vienna', countryKey: 'austria', koreanLabel: '빈' },
  { cityKey: 'hu', countryKey: 'hungary', koreanLabel: '헝가리' },
  { cityKey: 'budapest', countryKey: 'hungary', koreanLabel: '부다페스트' },
]

function fakePrisma(existing: { id: string; registrationStatus: string } | null) {
  const f = fakePrismaBase(existing)
  return {
    writes: f.writes,
    prisma: {
      ...f.prisma,
      country: { findMany: async () => MASTER_COUNTRIES },
      city: { findMany: async () => MASTER_CITIES },
    },
  }
}

describe('한진 등록대기 — 지역 칸은 새 파서(저장할 일정 원문에서 읽은 장소)만 쓴다', () => {
  beforeEach(() => {
    syncMock.mockReset()
  })

  it('신규 pending: 일정에서 읽은 나라·도시·해외 여부·listingKind 를 쓰고, 태그 계획(parse2Plan)으로 동기화한다. 상태·가격·제목은 계획 그대로', async () => {
    syncMock.mockResolvedValue({})
    const { prisma, writes } = fakePrisma(null)
    const res = await applyHanjintourPendingPlan(prisma as never, planFor('몰타 일주 4일'))
    expect(res).toEqual({ ok: true, productId: 'new-id', registrationStatus: 'pending' })
    expect(writes[0]).toMatchObject({
      registrationStatus: 'pending',
      priceFrom: 1990000,
      title: '몰타 일주 4일',
      countryKey: 'austria',
      travelScope: 'overseas',
      listingKind: 'travel',
      productType: 'travel',
    })
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(syncMock.mock.calls[0]![1]).toBe('new-id')
    const opts = syncMock.mock.calls[0]![3]
    expect(opts.parse2Plan.countryTags.map((t: { countryKey: string }) => t.countryKey)[0]).toBe('austria')
    expect(opts.parse2Plan.cityTags.map((t: { cityKey: string }) => t.cityKey)).toEqual(expect.arrayContaining(['vienna']))
  })

  it('제목에 나라명이 있어도 일정에서 못 읽으면 지역 칸을 쓰지 않는다(옛 제목 판정 경로 차단), 태그 동기화 안 함, 사유 로그', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const { prisma, writes } = fakePrisma(null)
    const plan = planHanjintourPendingEnqueue({
      gdsNo: 'KWWEU0049',
      title: '몰타 일주 4일',
      categoryPaths: [['유럽', '몰타']],
      existingRows: [],
      todayIso: '2026-11-15',
      days: [{ day: 1, cities: [], spots: [], descriptions: ['자유 시간'], hotels: [], meals: { breakfast: null, lunch: null, dinner: null } }],
      departures: [{ evtNo: 'OP1', date: '2027-03-21', rawDate: '20270321', status: '예약가능', adultPrice: 1990000 }],
    })
    const res = await applyHanjintourPendingPlan(prisma as never, plan)
    expect(res).toMatchObject({ ok: true, registrationStatus: 'pending' })
    expect(writes[0]).not.toHaveProperty('countryKey')
    expect(writes[0]).not.toHaveProperty('cityKey')
    expect(writes[0]).not.toHaveProperty('destination')
    expect(writes[0]).not.toHaveProperty('travelScope')
    expect(writes[0]).toMatchObject({ title: '몰타 일주 4일', priceFrom: 1990000 })
    expect(syncMock).not.toHaveBeenCalled()
    expect(info).toHaveBeenCalledWith('[hanjintour-register] geo tag skipped', expect.objectContaining({ originCode: 'KWWEU0049' }))
    info.mockRestore()
  })

  it('이미 공개된 상품은 geo도 태그도 건드리지 않는다', async () => {
    const { prisma, writes } = fakePrisma({ id: 'pub', registrationStatus: 'registered' })
    const res = await applyHanjintourPendingPlan(prisma as never, planFor('몰타 일주 4일'))
    expect(res).toEqual({ ok: false, reason: 'already_public' })
    expect(writes).toHaveLength(0)
    expect(syncMock).not.toHaveBeenCalled()
  })

  it('태그 동기화가 실패해도 pending 적재는 그대로 진행', async () => {
    syncMock.mockRejectedValue(new Error('sync boom'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { prisma } = fakePrisma(null)
    await expect(applyHanjintourPendingPlan(prisma as never, planFor('몰타 일주 4일'))).resolves.toMatchObject({ ok: true })
    warn.mockRestore()
  })

  it('나라 마스터 조회가 실패해도 적재는 진행하고 지역 칸은 비운다', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const f = fakePrismaBase(null)
    const prisma = { ...f.prisma, country: { findMany: async () => { throw new Error('db down') } }, city: { findMany: async () => [] } }
    await expect(applyHanjintourPendingPlan(prisma as never, planFor('몰타 일주 4일'))).resolves.toMatchObject({ ok: true })
    expect(f.writes[0]).not.toHaveProperty('countryKey')
    info.mockRestore()
  })
})
