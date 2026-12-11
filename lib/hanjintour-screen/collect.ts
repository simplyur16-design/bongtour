/**
 * 한진관광 화면 수집기 — 사람처럼 상세 화면을 열고 '출발일 변경' → 달력 칸 → 오른쪽 카드 순서로 눌러 읽는다.
 * 옛 화면 수집(7ac7c8e0^ DEV/lib/hanjintour-e2e-departure-scraper.ts, DEV/lib/hanjintour-schedule-live-fetch.ts)의 순서·선택자·판정을
 * lib/hanjintour-screen/rules.ts 로 옮겨 그대로 쓰고, 막힘 장치(lib/hanjintour-screen/guard.ts)를 모든 동작 앞에 둔다.
 * 읽은 원문(HTML·화면 글자·달력 글자·카드 글자·화면이 받은 공개 JSON)은 HanjintourScreenRaw 로 돌려주고 저장은 raw-store.ts 가 한다.
 * Puppeteer 대신 저장소에 이미 있는 Playwright(package.json playwright, nixpacks.toml:13 chromium 설치)를 쓴다. 스텔스 플러그인 없음.
 */
import { assertSupplierRequestAllowed } from '@/lib/supplier-request-gate'
import type { Browser, BrowserContext, ConsoleMessage, ElementHandle, Locator, Page, Request, Response } from 'playwright'
import {
  CALENDAR_CELL_CANDIDATE_SELECTOR,
  CALENDAR_MODAL_MARKER,
  CARD_DEDUPE_HEAD,
  CARD_MIN_TEXT,
  CARD_SELECTOR,
  DIALOG_SELECTOR,
  DISMISS_MAX_ATTEMPTS,
  LEGACY_WAITS_MS,
  NAV_TIMEOUT_MS,
  NAV_WAIT_UNTIL,
  READY_WAIT_MS,
  MOUNT_EXTRA_WAIT_MS,
  isAppNotMounted,
  READY_SELECTORS,
  LIST_READY_RESPONSE_PATH,
  screenKindOfUrl,
  NO_CARDS_FAILURE,
  OPEN_MODAL_CLICKER_SELECTOR,
  limitDateCells,
  OPEN_MODAL_FAILURE,
  PWD_NUDGE_BUTTON_RE,
  SCHEDULE_BLOCK_SELECTOR,
  SCHEDULE_EXPAND_SELECTOR,
  SCHEDULE_TAB_SELECTOR,
  CONTENT_TABS,
  findContentTabIndex,
  VIEWPORT,
  assertHanjintravelUrl,
  calendarCellDedupeKey,
  cardPriceFromText,
  cardTitleFromRaw,
  cellLabel,
  classifyBlockingDialog,
  hasScheduleDayToken,
  isLoginCloseControl,
  isNextMonthControlWithPlainLabel,
  isOpenDepartureModalControl,
  isPricedDayCellText,
  isScheduleExpandControl,
  nextInferredYm,
  normalizeCardText,
  parseIsoDate,
  isoFromCalendarCellAttr,
  ymFromCalendarHeader,
  scheduleBlockScore,
  scheduleTabScore,
  ymFromText,
  DIAG_LINES_PER_SCREEN,
  SCREEN_NET_ROWS_PER_SCREEN,
} from '@/lib/hanjintour-screen/rules'
import { enrichHanjintourDepartureCardFromRaw } from '@/lib/hanjintour-screen/legacy/hanjintour-enrich-card-from-raw'
import {
  HanjintourScreenStopError,
  SCREEN_EMPTY_TEXT_MIN,
  SCREEN_FIXED_USER_AGENT,
  createScreenPacer,
  isHanjintravelHost,
  looksLikeBlockPage,
  stopReasonForResponse,
  type ScreenPacer,
  type ScreenStopReason,
} from '@/lib/hanjintour-screen/guard'
import type {
  HanjintourDepartureCardSnapshot,
  HanjintourScreenDateClick,
  HanjintourScreenMonth,
  HanjintourScreenNetworkRow,
  HanjintourScreenRaw,
  HanjintourScreenTabSnap,
  HanjintourScreenBlockCapture,
  HanjintourScreenNetSummaryRow,
} from '@/lib/hanjintour-screen/types'

/**
 * 사람 경로(사장님 2026-12-06 23:20 직접 녹화 /workspace/live/parser-fix-1206/hanjin-rec-1206/rec2.mp4 주소창, 0:01~1:14):
 *  메인 https://i.hanjintravel.com/ → 목록 /dp/display/displayList?siteNo=1000000470&dspCtgNo=1000002826
 *  → 상세 /dp/display/displayDetail?dspCtgNo=1000002826&gdsNo=KW26142&evtNo=OP202612180692 → '출발일 변경' 모달.
 * 2026-12-06 22:44~22:46 박스 시험은 www 호스트에 dspCtgNo 없이 상세를 바로 열어 메인으로 넘어갔다(probe/).
 */
export const HANJINTOUR_SCREEN_BASE = 'https://i.hanjintravel.com'
/** 녹화 목록 주소의 siteNo(rec2.mp4 0:10 주소창). 화면이 받은 gnb-menu/{siteNo} 가 있으면 그 값을 쓴다 */
export const HANJINTOUR_SCREEN_SITE_NO_FROM_RECORDING = '1000000470'

