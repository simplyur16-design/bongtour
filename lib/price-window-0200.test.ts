import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  PRICE_WINDOW_CRON,
  PRICE_WINDOW_DUE_SLACK_MS,
  PRICE_WINDOW_GAP_BY_SUPPLIER,
  PRICE_WINDOW_HOURLY_CAP_BY_SUPPLIER,
  PRICE_WINDOW_LIMIT_BY_SUPPLIER,
  PRICE_WINDOW_NETWORK_COOLDOWN_MS,
  PRICE_WINDOW_SUPPLIER_ORDER,
  PRICE_WINDOW_WAIT_MAX_MS,
  runPriceWindow,
  type PriceWindowSweeps,
} from '@/lib/price-window-0200'
import {
  PRICE_WINDOW_RUN_STATE_KEY,
  isRecollect1206ActiveInProcess,
  deferIfRecollect1206Active,
} from '@/lib/parse2/recollect/active-1206'
import { recollectSupplierOfUrl, RECOLLECT_FIXED_USER_AGENT } from '@/lib/parse2/recollect/guard'
import { supplierDailySweepDueCutoff } from '@/lib/supplier-daily-sweep-due'
import { assertPriceWindowCollectOk } from '@/lib/price-window-humanlike'
import { clearSupplierSweepPause, createSupplierSweepPacer, getSupplierSweepPause } from '@/lib/supplier-sweep-pacing'

// 공급사 실서버 호출 0 — 가짜 fetch·가짜 DB·가짜 sweep 만 쓴다.
const URL_BY_SUPPLIER: Record<string, string> = {
  hanatour: 'https://gw.hanatour.com/x',
  modetour: 'https://b2c-api.modetour.com/x',
  verygoodtour: 'https://www.verygoodtour.com/x',
  ybtour: 'https://papi.ybtour.co.kr/x',
  lottetour: 'https://www.lottetour.com/x',
  kyowontour: 'https://www.kyowontour.com/x',
}

function fakePrisma(initialRow: { lastStartedAt: Date | null; lastFinishedAt: Date | null } | null = null) {
  let row = initialRow
  const upsert = vi.fn(async (a: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
    row = (row ? { ...row, ...a.update } : { lastStartedAt: null, lastFinishedAt: null, ...a.create }) as never
    return row
  })
  const findUnique = vi.fn(async ({ where }: { where: { supplierKey: string } }) => (where.supplierKey === PRICE_WINDOW_RUN_STATE_KEY ? row : null))
  return { prisma: { scraperSupplierState: { upsert, findUnique } } as never, upsert, getRow: () => row }
}

/** 실제 sweep 처럼 상품마다 페이서·수집 직후 검사(assertPriceWindowCollectOk)·onError 를 거치는 가짜 sweep */
function pacedSweep(supplier: string, products: string[]) {
  return async () => {
    const pacer = createSupplierSweepPacer(supplier, { sleep: async () => {} })
    let processed = 0
    let written = 0
    for (const p of products) {
      if (!(await pacer.beforeProduct())) break
      processed += 1
      try {
        await globalThis.fetch(URL_BY_SUPPLIER[supplier]! + '?' + p).catch(() => undefined)
        assertPriceWindowCollectOk(supplier)
        written += 1
      } catch (err) {
        await pacer.onError(err)
      }
    }
    return { processed, written }
  }
}

function sweepsCalling(log: string[], opts?: { onCall?: (s: string) => Promise<void> }): PriceWindowSweeps {
  const mk = (s: string) => async () => {
    log.push(`start:${s}`)
    if (s === 'hanjintour') {
      // 한진은 화면 방식(브라우저) — 이 창의 fetch 를 쓰지 않는다(가짜 화면 세션 시험은 hanjintour-price-sweep.test.ts)
      if (opts?.onCall) await opts.onCall(s)
      log.push(`end:${s}`)
      return { supplier: 'hanjintour', stoppedReason: null }
    }
    await globalThis.fetch(URL_BY_SUPPLIER[s]!)
    await globalThis.fetch(URL_BY_SUPPLIER[s]! + '?2')
    if (opts?.onCall) await opts.onCall(s)
    log.push(`end:${s}`)
    return { processed: 2 }
  }
  return Object.fromEntries(PRICE_WINDOW_SUPPLIER_ORDER.map((s) => [s, mk(s)])) as PriceWindowSweeps
}

