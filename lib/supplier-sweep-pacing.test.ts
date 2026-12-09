import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecollectHardStopError } from '@/lib/parse2/recollect/guard'
import {
  clearSupplierSweepPause,
  createSupplierSweepPacer,
  getSupplierSweepPause,
  isRecollectNetworkError,
  isSupplierRefusalError,
} from './supplier-sweep-pacing'

afterEach(() => clearSupplierSweepPause())

describe('isSupplierRefusalError', () => {
  it('detects block / rate-limit signals', () => {
    expect(isSupplierRefusalError(new Error('HTTP 429 Too Many Requests'))).toBe(true)
    expect(isSupplierRefusalError(new Error('status 403'))).toBe(true)
    expect(isSupplierRefusalError({ status: 503 })).toBe(true)
    expect(isSupplierRefusalError(new Error('captcha challenge page'))).toBe(true)
    expect(isSupplierRefusalError(new Error('Access Denied'))).toBe(true)
    expect(isSupplierRefusalError(new Error('비정상적인 접근입니다'))).toBe(true)
    expect(isSupplierRefusalError(new Error('ybtour fetch failed: 403'))).toBe(true)
    expect(isSupplierRefusalError(new Error('hanatour gw /x HTTP 429: busy'))).toBe(true)
  })
  it('ignores ordinary failures', () => {
    expect(isSupplierRefusalError(new Error('Navigation timeout of 30000 ms exceeded'))).toBe(false)
    expect(isSupplierRefusalError(new Error('Cannot read properties of undefined'))).toBe(false)
    expect(isSupplierRefusalError(new Error('price 4030000 parse failed'))).toBe(false)
    expect(isSupplierRefusalError(null)).toBe(false)
  })
})

describe('createSupplierSweepPacer', () => {
  it('sleeps between products, not before the first', async () => {
    const sleep = vi.fn(async () => undefined)
    const p = createSupplierSweepPacer('hanatour', { minDelayMs: 100, maxDelayMs: 200, sleep, random: () => 0 })
    expect(await p.beforeProduct()).toBe(true)
    expect(sleep).not.toHaveBeenCalled()
    expect(await p.beforeProduct()).toBe(true)
    expect(sleep).toHaveBeenCalledWith(100)
  })

  it('pauses and alerts once after consecutive refusals, then stops the loop', async () => {
    const alert = vi.fn(async () => undefined)
    const p = createSupplierSweepPacer('ybtour', { minDelayMs: 0, maxDelayMs: 0, alert, refusalThreshold: 2, pauseMs: 60_000 })
    await p.beforeProduct()
    await p.onError(new Error('HTTP 429'))
    expect(p.isPaused()).toBe(false)
    await p.beforeProduct()
    await p.onError(new Error('HTTP 429'))
    expect(p.isPaused()).toBe(true)
    expect(alert).toHaveBeenCalledTimes(1)
    expect(String(alert.mock.calls[0]?.[0])).toContain('ybtour')
    expect(await p.beforeProduct()).toBe(false)
    expect(getSupplierSweepPause('ybtour')).not.toBeNull()
  })

  it('a success between refusals resets the counter; non-refusal errors never pause', async () => {
    const alert = vi.fn(async () => undefined)
    const p = createSupplierSweepPacer('modetour', { minDelayMs: 0, maxDelayMs: 0, alert, refusalThreshold: 2 })
    await p.beforeProduct()
    await p.onError(new Error('HTTP 403'))
    await p.beforeProduct() // success
    await p.beforeProduct()
    await p.onError(new Error('HTTP 403'))
    await p.beforeProduct()
    await p.onError(new Error('timeout'))
    await p.beforeProduct()
    await p.onError(new Error('timeout'))
    expect(p.isPaused()).toBe(false)
    expect(alert).not.toHaveBeenCalled()
  })

  it('a later run in the same process skips while paused, resumes after expiry', async () => {
    let t = 1_000
    const now = () => t
    const a = createSupplierSweepPacer('lottetour', { minDelayMs: 0, maxDelayMs: 0, refusalThreshold: 1, pauseMs: 500, now, alert: async () => undefined })
    await a.beforeProduct()
    await a.onError(new Error('Forbidden'))
    const b = createSupplierSweepPacer('lottetour', { minDelayMs: 0, maxDelayMs: 0, now })
    expect(await b.beforeProduct()).toBe(false)
    const other = createSupplierSweepPacer('hanatour', { minDelayMs: 0, maxDelayMs: 0, now })
    expect(await other.beforeProduct()).toBe(true)
    t = 2_000
    const c = createSupplierSweepPacer('lottetour', { minDelayMs: 0, maxDelayMs: 0, now })
    expect(await c.beforeProduct()).toBe(true)
  })

  it('alert failure does not throw', async () => {
    const p = createSupplierSweepPacer('kyowontour', { minDelayMs: 0, maxDelayMs: 0, refusalThreshold: 1, alert: async () => { throw new Error('sms down') } })
    await p.beforeProduct()
    await expect(p.onError(new Error('captcha'))).resolves.toBeUndefined()
    expect(p.isPaused()).toBe(true)
  })

  it('guard hard-stop error pauses the supplier at once (threshold 2 is not waited for)', async () => {
    const alert = vi.fn(async () => undefined)
    const p = createSupplierSweepPacer('hanatour', { minDelayMs: 0, maxDelayMs: 0, refusalThreshold: 2, alert })
    await p.beforeProduct()
    const err = new Error('recollect_hard_stop reason=http_403')
    err.name = 'RecollectHardStopError'
    await p.onError(err)
    expect(p.isPaused()).toBe(true)
    expect(await p.beforeProduct()).toBe(false)
    expect(alert).toHaveBeenCalledTimes(1)
    clearSupplierSweepPause('hanatour')
  })
})


