/**
 * REGRESSION-FREEZE[hanjin-list-wait-diag-1208]: 사장님 2026-12-08 01:56 「한진은 대기 코드 고치고 기록 보강한 뒤 새벽 2시 정기 수집에서 다시 해」
 * 저장된 정지 화면(2026-12-07 15:39:55Z 옐로나이프 목록, 글자만 줄인 것)으로만 확인한다. 실제 브라우저·한진 접속 없음.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Browser } from 'playwright'
import { createHanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import { createScreenPacer, SCREEN_GAP_MIN_MS } from '@/lib/hanjintour-screen/guard'
import { createHanjintourScreenBlockSink } from '@/lib/hanjintour-screen/raw-store'
import { LIST_READY_RESPONSE_PATH, MOUNT_EXTRA_WAIT_MS, READY_WAIT_MS } from '@/lib/hanjintour-screen/rules'

const LIST_HTML = fs.readFileSync(path.join(__dirname, '__fixtures__', 'list-yellowknife-stop-1207-trim.html'), 'utf8')
const LIST_TEXT = LIST_HTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const LIST_URL = 'https://i.hanjintravel.com/dp/display/displayList?siteNo=1000000470&dspCtgNo=1000002383'
const NOW = new Date('2026-12-07T15:39:55.000Z')

type Ev = string[]
/** waitPlan: waitForResponse 를 부를 때마다 순서대로 true(목록 응답 옴)/false(제한 시간 초과) */
function fakeListBrowser(ev: Ev, waitPlan: boolean[], opts: { emitListOnGoto?: boolean; extraResponses?: number; blockText?: string } = {}) {
  let onResponse: ((r: unknown) => void) | null = null
  const handlers: Record<string, (x: unknown) => void> = {}
  const waits: number[] = []
  const resp = (url: string, method: string, status: number, type = 'xhr') => ({
    url: () => url,
    status: () => status,
    request: () => ({ resourceType: () => type, method: () => method, postData: () => null }),
    json: async () => ({ goodsList: [] }),
  })
  const p = {
    on: (e: string, cb: (r: unknown) => void) => {
      handlers[e] = cb
      if (e === 'response') onResponse = cb
    },
    goto: async (url: string) => {
      ev.push('goto')
      handlers.domcontentloaded?.(null)
      onResponse?.(resp(url, 'GET', 200, 'document'))
      for (let i = 0; i < (opts.extraResponses ?? 0); i++) onResponse?.(resp(`https://i.hanjintravel.com/static/a${i}.js?v=1`, 'GET', 200, 'script'))
      if (opts.emitListOnGoto) onResponse?.(resp(`https://i.hanjintravel.com${LIST_READY_RESPONSE_PATH}?t=1`, 'POST', 200))
      for (let i = 0; i < 60; i++) handlers.requestfailed?.({ resourceType: () => 'fetch', url: () => 'https://analytics.google.com/g/collect?x=1', failure: () => ({ errorText: 'net::ERR_ABORTED' }) })
      return resp(url, 'GET', 200, 'document')
    },
    waitForResponse: async (_pred: unknown, o: { timeout: number }) => {
      ev.push(`wait:${o.timeout}`)
      waits.push(o.timeout)
      if (waitPlan.shift()) return {}
      throw new Error('Timeout waiting for response')
    },
    // 메인 화면의 메뉴 요소(nav.gnb)는 바로 있음 — 목록은 요소가 아니라 목록 응답을 기다린다
    waitForSelector: async () => ({}),
    waitForTimeout: async () => {},
    url: () => LIST_URL,
    evaluate: async () => opts.blockText ?? LIST_TEXT,
    title: async () => (opts.blockText ? 'Attention Required! | Cloudflare' : '한진트래블 - 당신의 모든 여정에 HANJIN TRAVEL'),
    content: async () => (opts.blockText ? `<html>${opts.blockText}</html>` : LIST_HTML),
    screenshot: async () => Buffer.from('PNG'),
  }
  const browser = { newContext: async () => ({ newPage: async () => p, close: async () => {} }), close: async () => {} } as unknown as Browser
  return { browser, waits }
}

function setup(waitPlan: boolean[], opts?: { emitListOnGoto?: boolean; extraResponses?: number; blockText?: string }) {
  const ev: Ev = []
  const puts: Array<{ key: string; body: string }> = []
  const sink = createHanjintourScreenBlockSink(async (key, body) => void puts.push({ key, body: body.toString('utf8') }))
  // 사람 간격은 그대로(4~7초 규칙) — 테스트에서는 잠자는 대신 순서만 기록
  const pacer = createScreenPacer({ sleep: async (ms: number) => void ev.push(`gap:${ms}`) })
  const { browser, waits } = fakeListBrowser(ev, waitPlan, opts)
  const s = createHanjintourScreenSession({ launch: async () => browser, pacer, now: () => NOW, blockSink: sink })
  return { ev, puts, s, waits }
}

