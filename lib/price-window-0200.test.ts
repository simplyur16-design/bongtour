import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  PRICE_WINDOW_CRON,
  PRICE_WINDOW_DUE_SLACK_MS,
  PRICE_WINDOW_GAP_BY_SUPPLIER,
  PRICE_WINDOW_HOURLY_CAP_BY_SUPPLIER,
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

function sweepsCalling(log: string[], opts?: { onCall?: (s: string) => Promise<void> }): PriceWindowSweeps {
  const mk = (s: string) => async () => {
    log.push(`start:${s}`)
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

  it('매일 02:00 KST, 날짜 하드코딩 없음, 한진 신규수집(10:30)은 따로 둔다', () => {
    expect(PRICE_WINDOW_CRON).toBe('0 2 * * *')
    const src = readFileSync('lib/price-window-0200.ts', 'utf8') + readFileSync('lib/instrumentation-price-window-0200-cron.ts', 'utf8')
    expect(src).not.toMatch(/(new Date|Date\.parse)\(\s*['"`]2026/)
    expect(src).toContain("PRICE_WINDOW_TIMEZONE = 'Asia/Seoul'")
    expect(readFileSync('lib/instrumentation-hanjintour-sweep-cron.ts', 'utf8')).toContain('30 10 * * *')
  })

  it('승인 간격·시간당 상한 표', () => {
    expect(PRICE_WINDOW_GAP_BY_SUPPLIER.hanatour).toEqual({ minMs: 4000, maxMs: 7000 })
    expect(PRICE_WINDOW_GAP_BY_SUPPLIER.ybtour).toEqual({ minMs: 4000, maxMs: 7000 })
    expect(PRICE_WINDOW_GAP_BY_SUPPLIER.modetour).toEqual({ minMs: 5000, maxMs: 8000 })
    expect(PRICE_WINDOW_GAP_BY_SUPPLIER.verygoodtour).toEqual({ minMs: 5000, maxMs: 8000 })
    expect(PRICE_WINDOW_HOURLY_CAP_BY_SUPPLIER.hanatour).toBe(400)
    for (const s of ['modetour', 'verygoodtour', 'ybtour', 'lottetour'] as const) {
      expect(PRICE_WINDOW_HOURLY_CAP_BY_SUPPLIER[s]).toBe(300)
    }
  })

  it('교원투어는 02시 창에서 빠진다(사장님 2026-12-07 10:33 「교원삭제」, SUPPLIER-SCHEDULE-RETIRED[kyowontour]) — 순서·간격·상한·실행 연결 어디에도 없다', () => {
    expect([...PRICE_WINDOW_SUPPLIER_ORDER]).toEqual(['hanatour', 'modetour', 'verygoodtour', 'ybtour', 'lottetour'])
    expect(PRICE_WINDOW_SUPPLIER_ORDER as readonly string[]).not.toContain('kyowontour')
    expect(Object.keys(PRICE_WINDOW_GAP_BY_SUPPLIER)).not.toContain('kyowontour')
    expect(Object.keys(PRICE_WINDOW_HOURLY_CAP_BY_SUPPLIER)).not.toContain('kyowontour')
    const src = readFileSync('lib/price-window-0200.ts', 'utf8')
    expect(src).not.toMatch(/kyowontour-sweep|sweepDueKyowontourProducts|kyowontour:/)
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
    // 모든 공급사(5곳, 교원 제외) 요청 10개, 각 공급사 두 번째 요청 앞에 승인 간격(random=0 이면 최솟값)
    expect(sent).toHaveLength(10)
    expect(sleeps.filter((x) => x === 4000).length).toBeGreaterThan(0)
    expect(sleeps.filter((x) => x === 5000).length).toBeGreaterThan(0)
    if (r.ran) expect(r.suppliers.map((s) => s.status)).toEqual(Array(5).fill('done'))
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
    expect(log).toContain('end:lottetour')
    expect(r.ran && r.suppliers.find((s) => s.supplier === 'modetour')?.status).toBe('stopped')
    expect(r.ran && r.suppliers.find((s) => s.supplier === 'modetour')?.stopReason).toBe('http_403')
    expect(r.ran && r.suppliers.find((s) => s.supplier === 'ybtour')?.status).toBe('done')
    expect(globalThis.fetch).toBe(before)
  })

  it('빈 응답·5xx·연결 실패도 같은 공급사만 즉시 멈춘다', async () => {
    for (const mode of ['empty', '503', 'conn'] as const) {
      const sent: string[] = []
      const fetchImpl: typeof fetch = async (input) => {
        sent.push(String(input))
        if (String(input).includes('hanatour')) {
          if (mode === 'conn') throw new Error('ECONNRESET')
          return mode === 'empty' ? new Response('', { status: 200 }) : new Response('x', { status: 503 })
        }
        return new Response('{"ok":1}', { status: 200 })
      }
      const { prisma } = fakePrisma()
      const sweeps = sweepsCalling([])
      sweeps.hanatour = async () => {
        await globalThis.fetch(URL_BY_SUPPLIER.hanatour!).catch(() => undefined)
        await globalThis.fetch(URL_BY_SUPPLIER.hanatour! + '?2').catch(() => undefined)
        return null
      }
      const r = await runPriceWindow(prisma, { sweeps, fetchImpl, sleep: async () => {}, random: () => 0 })
      expect(sent.filter((u) => u.includes('hanatour')), mode).toHaveLength(1)
      expect(r.ran && r.suppliers[0]!.status, mode).toBe('stopped')
      expect(r.ran && r.suppliers[1]!.status, mode).toBe('done')
    }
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

  it('등록: 크론탭은 02시 창 + 한진만 등록하고, 예전 공급사별 sweep 등록 호출은 없다', () => {
    const crontab = readFileSync('lib/instrumentation-supplier-sweep-crontab.ts', 'utf8')
    expect(crontab).toContain('startInstrumentationPriceWindowCron()')
    expect(crontab).toContain('startInstrumentationHanjintourSweepCron()')
    for (const n of ['Modetour', 'Hanatour', 'Ybtour', 'Lottetour', 'Verygoodtour', 'Kyowontour', 'Naeiltour']) {
      expect(crontab).not.toContain(`startInstrumentation${n}SweepCron()`)
    }
  })
})
