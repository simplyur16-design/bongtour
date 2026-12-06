import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Browser } from 'playwright'
import { createHanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import { createScreenPacer } from '@/lib/hanjintour-screen/guard'
import { createHanjintourScreenBlockSink, hanjintourScreenBlockKeys } from '@/lib/hanjintour-screen/raw-store'

// 실제 브라우저·공급사 접속 없음: Playwright Page 를 흉내 낸 가짜(goto 가 정해 둔 응답만 돌려줌).
const CF = fs.readFileSync(path.join(__dirname, '__fixtures__', 'cloudflare-block-page-1206.txt'), 'utf8')
const LONG_MAIN = '한진관광 메인 '.repeat(40)

function fakeBrowser(page: { status: number; finalUrl?: string; text: string; html: string; title?: string; readySelectors?: string[] }) {
  let onResponse: ((r: unknown) => void) | null = null
  let current = ''
  const shots: number[] = []
  const p = {
    on: (ev: string, cb: (r: unknown) => void) => {
      if (ev === 'response') onResponse = cb
    },
    goto: async (url: string) => {
      current = page.finalUrl ?? url
      const res = {
        url: () => url,
        status: () => page.status,
        request: () => ({ resourceType: () => 'document', method: () => 'GET', postData: () => null }),
        json: async () => null,
      }
      onResponse?.(res)
      return res
    },
    waitForTimeout: async () => {},
    // 기다리는 요소: readySelectors 에 있으면 바로, 없으면 제한 시간 초과처럼 실패
    waitedFor: [] as string[],
    waitForSelector: async (sel: string) => {
      p.waitedFor.push(sel)
      if ((page.readySelectors ?? []).includes(sel)) return {}
      throw new Error(`Timeout waiting for ${sel}`)
    },
    waitForResponse: async () => {
      throw new Error('Timeout waiting for response')
    },
    url: () => current,
    evaluate: async () => page.text,
    title: async () => page.title ?? '',
    content: async () => page.html,
    screenshot: async () => {
      shots.push(1)
      return Buffer.from('PNG')
    },
  }
  const browser = {
    newContext: async () => ({ newPage: async () => p, close: async () => {} }),
    close: async () => {},
  } as unknown as Browser
  return { browser, shots, page: p }
}

function sinkStore() {
  const puts: Array<{ key: string; type: string; body: string }> = []
  const sink = createHanjintourScreenBlockSink(async (key, body, type) => void puts.push({ key, type, body: body.toString('utf8') }))
  return { puts, sink }
}
const quickPacer = () => createScreenPacer({ sleep: async () => {} })
const NOW = new Date('2026-12-06T15:00:00.000Z')

describe('한진 화면 막힘 → 그 화면 HTML·스크린샷 저장', () => {
  it('Cloudflare 403: 즉시 멈추고 hanjintour-screen-block/<코드>/<시각>.html·.png·.json 저장, raw.stop.artifacts 에 경로', async () => {
    const { browser, shots } = fakeBrowser({ status: 403, text: CF, html: `<html><title>Attention Required! | Cloudflare</title>${CF}</html>` })
    const { puts, sink } = sinkStore()
    const s = createHanjintourScreenSession({ launch: async () => browser, pacer: quickPacer(), now: () => NOW, blockSink: sink })
    const raw = await s.collect({ gdsNo: 'KW41B17', evtNo: 'OP202612130291', months: 1, schedule: true })
    const k = hanjintourScreenBlockKeys('KW41B17', NOW.toISOString())
    expect(k.html).toBe('hanjintour-screen-block/KW41B17/2026-12-06T15-00-00-000Z.html')
    expect(raw.stop?.reason).toBe('http_403')
    expect(raw.stop?.artifacts).toEqual([k.html, k.png, k.html.replace(/\.html$/, '.json')])
    expect(puts.find((x) => x.key === k.html)!.body).toContain('Sorry, you have been blocked')
    expect(puts.find((x) => x.key === k.png)!.type).toBe('image/png')
    expect(JSON.parse(puts.find((x) => x.key.endsWith('.json'))!.body)).toMatchObject({ gdsNo: 'KW41B17', reason: 'http_403' })
    expect(shots).toHaveLength(1)
    expect(s.blockArtifacts()).toEqual(raw.stop?.artifacts)
    // 멈춘 뒤에는 다음 상품을 열지 않는다
    const again = await s.collect({ gdsNo: 'KW41B79', months: 0 })
    expect(again.stop?.reason).toBe('http_403')
    expect(shots).toHaveLength(1)
  })

  it('200 이지만 메인으로 넘어감: detail_not_rendered 로 멈추고 그 화면 저장', async () => {
    const { browser } = fakeBrowser({ status: 200, finalUrl: 'https://www.hanjintravel.com/', text: LONG_MAIN, html: '<html>main</html>' })
    const { puts, sink } = sinkStore()
    const s = createHanjintourScreenSession({ launch: async () => browser, pacer: quickPacer(), now: () => NOW, blockSink: sink })
    const raw = await s.collect({ gdsNo: 'KW41B17', evtNo: 'OP202612130291', months: 1 })
    expect(raw.stop?.reason).toBe('detail_not_rendered')
    expect(raw.finalUrl).toBe('https://www.hanjintravel.com/')
    expect(puts.map((x) => x.key)).toHaveLength(3)
    expect(raw.stop?.artifacts?.[0]).toMatch(/^hanjintour-screen-block\/KW41B17\//)
  })

  it('빈 화면: empty_screen 으로 멈추고 저장. 저장 함수가 없으면 경로 없이 멈춤만', async () => {
    const { browser } = fakeBrowser({ status: 200, text: '  ', html: '<html></html>' })
    const s = createHanjintourScreenSession({ launch: async () => browser, pacer: quickPacer(), now: () => NOW })
    const raw = await s.collect({ gdsNo: 'KW41B17', months: 0 })
    expect(raw.stop?.reason).toBe('empty_screen')
    expect(raw.stop?.artifacts).toBeUndefined()
  })

  it('상세 요소(.product-detail)가 제한 시간 안에 안 나오면 element_missing 으로 멈추고 저장(networkidle 대기 없음, 재시도 없음)', async () => {
    const { browser, page } = fakeBrowser({ status: 200, text: LONG_MAIN, html: '<html>half</html>' })
    const { puts, sink } = sinkStore()
    const s = createHanjintourScreenSession({ launch: async () => browser, pacer: quickPacer(), now: () => NOW, blockSink: sink })
    const raw = await s.collect({ gdsNo: 'KW41B17', evtNo: 'OP202612130291', dspCtgNo: '1000001438', months: 1 })
    expect(raw.stop?.reason).toBe('element_missing')
    expect(page.waitedFor).toEqual(['.product-detail'])
    expect(puts).toHaveLength(3)
  })

  it('메인 화면은 메뉴(nav.gnb)를 기다리고, 목록 화면은 목록 자료 응답이 안 오면 element_missing', async () => {
    const ok = fakeBrowser({ status: 200, text: LONG_MAIN, html: '<html><nav class="gnb"></nav></html>', readySelectors: ['nav.gnb'] })
    const s1 = createHanjintourScreenSession({ launch: async () => ok.browser, pacer: quickPacer(), now: () => NOW })
    const v1 = await s1.visit('https://i.hanjintravel.com/')
    expect(v1.stop).toBeNull()
    expect(ok.page.waitedFor).toEqual(['nav.gnb'])
    const s2 = createHanjintourScreenSession({ launch: async () => fakeBrowser({ status: 200, text: LONG_MAIN, html: '<html></html>' }).browser, pacer: quickPacer(), now: () => NOW })
    const v2 = await s2.visit('https://i.hanjintravel.com/dp/display/displayList?siteNo=1000000470&dspCtgNo=1000001438')
    expect(v2.stop?.reason).toBe('element_missing')
  })
})