describe('한진 목록 대기 — 사람 간격 뒤 응답 대기 (hanjin-list-wait-diag-1208)', () => {
  it('응답 30초 대기는 사람 간격을 다 기다린 뒤 이동 직전에 시작한다', async () => {
    const { ev, s } = setup([true])
    await s.visit('https://i.hanjintravel.com/')
    const v = await s.visit(LIST_URL)
    expect(v.stop).toBeNull()
    const second = ev.slice(ev.lastIndexOf('goto') - 2)
    const gap = ev.findLastIndex((x) => x.startsWith('gap:'))
    const wait = ev.lastIndexOf(`wait:${READY_WAIT_MS}`)
    const goto = ev.lastIndexOf('goto')
    expect(gap).toBeGreaterThanOrEqual(0)
    expect(Number(ev[gap]!.slice(4))).toBeGreaterThanOrEqual(SCREEN_GAP_MIN_MS)
    expect(gap).toBeLessThan(wait)
    expect(wait).toBeLessThan(goto)
    expect(second).toContain('goto')
  })

  it('첫 대기에 못 받아도 같은 화면에서 기존 추가 대기 1번에 받으면 멈추지 않는다(새로고침·재이동 없음, 30초는 그대로)', async () => {
    const { ev, s, waits } = setup([false, true])
    const v = await s.visit(LIST_URL)
    expect(v.stop).toBeNull()
    expect(waits).toEqual([READY_WAIT_MS, MOUNT_EXTRA_WAIT_MS])
    expect(READY_WAIT_MS).toBe(30_000)
    expect(ev.filter((x) => x === 'goto')).toHaveLength(1)
  })

  it('대기가 놓쳤어도 목록 응답이 이미 기록에 있으면 그것으로 확인한다', async () => {
    const { s, waits } = setup([false], { emitListOnGoto: true })
    const v = await s.visit(LIST_URL)
    expect(v.stop).toBeNull()
    expect(waits).toEqual([READY_WAIT_MS])
  })

  it('끝내 응답이 없으면 element_missing 으로 멈추고, 화면별 진단(잘림 없음)·네트워크 응답(주소·상태·시각)·대기 시각을 저장한다', async () => {
    const { s, puts } = setup([false, false], { extraResponses: 3 })
    // 앞 화면(메인) 기록이 쌓여도 멈춘 목록 화면 기록은 새로 시작한다
    expect((await s.visit('https://i.hanjintravel.com/')).stop).toBeNull()
    const v = await s.visit(LIST_URL)
    expect(v.stop?.reason).toBe('element_missing')
    const meta = JSON.parse(puts.find((x) => x.key.endsWith('.json'))!.body) as { diag: string[]; network: Array<Record<string, unknown>> }
    const diag = meta.diag.join('\n')
    expect(diag).toMatch(/사람 간격 \d+ms 기다림 끝/)
    expect(diag).toContain(`목록 응답 ${LIST_READY_RESPONSE_PATH} 대기 시작(${READY_WAIT_MS}ms)`)
    expect(diag).toContain('goto 시작 list')
    expect(diag).toContain(`목록 응답 ${READY_WAIT_MS}ms 안에 못 받음`)
    expect(diag).toContain('추가 대기 후 목록 응답 못 받음')
    expect(diag).toContain('정지 판정')
    expect(diag).not.toContain('goto 시작 main')
    // 요청 실패 60줄이 끼어도 정지 판정까지 남는다(화면당 상한, 넘으면 버린 줄 수 표시)
    expect(meta.diag.length).toBeGreaterThan(40)
    expect(meta.network.length).toBeGreaterThanOrEqual(4)
    for (const r of meta.network) {
      expect(Object.keys(r).sort()).toEqual(['at', 'method', 'path', 'status', 'type'])
      expect(String(r.path)).not.toContain('?')
      expect(String(r.path)).toMatch(/^i\.hanjintravel\.com\//)
    }
    expect(JSON.stringify(meta)).not.toMatch(/cookie|set-cookie|authorization/i)
  })

  it('차단 글자가 보이는 목록은 추가 대기 없이 멈춘다(멈춤 규칙 그대로)', async () => {
    const CF = fs.readFileSync(path.join(__dirname, '__fixtures__', 'cloudflare-block-page-1206.txt'), 'utf8')
    const { s, waits } = setup([false], { blockText: CF })
    const v = await s.visit(LIST_URL)
    expect(v.stop?.reason).toBe('block_page')
    expect(waits).toEqual([READY_WAIT_MS])
  })
})
