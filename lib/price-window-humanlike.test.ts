import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { RecollectHardStopError } from '@/lib/parse2/recollect/guard'
import {
  HUMANLIKE_DAILY_PRODUCT_CAP,
  HUMANLIKE_DAILY_REQUEST_BUDGET,
  HUMANLIKE_HOURLY_CAP,
  HUMANLIKE_PRODUCT_GAP_MS,
  HUMANLIKE_REQUEST_GAP_MS,
  PriceWindowBrowserE2eBlockedError,
  assertPriceWindowBrowserE2eAllowed,
  assertPriceWindowCollectOk,
  humanlikeMonthsForProduct,
  isPriceWindowHumanlikeActive,
  priceWindowMaxRetries,
  priceWindowProductGapMs,
  priceWindowShouldStopSupplier,
  runInPriceWindowHumanlike,
  type PriceWindowGuardView,
} from '@/lib/price-window-humanlike'
import { createSupplierSweepPacer } from '@/lib/supplier-sweep-pacing'

function view(opts: { stopped?: Record<string, string>; calls?: Record<string, number> } = {}): PriceWindowGuardView {
  return {
    stoppedFor: (s) => (opts.stopped?.[s] ? { reason: opts.stopped[s] as 'http_403', url: `https://www.${s}.com/x` } : null),
    callCountFor: (s) => opts.calls?.[s] ?? 0,
  }
}

describe('02시 창 사람처럼 천천히 — 상수', () => {
  it('요청 사이 8~20초·상품 사이 20~45초·시간당 180, 간격을 줄이는 환경변수·옵션 없음', () => {
    expect(HUMANLIKE_REQUEST_GAP_MS).toEqual({ minMs: 8000, maxMs: 20000 })
    expect(HUMANLIKE_PRODUCT_GAP_MS).toEqual({ minMs: 20000, maxMs: 45000 })
    expect(HUMANLIKE_HOURLY_CAP).toBe(180)
    expect(readFileSync('lib/price-window-humanlike.ts', 'utf8')).not.toMatch(/process\.env/)
  })

  it('하루 상품 수·요청 예산 상한 표', () => {
    expect(HUMANLIKE_DAILY_PRODUCT_CAP).toEqual({ hanatour: 40, modetour: 30, verygoodtour: 30, ybtour: 20, lottetour: 10, kyowontour: 8, hanjintour: 25 })
    expect(HUMANLIKE_DAILY_REQUEST_BUDGET.modetour).toBe(70)
    expect(Object.values(HUMANLIKE_DAILY_PRODUCT_CAP).every((n) => n <= 40)).toBe(true)
  })
})

describe('상품당 꼭 필요한 달만', () => {
  const all = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05']
  it('아는 출발이 있는 달 + 마지막 아는 달 다음 달 1개', () => {
    expect(humanlikeMonthsForProduct(all, ['2026-12-20', '2027-01-05', '2027-01-19'])).toEqual(['2026-12', '2027-01', '2027-02'])
  })
  it('중간 빈 달은 건너뛰되 아는 달은 하나도 빠지지 않는다(기존 출발 삭제 방지)', () => {
    expect(humanlikeMonthsForProduct(all, ['2026-12-20', '2027-03-05'])).toEqual(['2026-12', '2027-03', '2027-04'])
  })
  it('마지막 아는 달이 끝달이면 다음 달 없음', () => {
    expect(humanlikeMonthsForProduct(all, ['2027-05-10'])).toEqual(['2027-05'])
  })
  it('아는 출발이 없으면 앞 3개월, 달 목록이 비면 빈 목록', () => {
    expect(humanlikeMonthsForProduct(all, [])).toEqual(['2026-12', '2027-01', '2027-02'])
    expect(humanlikeMonthsForProduct([], ['2026-12-01'])).toEqual([])
  })
})

describe('창 밖에서는 아무 일도 하지 않는다', () => {
  it('컨텍스트 없음: 활성 아님·재시도 그대로·검사 통과·브라우저 허용', () => {
    expect(isPriceWindowHumanlikeActive()).toBe(false)
    expect(priceWindowProductGapMs()).toBeNull()
    expect(priceWindowShouldStopSupplier('hanatour')).toBeNull()
    expect(priceWindowMaxRetries(3)).toBe(3)
    expect(() => assertPriceWindowCollectOk('hanatour')).not.toThrow()
    expect(() => assertPriceWindowBrowserE2eAllowed()).not.toThrow()
  })
})

