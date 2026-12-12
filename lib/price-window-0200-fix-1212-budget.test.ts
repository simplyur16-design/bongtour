import {
  readFileSync,
} from 'node:fs'
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  priceWindowShouldStopSupplier,
  runInPriceWindowHumanlike,
  setPriceWindowSupplierDeadline,
  type PriceWindowGuardView,
} from '@/lib/price-window-humanlike'
import {
  clearSupplierSweepPause,
  createSupplierSweepPacer,
} from '@/lib/supplier-sweep-pacing'
import {
  PRICE_WINDOW_SUPPLIER_BUDGET_MS,
  PRICE_WINDOW_SUPPLIER_ORDER,
  PRICE_WINDOW_TOTAL_BUDGET_MS,
  runPriceWindow,
  type PriceWindowSweeps,
} from '@/lib/price-window-0200'
import {
  PRICE_WINDOW_RUN_STATE_KEY,
} from '@/lib/parse2/recollect/active-1206'

// 공급사 실서버 호출 0 — 가짜 fetch·가짜 exec·가짜 DB 만 쓴다(사장님 2026-12-12 11:19 수정 3건 시험).

afterEach(() => {
  vi.restoreAllMocks()
  clearSupplierSweepPause()
})

function view(stopped: Record<string, 'http_403' | 'network_error'> = {}) {
  const stops = new Map<string, { reason: 'http_403' | 'http_429' | 'http_5xx' | 'empty_body' | 'network_error' | 'http_cap'; url: string }>(
    Object.entries(stopped).map(([k, v]) => [k, { reason: v, url: 'https://www.' + k + '.com/x' }]),
  )
  const stopSupplier = vi.fn((s: string, reason: 'http_403' | 'http_429' | 'http_5xx' | 'empty_body' | 'network_error' | 'http_cap', url: string) => {
    if (!stops.has(s)) stops.set(s, { reason, url })
  })
  const v: PriceWindowGuardView = {
    stoppedFor: (s) => stops.get(s) ?? null,
    callCountFor: () => 0,
    stopSupplier,
    resumeSupplier: (s) => (stops.get(s)?.reason === 'network_error' ? stops.delete(s) : false),
  }
  return { v, stopSupplier, stops }
}

function fakePrisma() {
  let row: Record<string, unknown> | null = null
  const upsert = vi.fn(async (a: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
    row = row ? { ...row, ...a.update } : { lastStartedAt: null, lastFinishedAt: null, ...a.create }
    return row
  })
  const findUnique = vi.fn(async ({ where }: { where: { supplierKey: string } }) => (where.supplierKey === PRICE_WINDOW_RUN_STATE_KEY ? row : null))
  return { scraperSupplierState: { upsert, findUnique } } as never
}

describe('③ 공급사마다 시간 나눠서 02:00 창 안에 모두', () => {
  it('7곳 모두 예산이 있고 합이 창 3시간과 같다(환경변수 없음)', () => {
    expect(Object.keys(PRICE_WINDOW_SUPPLIER_BUDGET_MS).sort()).toEqual([...PRICE_WINDOW_SUPPLIER_ORDER].sort())
    expect(Object.values(PRICE_WINDOW_SUPPLIER_BUDGET_MS).every((ms) => ms >= 10 * 60 * 1000)).toBe(true)
    expect(Object.values(PRICE_WINDOW_SUPPLIER_BUDGET_MS).reduce((a, b) => a + b, 0)).toBe(PRICE_WINDOW_TOTAL_BUDGET_MS)
    expect(PRICE_WINDOW_TOTAL_BUDGET_MS).toBe(3 * 60 * 60 * 1000)
    expect(readFileSync('lib/price-window-0200.ts', 'utf8')).not.toMatch(/process\.env/)
  })

  it('예산 끝 시각이 지나면 time_budget(새 상품 시작 안 함), 창 밖이면 null', async () => {
    let t = 1_000_000
    const { v } = view()
    expect(priceWindowShouldStopSupplier('hanatour')).toBeNull()
    await runInPriceWindowHumanlike(
      v,
      async () => {
        setPriceWindowSupplierDeadline('hanatour', t + 1000)
        expect(priceWindowShouldStopSupplier('hanatour')).toBeNull()
        t += 1000
        expect(priceWindowShouldStopSupplier('hanatour')).toBe('time_budget')
        expect(priceWindowShouldStopSupplier('modetour')).toBeNull()
      },
      { now: () => new Date(t) },
    )
  })

  it('하나투어가 예산(40분)을 다 쓰면 거기서 멈추고 나머지 6곳이 모두 시작된다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    let t = Date.parse('2026-12-12T17:00:00.000Z')
    const started: string[] = []
    let hanaProducts = 0
    const mk = (s: string) => async () => {
      started.push(s)
      if (s !== 'hanatour') return { processed: 0 }
      const pacer = createSupplierSweepPacer('hanatour', { sleep: async () => {} })
      for (let i = 0; i < 40; i += 1) {
        if (!(await pacer.beforeProduct())) break
        hanaProducts += 1
        t += 10 * 60 * 1000 // 상품 하나 10분
      }
      return { processed: hanaProducts }
    }
    const sweeps = Object.fromEntries(PRICE_WINDOW_SUPPLIER_ORDER.map((s) => [s, mk(s)])) as PriceWindowSweeps
    const r = await runPriceWindow(fakePrisma(), { sweeps, fetchImpl: async () => new Response('{}'), sleep: async () => {}, random: () => 0, now: () => new Date(t) })
    expect(hanaProducts).toBe(4)
    expect(started).toEqual([...PRICE_WINDOW_SUPPLIER_ORDER])
    expect(r.ran && r.suppliers.map((s) => s.status)).toEqual(PRICE_WINDOW_SUPPLIER_ORDER.map(() => 'done'))
  })

  it('한진 sweep 도 창 예산을 본다', () => {
    expect(readFileSync('lib/hanjintour-price-sweep.ts', 'utf8')).toMatch(/priceWindowShouldStopSupplier\('hanjintour'\) === 'time_budget'/)
  })
})
