/**
 * 노랑 evCd /price 보강: 저장된 아동·유아가가 있는 출발일은 요청하지 않는다(봉실장 06:24). 가짜 fetch 로 요청 수를 센다.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  enrichYbtourDepartureInputsWithEvCdPrice,
  ybtourEvCdTierRecheckDue,
  ybtourStoredTierComplete,
  YBTOUR_EVCD_TIER_RECHECK_DAYS,
  type YbtourStoredTier,
} from '@/lib/ybtour-api-departures'

function priceBody() {
  return { code: '0000', body: { adtPrice: 1000000, chdPrice: 800000, infPrice: 100000 } }
}

function installFetch() {
  const urls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      urls.push(String(input))
      return new Response(JSON.stringify(priceBody()), { status: 200, headers: { 'content-type': 'application/json' } })
    }),
  )
  return urls
}

const inputs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    departureDate: `2027-01-${String(i + 1).padStart(2, '0')}`,
    adultPrice: 1000000,
    childBedPrice: null,
    infantPrice: null,
    supplierDepartureCodeCandidate: `ybtour:EV${i}`,
  }))

afterEach(() => vi.unstubAllGlobals())

describe('노랑 evCd 보강 — 저장값이 없는 출발일만 요청', () => {
  it('기본 재확인 주기는 꺼짐(null) — 값은 12/8 실측 후 결정', () => {
    expect(YBTOUR_EVCD_TIER_RECHECK_DAYS).toBeNull()
  })

  it('저장값 없음(맵 없음): 지금처럼 출발 10개 → 요청 10회', async () => {
    const urls = installFetch()
    await enrichYbtourDepartureInputsWithEvCdPrice(inputs(10) as never, 'https://www.ybtour.co.kr/')
    expect(urls.filter((u) => u.includes('/price'))).toHaveLength(10)
  })

  it('출발 10개 중 9개 저장값(아동·유아 둘 다) 있음 → 요청 1회, 저장값 있는 출발은 아동·유아 칸을 비워 둔다(upsert 가 유지)', async () => {
    const urls = installFetch()
    const stored = new Map<string, YbtourStoredTier>()
    for (let i = 0; i < 9; i += 1) stored.set(`EV${i}`, { childBedPrice: 800000, infantPrice: 100000 })
    const out = await enrichYbtourDepartureInputsWithEvCdPrice(inputs(10) as never, 'https://www.ybtour.co.kr/', { storedTierByEvCd: stored })
    const priceUrls = urls.filter((u) => u.includes('/price'))
    expect(priceUrls).toHaveLength(1)
    expect(priceUrls[0]).toContain('EV9')
    expect(out[0]!.childBedPrice).toBeNull()
    expect(out[0]!.infantPrice).toBeNull()
    expect(out[0]!.adultPrice).toBe(1000000)
  })

  it('저장값이 하나라도 비면(유아 없음·0) 요청한다', async () => {
    const urls = installFetch()
    const stored = new Map<string, YbtourStoredTier>([
      ['EV0', { childBedPrice: 800000, infantPrice: null }],
      ['EV1', { childBedPrice: 0, infantPrice: 100000 }],
      ['EV2', { childBedPrice: 800000, infantPrice: 100000 }],
    ])
    await enrichYbtourDepartureInputsWithEvCdPrice(inputs(3) as never, 'https://www.ybtour.co.kr/', { storedTierByEvCd: stored })
    expect(urls.filter((u) => u.includes('/price'))).toHaveLength(2)
  })

  it('재확인 주기 1일이면 저장값이 있어도 매일 다시 본다', async () => {
    const urls = installFetch()
    const stored = new Map<string, YbtourStoredTier>(Array.from({ length: 5 }, (_, i) => [`EV${i}`, { childBedPrice: 1, infantPrice: 1 }] as const))
    await enrichYbtourDepartureInputsWithEvCdPrice(inputs(5) as never, 'https://www.ybtour.co.kr/', { storedTierByEvCd: stored, tierRecheckDays: 1, todayYmd: '2026-12-08' })
    expect(urls.filter((u) => u.includes('/price'))).toHaveLength(5)
  })

  it('재확인 차례: 주기 N일 동안 출발일마다 정확히 1번', () => {
    const days = 7
    for (let i = 0; i < 50; i += 1) {
      const evCd = `AVP${1000 + i}-26120${i % 10}`
      let due = 0
      for (let d = 0; d < days; d += 1) {
        const ymd = new Date(Date.UTC(2026, 11, 8 + d)).toISOString().slice(0, 10)
        if (ybtourEvCdTierRecheckDue(evCd, ymd, days)) due += 1
      }
      expect(due).toBe(1)
    }
    expect(ybtourEvCdTierRecheckDue('X', '2026-12-08', null)).toBe(false)
  })

  it('ybtourStoredTierComplete: 둘 다 > 0 일 때만 true', () => {
    expect(ybtourStoredTierComplete({ childBedPrice: 1, infantPrice: 1 })).toBe(true)
    expect(ybtourStoredTierComplete({ childBedPrice: 1, infantPrice: 0 })).toBe(false)
    expect(ybtourStoredTierComplete(undefined)).toBe(false)
  })
})