describe('창 안', () => {
  it('재시도 1회(=재시도 0), 상품 사이 20~45초', async () => {
    await runInPriceWindowHumanlike(view(), async () => {
      expect(isPriceWindowHumanlikeActive()).toBe(true)
      expect(priceWindowMaxRetries(3)).toBe(1)
      expect(priceWindowProductGapMs()).toEqual({ minMs: 20000, maxMs: 45000 })
    })
  })

  it('막힌 공급사는 수집 직후 검사에서 막힘 오류로 던진다(부분 결과 쓰기 금지)', async () => {
    await runInPriceWindowHumanlike(view({ stopped: { verygoodtour: 'network_error' } }), async () => {
      expect(() => assertPriceWindowCollectOk('hanatour')).not.toThrow()
      let err: unknown
      try {
        assertPriceWindowCollectOk('verygoodtour')
      } catch (e) {
        err = e
      }
      expect(err).toBeInstanceOf(RecollectHardStopError)
      expect((err as RecollectHardStopError).reason).toBe('network_error')
    })
  })

  it('브라우저(E2E) 실행 시도는 막히고, 그 상품은 수집 직후 검사에서 건너뛴다(한 번만)', async () => {
    await runInPriceWindowHumanlike(view(), async () => {
      expect(() => assertPriceWindowBrowserE2eAllowed()).toThrow(PriceWindowBrowserE2eBlockedError)
      expect(() => assertPriceWindowCollectOk('ybtour')).toThrow(PriceWindowBrowserE2eBlockedError)
      expect(() => assertPriceWindowCollectOk('ybtour')).not.toThrow()
    })
  })

  it('새 상품 시작 여부: 막힘이면 중단, 하루 요청 예산 이상이면 중단, 그 밖엔 계속', async () => {
    await runInPriceWindowHumanlike(view({ stopped: { modetour: 'http_429' }, calls: { hanatour: 260, ybtour: 259 } }), async () => {
      expect(priceWindowShouldStopSupplier('modetour')).toBe('guard_stop:http_429')
      expect(priceWindowShouldStopSupplier('hanatour')).toBe('daily_request_budget')
      expect(priceWindowShouldStopSupplier('ybtour')).toBeNull()
      expect(priceWindowShouldStopSupplier('hanjintour')).toBeNull()
    })
  })
})

describe('상품 사이 대기(페이서)', () => {
  it('창 안: 두 번째 상품부터 20~45초(옵션으로 줄여도 20초 미만 불가)', async () => {
    const sleeps: number[] = []
    await runInPriceWindowHumanlike(view(), async () => {
      const pacer = createSupplierSweepPacer('hanatour', { minDelayMs: 100, maxDelayMs: 200, sleep: async (ms) => void sleeps.push(ms), random: () => 0 })
      expect(await pacer.beforeProduct()).toBe(true)
      expect(await pacer.beforeProduct()).toBe(true)
    })
    expect(sleeps).toEqual([20000])
  })

  it('창 안: 상한 쪽 무작위도 45초를 넘지 않는다', async () => {
    const sleeps: number[] = []
    await runInPriceWindowHumanlike(view(), async () => {
      const pacer = createSupplierSweepPacer('hanatour', { sleep: async (ms) => void sleeps.push(ms), random: () => 0.999999 })
      await pacer.beforeProduct()
      await pacer.beforeProduct()
    })
    expect(sleeps).toHaveLength(1)
    expect(sleeps[0]!).toBeGreaterThanOrEqual(20000)
    expect(sleeps[0]!).toBeLessThanOrEqual(45000)
  })

  it('창 안: 공급사가 막혔거나 예산을 넘으면 다음 상품을 시작하지 않는다(sleep 0)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sleep = vi.fn(async () => {})
    await runInPriceWindowHumanlike(view({ stopped: { hanatour: 'http_403' } }), async () => {
      const pacer = createSupplierSweepPacer('hanatour', { sleep })
      expect(await pacer.beforeProduct()).toBe(false)
    })
    await runInPriceWindowHumanlike(view({ calls: { modetour: 70 } }), async () => {
      const pacer = createSupplierSweepPacer('modetour', { sleep })
      expect(await pacer.beforeProduct()).toBe(false)
    })
    expect(sleep).not.toHaveBeenCalled()
  })

  it('창 밖: 기존 값 그대로(옵션 값 사용)', async () => {
    const sleeps: number[] = []
    const pacer = createSupplierSweepPacer('hanatour', { minDelayMs: 1500, maxDelayMs: 1500, sleep: async (ms) => void sleeps.push(ms), random: () => 0 })
    await pacer.beforeProduct()
    await pacer.beforeProduct()
    expect(sleeps).toEqual([1500])
  })
})
