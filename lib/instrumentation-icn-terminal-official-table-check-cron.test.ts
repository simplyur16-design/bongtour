import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ICN_TERMINAL_TABLE_CHECK_CRON_ENV } from '@/lib/icn-terminal-official-table-check'

const schedule = vi.fn()

vi.mock('node-cron', () => ({
  default: { schedule },
}))

describe('startInstrumentationIcnTerminalOfficialTableCheckCron — env 게이트', () => {
  const prev = process.env[ICN_TERMINAL_TABLE_CHECK_CRON_ENV]
  const prevDisable = process.env.DISABLE_INSTRUMENTATION_ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON

  beforeEach(() => {
    schedule.mockReset()
    delete process.env[ICN_TERMINAL_TABLE_CHECK_CRON_ENV]
    delete process.env.DISABLE_INSTRUMENTATION_ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON
    vi.resetModules()
  })

  afterEach(() => {
    if (prev === undefined) delete process.env[ICN_TERMINAL_TABLE_CHECK_CRON_ENV]
    else process.env[ICN_TERMINAL_TABLE_CHECK_CRON_ENV] = prev
    if (prevDisable === undefined) delete process.env.DISABLE_INSTRUMENTATION_ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON
    else process.env.DISABLE_INSTRUMENTATION_ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON = prevDisable
  })

  async function loadStart() {
    const m = await import('@/lib/instrumentation-icn-terminal-official-table-check-cron')
    return m.startInstrumentationIcnTerminalOfficialTableCheckCron
  }

  function flush() {
    return new Promise<void>((resolve) => setImmediate(resolve))
  }

  it('env 가 없으면 node-cron 타이머를 등록하지 않는다', async () => {
    const start = await loadStart()
    start()
    await flush()
    expect(schedule).not.toHaveBeenCalled()
  })

  it('ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON=0 이어도 타이머를 등록하지 않는다', async () => {
    process.env[ICN_TERMINAL_TABLE_CHECK_CRON_ENV] = '0'
    const start = await loadStart()
    start()
    await flush()
    expect(schedule).not.toHaveBeenCalled()
  })

  it('ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON=1 이면 월요일 08:00 KST 타이머를 한 번만 등록한다', async () => {
    process.env[ICN_TERMINAL_TABLE_CHECK_CRON_ENV] = '1'
    const start = await loadStart()
    start()
    start()
    await flush()
    expect(schedule).toHaveBeenCalledTimes(1)
    expect(schedule.mock.calls[0]?.[0]).toBe('0 8 * * 1')
    expect(schedule.mock.calls[0]?.[2]).toMatchObject({ timezone: 'Asia/Seoul' })
  })
})