/** 상세 화면 주소 — 녹화와 같은 순서(dspCtgNo → gdsNo → evtNo). dspCtgNo 는 목록 화면에서 확인된 값만 넣는다(추측 금지) */
export function hanjintourDetailUrl(gdsNo: string, evtNo?: string | null, dspCtgNo?: string | null): string {
  const u = new URL('/dp/display/displayDetail', HANJINTOUR_SCREEN_BASE)
  if (dspCtgNo) u.searchParams.set('dspCtgNo', dspCtgNo)
  u.searchParams.set('gdsNo', gdsNo)
  if (evtNo) u.searchParams.set('evtNo', evtNo)
  return u.toString()
}
/** 목록 화면 주소(녹화와 같은 모양) */
export function hanjintourListUrl(dspCtgNo: string, siteNo: string = HANJINTOUR_SCREEN_SITE_NO_FROM_RECORDING): string {
  const u = new URL('/dp/display/displayList', HANJINTOUR_SCREEN_BASE)
  u.searchParams.set('siteNo', siteNo)
  u.searchParams.set('dspCtgNo', dspCtgNo)
  return u.toString()
}
/** 화면이 받는 공개 JSON 중 저장할 경로(메뉴·목록·상세·달력·행사·일정) */
const CAPTURE_PATH_RE = /^\/api\/v1\/(dp\/display(\/|$)|main\/gnb-menu\/)/

export type ScreenCollectOptions = {
  gdsNo: string
  evtNo?: string | null
  /** 목록 화면에서 확인한 분류 번호(사람 경로). 없으면 상세 주소에 넣지 않는다 */
  dspCtgNo?: string | null
  /** 달력 달 수(처음 달 포함). 0 이면 달력을 열지 않고 상세 화면·일정만 */
  months: number
  /** 일정 탭 글자도 읽을지 */
  schedule?: boolean
  /**
   * 내용 전용(1206c-hanjin-content): 상세 화면을 열고 일정표·호텔&관광정보·선택관광·쇼핑정보·준비물&유의사항 탭을 차례로 눌러 그 화면 글자(와 HTML)를 남긴다.
   * 출발일 변경 모달·달력·날짜 클릭은 하지 않는다(months 는 0 으로 쓴다).
   */
  contentTabs?: boolean
  /** 달력에서 실제로 누르는 출발일 수 상한(사장님 01:07 「출발일 최대 3개만」). 없으면 그 달 가격 칸 전부 */
  maxDateClicks?: number
  /**
   * 상품 하나의 상세가 안 열린 것(detail_not_rendered: 마감·노출 안 됨 등 — 차단 신호가 아님)이면, 그 상품의 정지 화면·사유를 남기고 세션은 계속 쓴다(다음 상품을 열 수 있음).
   * 403·429·5xx·차단 페이지·빈 화면 등 나머지 정지는 이 옵션과 무관하게 세션 전체를 멈춘다.
   */
  continueAfterDetailNotRendered?: boolean
}

export type ScreenSessionDeps = {
  launch?: () => Promise<Browser>
  pacer?: ScreenPacer
  now?: () => Date
  /** 막힘으로 멈출 때 그 화면 HTML·스크린샷을 받아 저장하고 저장 키를 돌려준다(raw-store.ts createHanjintourScreenBlockSink) */
  blockSink?: (c: HanjintourScreenBlockCapture) => Promise<string[]>
}

async function defaultLaunch(): Promise<Browser> {
  // REGRESSION-FREEZE[supplier-request-gate-1212]: 실제 브라우저는 02:00 정기 창 문맥 안에서만 연다(브라우저 요청은 fetch 관문 밖) — manifest
  assertSupplierRequestAllowed('https://www.hanjintravel.com/', 'playwright:hanjintour-screen')
  const { chromium } = await import('playwright')
  return chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] })
}

