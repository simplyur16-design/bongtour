/**
 * 공급사 요청 간격 규칙(한진·하나·노랑 4~7초, 그 밖 5~8초) — 상세 보강 루프가 요청 사이에 실제로 쉬는지 가짜 타이머로 확인.
 * 진짜 시간을 기다리지 않는다(vi.useFakeTimers). 단위 시험 기본 동작(VITEST 에서는 간격 건너뜀)을 이 파일 안에서만 끈다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enrichYbtourDepartureInputsWithEvCdPrice } from '@/lib/ybtour-api-departures'
import { enrichVerygoodDepartureInputsWithProCodeDetail } from '@/lib/verygoodtour-procode-detail-meta'
import { enrichKyowontourCalendarRowsWithTourCodeDetail, type KyowontourCalendarRow } from '@/lib/kyowontour-tourcode-detail-meta'

type Call = { url: string; at: number }

function installFakeFetch(calls: Call[]) {
  const fake = vi.fn(async (input: unknown) => {
    calls.push({ url: String(input), at: Date.now() })
    return new Response('', { status: 404 })
  })
  vi.stubGlobal('fetch', fake)
  return fake
}

/** 서로 다른 url 의 첫 요청 시각 사이 간격(ms) */
function gapsBetweenDistinctUrls(calls: Call[], marker: string): number[] {
  const firstAt = new Map<string, number>()
  for (const c of calls) if (c.url.includes(marker) && !firstAt.has(c.url)) firstAt.set(c.url, c.at)
  const ts = [...firstAt.values()].sort((a, b) => a - b)
  return ts.slice(1).map((t, i) => t - ts[i]!)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('VITEST', '')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('상세 보강 루프 요청 간격', () => {
  it('노랑 evCd 가격 보강: 요청 사이 4~7초', async () => {
    const calls: Call[] = []
    installFakeFetch(calls)
    const inputs = ['EV1', 'EV2', 'EV3'].map((ev, i) => ({ departureDate: `2027-01-0${i + 1}`, supplierDepartureCodeCandidate: `ybtour:${ev}` }))
    const p = enrichYbtourDepartureInputsWithEvCdPrice(inputs as never, 'https://www.ybtour.co.kr/')
    await vi.runAllTimersAsync()
    await p
    const gaps = gapsBetweenDistinctUrls(calls, '/price')
    expect(gaps).toHaveLength(2)
    for (const g of gaps) {
      expect(g).toBeGreaterThanOrEqual(4_000)
      expect(g).toBeLessThanOrEqual(7_000 + 50)
    }
  })

  it('참좋은 ProCode 상세 보강: 요청 사이 5~8초', async () => {
    const calls: Call[] = []
    installFakeFetch(calls)
    const inputs = ['2027-01-05', '2027-01-12', '2027-01-19'].map((d) => ({ departureDate: d }))
    const p = enrichVerygoodDepartureInputsWithProCodeDetail(inputs as never, 'APP1982-261203C35', 'https://www.verygoodtour.com/')
    await vi.runAllTimersAsync()
    await p
    const gaps = gapsBetweenDistinctUrls(calls, 'PackageDetail')
    expect(gaps).toHaveLength(2)
    for (const g of gaps) {
      expect(g).toBeGreaterThanOrEqual(5_000)
      expect(g).toBeLessThanOrEqual(8_000 + 50)
    }
  })

  it('교원 tourCode 상세 보강: 요청 사이 5~8초', async () => {
    const calls: Call[] = []
    installFakeFetch(calls)
    const rows = ['T1', 'T2', 'T3'].map((t) => ({ departDate: '2027-01-05', returnDate: '2027-01-09', tourCode: t, airline: 'KE', adultPriceFromCalendar: 0, status: 'available', rawJson: {} }) as KyowontourCalendarRow)
    const p = enrichKyowontourCalendarRowsWithTourCodeDetail(rows, { menuCode: '1', refererUrl: 'https://www.kyowontour.com/' } as never)
    await vi.runAllTimersAsync()
    await p
    const gaps = gapsBetweenDistinctUrls(calls, '')
    expect(gaps).toHaveLength(2)
    for (const g of gaps) {
      expect(g).toBeGreaterThanOrEqual(5_000)
      expect(g).toBeLessThanOrEqual(8_000 + 50)
    }
  })
})