describe('02시 정기 가격 창', () => {
  afterEach(() => vi.restoreAllMocks())

  it('매일 02:00 KST, 날짜 하드코딩 없음, 한진 신규수집은 같은 02:00 창 추가 단계(10:30 별도 cron 없음)', () => {
    expect(PRICE_WINDOW_CRON).toBe('0 2 * * *')
    const src = readFileSync('lib/price-window-0200.ts', 'utf8') + readFileSync('lib/instrumentation-price-window-0200-cron.ts', 'utf8')
    expect(src).not.toMatch(/(new Date|Date\.parse)\(\s*['"`]2026/)
    expect(src).toContain("PRICE_WINDOW_TIMEZONE = 'Asia/Seoul'")
    // 사장님 2026-12-12 09:09 「서버 크론 3개는 02:00 안으로」: 한진 신규 수집은 02:00 창 추가 단계에서만 돈다
    const hj = readFileSync('lib/instrumentation-hanjintour-sweep-cron.ts', 'utf8')
    expect(hj).not.toContain('cron.schedule(')
    expect(hj).not.toContain('30 10 * * *')
    expect(readFileSync('lib/price-window-0200-extras.ts', 'utf8')).toContain('runHanjintourDailyIngestInPriceWindow()')
  })

  it('연결 실패 쿨다운은 30~60분', () => {
    expect(PRICE_WINDOW_NETWORK_COOLDOWN_MS).toEqual({ minMs: 30 * 60_000, maxMs: 60 * 60_000 })
  })

  it('승인 간격·시간당 상한 표', () => {
    // 12/7 19:24 '사람하듯 천천히': 모든 fetch 공급사 요청 사이 8~20초, 시간당 180 (예전 4~8초·300~400 보다 느림)
    for (const s of ['hanatour', 'ybtour', 'modetour', 'verygoodtour', 'lottetour', 'kyowontour'] as const) {
      expect(PRICE_WINDOW_GAP_BY_SUPPLIER[s]).toEqual({ minMs: 8000, maxMs: 20000 })
      expect(PRICE_WINDOW_HOURLY_CAP_BY_SUPPLIER[s]).toBe(180)
    }
  })

  it('한진은 마지막 차례(앞 공급사가 다 끝난 뒤 혼자), 간격 4~7초·시간당 300 은 화면 가드 값과 같다', async () => {
    const g = await import('@/lib/hanjintour-screen/guard')
    expect(PRICE_WINDOW_SUPPLIER_ORDER[PRICE_WINDOW_SUPPLIER_ORDER.length - 1]).toBe('hanjintour')
    expect(PRICE_WINDOW_GAP_BY_SUPPLIER.hanjintour).toEqual({ minMs: g.SCREEN_GAP_MIN_MS, maxMs: g.SCREEN_GAP_MAX_MS })
    expect(PRICE_WINDOW_GAP_BY_SUPPLIER.hanjintour).toEqual({ minMs: 4000, maxMs: 7000 })
    expect(PRICE_WINDOW_HOURLY_CAP_BY_SUPPLIER.hanjintour).toBe(g.SCREEN_ACTIONS_PER_HOUR)
    expect(readFileSync('lib/price-window-0200.ts', 'utf8')).toContain("import('@/lib/hanjintour-price-sweep')")
  })

  it('한진 화면 멈춤(sweep 결과 stoppedReason)은 stopped 로 보고하고 앞 공급사 결과는 그대로', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const sweeps = sweepsCalling([])
    sweeps.hanjintour = async () => ({ supplier: 'hanjintour', stoppedReason: 'http_429' })
    const { prisma } = fakePrisma()
    const r = await runPriceWindow(prisma, { sweeps, fetchImpl: async () => new Response('{"ok":1}'), sleep: async () => {}, random: () => 0 })
    expect(r.ran && r.suppliers.find((s) => s.supplier === 'hanjintour')).toMatchObject({ status: 'stopped', stopReason: 'http_429' })
    expect(r.ran && r.suppliers.filter((s) => s.status === 'done')).toHaveLength(6)
  })

  it('롯데·교원 호스트도 가드가 공급사로 인식한다', () => {
    expect(recollectSupplierOfUrl('https://www.lottetour.com/a')).toBe('lottetour')
    expect(recollectSupplierOfUrl('https://www.kyowontour.com/a')).toBe('kyowontour')
  })

  it('공급사를 순서대로 하나씩, 요청은 동시 1·고정 UA·공급사별 간격으로 나간다', async () => {
    const log: string[] = []
    const sent: { url: string; ua: string | null }[] = []
    const sleeps: number[] = []
    let inFlight = 0
    let maxInFlight = 0
    const fetchImpl: typeof fetch = async (input, init) => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await Promise.resolve()
      sent.push({ url: String(input), ua: new Headers(init?.headers).get('user-agent') })
      inFlight -= 1
      return new Response('{"ok":1}', { status: 200 })
    }
    const { prisma } = fakePrisma()
    const r = await runPriceWindow(prisma, {
      sweeps: sweepsCalling(log),
      fetchImpl,
      swapGlobalFetch: true,
      sleep: async (ms) => void sleeps.push(ms),
      random: () => 0,
    })
    expect(r.ran).toBe(true)
    expect(log).toEqual(PRICE_WINDOW_SUPPLIER_ORDER.flatMap((s) => [`start:${s}`, `end:${s}`]))
    expect(maxInFlight).toBe(1)
    expect(sent.every((x) => x.ua === RECOLLECT_FIXED_USER_AGENT)).toBe(true)
    // 모든 공급사 요청 12개, 각 공급사 두 번째 요청 앞에 승인 간격(random=0 이면 최솟값)
    expect(sent).toHaveLength(12)
    expect(sleeps.filter((x) => x === 8000).length).toBeGreaterThan(0)
    expect(sleeps.every((x) => x >= 8000)).toBe(true)
    if (r.ran) expect(r.suppliers.map((s) => s.status)).toEqual(Array(7).fill('done'))
  })

  it('공급사별 하루 상품 수 상한이 sweep 에 limit 로 전달된다(200 → 공급사별)', async () => {
    const limits: Record<string, number> = {}
    const sweeps = Object.fromEntries(
      PRICE_WINDOW_SUPPLIER_ORDER.map((s) => [s, async (_p: unknown, o: { limit: number }) => ((limits[s] = o.limit), { processed: 0 })]),
    ) as unknown as PriceWindowSweeps
    const { prisma } = fakePrisma()
    await runPriceWindow(prisma, { sweeps, fetchImpl: async () => new Response('{"ok":1}'), sleep: async () => {}, random: () => 0 })
    expect(limits).toEqual({ ...PRICE_WINDOW_LIMIT_BY_SUPPLIER })
    expect(Object.values(limits).every((n) => n <= 40)).toBe(true)
  })

  it('403 한 번이면 그 공급사는 즉시 멈추고(재시도·추가 요청 0) 다음 공급사는 계속, 전역 fetch 는 원복', async () => {
    const before = globalThis.fetch
    const log: string[] = []
    const sent: string[] = []
    const fetchImpl: typeof fetch = async (input) => {
      sent.push(String(input))
      return String(input).includes('modetour') ? new Response('no', { status: 403 }) : new Response('{"ok":1}', { status: 200 })
    }
    const sweeps = sweepsCalling(log)
    sweeps.modetour = async () => {
      log.push('start:modetour')
      await globalThis.fetch(URL_BY_SUPPLIER.modetour!).catch(() => undefined)
      // sweep 이 던진 오류를 삼키고 다음 상품으로 가도 가드가 네트워크로 안 보낸다
      await globalThis.fetch(URL_BY_SUPPLIER.modetour! + '?2').catch(() => undefined)
      await globalThis.fetch(URL_BY_SUPPLIER.modetour! + '?3').catch(() => undefined)
      log.push('end:modetour')
      return { processed: 3 }
    }
    const { prisma } = fakePrisma()
    const r = await runPriceWindow(prisma, { sweeps, fetchImpl, sleep: async () => {}, random: () => 0 })
    expect(sent.filter((u) => u.includes('modetour'))).toHaveLength(1)
    expect(sent.filter((u) => u.includes('verygoodtour'))).toHaveLength(2)
    expect(log).toContain('end:kyowontour')
    expect(r.ran && r.suppliers.find((s) => s.supplier === 'modetour')?.status).toBe('stopped')
    expect(r.ran && r.suppliers.find((s) => s.supplier === 'modetour')?.stopReason).toBe('http_403')
    expect(r.ran && r.suppliers.find((s) => s.supplier === 'ybtour')?.status).toBe('done')
    expect(globalThis.fetch).toBe(before)
  })

  it('빈 응답·5xx는 그 상품만 건너뛰고 같은 공급사 다음 상품은 계속(재시도·6시간 정지·문자 없음), 다음 공급사도 계속', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    for (const mode of ['empty', '503', '500'] as const) {
      clearSupplierSweepPause()
      const sent: string[] = []
      const fetchImpl: typeof fetch = async (input) => {
        sent.push(String(input))
        if (String(input).includes('hanatour') && String(input).includes('p1')) {
          return mode === 'empty' ? new Response('', { status: 200 }) : new Response('x', { status: Number(mode) })
        }
        return new Response('{"ok":1}', { status: 200 })
      }
      const { prisma } = fakePrisma()
      const sweeps = sweepsCalling([])
      sweeps.hanatour = pacedSweep('hanatour', ['p1', 'p2', 'p3'])
      const r = await runPriceWindow(prisma, { sweeps, fetchImpl, sleep: async () => {}, random: () => 0 })
      // p1 은 1번만(재시도 0), p2·p3 는 계속 요청된다
      expect(sent.filter((u) => u.includes('hanatour')), mode).toEqual([URL_BY_SUPPLIER.hanatour + '?p1', URL_BY_SUPPLIER.hanatour + '?p2', URL_BY_SUPPLIER.hanatour + '?p3'])
      expect(r.ran && r.suppliers[0], mode).toMatchObject({ status: 'done', stopReason: null, result: { processed: 3, written: 2 } })
      expect(r.ran && r.suppliers[1]!.status, mode).toBe('done')
      expect(getSupplierSweepPause('hanatour'), mode).toBeNull()
    }
  })

  it('403·429 는 지금처럼 그 공급사 전체를 즉시 멈춘다(다음 상품 요청 0)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    for (const status of [403, 429] as const) {
      clearSupplierSweepPause()
      const sent: string[] = []
      const fetchImpl: typeof fetch = async (input) => {
        sent.push(String(input))
        return String(input).includes('hanatour') && String(input).includes('p1') ? new Response('no', { status }) : new Response('{"ok":1}', { status: 200 })
      }
      const { prisma } = fakePrisma()
      const sweeps = sweepsCalling([])
      sweeps.hanatour = pacedSweep('hanatour', ['p1', 'p2', 'p3'])
      const r = await runPriceWindow(prisma, { sweeps, fetchImpl, sleep: async () => {}, random: () => 0 })
      expect(sent.filter((u) => u.includes('hanatour'))).toEqual([URL_BY_SUPPLIER.hanatour + '?p1'])
      expect(r.ran && r.suppliers[0]).toMatchObject({ status: 'stopped', stopReason: 'http_' + status })
      expect(r.ran && r.suppliers[1]!.status).toBe('done')
    }
  })

  describe('연결 실패(network_error): 6시간 정지·문자 없이 쿨다운 뒤 같은 날 남은 상품 이어서', () => {
    const resetErr = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code: 'ECONNRESET' }) })

    it('1번 끊겨도 30~60초 뒤 같은 요청을 1번 다시 보내 성공하면 멈추지 않는다(추가 요청은 그 1건뿐)', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const sent: string[] = []
      const sleeps: number[] = []
      let failedOnce = false
      const fetchImpl: typeof fetch = async (input) => {
        sent.push(String(input))
        if (String(input) === URL_BY_SUPPLIER.verygoodtour && !failedOnce) {
          failedOnce = true
          throw resetErr()
        }
        return new Response('{"ok":1}', { status: 200 })
      }
      const { prisma } = fakePrisma()
      const r = await runPriceWindow(prisma, { sweeps: sweepsCalling([]), fetchImpl, sleep: async (ms) => void sleeps.push(ms), random: () => 0 })
      expect(sent.filter((u) => u === URL_BY_SUPPLIER.verygoodtour)).toHaveLength(2)
      expect(sleeps).toContain(30_000)
      expect(r.ran && r.suppliers.every((s) => s.status === 'done')).toBe(true)
    })

    it('2번 연속 실패하면 그 공급사만 멈추고, 나머지를 마친 뒤 30~60분 쿨다운 → 남은 한도만큼 이어서(공급사당 1회, 6h 정지·문자 없음)', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const order: string[] = []
      const sleeps: number[] = []
      let down = true
      const fetchImpl: typeof fetch = async (input) => {
        order.push(String(input))
        if (String(input).includes('verygoodtour') && down) throw resetErr()
        return new Response('{"ok":1}', { status: 200 })
      }
      const limits: Array<{ s: string; limit: number }> = []
      const sweeps = sweepsCalling([])
      const mk = (s: 'verygoodtour') => async (_p: unknown, o: { limit: number }) => {
        limits.push({ s, limit: o.limit })
        await globalThis.fetch(URL_BY_SUPPLIER[s]!).catch(() => undefined)
        return { processed: limits.length === 1 ? 3 : 1 }
      }
      sweeps.verygoodtour = mk('verygoodtour') as never
      const sleep = async (ms: number) => {
        sleeps.push(ms)
        if (ms >= 29 * 60 * 1000) down = false // 쿨다운이 끝나면 연결 복구
      }
      const { prisma } = fakePrisma()
      const r = await runPriceWindow(prisma, { sweeps, fetchImpl, sleep, random: () => 0 })
      // 첫 회차: 요청 2번(원 요청 + 재시도 1번) 뒤 멈춤. 이어서 회차: 쿨다운(random 0 → 30분) 뒤 한도 30−3=27.
      expect(limits).toEqual([
        { s: 'verygoodtour', limit: PRICE_WINDOW_LIMIT_BY_SUPPLIER.verygoodtour },
        { s: 'verygoodtour', limit: PRICE_WINDOW_LIMIT_BY_SUPPLIER.verygoodtour - 3 },
      ])
      expect(sleeps.some((ms) => ms > 29 * 60 * 1000 && ms <= 30 * 60 * 1000)).toBe(true) // 쿨다운 30분(random 0) − 이미 지난 실제 시간
      const vg = r.ran && r.suppliers.find((s) => s.supplier === 'verygoodtour')
      expect(vg).toMatchObject({ status: 'done', resumed: true, stopReason: null })
      // 나머지 공급사는 쿨다운을 기다리지 않고 먼저 끝났다(참좋은 이어서 수집은 마지막 회차)
      const lastVg = order.map((u, i) => (u.includes('verygoodtour') ? i : -1)).filter((i) => i >= 0)
      expect(order.findIndex((u) => u.includes('kyowontour'))).toBeLessThan(lastVg.at(-1)!)
      expect(r.ran && r.suppliers.filter((s) => s.status === 'done')).toHaveLength(7)
    })

    it('이어서 해도 또 끊기면 그날은 거기서 끝(재시도 폭주 없음)', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const sent: string[] = []
      const fetchImpl: typeof fetch = async (input) => {
        sent.push(String(input))
        if (String(input).includes('kyowontour')) throw resetErr()
        return new Response('{"ok":1}', { status: 200 })
      }
      const sweeps = sweepsCalling([])
      sweeps.kyowontour = (async () => {
        await globalThis.fetch(URL_BY_SUPPLIER.kyowontour!).catch(() => undefined)
        return { processed: 1 }
      }) as never
      const { prisma } = fakePrisma()
      const r = await runPriceWindow(prisma, { sweeps, fetchImpl, sleep: async () => {}, random: () => 0 })
      // 처음 2번(원+재시도) + 이어서 2번(원+재시도) = 4번이 상한
      expect(sent.filter((u) => u.includes('kyowontour'))).toHaveLength(4)
      expect(r.ran && r.suppliers.find((s) => s.supplier === 'kyowontour')).toMatchObject({ status: 'stopped', stopReason: 'network_error', resumed: true })
    })

    it('403 멈춤은 이어서 수집하지 않는다(6시간 정지·문자 경로 유지)', async () => {
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const sent: string[] = []
      const sleeps: number[] = []
      const fetchImpl: typeof fetch = async (input) => {
        sent.push(String(input))
        return String(input).includes('ybtour') ? new Response('no', { status: 403 }) : new Response('{"ok":1}', { status: 200 })
      }
      const { prisma } = fakePrisma()
      const r = await runPriceWindow(prisma, { sweeps: sweepsCalling([]), fetchImpl, sleep: async (ms) => void sleeps.push(ms), random: () => 0 })
      expect(sent.filter((u) => u.includes('ybtour'))).toHaveLength(1)
      expect(sleeps.some((ms) => ms >= 29 * 60 * 1000)).toBe(false)
      expect(r.ran && r.suppliers.find((s) => s.supplier === 'ybtour')).toMatchObject({ status: 'stopped', stopReason: 'http_403' })
    })
  })

  it('창이 도는 동안 다른 정기 작업은 건너뛰고(active, 붙잡기는 active-1206.test.ts 가드 시험과 같은 장치), 끝나면 풀린다', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const sent: string[] = []
    const fetchImpl: typeof fetch = async (input) => (sent.push(String(input)), new Response('{"ok":1}', { status: 200 }))
    const { prisma, getRow } = fakePrisma()
    let deferredDuring: boolean | null = null
    const sweeps = sweepsCalling([], {
      onCall: async (s) => {
        if (s !== 'hanatour') return
        deferredDuring = await deferIfRecollect1206Active('other', prisma)
        expect(isRecollect1206ActiveInProcess()).toBe(true)
        expect(getRow()?.lastFinishedAt).toBeNull()
      },
    })
    const r = await runPriceWindow(prisma, { sweeps, fetchImpl, sleep: async () => {}, random: () => 0 })
    expect(r.ran).toBe(true)
    expect(deferredDuring).toBe(true)
    expect(isRecollect1206ActiveInProcess()).toBe(false)
    expect(getRow()?.lastFinishedAt).toBeInstanceOf(Date)
  })

  it('다른 재수집이 3시간 넘게 안 끝나면 오늘 창은 건너뛴다(공급사 요청 0)', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    let t = new Date('2026-12-08T02:00:00+09:00').getTime()
    const { prisma } = fakePrisma({ lastStartedAt: new Date(t - 60_000), lastFinishedAt: null })
    // 다른 실행 행이 계속 갱신된다고 가정: findUnique 가 항상 방금 시작한 행을 돌려준다
    ;(prisma as never as { scraperSupplierState: { findUnique: unknown } }).scraperSupplierState.findUnique = vi.fn(async () => ({
      lastStartedAt: new Date(t - 1_000),
      lastFinishedAt: null,
    }))
    const sent: string[] = []
    const r = await runPriceWindow(prisma, {
      sweeps: sweepsCalling([]),
      fetchImpl: async (i) => (sent.push(String(i)), new Response('x')),
      now: () => new Date(t),
      sleep: async (ms) => void (t += ms),
    })
    expect(r).toEqual({ ran: false, why: 'deferred_other_job_active' })
    expect(sent).toHaveLength(0)
    expect(PRICE_WINDOW_WAIT_MAX_MS).toBe(3 * 60 * 60 * 1000)
  })

  it('창 안에서만 due 컷오프를 6시간 앞당기고, 밖의 기본 컷오프(24시간)는 그대로', async () => {
    const now = Date.parse('2026-12-08T02:00:00+09:00')
    expect(supplierDailySweepDueCutoff(now).getTime()).toBe(now - 24 * 3600_000)
    let inside = 0
    const sweeps = sweepsCalling([])
    sweeps.hanatour = async () => {
      inside = supplierDailySweepDueCutoff(now).getTime()
      return null
    }
    const { prisma } = fakePrisma()
    await runPriceWindow(prisma, { sweeps, fetchImpl: async () => new Response('{"ok":1}'), sleep: async () => {}, random: () => 0 })
    expect(inside).toBe(now - 24 * 3600_000 + PRICE_WINDOW_DUE_SLACK_MS)
    expect(supplierDailySweepDueCutoff(now).getTime()).toBe(now - 24 * 3600_000)
  })

  it('등록: 크론탭은 02시 창만 등록하고(한진은 창 안 단계), 예전 공급사별 sweep 등록 호출은 없다', () => {
    const crontab = readFileSync('lib/instrumentation-supplier-sweep-crontab.ts', 'utf8')
    expect(crontab).toContain('startInstrumentationPriceWindowCron()')
    expect(crontab).not.toContain('startInstrumentationHanjintourSweepCron()')
    expect(readFileSync('lib/price-window-0200-extras.ts', 'utf8')).toContain('runHanjintourDailyIngestInPriceWindow()')
    for (const n of ['Modetour', 'Hanatour', 'Ybtour', 'Lottetour', 'Verygoodtour', 'Kyowontour', 'Naeiltour']) {
      expect(crontab).not.toContain(`startInstrumentation${n}SweepCron()`)
    }
  })
})
