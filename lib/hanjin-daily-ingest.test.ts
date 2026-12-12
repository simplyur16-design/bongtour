import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('hanjin daily ingest', () => {
  it('worker 정기 수집에 한진관광을 넣고, 7곳 가격 sweep 문구는 유지한다', () => {
    const cron = readFileSync('lib/instrumentation-hanjintour-sweep-cron.ts', 'utf8')
    const reg = readFileSync('lib/instrumentation-supplier-sweep-crontab.ts', 'utf8')
    // 사장님 2026-12-12 09:09: 10:30 별도 cron 대신 KST 02:00 정기 창 추가 단계
    expect(cron).not.toContain('cron.schedule(')
    expect(cron).toContain('export async function runHanjintourDailyIngestInPriceWindow()')
    expect(readFileSync('lib/price-window-0200-extras.ts', 'utf8')).toContain('runHanjintourDailyIngestInPriceWindow()')
    expect(readFileSync('lib/price-window-0200.ts', 'utf8')).toContain("PRICE_WINDOW_CRON = '0 2 * * *'")
    expect(cron).toContain('apply: true')
    expect(cron).toContain('runHanjintourIngestPending')
    expect(cron).toContain('HANJINTOUR_DAILY_INGEST_LIMIT = 50')
    expect(reg).not.toContain('startInstrumentationHanjintourSweepCron()')
    expect(reg).toContain('7공급사')
  })
})
