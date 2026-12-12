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
  RecollectHardStopError,
  createRecollectGuard,
} from '@/lib/parse2/recollect/guard'
import {
  PRICE_WINDOW_CHILD_GAP_MAX_ENV,
  PRICE_WINDOW_CHILD_GAP_MIN_ENV,
  PRICE_WINDOW_CHILD_NETWORK_EXIT,
  PRICE_WINDOW_CHILD_PACING_ENV,
  PRICE_WINDOW_CHILD_STOP_EXIT,
  PRICE_WINDOW_PYTHON_RUNNER_MODULE,
  runInPriceWindowHumanlike,
  runPythonInPriceWindow,
  type PriceWindowGuardView,
} from '@/lib/price-window-humanlike'
import {
  clearSupplierSweepPause,
} from '@/lib/supplier-sweep-pacing'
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

describe('① 02:00 창 브라우저·파이썬 수집: 막지 않고 속도·멈춤 규칙으로 띄운다', () => {
  const argv = ['-m', 'scripts.calendar_e2e_scraper_ybtour.calendar_price_scraper', 'https://www.ybtour.co.kr/p/1']

  it('창 밖: 원래 argv·env 그대로(대기 0) — 관문은 호출 쪽 assertSupplierSpawnAllowed 가 지킨다', async () => {
    const exec = vi.fn(async (a: string[], e: Record<string, string | undefined>) => ({ a, e }))
    const r = await runPythonInPriceWindow('ybtour', argv, { A: '1' }, exec)
    expect(r.a).toEqual(argv)
    expect(r.e).toEqual({ A: '1' })
  })

  it('창 안: 띄우기 전 8초 이상 대기, 실행기 모듈로 감싸고 속도 표시를 넘긴다', async () => {
    const sleeps: number[] = []
    const { v } = view()
    const exec = vi.fn(async (a: string[], e: Record<string, string | undefined>) => ({ a, e }))
    const r = await runInPriceWindowHumanlike(v, () => runPythonInPriceWindow('ybtour', argv, { A: '1' }, exec), {
      sleep: async (ms) => void sleeps.push(ms),
      random: () => 0,
    })
    expect(sleeps).toEqual([8000])
    expect(r.a).toEqual(['-m', PRICE_WINDOW_PYTHON_RUNNER_MODULE, argv[1], argv[2]])
    expect(r.e).toMatchObject({ A: '1', [PRICE_WINDOW_CHILD_PACING_ENV]: '1', [PRICE_WINDOW_CHILD_GAP_MIN_ENV]: '8000', [PRICE_WINDOW_CHILD_GAP_MAX_ENV]: '20000' })
  })

  it('창 안: 이미 멈춘 공급사는 띄우지 않는다', async () => {
    const { v } = view({ ybtour: 'http_403' })
    const exec = vi.fn(async () => 'x')
    await expect(runInPriceWindowHumanlike(v, () => runPythonInPriceWindow('ybtour', argv, {}, exec), { sleep: async () => {} })).rejects.toBeInstanceOf(
      RecollectHardStopError,
    )
    expect(exec).not.toHaveBeenCalled()
  })

  it('자식 종료 97(403·429) → 그 공급사 멈춤 기록 + 막힘 오류, 98(연결 실패·5xx·빈 응답) → 상품 단위 network_error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const [code, stderr, reason] of [
      [PRICE_WINDOW_CHILD_STOP_EXIT, '[price-window-child-stop] http_429 www.ybtour.co.kr\n', 'http_429'],
      [PRICE_WINDOW_CHILD_STOP_EXIT, '[price-window-child-stop] http_403 www.ybtour.co.kr\n', 'http_403'],
      [PRICE_WINDOW_CHILD_NETWORK_EXIT, '[price-window-child-skip] network_error www.ybtour.co.kr\n', 'network_error'],
      [PRICE_WINDOW_CHILD_NETWORK_EXIT, '[price-window-child-skip] http_5xx www.ybtour.co.kr\n', 'network_error'],
      [PRICE_WINDOW_CHILD_NETWORK_EXIT, '[price-window-child-skip] empty_body www.ybtour.co.kr\n', 'network_error'],
    ] as const) {
      const { v, stopSupplier } = view()
      const exec = vi.fn(async () => {
        throw Object.assign(new Error('Command failed'), { code, stderr })
      })
      let err: unknown
      await runInPriceWindowHumanlike(v, () => runPythonInPriceWindow('ybtour', argv, {}, exec), { sleep: async () => {} }).catch((e) => (err = e))
      expect(err).toBeInstanceOf(RecollectHardStopError)
      expect((err as RecollectHardStopError).reason).toBe(reason)
      expect(stopSupplier).toHaveBeenCalledWith('ybtour', reason, 'https://www.ybtour.co.kr/')
      expect(exec).toHaveBeenCalledTimes(1) // 재시도 0
    }
  })

  it('수집 경로 5곳은 창 안 차단 함수를 부르지 않고 runPythonInPriceWindow 로 띄우며, 관문 확인은 그대로 먼저 한다', () => {
    const sites: Array<[string, string]> = [
      ['lib/admin-departure-rescrape.ts', 'python:ybtour-calendar-scraper'],
      ['lib/hanatour-departures.ts', 'python:hanatour-departures'],
      ['lib/lottetour-departures.ts', 'python:lottetour-departures'],
      ['lib/kyowontour-departures.ts', 'python:kyowontour-departures'],
    ]
    for (const [f, via] of sites) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).not.toMatch(/assertPriceWindowBrowserE2eAllowed\(\)/)
      const gate = src.indexOf("assertSupplierSpawnAllowed('" + via + "')")
      const run = src.indexOf('runPythonInPriceWindow(', gate)
      expect(gate, f).toBeGreaterThan(0)
      expect(run, f).toBeGreaterThan(gate)
    }
    expect(readFileSync('scripts/calendar_e2e_common/price_window_run.py', 'utf8')).toMatch(/MIN_GAP_FLOOR_MS = 5000/)
  })

  it('가드 stopSupplier: 요청 없이 그 공급사만 멈추고, network_error 만 resumeSupplier 로 풀린다', () => {
    const fetchImpl = vi.fn(async () => new Response('x'))
    const g = createRecollectGuard({ fetchImpl, stopScope: 'supplier' })
    g.stopSupplier('ybtour', 'http_429', 'https://www.ybtour.co.kr/')
    g.stopSupplier('kyowontour', 'network_error', 'https://www.kyowontour.com/')
    expect(g.stoppedFor('ybtour')?.reason).toBe('http_429')
    expect(g.stoppedFor('hanatour')).toBeNull()
    expect(g.resumeSupplier('ybtour')).toBe(false)
    expect(g.resumeSupplier('kyowontour')).toBe(true)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

