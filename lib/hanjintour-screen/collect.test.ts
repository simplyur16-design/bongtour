import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Browser } from 'playwright'
import { createHanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import { createScreenPacer } from '@/lib/hanjintour-screen/guard'
import { createHanjintourScreenBlockSink, hanjintourScreenBlockKeys } from '@/lib/hanjintour-screen/raw-store'
import { isAppNotMounted } from '@/lib/hanjintour-screen/rules'
import { hanjinContentCollectOptions } from '@/lib/parse2/recollect/run-1206c-hanjin-content'

// 실제 브라우저·공급사 접속 없음: Playwright Page 를 흉내 낸 가짜(goto 가 정해 둔 응답만 돌려줌).
const CF = fs.readFileSync(path.join(__dirname, '__fixtures__', 'cloudflare-block-page-1206.txt'), 'utf8')
const NOT_MOUNTED = fs.readFileSync(path.join(__dirname, '__fixtures__', 'main-not-mounted-1207.html'), 'utf8')
const LONG_MAIN = '한진관광 메인 '.repeat(40)

function fakeBrowser(page: { status: number; finalUrl?: string; text: string; html: string; title?: string; readySelectors?: string[]; mountsOnWait?: number }) {
  let onResponse: ((r: unknown) => void) | null = null
  let current = ''
  const shots: number[] = []
  const p = {
    on: (ev: string, cb: (r: unknown) => void) => {
      if (ev === 'response') onResponse = cb
    },
    gotos: [] as string[],
    goto: async (url: string) => {
      p.gotos.push(url)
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
      // 앱이 n번째 기다림에서 그려지는 경우(그 전까지는 제한 시간 초과)
      if (page.mountsOnWait != null && p.waitedFor.length >= page.mountsOnWait) return {}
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
    const { browser, page } = fakeBrowser({ status: 200, finalUrl: 'https://www.hanjintravel.com/', text: LONG_MAIN, html: '<html>main</html>' })
    const { puts, sink } = sinkStore()
    const s = createHanjintourScreenSession({ launch: async () => browser, pacer: quickPacer(), now: () => NOW, blockSink: sink })
    const raw = await s.collect({ gdsNo: 'KW41B17', evtNo: 'OP202612130291', months: 1 })
    expect(raw.stop?.reason).toBe('detail_not_rendered')
    // 이미 메인으로 넘어간 화면은 추가 대기 없이 바로 판정(요소 대기 1번뿐)
    expect(page.waitedFor).toHaveLength(1)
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
    // 같은 화면에서 기존 MOUNT_EXTRA_WAIT_MS 로 한 번 더(새로고침·재요청 없음, goto 1회)
    expect(page.waitedFor).toEqual(['.product-detail', '.product-detail'])
    expect(page.gotos).toHaveLength(1)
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

// 2026-12-07 03:25 hanjin-content2: 메인(https://i.hanjintravel.com/)에서 nav.gnb 를 기다렸지만 서버 뼈대(#__nuxt 비어 있음)뿐이라 empty_screen 으로 멈춘 화면(__fixtures__/main-not-mounted-1207.html 은 그 저장 HTML 을 줄인 것)
describe('앱이 안 그려진 뼈대 화면(#__nuxt 비어 있음)', () => {
  it('저장된 정지 HTML 은 뼈대로 판정하고, 그려진 화면·요소가 있는 화면은 뼈대가 아니다', () => {
    expect(isAppNotMounted(NOT_MOUNTED)).toBe(true)
    expect(isAppNotMounted('<body><div id="__nuxt"><div id="wrapper"><nav class="gnb"></nav></div></div></body>')).toBe(false)
    expect(isAppNotMounted('<body><div id="__nuxt"><!----><div id="x"></div></div></body>')).toBe(false)
    expect(isAppNotMounted('<html></html>')).toBe(false)
    expect(isAppNotMounted(null)).toBe(false)
  })

  it('뼈대 화면이면 새로고침 없이 같은 화면에서 요소를 한 번 더 기다리고, 그 사이 그려지면 멈추지 않는다', async () => {
    const fb = fakeBrowser({ status: 200, text: LONG_MAIN, html: NOT_MOUNTED, title: '한진트래블', mountsOnWait: 2 })
    const s = createHanjintourScreenSession({ launch: async () => fb.browser, pacer: quickPacer(), now: () => NOW })
    const v = await s.visit('https://i.hanjintravel.com/')
    expect(v.stop).toBeNull()
    expect(fb.page.waitedFor).toEqual(['nav.gnb', 'nav.gnb'])
  })

  it('끝까지 안 그려지면 예전과 같이 empty_screen 으로 멈추고(재시도 없음) 저장 json 에 브라우저가 겪은 일을 남긴다', async () => {
    const fb = fakeBrowser({ status: 200, text: '한진트래블', html: NOT_MOUNTED, title: '한진트래블' })
    const { puts, sink } = sinkStore()
    const s = createHanjintourScreenSession({ launch: async () => fb.browser, pacer: quickPacer(), now: () => NOW, blockSink: sink })
    const v = await s.visit('https://i.hanjintravel.com/')
    expect(v.stop?.reason).toBe('empty_screen')
    expect(fb.page.waitedFor).toEqual(['nav.gnb', 'nav.gnb'])
    const meta = JSON.parse(puts.find((x) => x.key.endsWith('.json'))!.body)
    expect(meta.reason).toBe('empty_screen')
    expect(meta.diag.join('\n')).toContain('app_not_mounted')
    // 멈춘 뒤에는 다음 화면을 열지 않는다
    const again = await s.visit('https://i.hanjintravel.com/')
    expect(again.stop?.reason).toBe('empty_screen')
    expect(fb.page.waitedFor).toHaveLength(2)
  })

  it('차단 페이지 글자가 보이면 기다리지 않고 block_page 로 즉시 멈춘다', async () => {
    const fb = fakeBrowser({ status: 200, text: CF, html: NOT_MOUNTED, title: 'Attention Required! | Cloudflare' })
    const s = createHanjintourScreenSession({ launch: async () => fb.browser, pacer: quickPacer(), now: () => NOW })
    const v = await s.visit('https://i.hanjintravel.com/')
    expect(v.stop?.reason).toBe('block_page')
    expect(fb.page.waitedFor).toEqual(['nav.gnb'])
  })

  it('앱은 그려졌는데(#__nuxt 안 비어 있음) 메뉴 요소만 아직 없는 화면도 같은 화면에서 기존 추가 대기를 한 번 탄다 — 그 사이 나타나면 멈추지 않고, 끝내 없으면 element_missing (04:33 content4)', async () => {
    const MOUNTED = '<html><body><div id="__nuxt"><div class="app">그려짐</div></div></body></html>'
    const late = fakeBrowser({ status: 200, text: LONG_MAIN, html: MOUNTED, mountsOnWait: 2 })
    const { puts, sink } = sinkStore()
    const s1 = createHanjintourScreenSession({ launch: async () => late.browser, pacer: quickPacer(), now: () => NOW, blockSink: sink })
    const v1 = await s1.visit('https://i.hanjintravel.com/')
    expect(v1.stop).toBeNull()
    expect(late.page.waitedFor).toEqual(['nav.gnb', 'nav.gnb'])
    expect(late.page.gotos).toHaveLength(1)
    expect(puts).toHaveLength(0)
    const never = fakeBrowser({ status: 200, text: LONG_MAIN, html: MOUNTED })
    const s2 = createHanjintourScreenSession({ launch: async () => never.browser, pacer: quickPacer(), now: () => NOW, blockSink: sink })
    const v2 = await s2.visit('https://i.hanjintravel.com/')
    expect(v2.stop?.reason).toBe('element_missing')
    expect(never.page.waitedFor).toEqual(['nav.gnb', 'nav.gnb'])
    // 막힘 저장 json 에 단계별 시각 기록(goto 시작·끝, 요소 대기 결과, 추가 대기, 정지 판정)과 사유 구분 줄
    const meta = JSON.parse(puts.find((x) => x.key.endsWith('.json'))!.body)
    const diag: string[] = meta.diag
    expect(diag.some((d) => /^t\+\d+ms goto 시작 main/.test(d))).toBe(true)
    expect(diag.some((d) => /^t\+\d+ms goto 끝 status=200/.test(d))).toBe(true)
    expect(diag.some((d) => /nav\.gnb 30000ms 안에 안 나타남/.test(d))).toBe(true)
    expect(diag.some((d) => d.startsWith('app_mounted_selector_missing'))).toBe(true)
    expect(diag.some((d) => /추가 대기 후 nav\.gnb 안 나타남/.test(d))).toBe(true)
    expect(diag.some((d) => /^t\+\d+ms 정지 판정/.test(d))).toBe(true)
  })

  it('요소도 없고 뼈대도 아닌 화면(빈 html)은 같은 화면 추가 대기 1번 후 element_missing, 차단 페이지 글자는 기다리지 않음(위 테스트)', async () => {
    const fb = fakeBrowser({ status: 200, text: LONG_MAIN, html: '<html>half</html>' })
    const s = createHanjintourScreenSession({ launch: async () => fb.browser, pacer: quickPacer(), now: () => NOW })
    const v = await s.visit('https://i.hanjintravel.com/')
    expect(v.stop?.reason).toBe('element_missing')
    expect(fb.page.waitedFor).toEqual(['nav.gnb', 'nav.gnb'])
  })
})

describe('메인→목록→상세 경로 복원 · 상품 단위 정지 · 우리가 API 를 따로 부르지 않는다 (content4)', () => {
  const target = { kind: 'hanjin-flight', supplier: 'hanjintour', code: 'KW41C10', productId: 'p', evtNo: 'OP202701010161', departureDate: '2027-01-01' } as const

  it('내용 수집 옵션은 목록에서 확인한 분류 번호를 상세 주소에 넣고(없이 들어가면 한진 페이지가 메인으로 돌려보냄), 상세 못 연 상품은 넘어가는 옵션을 켠다', async () => {
    const opts = hanjinContentCollectOptions(target, '1000001438')
    expect(opts).toEqual({ gdsNo: 'KW41C10', evtNo: 'OP202701010161', dspCtgNo: '1000001438', months: 0, schedule: false, contentTabs: true, continueAfterDetailNotRendered: true })
    const fb = fakeBrowser({ status: 200, text: LONG_MAIN, html: '<html>detail</html>', readySelectors: ['.product-detail'] })
    const s = createHanjintourScreenSession({ launch: async () => fb.browser, pacer: quickPacer(), now: () => NOW })
    await s.collect(opts)
    expect(fb.page.gotos).toEqual(['https://i.hanjintravel.com/dp/display/displayDetail?dspCtgNo=1000001438&gdsNo=KW41C10&evtNo=OP202701010161'])
  })

  it('상세가 메인으로 넘어가면(detail_not_rendered) 그 상품만 멈춤 기록을 남기고 세션은 다음 상품을 열 수 있다(옵션 켠 경우). 옵션 없으면 예전처럼 세션 전체 정지', async () => {
    const make = () => fakeBrowser({ status: 200, finalUrl: 'https://i.hanjintravel.com/', text: LONG_MAIN, html: '<html>main</html>', readySelectors: ['.product-detail'] })
    const on = make()
    const { puts, sink } = sinkStore()
    const s1 = createHanjintourScreenSession({ launch: async () => on.browser, pacer: quickPacer(), now: () => NOW, blockSink: sink })
    const a = await s1.collect({ ...hanjinContentCollectOptions(target, '1000001438') })
    expect(a.stop?.reason).toBe('detail_not_rendered')
    expect(a.stop?.artifacts?.length).toBe(3)
    expect(puts).toHaveLength(3)
    expect(s1.stopped()).toBeNull()
    const b = await s1.collect({ ...hanjinContentCollectOptions({ ...target, code: 'KW41285', evtNo: 'OP202704010002' }, '1000001438') })
    expect(on.page.gotos).toHaveLength(2)
    expect(b.stop?.reason).toBe('detail_not_rendered')
    const off = make()
    const s2 = createHanjintourScreenSession({ launch: async () => off.browser, pacer: quickPacer(), now: () => NOW })
    await s2.collect({ gdsNo: 'KW41C10', evtNo: 'OP202701010161', dspCtgNo: '1000001438', months: 0, contentTabs: true })
    const again = await s2.collect({ gdsNo: 'KW41285', months: 0 })
    expect(again.stop?.reason).toBe('detail_not_rendered')
    expect(off.page.gotos).toHaveLength(1)
  })

  it('차단 신호(403)는 옵션을 켜도 세션 전체를 멈춘다', async () => {
    const fb = fakeBrowser({ status: 403, text: CF, html: `<html><title>Attention Required! | Cloudflare</title>${CF}</html>` })
    const s = createHanjintourScreenSession({ launch: async () => fb.browser, pacer: quickPacer(), now: () => NOW })
    const a = await s.collect(hanjinContentCollectOptions(target, '1000001438'))
    expect(a.stop?.reason).toBe('http_403')
    const b = await s.collect(hanjinContentCollectOptions({ ...target, code: 'KW41285' }, '1000001438'))
    expect(b.stop?.reason).toBe('http_403')
    expect(fb.page.gotos).toHaveLength(1)
  })

  it('화면 수집 코드에는 공급사로 직접 요청을 보내는 호출이 없다(주소 열기·화면 요소 누르기·화면이 받은 응답 받아 적기만)', async () => {
    const { readFileSync } = await import('node:fs')
    const BAD = /\bfetch\s*\(|\.request\.(?:get|post|put|fetch|newContext)|APIRequestContext|request\.newContext|\.route\s*\(|\.setExtraHTTPHeaders|XMLHttpRequest|node:https?|from 'axios'|undici|\.evaluate\([^)]*fetch/
    for (const f of ['lib/hanjintour-screen/collect.ts', 'lib/hanjintour-screen/category-resolve.ts', 'lib/parse2/recollect/ops-live-1206c-content.ts', 'lib/parse2/recollect/run-1206c-hanjin-content.ts']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(BAD)
    }
    // 응답은 page.on('response') 로 '받기만' 한다
    expect(readFileSync('lib/hanjintour-screen/collect.ts', 'utf8')).toMatch(/page\.on\('response'/)
  })
})
