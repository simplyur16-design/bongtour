import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  SCREEN_ACTIONS_PER_HOUR,
  SCREEN_FIXED_USER_AGENT,
  SCREEN_GAP_MAX_MS,
  SCREEN_GAP_MIN_MS,
  createScreenPacer,
  looksLikeBlockPage,
  stopReasonForResponse,
} from '@/lib/hanjintour-screen/guard'
import { RECOLLECT_FIXED_USER_AGENT } from '@/lib/parse2/recollect/guard'

describe('한진 화면 막힘 장치', () => {
  it('간격 4~7초(첫 동작은 바로), 짧은 옛 대기는 4초로 올림', async () => {
    const waits: number[] = []
    let r = 0
    const p = createScreenPacer({ sleep: async (ms) => void waits.push(ms), random: () => [0, 0.999999, 0.5][r++ % 3]!, nowMs: () => 0 })
    await p.beforeAction()
    await p.beforeAction()
    await p.beforeAction(500)
    await p.beforeAction()
    expect(waits).toEqual([SCREEN_GAP_MIN_MS, SCREEN_GAP_MAX_MS, SCREEN_GAP_MIN_MS + Math.floor(0.5 * 3001)])
    expect(waits.every((w) => w >= 4000 && w <= 7000)).toBe(true)
  })

  it('시간당 300 동작이 차면 멈추지 않고 기다렸다 이어 감', async () => {
    let now = 0
    const waits: number[] = []
    const p = createScreenPacer({ sleep: async (ms) => { waits.push(ms); now += ms }, random: () => 0, nowMs: () => now })
    for (let i = 0; i < SCREEN_ACTIONS_PER_HOUR + 1; i++) await p.beforeAction()
    expect(p.actionCount()).toBe(SCREEN_ACTIONS_PER_HOUR + 1)
    expect(waits.some((w) => w > 60_000)).toBe(true)
  })

  it('한진 주소 403·429·문서 5xx 는 멈춤, 다른 호스트·이미지 5xx 는 아님', () => {
    expect(stopReasonForResponse('https://www.hanjintravel.com/dp/display/displayDetail', 403, 'document')).toBe('http_403')
    expect(stopReasonForResponse('https://www.hanjintravel.com/api/v1/dp/display/calendar', 429, 'fetch')).toBe('http_429')
    expect(stopReasonForResponse('https://www.hanjintravel.com/', 503, 'document')).toBe('http_5xx')
    expect(stopReasonForResponse('https://www.hanjintravel.com/a.png', 503, 'image')).toBeNull()
    expect(stopReasonForResponse('https://cdn.example.com/x', 403, 'script')).toBeNull()
  })

  it('Cloudflare 차단 페이지(2026-12-06 박스 실측 글자)는 차단으로 봄', () => {
    const t = fs.readFileSync(path.join(__dirname, '__fixtures__', 'cloudflare-block-page-1206.txt'), 'utf8')
    expect(looksLikeBlockPage(t)).toBe(true)
    expect(looksLikeBlockPage('미동부/캐나다 10일 출발일 변경 성인 3,596,000원')).toBe(false)
  })

  it('UA 는 기존 한진·재수집과 같은 고정 1종', () => {
    expect(SCREEN_FIXED_USER_AGENT).toBe(RECOLLECT_FIXED_USER_AGENT)
  })
})