/** 한 세션 = 브라우저 1개·탭 1개(동시 1). 상품은 collect() 를 차례로 부른다. */
export function createHanjintourScreenSession(deps: ScreenSessionDeps = {}) {
  const pacer = deps.pacer ?? createScreenPacer()
  const now = deps.now ?? (() => new Date())
  let browser: Browser | null = null
  let ctx: BrowserContext | null = null
  let page: Page | null = null
  let stopped: { reason: ScreenStopReason; url: string; at: string; artifacts?: string[] } | null = null
  let blockCaptured = false
  let busy = false
  let net: HanjintourScreenNetworkRow[] = []
  const pending: Promise<void>[] = []
  /** 브라우저가 스스로 겪은 실패(요청 실패·화면 오류·콘솔 오류) — 막힘 화면 저장 때 함께 남긴다(공급사 요청 아님, 최대 40줄) */
  // REGRESSION-FREEZE[hanjin-list-wait-diag-1208]: 사장님 2026-12-08 01:56 「한진은 대기 코드 고치고 기록 보강한 뒤 새벽 2시 정기 수집에서 다시 해」 —
  // 진단 기록은 화면마다 새로 시작한다(00:39 정지 때 앞 화면들 기록이 쌓여 40줄에서 잘려 마지막 목록의 대기·정지 시각이 빠졌음).
  // 화면당 줄 수를 넘으면 버린 줄 수를 마지막에 적어 조용히 잘리지 않게 한다 — manifest
  const diag: string[] = []
  let diagDropped = 0
  const noteDiag = (s: string) => {
    if (diag.length < DIAG_LINES_PER_SCREEN) diag.push(s.slice(0, 240))
    else diagDropped += 1
  }
  const diagForSave = (): string[] => (diagDropped > 0 ? [...diag, `(이 화면 진단 ${diagDropped}줄 더 있음 — 줄 수 상한)`] : [...diag])
  /** 지금 화면에서 받은 한진 응답 전부(주소는 호스트+경로만, 상태·시각) — 멈춘 화면 저장용. 쿠키·헤더·쿼리·본문 저장 안 함 */
  let screenNet: HanjintourScreenNetSummaryRow[] = []
  const resetScreenRecord = () => {
    diag.length = 0
    diagDropped = 0
    screenNet = []
  }
  /** 화면 하나를 여는 동안의 단계별 시각(goto 시작 기준 ms) — 막힘 저장 json 의 diag 에 남긴다(2026-12-07 04:33 content4: 메인에서 nav.gnb 못 찾고 멈췄으나 원인 시각 기록이 없었음). 새 대기 없음, 기록만. */
  let navT0 = Date.now()
  const tick = (label: string) => noteDiag(`t+${Date.now() - navT0}ms ${label}`)
  const pathOf = (u: string) => {
    try {
      const x = new URL(u)
      return `${x.hostname}${x.pathname}`
    } catch {
      return 'invalid-url'
    }
  }

  const markStop = (reason: ScreenStopReason, url: string) => {
    if (!stopped) stopped = { reason, url, at: now().toISOString() }
  }
  const throwIfStopped = () => {
    if (stopped) throw new HanjintourScreenStopError(stopped.reason, stopped.url)
  }

  async function ensurePage(): Promise<Page> {
    if (page) return page
    browser = await (deps.launch ?? defaultLaunch)()
    ctx = await browser.newContext({ userAgent: SCREEN_FIXED_USER_AGENT, viewport: { ...VIEWPORT }, locale: 'ko-KR' })
    page = await ctx.newPage()
    page.on('domcontentloaded', () => tick('domcontentloaded'))
    page.on('load', () => tick('load'))
    page.on('requestfailed', (req: Request) => noteDiag(`requestfailed ${req.resourceType()} ${pathOf(req.url())} ${req.failure()?.errorText ?? ''}`))
    page.on('pageerror', (e: Error) => noteDiag(`pageerror ${e.message}`))
    page.on('console', (m: ConsoleMessage) => {
      if (m.type() === 'error') noteDiag(`console.error ${m.text()}`)
    })
    page.on('response', (r: Response) => {
      const url = r.url()
      if (!isHanjintravelHost(url)) return
      const req = r.request()
      if (screenNet.length < SCREEN_NET_ROWS_PER_SCREEN)
        screenNet.push({ at: now().toISOString(), method: req.method(), status: r.status(), path: pathOf(url), type: req.resourceType() })
      const reason = stopReasonForResponse(url, r.status(), req.resourceType())
      if (reason) markStop(reason, url.split('?')[0]!)
      let u: URL
      try {
        u = new URL(url)
      } catch {
        return
      }
      if (!CAPTURE_PATH_RE.test(u.pathname)) return
      pending.push(
        (async () => {
          let json: unknown = null
          try {
            json = await r.json()
          } catch {
            json = null
          }
          net.push({
            at: now().toISOString(),
            method: req.method(),
            status: r.status(),
            path: u.pathname,
            query: u.search ? u.search.slice(1) : null,
            requestBody: req.postData() ?? null,
            json,
          })
        })(),
      )
    })
    return page
  }

  /** 멈춘 그 화면을 한 번만 남긴다(로컬 브라우저 안의 HTML·스크린샷이라 공급사 요청이 아님) */
  async function captureBlock(gdsNo: string | null, log?: string[]): Promise<void> {
    if (!stopped || blockCaptured) return
    blockCaptured = true
    let html: string | null = null
    let png: Buffer | null = null
    let finalUrl: string | null = null
    if (page) {
      finalUrl = page.url()
      html = await page.content().catch(() => null)
      png = await page.screenshot({ fullPage: true, timeout: 15_000 }).catch(() => null)
    }
    if (!deps.blockSink) return
    try {
      const keys = await deps.blockSink({ gdsNo, reason: stopped.reason, url: stopped.url, finalUrl, at: stopped.at, html, png, diag: diagForSave(), network: [...screenNet] })
      stopped.artifacts = keys
    } catch (e) {
      log?.push(`block_capture_save_failed:${e instanceof Error ? e.name : 'error'}`)
    }
  }

  /** 모든 화면 동작(열기·클릭)은 이 문을 지난다: 정지 확인 → 간격 → 동작 → 정지 확인 */
  async function act<T>(fn: () => Promise<T>, minGapMs?: number): Promise<T> {
    throwIfStopped()
    await pacer.beforeAction(minGapMs)
    throwIfStopped()
    const out = await fn()
    throwIfStopped()
    return out
  }

  async function bodyText(p: Page): Promise<string> {
    return p.evaluate(() => document.body?.innerText ?? '')
  }

  async function checkScreen(p: Page, url: string): Promise<string> {
    const text = await bodyText(p)
    const title = await p.title().catch(() => '')
    if (looksLikeBlockPage(`${title}\n${text.slice(0, 4000)}`)) markStop('block_page', url)
    else if (text.trim().length < SCREEN_EMPTY_TEXT_MIN) markStop('empty_screen', url)
    throwIfStopped()
    return text
  }

  async function dismissBlockingDialogs(p: Page, log: string[]): Promise<void> {
    for (let attempt = 0; attempt < DISMISS_MAX_ATTEMPTS; attempt++) {
      const dialogs = p.locator(DIALOG_SELECTOR)
      const n = await dialogs.count()
      let done: 'pwd_nudge' | 'login' | null = null
      for (let i = 0; i < n && !done; i++) {
        const d = dialogs.nth(i)
        if (!(await d.isVisible().catch(() => false))) continue
        const hasCal = (await d.locator(CALENDAR_MODAL_MARKER).count()) > 0
        const kind = classifyBlockingDialog((await d.textContent()) ?? '', hasCal)
        if (!kind) continue
        const buttons = d.locator(kind === 'pwd_nudge' ? 'button' : 'button, [role="button"], a')
        const m = await buttons.count()
        for (let j = 0; j < m; j++) {
          const b = buttons.nth(j)
          const label = (await b.textContent()) ?? ''
          const aria = (await b.getAttribute('aria-label')) ?? ''
          const hit = kind === 'pwd_nudge' ? PWD_NUDGE_BUTTON_RE.test(label.replace(/\s+/g, ' ')) : isLoginCloseControl(label, aria)
          if (hit) {
            await act(() => b.click({ timeout: 10_000 }))
            done = kind
            break
          }
        }
      }
      if (!done) break
      log.push(`dismissed_dialog:${done}`)
    }
  }

  /**
   * 이동 1회: domcontentloaded 까지 → 그 화면에 필요한 요소(또는 목록 자료 응답)를 기다림. 안 나오면 element_missing 으로 멈춤.
   * (networkidle 대기 없음 — rules.ts NAV_WAIT_UNTIL 주석)
   */
  async function gotoReady(p: Page, url: string) {
    const kind = screenKindOfUrl(url)
    resetScreenRecord()
    const isListReply = (r: Response) =>
      isHanjintravelHost(r.url()) && new URL(r.url()).pathname === LIST_READY_RESPONSE_PATH && r.request().method() === 'POST'
    // REGRESSION-FREEZE[hanjin-list-wait-diag-1208]: 목록 응답 30초 대기는 사람 간격(act 의 pacer)을 다 기다린 뒤, 이동 바로 직전에 시작한다.
    // (00:39 정지: 대기를 간격 전에 걸어 실제 대기가 23~26초로 줄었음) 대기 시간 30초·재시도 없음·간격 규칙은 그대로 — manifest
    let listReply = null as Promise<boolean> | null
    const gapT0 = Date.now()
    const nav = await act(async () => {
      navT0 = Date.now()
      noteDiag(`사람 간격 ${navT0 - gapT0}ms 기다림 끝 (${new Date(navT0).toISOString()})`)
      if (kind === 'list') {
        listReply = p
          .waitForResponse(isListReply, { timeout: READY_WAIT_MS })
          .then(() => true)
          .catch(() => false)
        tick(`목록 응답 ${LIST_READY_RESPONSE_PATH} 대기 시작(${READY_WAIT_MS}ms)`)
      }
      tick(`goto 시작 ${kind}`)
      try {
        return await p.goto(url, { waitUntil: NAV_WAIT_UNTIL, timeout: NAV_TIMEOUT_MS })
      } catch (e) {
        markStop('nav_error', url)
        throw e
      }
    })
    if (!nav) markStop('nav_error', url)
    throwIfStopped()
    tick(`goto 끝 status=${nav?.status() ?? '-'}`)
    let ready = true
    if (kind === 'main' || kind === 'detail') {
      ready = await p
        .waitForSelector(READY_SELECTORS[kind], { state: 'attached', timeout: READY_WAIT_MS })
        .then(() => true)
        .catch(() => false)
      tick(`${READY_SELECTORS[kind]} ${ready ? '나타남' : `${READY_WAIT_MS}ms 안에 안 나타남`}`)
    } else if (listReply) {
      ready = await listReply
      tick(`목록 응답 ${ready ? '받음' : `${READY_WAIT_MS}ms 안에 못 받음`}`)
    }
    // 응답 처리기가 403·차단을 먼저 잡았으면 그 사유가 남는다
    throwIfStopped()
    // 요소가 안 나왔으면 새로고침·재요청 없이 같은 화면에서 요소만 한 번 더 기다린다(기존 MOUNT_EXTRA_WAIT_MS, 새 한도 아님).
    //  - 뼈대만 오고 #__nuxt 가 비어 있는 화면(2026-12-07 03:25 content2 empty_screen)
    //  - 앱은 그려졌는데 메뉴 요소가 아직 없는 화면(2026-12-07 04:33 content4: 정지 직후 캡처에는 nav.gnb 가 있었음 → 그려지는 중이었을 가능성)
    // 상세 화면이 이미 다른 주소(메인)로 넘어갔으면 기다려도 소용없으니 바로 detail_not_rendered 판정으로 간다. 차단 페이지 글자가 보이면 기다리지 않는다.
    // REGRESSION-FREEZE[hanjin-list-wait-diag-1208]: 목록도 상세·메인과 같이 같은 화면에서 한 번 더 확인한다 —
    // 이미 받은 목록 응답이 기록에 있으면 그것으로 확인, 없으면 차단 글자가 아닐 때만 같은 화면에서 기존 추가 대기(MOUNT_EXTRA_WAIT_MS) 1번(새로고침·재요청 없음) — manifest
    if (!ready && kind === 'list') {
      const seen = net.some((r) => r.path === LIST_READY_RESPONSE_PATH && r.method === 'POST' && r.status === 200)
      if (seen) {
        ready = true
        tick('목록 응답이 이미 기록에 있음 — 확인')
      } else {
        const head = `${await p.title().catch(() => '')}\n${(await bodyText(p).catch(() => '')).slice(0, 4000)}`
        if (!looksLikeBlockPage(head)) {
          noteDiag(`list_reply_missing: ${LIST_READY_RESPONSE_PATH} 응답 없음, 같은 화면에서 ${MOUNT_EXTRA_WAIT_MS}ms 더 기다림`)
          ready = await p
            .waitForResponse(isListReply, { timeout: MOUNT_EXTRA_WAIT_MS })
            .then(() => true)
            .catch(() => false)
          if (!ready) ready = net.some((r) => r.path === LIST_READY_RESPONSE_PATH && r.method === 'POST' && r.status === 200)
          tick(`추가 대기 후 목록 응답 ${ready ? '받음' : '못 받음'}`)
          throwIfStopped()
        }
      }
    }
    if (!ready && (kind === 'main' || kind === 'detail')) {
      const html = await p.content().catch(() => '')
      const notMounted = isAppNotMounted(html)
      const stillOnDetail = kind !== 'detail' || new URL(p.url()).pathname.startsWith('/dp/display/displayDetail')
      if (stillOnDetail) {
        const head = `${await p.title().catch(() => '')}\n${(await bodyText(p).catch(() => '')).slice(0, 4000)}`
        if (!looksLikeBlockPage(head)) {
          noteDiag(`${notMounted ? 'app_not_mounted' : 'app_mounted_selector_missing'}: ${READY_SELECTORS[kind]} 없음, 같은 화면에서 ${MOUNT_EXTRA_WAIT_MS}ms 더 기다림`)
          ready = await p
            .waitForSelector(READY_SELECTORS[kind], { state: 'attached', timeout: MOUNT_EXTRA_WAIT_MS })
            .then(() => true)
            .catch(() => false)
          tick(`추가 대기 후 ${READY_SELECTORS[kind]} ${ready ? '나타남' : '안 나타남'}`)
          throwIfStopped()
        }
      }
    }
    if (!ready) {
      tick('정지 판정')
      // 사유를 가린다: 차단·빈 화면이면 그 사유, 상세를 열었는데 다른 주소(메인 등)면 detail_not_rendered, 그 밖은 element_missing
      await checkScreen(p, url)
      if (kind === 'detail' && !new URL(p.url()).pathname.startsWith('/dp/display/displayDetail')) markStop('detail_not_rendered', url)
      else markStop('element_missing', url)
      throwIfStopped()
    }
    return nav
  }

  function calendarModal(p: Page) {
    return p.locator(DIALOG_SELECTOR).filter({ has: p.locator(CALENDAR_MODAL_MARKER) }).first()
  }

  async function readCards(p: Page): Promise<Array<{ rawText: string; price: number | null }>> {
    const modal = calendarModal(p)
    const rows = await modal.locator(CARD_SELECTOR).evaluateAll((els) =>
      els.map((el) => ({
        text: el.textContent ?? '',
        inGrid: !!el.closest('table, [role="grid"]'),
      })),
    )
    const used = new Set<string>()
    const out: Array<{ rawText: string; price: number | null }> = []
    for (const r of rows) {
      if (r.inGrid) continue
      const raw = normalizeCardText(r.text)
      if (raw.length < CARD_MIN_TEXT) continue
      const head = raw.slice(0, CARD_DEDUPE_HEAD)
      if (used.has(head)) continue
      used.add(head)
      out.push({ rawText: raw, price: cardPriceFromText(raw) })
    }
    return out
  }

  /** 후보 요소 핸들과 그 글자를 같은 순간에 잡는다(순번이 아니라 요소 자체를 누르기 위해) */
  async function snapshotCandidates(loc: Locator): Promise<{ handles: ElementHandle[]; texts: string[] }> {
    const handles = await loc.elementHandles()
    const texts = await Promise.all(handles.map((h) => h.evaluate((el) => el.textContent ?? '').catch(() => '')))
    return { handles, texts }
  }

  async function walkMonth(
    p: Page,
    detailUrl: string,
    prevYm: string | null,
    clickCounter: { n: number },
    failures: string[],
    maxClicks?: number,
  ): Promise<HanjintourScreenMonth> {
    const modal = calendarModal(p)
    const root = (await modal.locator(CALENDAR_MODAL_MARKER).count()) ? modal.locator(CALENDAR_MODAL_MARKER).first() : modal
    const calendarText = ((await modal.textContent()) ?? '').replace(/\s+/g, ' ').trim()
    const cand = root.locator(CALENDAR_CELL_CANDIDATE_SELECTOR)
    const info = await cand.evaluateAll((els) =>
      els.map((el, i) => ({
        i,
        text: el.textContent ?? '',
        outer: (el as HTMLElement).outerHTML.slice(0, 400),
        parent: el.parentElement?.textContent ?? null,
        // 화면 칸의 날짜 속성(li.calendar__day[data-date] > a[aria-label='YYYY-MM-DD 날짜 선택'])
        dataDate: el.closest('[data-date]')?.getAttribute('data-date') ?? null,
        aria: el.closest('[aria-label]')?.getAttribute('aria-label') ?? null,
        depth: (() => {
          let d = 0
          let x: Element | null = el
          while (x) {
            d++
            x = x.parentElement
          }
          return d
        })(),
      })),
    )
    // 옛 규칙: 가격 칸 판정 + 텍스트|outerHTML 중복 제거. 새 규칙: 같은 글자의 부모·자식은 가장 안쪽 하나만 누른다(같은 칸을 두 번 누르지 않음).
    const seen = new Set<string>()
    const byText = new Map<string, (typeof info)[number]>()
    for (const c of info) {
      if (!isPricedDayCellText(c.text)) continue
      // 옛 키(글자+outerHTML 앞부분)는 가격만 같은 다른 날짜 칸(13·20·27일 '576만')을 같은 칸으로 봤다 → 화면 날짜 속성을 앞에 붙인다(저장 원문 run1 재생으로 확인)
      const key = `${isoFromCalendarCellAttr(c.dataDate, c.aria) ?? ''}|${calendarCellDedupeKey(c.text, c.outer)}`
      if (seen.has(key)) continue
      seen.add(key)
      // 새 규칙(1206 박스 실측): 칸 글자가 가격만('576만')이라 13·20·27일이 한 칸으로 합쳐졌다 → 화면 날짜 속성이 있으면 그 날짜로 구분
      const tkey = isoFromCalendarCellAttr(c.dataDate, c.aria) ?? c.text.replace(/\s+/g, ' ').trim()
      const prev = byText.get(tkey)
      if (!prev || c.depth > prev.depth) byText.set(tkey, c)
    }
    const allCells = [...byText.values()].sort((a, b) => a.i - b.i)
    // 상한은 한 상품 전체 기준(남은 칸 수만큼만 누른다)
    const cells = limitDateCells(allCells, maxClicks, clickCounter.n)
    const month: HanjintourScreenMonth = { ym: ymFromCalendarHeader(calendarText) ?? ymFromText(calendarText) ?? prevYm, calendarText, clicks: [] }
    let inferredYm = month.ym
    for (const c of cells) {
      try {
        await act(() => cand.nth(c.i).click({ timeout: 10_000 }))
        const listAfter = ((await modal.textContent()) ?? '').replace(/\s+/g, ' ').trim()
        const label = cellLabel(c.text, c.parent)
        const attrIso = isoFromCalendarCellAttr(c.dataDate, c.aria)
        inferredYm = attrIso ? attrIso.slice(0, 7) : (ymFromCalendarHeader(listAfter) ?? nextInferredYm(inferredYm, listAfter, label))
        const iso = attrIso ?? parseIsoDate(label, inferredYm)
        const raws = await readCards(p)
        const cards: HanjintourDepartureCardSnapshot[] = raws.map((raw, idx) => {
          const snap: HanjintourDepartureCardSnapshot = {
            selected_calendar_year_month: inferredYm,
            selected_departure_date: iso,
            calendar_cell_price: raw.price, // 옛 e2e-scraper.ts:295 그대로(카드 가격을 넣었음). 칸 글자 가격은 click.cellPrice 에 따로 둔다
            card_index: idx,
            raw_card_text: raw.rawText,
            raw_card_title: cardTitleFromRaw(raw.rawText),
            departure_datetime: null,
            return_datetime: null,
            trip_nights: null,
            trip_days: null,
            airline_name: null,
            airline_code: null,
            listed_price: raw.price,
            reservation_count: null,
            remaining_seats: null,
            minimum_departure_count: null,
            status_badges: [],
            option_badges: [],
            source_url: detailUrl,
            scrape_click_index: clickCounter.n++,
          }
          enrichHanjintourDepartureCardFromRaw(snap)
          return snap
        })
        const click: HanjintourScreenDateClick = { label, iso, cellPrice: cardPriceFromText(c.text), listAfterText: listAfter, cards }
        month.clicks.push(click)
      } catch (e) {
        if (e instanceof HanjintourScreenStopError) throw e
        failures.push(`date_cell: ${c.text.slice(0, 40)} / ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    return month
  }

  async function clickNextMonth(p: Page, log: string[], failures: string[]): Promise<boolean> {
    const modal = calendarModal(p)
    const btns = modal.locator('button, [role="button"]')
    const n = await btns.count()
    for (let i = 0; i < n; i++) {
      const b = btns.nth(i)
      const aria = (await b.getAttribute('aria-label')) ?? ''
      const text = (await b.textContent()) ?? ''
      if (!isNextMonthControlWithPlainLabel(aria, text)) continue
      if (await b.isDisabled().catch(() => false)) return false
      try {
        await act(() => b.click({ timeout: 10_000 }))
        log.push('clicked next month')
        return true
      } catch (e) {
        if (e instanceof HanjintourScreenStopError) throw e
        failures.push(`next_month: ${e instanceof Error ? e.message : String(e)}`)
        return false
      }
    }
    return false
  }

  async function readSchedule(p: Page, log: string[]): Promise<string | null> {
    const tabs = p.locator(SCHEDULE_TAB_SELECTOR)
    const texts = await tabs.evaluateAll((els) => els.map((el) => el.textContent ?? ''))
    let best = -1
    let bestScore = 0
    texts.forEach((t, i) => {
      const s = scheduleTabScore(t)
      if (s > bestScore) {
        bestScore = s
        best = i
      }
    })
    if (best >= 0) {
      // 박스 실측(2026-12-06 KW41B17): 일정 탭이 화면 밖이라 클릭 10초 초과 → 먼저 화면 안으로 굴린 뒤 누른다(주소 이동 없음)
      const tab = tabs.nth(best)
      await tab.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => undefined)
      await act(() => tab.click({ timeout: 10_000 }), LEGACY_WAITS_MS.scheduleAfterTab)
      log.push(`clicked_tab:${texts[best]!.replace(/\s+/g, ' ').trim()}`)
    }
    const ex = p.locator(SCHEDULE_EXPAND_SELECTOR)
    const exInfo = await ex.evaluateAll((els) => els.map((el) => ({ t: el.textContent ?? '', a: el.getAttribute('aria-expanded') })))
    for (let i = 0; i < exInfo.length; i++) {
      if (isScheduleExpandControl(exInfo[i]!.t, exInfo[i]!.a)) await act(() => ex.nth(i).click({ timeout: 10_000 }))
    }
    const blocks = await p.locator(SCHEDULE_BLOCK_SELECTOR).evaluateAll((els) => els.map((el) => (el as HTMLElement).innerText ?? ''))
    let rich = ''
    let score = 0
    for (const b of blocks) {
      const s = scheduleBlockScore(b)
      if (s > score) {
        score = s
        rich = b
      }
    }
    rich = rich.slice(0, 120000)
    if (hasScheduleDayToken(rich)) {
      log.push(`schedule_text_chars:${rich.length}`)
      return rich
    }
    log.push('schedule_text: no multi-day block found')
    return null
  }

  /** 내용 탭들을 사람처럼 하나씩 누르고 그 화면을 남긴다. 탭을 못 찾거나 못 눌러도 정지가 아니라 failures 에 적고 다음 탭으로(막힘 신호는 act 가 던진다) */
  async function readContentTabs(p: Page, log: string[], failures: string[]): Promise<HanjintourScreenTabSnap[]> {
    const out: HanjintourScreenTabSnap[] = []
    for (const tab of CONTENT_TABS) {
      const snap: HanjintourScreenTabSnap = { label: tab.label, clicked: false, at: now().toISOString(), text: null, html: null }
      out.push(snap)
      try {
        const { handles, texts } = await snapshotCandidates(p.locator(SCHEDULE_TAB_SELECTOR))
        const idx = findContentTabIndex(texts, tab.re)
        if (idx < 0) {
          failures.push(`content_tab_not_found: ${tab.label}`)
          continue
        }
        const el = handles[idx]!
        await el.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => undefined)
        await act(() => el.click({ timeout: 10_000 }), LEGACY_WAITS_MS.scheduleAfterTab)
        snap.clicked = true
        snap.at = now().toISOString()
        snap.text = await bodyText(p)
        if (tab.keepHtml) snap.html = await p.content()
        log.push(`content_tab_clicked:${tab.label}`)
      } catch (e) {
        if (e instanceof HanjintourScreenStopError) throw e
        failures.push(`content_tab: ${tab.label} / ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`)
      }
    }
    return out
  }

  async function collect(opts: ScreenCollectOptions): Promise<HanjintourScreenRaw> {
    if (busy) throw new Error('hanjintour screen: 동시 수집 금지(세션당 1개)')
    busy = true
    const url = hanjintourDetailUrl(opts.gdsNo, opts.evtNo, opts.dspCtgNo)
    assertHanjintravelUrl(url)
    net = []
    resetScreenRecord() // 진단은 상품마다 따로(막힘 저장 json 에 그 상품 화면 것만)
    const log: string[] = []
    const failures: string[] = []
    const raw: HanjintourScreenRaw = {
      kind: 'hanjintour-screen',
      version: 1,
      gdsNo: opts.gdsNo,
      evtNo: opts.evtNo ?? null,
      url,
      finalUrl: null,
      mainStatus: null,
      collectedAt: now().toISOString(),
      userAgent: SCREEN_FIXED_USER_AGENT,
      pageHtml: null,
      pageText: null,
      modalText: null,
      modalHtml: null,
      months: [],
      scheduleText: null,
      network: net,
      log,
      failures,
      stop: null,
    }
    try {
      const p = await ensurePage()
      const nav = await gotoReady(p, url)
      raw.mainStatus = nav?.status() ?? null
      await p.waitForTimeout(LEGACY_WAITS_MS.afterGoto[1])
      raw.finalUrl = p.url()
      raw.pageText = await checkScreen(p, url)
      raw.pageHtml = await p.content()
      // 상세 화면이 아닌 곳(메인 등)으로 넘어가면 그 자리에서 멈춘다(2026-12-06 박스 실측: 마감 출발 evtNo 상세가 메인으로 넘어감)
      if (!new URL(raw.finalUrl).pathname.startsWith('/dp/display/displayDetail')) {
        markStop('detail_not_rendered', url)
        throwIfStopped()
      }
      await dismissBlockingDialogs(p, log)
      if (opts.months > 0) {
        // 글자를 읽은 그 요소 자체(핸들)를 누른다: 화면이 늦게 바뀌어 순번이 밀려도 다른 요소(예: 슬라이더 이전 버튼)를 누르지 않는다(2026-12-07 서버 1건 실패 원인)
        const { handles, texts } = await snapshotCandidates(p.locator(OPEN_MODAL_CLICKER_SELECTOR))
        const idx = texts.findIndex((t) => isOpenDepartureModalControl(t))
        if (idx < 0) failures.push(OPEN_MODAL_FAILURE)
        else {
          await act(() => handles[idx]!.click({ timeout: 10_000 }), LEGACY_WAITS_MS.afterOpenModal[1])
          log.push('clicked 출발일 변경 (compact control only)')
          await p.waitForTimeout(LEGACY_WAITS_MS.afterOpenModal[0])
          // 달력 칸(data-date)이 제한 시간 안에 안 나오면 멈춘다(재시도 없음)
          const calReady = await p
            .waitForSelector(READY_SELECTORS.calendar, { state: 'attached', timeout: READY_WAIT_MS })
            .then(() => true)
            .catch(() => false)
          if (!calReady) markStop('element_missing', url)
          throwIfStopped()
          const modal = calendarModal(p)
          if ((await modal.count()) === 0) failures.push('calendar_modal: .change-date dialog not found')
          else {
            raw.modalText = ((await modal.textContent()) ?? '').replace(/\s+/g, ' ').trim()
            raw.modalHtml = await modal.evaluate((el) => (el as HTMLElement).outerHTML)
            const counter = { n: 0 }
            let ym: string | null = ymFromCalendarHeader(raw.modalText) ?? ymFromText(raw.modalText)
            for (let m = 0; m < opts.months; m++) {
              const month = await walkMonth(p, url, ym, counter, failures, opts.maxDateClicks)
              raw.months.push(month)
              ym = month.ym
              if (m + 1 >= opts.months) break
              const before = month.calendarText
              if (!(await clickNextMonth(p, log, failures))) break
              const after = ((await modal.textContent()) ?? '').replace(/\s+/g, ' ').trim()
              if (after === before) break
            }
            const cardCount = raw.months.reduce((a, mo) => a + mo.clicks.reduce((b, c) => b + c.cards.length, 0), 0)
            if (cardCount === 0 && failures.length === 0) failures.push(NO_CARDS_FAILURE)
            await act(() => p.keyboard.press('Escape'))
          }
        }
      }
      if (opts.schedule) raw.scheduleText = await readSchedule(p, log)
      if (opts.contentTabs) raw.tabs = await readContentTabs(p, log, failures)
    } catch (e) {
      if (!(e instanceof HanjintourScreenStopError)) failures.push(`scrape_error: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      await Promise.allSettled(pending.splice(0))
      // 요소 대기 중에 멈춰도 넘어간 주소는 남긴다
      if (!raw.finalUrl && page) raw.finalUrl = page.url()
      await captureBlock(opts.gdsNo, log)
      raw.stop = stopped
      if (opts.continueAfterDetailNotRendered && stopped?.reason === 'detail_not_rendered') {
        stopped = null
        blockCaptured = false
      }
      busy = false
    }
    return raw
  }


  /** 목록·메인 화면 열기(클릭 없음): 화면이 받은 공개 JSON 과 화면 글자를 돌려준다. 막힘 장치 동일. */
  async function visit(url: string): Promise<{ network: HanjintourScreenNetworkRow[]; pageText: string; finalUrl: string; stop: typeof stopped }> {
    if (busy) throw new Error('hanjintour screen: 동시 수집 금지(세션당 1개)')
    busy = true
    assertHanjintravelUrl(url)
    net = []
    const rows = net
    try {
      const p = await ensurePage()
      await gotoReady(p, url)
      await p.waitForTimeout(LEGACY_WAITS_MS.afterGoto[1])
      const pageText = await checkScreen(p, url)
      return { network: rows, pageText, finalUrl: p.url(), stop: stopped }
    } catch (e) {
      if (e instanceof HanjintourScreenStopError) return { network: rows, pageText: '', finalUrl: url, stop: stopped }
      // (막힘 화면은 finally 의 captureBlock 이 남기고, 돌려준 stop 객체에 artifacts 가 채워진다)
      throw e
    } finally {
      await Promise.allSettled(pending.splice(0))
      await captureBlock(null)
      busy = false
    }
  }

  return {
    collect,
    visit,
    stopped: () => stopped,
    /** 막힘 화면 저장 키(없으면 빈 배열) */
    blockArtifacts: () => stopped?.artifacts ?? [],
    actionCount: () => pacer.actionCount(),
    async close() {
      await ctx?.close().catch(() => undefined)
      await browser?.close().catch(() => undefined)
      page = null
      ctx = null
      browser = null
    },
  }
}
export type HanjintourScreenSession = ReturnType<typeof createHanjintourScreenSession>