describe('연결 문제(network_error)는 거절이 아니다 — 6시간 정지·문자 없음', () => {
  const netStop = () =>
    new RecollectHardStopError('network_error', 'https://www.verygoodtour.com/x', { name: 'TypeError', stage: 'response_wait', cause: { code: 'ECONNRESET' } }, { seq: 3, path: 'www.verygoodtour.com/x', at: '2026-12-08T17:00:00.000Z' })

  it('판정: network_error 는 거절 아님, 403·429·5xx·빈 응답 정지는 거절', () => {
    expect(isRecollectNetworkError(netStop())).toBe(true)
    expect(isSupplierRefusalError(netStop())).toBe(false)
    for (const r of ['http_403', 'http_429', 'http_5xx', 'empty_body'] as const) {
      expect(isSupplierRefusalError(new RecollectHardStopError(r, 'https://x'))).toBe(true)
    }
  })

  it('network_error 정지 오류는 일시정지·알림 없이 로그만(오류 code·단계 포함) 남기고 다음 상품은 계속', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const alert = vi.fn(async () => undefined)
    const p = createSupplierSweepPacer('verygoodtour', { minDelayMs: 0, maxDelayMs: 0, alert, pauseMs: 60_000 })
    for (let i = 0; i < 4; i++) {
      expect(await p.beforeProduct()).toBe(true)
      await p.onError(netStop())
    }
    expect(p.isPaused()).toBe(false)
    expect(alert).not.toHaveBeenCalled()
    expect(getSupplierSweepPause('verygoodtour')).toBeNull()
    const logged = JSON.stringify(warn.mock.calls.at(-1))
    expect(logged).toContain('ECONNRESET')
    expect(logged).toContain('response_wait')
    warn.mockRestore()
  })

  it('403 정지 오류는 지금처럼 즉시 일시정지 + 알림 1회', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const alert = vi.fn(async () => undefined)
    const p = createSupplierSweepPacer('verygoodtour', { minDelayMs: 0, maxDelayMs: 0, alert, pauseMs: 60_000 })
    await p.beforeProduct()
    await p.onError(new RecollectHardStopError('http_403', 'https://www.verygoodtour.com/x'))
    expect(p.isPaused()).toBe(true)
    expect(alert).toHaveBeenCalledTimes(1)
    expect(getSupplierSweepPause('verygoodtour')).not.toBeNull()
  })
})
