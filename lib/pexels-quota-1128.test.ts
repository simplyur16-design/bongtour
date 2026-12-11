/**
 * REGRESSION-FREEZE[pexels-quota-1128]: Pexels 월 한도 소진(remaining 0) 뒤 reset 까지 호출 0(가드 동작) — manifest
 * 2026-12-11: 검색 자체를 영구 끔(pexels-off-1211) — 검색 관문 테스트는 '호출 0' 확인으로 바뀌었다.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PEXELS_QUOTA_STOP_MAX_MS, PexelsCallGuard, type StockGuardClock } from '@/lib/register-photo-stock-rate-guard'
import { PEXELS_RESULT_CACHE_TTL_MS, pexelsKeywordHasPhotos, pexelsSearch, resetPexelsSearchCacheForTest, searchPexelsHeroCandidates } from '@/lib/pexels-service'

function clockAt(start: number): StockGuardClock & { t: number } {
  const c = { t: start, now: () => c.t, sleep: async (ms: number) => void (c.t += ms) }
  return c
}

const RESET_1221 = 1797825153 // 2026-12-21 12:52:33 KST (박대리 01:46 헤더)
const NOW_1128 = Date.parse('2026-11-27T16:46:22Z')

function res(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}
const photo = (id: number) => ({ id, width: 4000, height: 2600, src: { original: `https://images.pexels.com/photos/${id}/x.jpeg` }, photographer: 'A', url: `https://www.pexels.com/photo/x-${id}/`, alt: 'Blue Mosque' })

describe('pexels-quota-1128: 한도 헤더 멈춤', () => {
  it('remaining 0 이면 reset 시각까지 멈춘다', () => {
    const c = clockAt(NOW_1128)
    const g = new PexelsCallGuard(c, 0)
    g.onQuotaHeaders(0, RESET_1221)
    expect(g.isStopped()).toBe(true)
    expect(g.stoppedUntilMs()).toBe(RESET_1221 * 1000)
    c.t = RESET_1221 * 1000 - 1
    expect(g.isStopped()).toBe(true)
    c.t = RESET_1221 * 1000 + 1
    expect(g.isStopped()).toBe(false)
  })
  it('남은 한도가 있으면 멈추지 않고, reset 이 없거나 지나간 값이면 1시간, 지나치게 먼 값은 35일로 자른다', () => {
    const c = clockAt(NOW_1128)
    const g = new PexelsCallGuard(c, 0)
    g.onQuotaHeaders(24999, RESET_1221)
    expect(g.isStopped()).toBe(false)
    g.onQuotaHeaders(0, null)
    expect(g.stoppedUntilMs()).toBe(NOW_1128 + 60 * 60 * 1000)
    const g2 = new PexelsCallGuard(c, 0)
    g2.onQuotaHeaders(0, NOW_1128 / 1000 + 400 * 24 * 3600)
    expect(g2.stoppedUntilMs()).toBe(NOW_1128 + PEXELS_QUOTA_STOP_MAX_MS)
  })
  it('429 는 기존처럼 1시간 멈춤, 더 긴 한도 멈춤을 줄이지 않는다', () => {
    const c = clockAt(NOW_1128)
    const g = new PexelsCallGuard(c, 0)
    g.onQuotaHeaders(0, RESET_1221)
    g.onStatus(429)
    expect(g.stoppedUntilMs()).toBe(RESET_1221 * 1000)
  })
})

describe('pexels-quota-1128 → pexels-off-1211: 검색 스텁(사장님 12/11 15:00 "Pexels는 계속 꺼 두고")', () => {
  beforeEach(() => resetPexelsSearchCacheForTest())
  afterEach(() => vi.restoreAllMocks())

  it('키가 있어도·없어도 호출하지 않고 pexels_disabled 를 돌려준다(다음 출처로)', async () => {
    const f = vi.fn(async () => res(200, { photos: [photo(1)] }))
    expect(await pexelsSearch({ query: 'blue mosque', per_page: 5 }, { apiKey: '', fetchImpl: f as never, guard: new PexelsCallGuard(clockAt(0), 0) })).toEqual({ error: 'pexels_disabled' })
    expect(await pexelsSearch({ query: 'blue mosque', per_page: 5 }, { apiKey: 'k', fetchImpl: f as never, guard: new PexelsCallGuard(clockAt(0), 0), spaced: true })).toEqual({ error: 'pexels_disabled' })
    expect(f).not.toHaveBeenCalled()
  })

  it('동시에 여러 번(갤러리 Promise.all 모양) 불러도, 시각이 12/21 을 지나도 실제 호출 0', async () => {
    const f = vi.fn(async () => res(200, { photos: [photo(2)] }))
    vi.stubGlobal('fetch', f)
    try {
      const c = clockAt(Date.parse('2027-01-01T00:00:00+09:00'))
      const out = await Promise.all([1, 2, 3, 4].map(() => pexelsSearch({ query: 'tropical beach travel', per_page: 1 }, { apiKey: 'k', now: c.now })))
      expect(out.every((r) => r && 'error' in r && r.error === 'pexels_disabled')).toBe(true)
      expect(f).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('끈 동안 키워드 확인은 키워드를 지우지 않는다(true), 히어로 검색은 빈 결과로 다음 출처 — 호출 0', async () => {
    const prev = process.env.PEXELS_API_KEY
    process.env.PEXELS_API_KEY = 'test-key'
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    try {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(await pexelsKeywordHasPhotos('Blue Mosque Istanbul')).toBe(true)
      expect(await searchPexelsHeroCandidates('Blue Mosque Istanbul', 5, 'q')).toEqual([])
      expect(f).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
      if (prev === undefined) delete process.env.PEXELS_API_KEY
      else process.env.PEXELS_API_KEY = prev
    }
  })
})

describe('pexels-quota-1128 → pexels-off-1211: 정적 가드', () => {
  it('pexels-service 에는 Pexels 주소·패키지·네트워크 호출이 없다', () => {
    const src = readFileSync('lib/pexels-service.ts', 'utf8')
    expect(src).not.toContain('client.photos.search')
    expect(src).not.toContain("from 'pexels'")
    expect(src).not.toMatch(/api\.pexels\.com/)
    expect(src).not.toMatch(/\bfetch\(/)
    expect(PEXELS_RESULT_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000)
  })
})
