import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_EXPR,
  ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_TZ,
  ICN_TERMINAL_TABLE_CHECK_CRON_ENV,
  ICN_TERMINAL_TABLE_CHECK_FETCH_TIMEOUT_MS,
  diffOfficialTerminalTable,
  fetchAirportKrAirlineListHtml,
  isIcnTerminalOfficialTableCheckCronEnabled,
  parseAirportKrAirlineListHtml,
} from '@/lib/icn-terminal-official-table-check'

const FIXTURE = `
<div class="row">
  <div class="col col1"><div class="name">대한항공</div></div>
  <div class="col col2"><i class="hidden-text">국적 : </i>대한민국</div>
  <div class="col col3"><i class="hidden-text">IATA : </i>KE</div>
  <div class="col col4"><i class="hidden-text">ICAO : </i>KAL</div>
  <div class="col col5"><i class="hidden-text">터미널 : </i>제2여객터미널</div>
</div>
<div class="row">
  <div class="col col1"><div class="name">제주항공</div></div>
  <div class="col col2"><i class="hidden-text">국적 : </i>대한민국</div>
  <div class="col col3"><i class="hidden-text">IATA : </i>7C</div>
  <div class="col col4"><i class="hidden-text">ICAO : </i>JJA</div>
  <div class="col col5"><i class="hidden-text">터미널 : </i>제1여객터미널</div>
</div>
<div class="row">
  <div class="col col1"><div class="name">FedEX항공</div></div>
  <div class="col col2"><i class="hidden-text">국적 : </i>미국</div>
  <div class="col col3"><i class="hidden-text">IATA : </i>FX</div>
  <div class="col col4"><i class="hidden-text">ICAO : </i>FDX</div>
  <div class="col col5"><i class="hidden-text">터미널 : </i>Cargo(N)</div>
</div>
<div class="row">
  <div class="col col1"><div class="name">가상항공</div></div>
  <div class="col col2"><i class="hidden-text">국적 : </i>한국</div>
  <div class="col col3"><i class="hidden-text">IATA : </i>ZZ</div>
  <div class="col col4"><i class="hidden-text">ICAO : </i>ZZZ</div>
  <div class="col col5"><i class="hidden-text">터미널 : </i>제1여객터미널</div>
</div>
`

describe('icn-terminal-official-table-check', () => {
  it('공사 리스트 HTML에서 여객 T1/T2 와 화물을 구분한다', () => {
    const rows = parseAirportKrAirlineListHtml(FIXTURE)
    expect(rows).toHaveLength(4)
    expect(rows.find((r) => r.iata === 'KE')).toMatchObject({ terminal: 'T2', name: '대한항공' })
    expect(rows.find((r) => r.iata === '7C')).toMatchObject({ terminal: 'T1' })
    expect(rows.find((r) => r.iata === 'FX')).toMatchObject({ terminal: 'cargo' })
  })

  it('SSOT 에 없는 공식 여객 항공사·터미널 불일치를 로그만 할 차이로 돌려 주고 자동 변경 없음', () => {
    const official = parseAirportKrAirlineListHtml(FIXTURE)
    const swapped = official.map((r) => (r.iata === 'KE' ? { ...r, terminal: 'T1' as const, terminalRaw: '제1여객터미널' } : r))
    const result = diffOfficialTerminalTable(swapped, '2026-12-04')
    expect(result.diffs.some((d) => d.kind === 'missing_in_ssot' && d.iata === 'ZZ')).toBe(true)
    expect(result.diffs.some((d) => d.kind === 'terminal_mismatch' && d.iata === 'KE')).toBe(true)
  })

  it('크론은 기본 꺼져 있고, ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON=1 일 때만 켜진다', () => {
    expect(isIcnTerminalOfficialTableCheckCronEnabled({})).toBe(false)
    expect(isIcnTerminalOfficialTableCheckCronEnabled({ [ICN_TERMINAL_TABLE_CHECK_CRON_ENV]: '0' })).toBe(false)
    expect(isIcnTerminalOfficialTableCheckCronEnabled({ [ICN_TERMINAL_TABLE_CHECK_CRON_ENV]: '1' })).toBe(true)
  })

  it('airport.kr fetch 에 20초 timeout을 건다', async () => {
    expect(ICN_TERMINAL_TABLE_CHECK_FETCH_TIMEOUT_MS).toBe(20_000)
    const src = readFileSync('lib/icn-terminal-official-table-check.ts', 'utf8')
    expect(src).toContain('AbortSignal.timeout(ICN_TERMINAL_TABLE_CHECK_FETCH_TIMEOUT_MS)')
    let init: RequestInit | undefined
    const fetcher = (async (_url: string | URL | Request, options?: RequestInit) => {
      init = options
      return new Response('<html></html>', { status: 200 })
    }) as typeof fetch
    await fetchAirportKrAirlineListHtml(fetcher)
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('워커 스케줄은 매주 월요일 08:00 KST 이며 env 없으면 타이머를 등록하지 않는다', () => {
    expect(ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_EXPR).toBe('0 8 * * 1')
    expect(ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_TZ).toBe('Asia/Seoul')
    const cron = readFileSync('lib/instrumentation-icn-terminal-official-table-check-cron.ts', 'utf8')
    const inst = readFileSync('instrumentation.ts', 'utf8')
    expect(cron).toContain("ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_EXPR")
    expect(cron).toContain("ICN_TERMINAL_OFFICIAL_TABLE_CHECK_CRON_TZ")
    expect(cron).toContain('/api/cron/icn-terminal-official-table-check')
    expect(cron).toContain('isIcnTerminalOfficialTableCheckCronEnabled')
    expect(cron).toContain('타이머를 등록하지 않는다')
    expect(inst).toContain('startInstrumentationIcnTerminalOfficialTableCheckCron')
    const lib = readFileSync('lib/icn-terminal-official-table-check.ts', 'utf8')
    const route = readFileSync('app/api/cron/icn-terminal-official-table-check/route.ts', 'utf8')
    expect(lib).toContain('autoChanged: false')
    expect(route).toContain('autoChanged: false')
  })
})
