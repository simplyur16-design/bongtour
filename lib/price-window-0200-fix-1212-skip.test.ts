import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  PRICE_WINDOW_CHILD_NETWORK_EXIT,
  PRICE_WINDOW_CHILD_STOP_EXIT,
  assertPriceWindowCollectOk,
  runPythonInPriceWindow,
  type PriceWindowGuardView,
} from '@/lib/price-window-humanlike'
import {
  clearSupplierSweepPause,
  createSupplierSweepPacer,
} from '@/lib/supplier-sweep-pacing'
import {
  PRICE_WINDOW_SUPPLIER_ORDER,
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

describe('② 상품 하나 오류로 공급사 전체를 멈추지 않는다(403·429 는 즉시 멈춤 유지)', () => {
  const resetErr = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code: 'ECONNRESET' }) })

  function sweepWithPacer(supplier: string, urls: string[], seen: string[]): PriceWindowSweeps[keyof PriceWindowSweeps] {
    return async () => {
      const pacer = createSupplierSweepPacer(supplier, { sleep: async () => {} })
      let processed = 0
      for (const u of urls) {
        if (!(await pacer.beforeProduct())) break
        processed += 1
        try {
          if (u === 'CODE_ERROR') throw new Error('입력된 상품코드 조회 결과가 없습니다')
          await globalThis.fetch(u)
          seen.push(u)
        } catch (err) {
          await pacer.onError(err)
        }
      }
      return { processed }
    }
  }

  function sweepsWith(over: Partial<PriceWindowSweeps>): PriceWindowSweeps {
    const noop = async () => ({ processed: 0 })
    return { ...Object.fromEntries(PRICE_WINDOW_SUPPLIER_ORDER.map((s) => [s, noop])), ...over } as PriceWindowSweeps
  }

  it('연결 실패(재시도 1번 뒤에도 실패) 상품만 건너뛰고 같은 공급사의 다음 상품을 계속, 문자·6시간 정지 없음', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const seen: string[] = []
    const fetchImpl: typeof fetch = async (input) => {
      if (String(input).includes('/p1')) throw resetErr()
      return new Response('{"ok":1}', { status: 200 })
    }
    const urls = ['https://www.modetour.com/package/p1', 'CODE_ERROR', 'https://www.modetour.com/package/p2', 'https://www.modetour.com/package/p3']
    const r = await runPriceWindow(fakePrisma(), { sweeps: sweepsWith({ modetour: sweepWithPacer('modetour', urls, seen) }), fetchImpl, sleep: async () => {}, random: () => 0 })
    expect(seen).toEqual(['https://www.modetour.com/package/p2', 'https://www.modetour.com/package/p3'])
    const m = r.ran && r.suppliers.find((s) => s.supplier === 'modetour')
    expect(m).toMatchObject({ status: 'done', stopReason: null })
    expect(m && (m.result as { processed: number }).processed).toBe(4)
  })

  it('403 은 지금처럼 즉시 그 공급사 멈춤(다음 상품 요청 0), 429 도 같다', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    for (const status of [403, 429]) {
      clearSupplierSweepPause()
      const sent: string[] = []
      const fetchImpl: typeof fetch = async (input) => {
        sent.push(String(input))
        return String(input).includes('/p1') ? new Response('no', { status }) : new Response('{"ok":1}', { status: 200 })
      }
      const urls = ['https://www.verygoodtour.com/p1', 'https://www.verygoodtour.com/p2']
      const r = await runPriceWindow(fakePrisma(), { sweeps: sweepsWith({ verygoodtour: sweepWithPacer('verygoodtour', urls, []) }), fetchImpl, sleep: async () => {}, random: () => 0 })
      expect(sent).toEqual(['https://www.verygoodtour.com/p1'])
      expect(r.ran && r.suppliers.find((s) => s.supplier === 'verygoodtour')).toMatchObject({ status: 'stopped', stopReason: 'http_' + status })
    }
  })
  describe('파이썬 자식: 5xx·빈 응답은 그 상품만 건너뛰고, 403·429 만 공급사 전체 즉시 멈춤', () => {
    type Outcome = { code: number; stderr: string } | 'ok'
    function pythonSweep(supplier: string, outcomes: Outcome[], ran: number[]): PriceWindowSweeps[keyof PriceWindowSweeps] {
      return async () => {
        const pacer = createSupplierSweepPacer(supplier, { sleep: async () => {} })
        let processed = 0
        for (let i = 0; i < outcomes.length; i += 1) {
          if (!(await pacer.beforeProduct())) break
          processed += 1
          try {
            // 실제 수집 함수처럼 파이썬 실패는 안쪽에서 삼키고, 수집 직후 검사(assertPriceWindowCollectOk)에서 건너뛴다
            await runPythonInPriceWindow(supplier, ['-m', 'scripts.x', 'u'], {}, async () => {
              ran.push(i)
              const o = outcomes[i]!
              if (o === 'ok') return 'ok'
              throw Object.assign(new Error('Command failed'), o)
            }).catch(() => undefined)
            assertPriceWindowCollectOk(supplier)
          } catch (err) {
            await pacer.onError(err)
          }
        }
        return { processed }
      }
    }

    it('5xx 상품·빈 응답 상품은 건너뛰고 다음 상품이 계속 돈다(공급사 done)', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const ran: number[] = []
      const outcomes: Outcome[] = [
        { code: PRICE_WINDOW_CHILD_NETWORK_EXIT, stderr: '[price-window-child-skip] http_5xx www.lottetour.com\n' },
        { code: PRICE_WINDOW_CHILD_NETWORK_EXIT, stderr: '[price-window-child-skip] empty_body www.lottetour.com\n' },
        'ok',
        'ok',
      ]
      const r = await runPriceWindow(fakePrisma(), { sweeps: sweepsWith({ lottetour: pythonSweep('lottetour', outcomes, ran) }), fetchImpl: async () => new Response('{}'), sleep: async () => {}, random: () => 0 })
      expect(ran).toEqual([0, 1, 2, 3])
      const l = r.ran && r.suppliers.find((s) => s.supplier === 'lottetour')
      expect(l).toMatchObject({ status: 'done', stopReason: null })
      expect(l && (l.result as { processed: number }).processed).toBe(4)
    })

    it('403·429 는 그 공급사 전체를 즉시 멈춘다(다음 상품 실행 0)', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.spyOn(console, 'log').mockImplementation(() => {})
      for (const reason of ['http_403', 'http_429'] as const) {
        clearSupplierSweepPause()
        const ran: number[] = []
        const outcomes: Outcome[] = [{ code: PRICE_WINDOW_CHILD_STOP_EXIT, stderr: '[price-window-child-stop] ' + reason + ' www.kyowontour.com\n' }, 'ok']
        const r = await runPriceWindow(fakePrisma(), { sweeps: sweepsWith({ kyowontour: pythonSweep('kyowontour', outcomes, ran) }), fetchImpl: async () => new Response('{}'), sleep: async () => {}, random: () => 0 })
        expect(ran).toEqual([0])
        expect(r.ran && r.suppliers.find((s) => s.supplier === 'kyowontour')).toMatchObject({ status: 'stopped', stopReason: reason })
      }
    })
  })
})

