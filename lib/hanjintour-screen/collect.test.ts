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

describe('한진 내용 전용 수집(contentTabs): 탭만 누르고 출발일 변경·달력은 열지 않는다', () => {
  const DETAIL = 'https://www.hanjintravel.com/dp/display/displayDetail?gdsNo=KW41B20&evtNo=OP1&dspCtgNo=1'
  const BODY = '한진관광 상품 상세 '.repeat(40)
  function tabBrowser(labels: string[]) {
    const clicked: string[] = []
    const locators: string[] = []
    let current = ''
    const p = {
      on: () => {},
      goto: async (url: string) => {
        current = DETAIL
        return { url: () => url, status: () => 200, request: () => ({ resourceType: () => 'document', method: () => 'GET', postData: () => null }), json: async () => null }
      },
      waitForTimeout: async () => {},
      waitForSelector: async () => ({}),
      waitForResponse: async () => ({}),
      url: () => current,
      evaluate: async () => BODY,
      title: async () => '',
      content: async () => '<html><img src="https://cdn.x.com/a.jpg"><p>탭 내용</p></html>',
      screenshot: async () => Buffer.from('PNG'),
      keyboard: { press: async () => {} },
      locator: (sel: string) => {
        locators.push(sel)
        return {
          count: async () => 0,
          evaluateAll: async (fn: (els: { textContent: string }[]) => unknown) => fn(labels.map((t) => ({ textContent: t }))),
          // 글자를 읽은 요소 자체(핸들)를 누른다 — 읽은 뒤 순번이 밀려도 누르는 요소는 그대로
          elementHandles: async () =>
            labels.map((t) => ({
              evaluate: async (fn: (el: { textContent: string }) => unknown) => fn({ textContent: t }),
              scrollIntoViewIfNeeded: async () => {},
              click: async () => void clicked.push(t),
            })),
          nth: () => {
            throw new Error('순번(nth)으로 누르면 안 됨')
          },
        }
      },
    }
    const browser = { newContext: async () => ({ newPage: async () => p, close: async () => {} }), close: async () => {} } as unknown as Browser
    return { browser, clicked, locators }
  }

  it('5개 탭을 차례로 누르고 선택관광·쇼핑정보·준비물 탭은 HTML 도 남김, 달력·출발일 변경 누르는 곳은 찾지도 않음', async () => {
    const { browser, clicked, locators } = tabBrowser(['출발일 변경', '일정표', '호텔 & 관광정보', '선택관광', '쇼핑정보', '준비물 & 유의사항'])
    const s = createHanjintourScreenSession({ launch: async () => browser, pacer: quickPacer(), now: () => NOW })
    const raw = await s.collect({ gdsNo: 'KW41B20', evtNo: 'OP1', dspCtgNo: '1', months: 0, schedule: false, contentTabs: true })
    expect(raw.stop).toBeNull()
    expect(clicked).toEqual(['일정표', '호텔 & 관광정보', '선택관광', '쇼핑정보', '준비물 & 유의사항'])
    expect(raw.tabs?.map((t) => [t.label, t.clicked, t.html != null])).toEqual([
      ['일정표', true, false],
      ['호텔&관광정보', true, false],
      ['선택관광', true, true],
      ['쇼핑정보', true, true],
      ['준비물 & 유의사항', true, true],
    ])
    expect(raw.failures).toEqual([])
    expect(raw.months).toEqual([])
    expect(locators.some((l) => /change-date|data-date/.test(l))).toBe(false)
  })

  it('탭이 화면에 없으면 눌러 보지 않고 실패로 적고 나머지는 계속(요소 없음 재시도 없음)', async () => {
    const { browser, clicked } = tabBrowser(['일정표', '선택관광', '준비물 & 유의사항'])
    const s = createHanjintourScreenSession({ launch: async () => browser, pacer: quickPacer(), now: () => NOW })
    const raw = await s.collect({ gdsNo: 'KW41B20', evtNo: 'OP1', dspCtgNo: '1', months: 0, contentTabs: true })
    expect(clicked).toEqual(['일정표', '선택관광', '준비물 & 유의사항'])
    expect(raw.tabs?.find((t) => t.label === '쇼핑정보')?.clicked).toBe(false)
    expect(raw.failures).toContain('content_tab_not_found: 쇼핑정보')
    expect(raw.failures).toContain('content_tab_not_found: 호텔&관광정보')
  })
})

describe('출발일 클릭 상한(1건 시험은 최대 3개)', () => {
  it('limitDateCells: 이미 누른 수를 빼고 앞에서부터, 상한 없으면 전부', async () => {
    const { limitDateCells } = await import('@/lib/hanjintour-screen/rules')
    const cells = ['13', '20', '27', '3', '10']
    expect(limitDateCells(cells, 3, 0)).toEqual(['13', '20', '27'])
    expect(limitDateCells(cells, 3, 2)).toEqual(['13'])
    expect(limitDateCells(cells, 3, 3)).toEqual([])
    expect(limitDateCells(cells, undefined, 9)).toEqual(cells)
  })
})

describe('요소 핸들로 누르기(순번 밀림 방지)', () => {
  it('글자를 읽은 뒤 화면 순서가 바뀌어도(앞에 요소가 끼어듦) 읽은 그 요소를 누른다', async () => {
    const clicked: string[] = []
    let labels = ['X', '일정표']
    const handle = (t: string) => ({
      evaluate: async (fn: (el: { textContent: string }) => unknown) => fn({ textContent: t }),
      scrollIntoViewIfNeeded: async () => {},
      click: async () => void clicked.push(t),
    })
    const p = {
      on: () => {},
      goto: async (url: string) => ({ url: () => url, status: () => 200, request: () => ({ resourceType: () => 'document', method: () => 'GET', postData: () => null }), json: async () => null }),
      waitForTimeout: async () => {},
      waitForSelector: async () => ({}),
      waitForResponse: async () => ({}),
      url: () => 'https://www.hanjintravel.com/dp/display/displayDetail?gdsNo=KW41B20',
      evaluate: async () => '한진관광 상품 상세 '.repeat(40),
      title: async () => '',
      content: async () => '<html></html>',
      screenshot: async () => Buffer.from('PNG'),
      keyboard: { press: async () => {} },
      locator: () => ({
        count: async () => 0,
        // 읽는 순간의 핸들 목록; 읽은 뒤에 labels 가 바뀌어도(슬라이더 버튼이 앞에 끼어듦) 핸들은 그대로
        elementHandles: async () => {
          const hs = labels.map(handle)
          labels = ['슬라이더 이전', ...labels]
          return hs
        },
        nth: () => {
          throw new Error('순번(nth)으로 누르면 안 됨')
        },
      }),
    }
    const browser = { newContext: async () => ({ newPage: async () => p, close: async () => {} }), close: async () => {} } as unknown as Browser
    const s = createHanjintourScreenSession({ launch: async () => browser, pacer: quickPacer(), now: () => NOW })
    await s.collect({ gdsNo: 'KW41B20', months: 0, contentTabs: true })
    expect(clicked).toEqual(['일정표'])
  })
})
