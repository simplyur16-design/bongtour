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
  hanjintourTitleHasPlaceName,
  planHanjintourPendingEnqueue,
  resolveHanjintourTitleGeo,
} from '@/lib/hanjintour-register'
import type { HanjintourScheduleDay } from '@/lib/hanjintour-parse'

const day: HanjintourScheduleDay = {
  day: 1,
  cities: ['빈', '부다페스트'],
  spots: ['쇤브룬 궁전'],
  descriptions: ['비엔나 경유 후 부다페스트 이동'],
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
    days: [day],
    departures: [{ evtNo: 'OP1', date: '2027-03-21', rawDate: '20270321', status: '예약가능', adultPrice: 1990000 }],
  })
}

const MALTA = { countryKey: 'malta', nodeKey: 'malta', groupKey: 'europe-me-africa', country: '몰타', city: '발레타' }
const NONE_PLAN = { kind: 'none' as const }

function fakePrisma(existing: { id: string; registrationStatus: string } | null, cities: string[] = []) {
  const writes: Array<Record<string, unknown>> = []
  return {
    writes,
    prisma: {
      brand: { upsert: async () => ({ id: 'brand-hanjin', brandKey: 'hanjintour', displayName: '한진관광' }) },
      city: { findMany: async () => cities.map((koreanLabel) => ({ koreanLabel })) },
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

describe('한진 등록대기 — 제목에 나라·도시명이 있을 때만 태그 (일정 문자열 판정 제외)', () => {
  beforeEach(() => {
    resolveMock.mockReset()
    syncMock.mockReset()
  })

  it('판정은 제목만 쓴다(일정 bodyText 없음). 판정용 제목에서 「#비즈니스」는 지운다', async () => {
    resolveMock.mockResolvedValue({ geo: MALTA, multiPlan: NONE_PLAN })
    const { prisma } = fakePrisma(null)
    const r = await resolveHanjintourTitleGeo(prisma as never, '몰타 일주 4일 #비즈니스석')
    expect(r.reason).toBeNull()
    const input = resolveMock.mock.calls[0]![1]
    expect(input.bodyText).toBeNull()
    expect(input.title).not.toContain('비즈니스')
    expect(r.syncOpts).toMatchObject({ scheduleHaystack: null, cityVisitHaystack: null })
  })

  it('판정 나라·도시명이 제목에 없으면 태그 없음 + 사유 (루마니아/불가리아 → austria 같은 경우)', async () => {
    resolveMock.mockResolvedValue({
      geo: { countryKey: 'austria', nodeKey: 'at', groupKey: 'europe-me-africa', country: '오스트리아', city: '빈' },
      multiPlan: NONE_PLAN,
    })
    const { prisma } = fakePrisma(null, ['빈', '잘츠부르크'])
    const r = await resolveHanjintourTitleGeo(prisma as never, '루마니아/불가리아 9일 # 동유럽 중세여행')
    expect(r).toEqual({ geo: null, syncOpts: null, reason: 'title_lacks_country_or_city' })
  })

  it('나라를 못 찾으면 태그 없음 + no_country, 판정 오류는 resolve_failed', async () => {
    resolveMock.mockResolvedValueOnce({ geo: { countryKey: null }, multiPlan: NONE_PLAN })
    const { prisma } = fakePrisma(null)
    expect((await resolveHanjintourTitleGeo(prisma as never, '피지 8일')).reason).toBe('no_country')
    resolveMock.mockRejectedValueOnce(new Error('boom'))
    expect((await resolveHanjintourTitleGeo(prisma as never, '피지 8일')).reason).toBe('resolve_failed')
    expect((await resolveHanjintourTitleGeo(prisma as never, '  ')).reason).toBe('empty_title')
  })

  it('나라명 없이 그 나라 도시명만 제목에 있어도 태그(「파리 7일」)', async () => {
    resolveMock.mockResolvedValue({
      geo: { countryKey: 'france', nodeKey: 'fr', groupKey: 'europe-me-africa', country: '프랑스', city: null },
      multiPlan: NONE_PLAN,
    })
    const { prisma } = fakePrisma(null, ['파리', '니스'])
    const r = await resolveHanjintourTitleGeo(prisma as never, '파리 7일 #라이트팩')
    expect(r.reason).toBeNull()
    expect(r.geo?.countryKey).toBe('france')
  })

  it('권역 대표여도 판정 나라가 전부 제목 국가명이면 태그(코카서스 3국)', async () => {
    resolveMock.mockResolvedValue({
      geo: { countryKey: 'caucasus', nodeKey: null, groupKey: 'europe-me-africa', country: 'caucasus', city: null },
      multiPlan: {
        kind: 'multi',
        confidence: 'high',
        countryKeys: ['georgia', 'armenia', 'azerbaijan'],
        declaredN: 3,
        titleCountryKeys: ['azerbaijan', 'armenia', 'georgia'],
      },
    })
    const { prisma } = fakePrisma(null)
    const r = await resolveHanjintourTitleGeo(prisma as never, '조지아/아르메니아/아제르바이잔 3국 10일')
    expect(r.reason).toBeNull()
  })

  it('신규 pending: 제목 근거가 있으면 geo 저장·태그 동기화. 상태·가격·제목은 계획 그대로', async () => {
    resolveMock.mockResolvedValue({ geo: MALTA, multiPlan: NONE_PLAN })
    syncMock.mockResolvedValue({})
    const { prisma, writes } = fakePrisma(null)
    const res = await applyHanjintourPendingPlan(prisma as never, planFor('몰타 일주 4일'))
    expect(res).toEqual({ ok: true, productId: 'new-id', registrationStatus: 'pending' })
    expect(writes[0]).toMatchObject({ registrationStatus: 'pending', priceFrom: 1990000, title: '몰타 일주 4일', countryKey: 'malta' })
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(syncMock.mock.calls[0]![1]).toBe('new-id')
    expect(syncMock.mock.calls[0]![3]).toMatchObject({ scheduleHaystack: null, cityVisitHaystack: null })
  })

  it('제목 근거가 없으면 geo 없이 pending 적재, 태그 동기화 안 함, 사유 로그', async () => {
    resolveMock.mockResolvedValue({
      geo: { countryKey: 'austria', nodeKey: 'at', groupKey: 'europe-me-africa', country: '오스트리아', city: '빈' },
      multiPlan: NONE_PLAN,
    })
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const { prisma, writes } = fakePrisma(null, ['빈'])
    const res = await applyHanjintourPendingPlan(prisma as never, planFor('루마니아/불가리아 9일'))
    expect(res).toMatchObject({ ok: true, registrationStatus: 'pending' })
    expect(writes[0]).not.toHaveProperty('countryKey')
    expect(writes[0]).toMatchObject({ title: '루마니아/불가리아 9일', priceFrom: 1990000 })
    expect(syncMock).not.toHaveBeenCalled()
    expect(info).toHaveBeenCalledWith(
      '[hanjintour-register] geo tag skipped',
      expect.objectContaining({ reason: 'title_lacks_country_or_city' }),
    )
    info.mockRestore()
  })

  it('이미 공개된 상품은 geo도 태그도 건드리지 않는다', async () => {
    const { prisma, writes } = fakePrisma({ id: 'pub', registrationStatus: 'registered' })
    const res = await applyHanjintourPendingPlan(prisma as never, planFor('몰타 일주 4일'))
    expect(res).toEqual({ ok: false, reason: 'already_public' })
    expect(writes).toHaveLength(0)
    expect(resolveMock).not.toHaveBeenCalled()
    expect(syncMock).not.toHaveBeenCalled()
  })

  it('태그 동기화가 실패해도 pending 적재는 그대로 진행', async () => {
    resolveMock.mockResolvedValue({ geo: MALTA, multiPlan: NONE_PLAN })
    syncMock.mockRejectedValue(new Error('sync boom'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { prisma } = fakePrisma(null)
    await expect(applyHanjintourPendingPlan(prisma as never, planFor('몰타 일주 4일'))).resolves.toMatchObject({ ok: true })
    warn.mockRestore()
  })
})
