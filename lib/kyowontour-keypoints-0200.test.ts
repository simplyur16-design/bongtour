import { describe, expect, it } from 'vitest'
import { runKyowonKeyPoints0200, KYOWON_KEYPOINTS_0200_MIN_GAP_MS, type KyowonKp0200Deps } from '@/lib/kyowontour-keypoints-0200'

function fake(opts: { budget: number; n: number; detailStatus?: (i: number) => number; tabStatus?: (i: number) => number; throwAt?: number }) {
  let clock = 1_000_000
  const calls: Array<{ kind: 'detail' | 'tab'; at: number }> = []
  const saved: string[] = []
  let di = 0, ti = 0
  const deps: KyowonKp0200Deps = {
    remainingBudget: async () => opts.budget,
    listCandidates: async () => Array.from({ length: opts.n }, (_, i) => ({ code: 'K' + i, originUrl: 'https://www.kyowontour.com/goods/goodsEventDetail?tourCode=K' + i })),
    fetchDetailHtml: async () => {
      const i = di++
      calls.push({ kind: 'detail', at: clock })
      if (opts.throwAt === i) throw new Error('timeout')
      clock += 300
      return { status: opts.detailStatus?.(i) ?? 200, html: 'h' }
    },
    extractHidden: () => ({ tourCode: 'K', menuCode: 'M', tourId: '1', masterCode: 'A', masterId: '2' }),
    fetchTab1: async () => {
      const i = ti++
      calls.push({ kind: 'tab', at: clock })
      clock += 200
      return { status: opts.tabStatus?.(i) ?? 200, detail: { point: [] } }
    },
    putRaw: async (code) => void saved.push(code),
    sleep: async (ms) => void (clock += ms),
    now: () => clock,
  }
  return { deps, calls, saved }
}

describe('교원 02:00 핵심 포인트 원문 단계 — 상한·간격·멈춤', () => {
  it('남은 교원 몫(예: 15 중 등록대기 수집이 9 사용 → 6) 안에서만: 상품당 상세1+탭1, 요청 6 = 상품 3', async () => {
    const f = fake({ budget: 6, n: 20 })
    const r = await runKyowonKeyPoints0200(f.deps)
    expect(r.requests).toBe(6)
    expect(f.calls.length).toBe(6)
    expect(f.saved).toEqual(['K0', 'K1', 'K2'])
  })
  it('예산 15를 넘지 않는다(후보 100이어도 요청 ≤ 15, 홀수 남으면 다음 상품은 시작 안 함)', async () => {
    const f = fake({ budget: 15, n: 100 })
    const r = await runKyowonKeyPoints0200(f.deps)
    expect(r.requests).toBe(14)
    expect(f.calls.length).toBeLessThanOrEqual(15)
  })
  it('남은 몫 0·1 이면 요청 0', async () => {
    for (const b of [0, 1]) {
      const f = fake({ budget: b, n: 5 })
      await runKyowonKeyPoints0200(f.deps)
      expect(f.calls.length).toBe(0)
    }
  })
  it('동시 1·요청 사이 최소 5초', async () => {
    const f = fake({ budget: 10, n: 10 })
    await runKyowonKeyPoints0200(f.deps)
    for (let i = 1; i < f.calls.length; i += 1) expect(f.calls[i]!.at - f.calls[i - 1]!.at).toBeGreaterThanOrEqual(KYOWON_KEYPOINTS_0200_MIN_GAP_MS)
  })
  it('403 → 바로 멈춤, 재시도 0', async () => {
    const f = fake({ budget: 15, n: 10, detailStatus: (i) => (i === 1 ? 403 : 200) })
    const r = await runKyowonKeyPoints0200(f.deps)
    expect(r.stop).toEqual({ code: 'K1', reason: 'detail_403' })
    expect(f.calls.length).toBe(3)
    expect(f.saved).toEqual(['K0'])
  })
  it('탭 429 → 바로 멈춤, 재시도 0', async () => {
    const f = fake({ budget: 15, n: 10, tabStatus: (i) => (i === 0 ? 429 : 200) })
    const r = await runKyowonKeyPoints0200(f.deps)
    expect(r.stop?.reason).toBe('tab1_429')
    expect(f.calls.length).toBe(2)
    expect(f.saved).toEqual([])
  })
  it('타임아웃(예외) → 바로 멈춤', async () => {
    const f = fake({ budget: 15, n: 10, throwAt: 0 })
    const r = await runKyowonKeyPoints0200(f.deps)
    expect(r.stop?.reason).toMatch(/^detail_error/)
    expect(f.calls.length).toBe(1)
  })
})
