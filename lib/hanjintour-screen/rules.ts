/**
 * 한진관광 화면 수집 규칙 — 2026-05-22 7ac7c8e0 에서 지운 화면 수집 코드(7ac7c8e0^ DEV/lib/hanjintour-e2e-departure-scraper.ts 외)의
 * 판정·선택자·정규식을 그대로 옮긴 순수 함수 모음. 브라우저(page.evaluate) 안에서 하던 판정을 문자열 함수로 바꿔 테스트할 수 있게 했다.
 * 규칙별 원래 위치(파일:줄)는 각 상수·함수 주석과 /workspace/live/parser-fix-1206/hanjin-block-1206/screen-rules.md 에 있다.
 * 값은 화면 원문에서 읽은 것만 쓴다(가격 추정·보정 없음).
 */

/** 원본 e2e-scraper.ts:60,63-64 — 모달 여는 버튼: button·a[href]·[role=button] 중 글자 80자 이하 + '출발일 변경' */
export const OPEN_MODAL_CLICKER_SELECTOR = 'button, a[href], [role="button"]'
export const OPEN_MODAL_TEXT_RE = /출발일\s*변경/
export const OPEN_MODAL_MAX_TEXT = 80
export function isOpenDepartureModalControl(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length > OPEN_MODAL_MAX_TEXT) return false
  return OPEN_MODAL_TEXT_RE.test(t)
}

/** 원본 e2e-scraper.ts:46-50,177 — 달력 모달: [role=dialog] 중 .change-date 를 가진 것 */
export const DIALOG_SELECTOR = '[role="dialog"]'
export const CALENDAR_MODAL_MARKER = '.change-date'
/** 원본 e2e-scraper.ts:50 모달 텍스트 12000자, :41 상세 본문 4000자, :183 달력 4000자, :219,221 리스트 8000자 — 원문 저장은 자르지 않고, 옛 길이는 스냅샷 요약에만 쓴다 */
export const LEGACY_SLICE = { modalText: 12000, pageTextBeforeModal: 4000, calendarBefore: 4000, listText: 8000, cardRaw: 8000 } as const

/**
 * 원본 e2e-scraper.ts:74-110 · schedule-live-fetch.ts:29-65 — 막는 팝업 닫기(최대 3회, 매회 500ms 대기).
 * 달력 모달(.change-date)은 건드리지 않음. '90일 뒤에 변경' 비밀번호 안내 → 그 버튼, 로그인 팝업(아이디·비밀번호·로그인) → '닫기'.
 */
export const DISMISS_MAX_ATTEMPTS = 3
export const DISMISS_WAIT_MS = 500
export type BlockingDialogKind = 'pwd_nudge' | 'login' | null
export function classifyBlockingDialog(dialogText: string, hasCalendarMarker: boolean): BlockingDialogKind {
  if (hasCalendarMarker) return null
  const tx = dialogText.replace(/\s+/g, ' ')
  if (/90일\s*뒤에\s*변경|비밀번호\s*변경/.test(tx)) return 'pwd_nudge'
  if (/아이디/.test(tx) && /비밀번호/.test(tx) && /로그인/.test(tx)) return 'login'
  return null
}
export const PWD_NUDGE_BUTTON_RE = /90일\s*뒤에\s*변경/
export function isLoginCloseControl(label: string, ariaLabel: string): boolean {
  return /^닫기/u.test(label.trim()) || /닫기/u.test(ariaLabel)
}

/** 원본 e2e-scraper.ts:186 — 달력 칸 후보 요소 */
export const CALENDAR_CELL_CANDIDATE_SELECTOR = 'button, td, [role="gridcell"], div, span'

/** 원본 e2e-scraper.ts:189-201 — 가격 있는 날짜 칸 판정(…만 / …원, 요일 머리·가격만·'~' 끝 제외) */
export function isPricedDayCellText(rawText: string): boolean {
  const t = rawText.replace(/\s+/g, ' ').trim()
  if (t.length < 2 || t.length > 64) return false
  if (/일월화수목금토/.test(t)) return false
  const compact = t.replace(/ /g, '')
  const hasWon = /\d{1,3}(,\d{3})+\s*원/u.test(t) || /\d{4,7}\s*원/u.test(t)
  const hasMan = /\d{2,4}만/u.test(t) || /^\d{1,2}\d{2,4}만/u.test(compact)
  if (!hasWon && !hasMan) return false
  if (/^\d{1,3}(?:,\d{3})+\s*원/u.test(t)) return false
  if (/~$/.test(t)) return false
  return /^\d{1,2}\d{2,4}만/u.test(compact) || (/^\d{1,2}\s/u.test(t) && (hasWon || hasMan))
}

/** 원본 e2e-scraper.ts:207-212 — 같은 칸 중복 제거 키(텍스트 공백→| + outerHTML 앞 180자) */
export function calendarCellDedupeKey(text: string, outerHtml: string): string {
  return `${text.replace(/\s+/g, '|')}|${outerHtml.slice(0, 180)}`
}

/** 원본 e2e-scraper.ts:223,228-233 — 카드: 모달 안 div.product-event__item, 달력 표 안 요소 제외, 25자 미만 제외, 앞 160자 같은 카드 중복 제외 */
export const CARD_SELECTOR = 'div.product-event__item'
export const CARD_MIN_TEXT = 25
export const CARD_DEDUPE_HEAD = 160
export function normalizeCardText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

/** 원본 e2e-scraper.ts:234-240 — 카드 가격: 'N원' 우선, 없으면 'N만'×10000 (화면에 적힌 숫자 그대로) */
export function cardPriceFromText(raw: string): number | null {
  const mWon = raw.match(/(\d{1,3}(?:,\d{3})+|\d{4,7})\s*원/)
  if (mWon) return parseInt(mWon[1]!.replace(/,/g, ''), 10)
  const mMan = raw.match(/(\d{2,4})만/)
  if (mMan) return parseInt(mMan[1]!, 10) * 10000
  return null
}

/** 원본 e2e-scraper.ts:243-248 — 칸 라벨: 부모 글자가 더 길고 40자 이하면 부모 글자 */
export function cellLabel(cellText: string, parentText: string | null): string {
  let label = cellText.replace(/\s+/g, ' ').trim()
  if (parentText) {
    const pt = parentText.replace(/\s+/g, ' ').trim()
    if (pt.length > label.length && pt.length <= 40) label = pt
  }
  return label
}

/** 원본 e2e-scraper.ts:261-269 — 다음 달 버튼: aria '다음 달|다음달|next' 또는 글자 '>' '›' '→' 또는 '다음 달' */
export function isNextMonthControl(ariaLabel: string, text: string): boolean {
  const t = text.replace(/\s+/g, ' ')
  return /다음\s*달|다음달|next/i.test(ariaLabel) || />|›|→/.test(text.trim()) || /다음\s*달/.test(t)
}
/** 2026-04 원본 fixture(kw36098-after-departure-click.txt) 모달 글자 '이전26.04다음' — 이전/다음 글자 버튼. 원본 판정에 없던 글자 '다음' 단독도 다음 달로 본다 */
export function isNextMonthControlWithPlainLabel(ariaLabel: string, text: string): boolean {
  return isNextMonthControl(ariaLabel, text) || /^다음$/.test(text.replace(/\s+/g, '').trim())
}

/** 원본 e2e-scraper.ts:112-118 — 연월 추출: 'YYYY.MM' / 'YYYY년 M' 우선, 없으면 'YY.MM' */
/**
 * 달력 머리 '이전26.12다음'(박스 실측 2026-12-06 KW41B17: <span class="calendar__current-month">26.12</span>)의 연월.
 * 모달 글자에는 '(27.01.03 기준 최저가)' 같은 다른 날짜가 먼저 나와 ymFromText 가 엉뚱한 달을 읽었다 → 머리글을 먼저 본다.
 */
export function ymFromCalendarHeader(blob: string): string | null {
  const m = blob.replace(/\s+/g, '').match(/이전(\d{2})\.(\d{2})다음/u)
  return m ? `20${m[1]}-${m[2]}` : null
}

/** 달력 칸의 data-date(YYYY-MM-DD) 또는 aria-label 'YYYY-MM-DD 날짜 선택'. 화면이 준 날짜 그대로, 없으면 null */
export function isoFromCalendarCellAttr(dataDate: string | null, aria: string | null): string | null {
  for (const v of [dataDate, aria]) {
    const m = (v ?? '').match(/^\s*(\d{4})-(\d{2})-(\d{2})(?:\s|$)/)
    if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31) return `${m[1]}-${m[2]}-${m[3]}`
  }
  return null
}

export function ymFromText(blob: string): string | null {
  const m = blob.match(/(\d{4})\s*[.\-/년]\s*(\d{1,2})/u)
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}`
  const m2 = blob.match(/(\d{2})\.(\d{2})(?!\d)/u)
  if (m2) return `20${m2[1]}-${m2[2]!.padStart(2, '0')}`
  return null
}

/** 원본 e2e-scraper.ts:120-132 — 칸 라벨 '17359만' → 17일. 연월 없으면 null */
export function parseIsoDate(label: string, yearMonth: string | null): string | null {
  // 새 규칙(1206): 공백으로 나뉜 '9 1,990,000원' 은 옛 코드에서 공백을 먼저 지워 91일이 됐다 → 공백 앞 숫자를 먼저 본다
  const spaced = label.trim().match(/^(\d{1,2})\s+\d/)
  const t = label.trim().replace(/ /g, '')
  let day: string | null = spaced ? spaced[1]! : null
  const mJoin = day ? null : t.match(/^(\d{1,2})\d{2,4}만/)
  if (mJoin) day = mJoin[1]!
  if (!day) {
    const m = t.match(/^(\d{1,2})\b/)
    if (m) day = m[1]!
  }
  if (!day || !yearMonth) return null
  // 새 규칙(1206): 1~31일 밖이면 날짜로 쓰지 않는다(지어내지 않음)
  const dn = Number(day)
  if (!(dn >= 1 && dn <= 31)) return null
  const [y, mo] = yearMonth.split('-')
  return `${y}-${mo}-${day.padStart(2, '0')}`
}

/** 원본 e2e-scraper.ts:285,288 — 연월 추정 순서: 클릭 뒤 리스트 글자 → 라벨 → 직전 값(처음은 모달 오픈 직후 달력 글자) */
export function nextInferredYm(prev: string | null, listAfter: string | null, label: string): string | null {
  return ymFromText(listAfter ?? '') ?? ymFromText(label) ?? prev
}

/** 원본 e2e-scraper.ts:298 — 카드 제목: 공백 2칸 이상 앞 첫 덩어리 200자 */
export function cardTitleFromRaw(raw: string): string | null {
  return raw.split(/\s{2,}/)[0]!.slice(0, 200) || null
}

/** 원본 e2e-scraper.ts:327-329 — 카드 0건이고 실패도 없으면 실패로 남김 */
export const NO_CARDS_FAILURE = 'no priced calendar cells or no list cards — verify modal DOM'
export const OPEN_MODAL_FAILURE = 'open_modal: no button matching 출발일 변경'

/** 원본 e2e-scraper.ts:156-158,167 · schedule-live-fetch.ts:83-85,116,128 — 화면 크기·대기(사람 속도). 승인 간격 4~7초보다 짧은 대기는 최소 4초로 올린다(줄이지 않음) */
export const VIEWPORT = { width: 1400, height: 900 } as const
export const LEGACY_WAITS_MS = {
  afterGoto: [800, 1600],
  afterOpenModal: [2200, 4000],
  scheduleAfterGoto: 2500,
  scheduleAfterTab: 1800,
  scheduleAfterExpand: 800,
} as const
export const NAV_TIMEOUT_MS = 120_000 // 원본 e2e-scraper.ts:157 · schedule-live-fetch.ts:84
/**
 * 이동 대기 방식(봉실장 2026-12-07 00:11 결정): networkidle 대기는 쓰지 않는다(박스 실측 2026-12-06 23:50 — 메인 화면은 다 그려졌는데
 * 광고·분석 요청이 끝나지 않아 120초 초과 nav_error). 이동은 domcontentloaded → 필요한 요소를 기다림 → 고정 멈춤(afterGoto).
 * 요소가 이 시간 안에 안 나오면 element_missing 으로 멈추고 그 화면 HTML·스크린샷을 남긴다(재시도·우회 없음).
 */
export const NAV_WAIT_UNTIL = 'domcontentloaded' as const
export const READY_WAIT_MS = 30_000
/**
 * 화면 뼈대만 오고 앱이 아직 안 그려진 경우(#__nuxt 가 비어 있음)에만 더 기다리는 한도(2026-12-07 03:25 content2 실행: 메인에서
 * nav.gnb 를 READY_WAIT_MS 동안 기다린 뒤에도 #__nuxt 가 비어 있어 empty_screen 으로 멈춤). 새로고침·재요청 없이 같은 화면에서 요소만 기다린다.
 * 차단 페이지 글자·403·429·5xx 판정과 즉시 멈춤은 이 기다림과 무관하게 그대로다.
 */
export const MOUNT_EXTRA_WAIT_MS = 30_000
/**
 * REGRESSION-FREEZE[hanjin-list-wait-diag-1208]: 멈춘 화면 기록 상한 — 화면마다 새로 센다(대기·요청과 무관한 기록 줄 수일 뿐).
 * 넘으면 버린 줄 수를 남긴다. 네트워크 기록은 주소(호스트+경로)·상태·시각·종류만 — manifest
 */
export const DIAG_LINES_PER_SCREEN = 200
export const SCREEN_NET_ROWS_PER_SCREEN = 400
/** 서버가 준 뼈대 HTML 인지: <div id="__nuxt"> 안에 요소가 하나도 없고 주석(<!---->)뿐 */
export function isAppNotMounted(html: string | null | undefined): boolean {
  return /<div id="__nuxt"[^>]*>\s*(?:<!--[\s\S]*?-->\s*)*<\/div>/.test(String(html ?? ''))
}
/** 화면별로 기다리는 요소(저장 HTML 에서 확인: 메인 probe2/run2 html 'nav class="gnb"', 상세·달력 probe2/run1 pageHtml·modalHtml) */
export const READY_SELECTORS = {
  main: 'nav.gnb',
  detail: '.product-detail',
  calendar: '.change-date .calendar__day[data-date]',
} as const
/** 목록 화면은 카드 묶음 class 를 저장 HTML 로 확인하지 못해, 카드를 그리는 목록 자료 응답(POST /api/v1/dp/display 200)을 기다린다 */
export const LIST_READY_RESPONSE_PATH = '/api/v1/dp/display'

/** 열려는 주소가 어떤 화면인지(기다릴 요소 고르기용) */
export function screenKindOfUrl(urlStr: string): 'main' | 'list' | 'detail' | 'other' {
  const path = new URL(urlStr).pathname
  if (path === '/' || path === '') return 'main'
  if (path.startsWith('/dp/display/displayList')) return 'list'
  if (path.startsWith('/dp/display/displayDetail')) return 'detail'
  return 'other'
}

/** 원본 schedule-live-fetch.ts:15-27 — hanjintravel.com 주소만 허용 */
export function assertHanjintravelUrl(urlStr: string): URL {
  let u: URL
  try {
    u = new URL(urlStr)
  } catch {
    throw new Error('hanjintour screen: invalid URL')
  }
  // 원본은 hanjintravel.com(www 포함)만. 녹화(rec2.mp4)의 사람 경로 호스트 i.hanjintravel.com 을 더한다(그 밖의 하위 호스트는 막음)
  const host = u.hostname.replace(/^(www|i)\./i, '').toLowerCase()
  if (host !== 'hanjintravel.com') throw new Error('hanjintour screen: only hanjintravel.com URLs are allowed')
  return u
}

/** 원본 schedule-live-fetch.ts:88-114 — 일정 탭 점수(포인트일정표·마일리지·적립·이벤트당첨 제외, 2~36자) */
export const SCHEDULE_TAB_SELECTOR = 'button, a, [role="tab"], li, span, div[role="button"]'
export function scheduleTabScore(rawText: string): number {
  const t = rawText.replace(/\s+/g, ' ').trim()
  if (t.length < 2 || t.length > 36) return 0
  if (/포인트일정표|마일리지|적립|이벤트\s*당첨/u.test(t)) return 0
  if (/^여행\s*일정$/u.test(t)) return 100
  if (/^상세\s*일정$/u.test(t)) return 98
  if (/^일정$/u.test(t)) return 96
  if (/일정\s*안내|여행\s*일정표|상품\s*일정/u.test(t)) return 85
  if (/일정표$/u.test(t) && !/포인트/u.test(t)) return 72
  if (/투어\s*일정/u.test(t)) return 68
  return 0
}

/**
 * 내용 전용 수집이 누르는 탭(2026-12-06 KW41B17 화면 원문 pageHtml: tab-depth2__item 일정표·호텔&관광정보·선택관광·쇼핑정보,
 * 상단 '준비물 & 유의사항'). 글자는 공백 정리 뒤 완전 일치만 누른다(본문 문장 안의 같은 낱말은 누르지 않음).
 * keepHtml=true 인 탭은 누른 뒤 화면 HTML 전체를 저장한다(선택관광·쇼핑이 화면 어디에 나오는지 찾기 위해).
 */
export const CONTENT_TABS: ReadonlyArray<{ label: string; re: RegExp; keepHtml: boolean }> = [
  { label: '일정표', re: /^일정표$/u, keepHtml: false },
  { label: '호텔&관광정보', re: /^호텔\s*&\s*관광정보$/u, keepHtml: false },
  { label: '선택관광', re: /^선택관광$/u, keepHtml: true },
  { label: '쇼핑정보', re: /^쇼핑정보$/u, keepHtml: true },
  { label: '준비물 & 유의사항', re: /^준비물\s*&\s*유의사항$/u, keepHtml: true },
]
/** 눌러 볼 후보 안에서 탭 글자와 맞는 첫 번째(DOM 순서상 바깥쪽 li 가 먼저)의 위치. 없으면 -1 */
export function findContentTabIndex(texts: readonly string[], re: RegExp): number {
  return texts.findIndex((t) => {
    const x = t.replace(/\s+/g, ' ').trim()
    return x.length > 0 && x.length <= 20 && re.test(x)
  })
}

/** 원본 schedule-live-fetch.ts:118-127 — 접힌 일정 펼치기(60자 이하, aria-expanded=false) */
export const SCHEDULE_EXPAND_SELECTOR = 'button, [aria-expanded], summary'
export function isScheduleExpandControl(rawText: string, ariaExpanded: string | null): boolean {
  const t = rawText.replace(/\s+/g, ' ').trim()
  if (t.length > 60) return false
  return /일정\s*보기|일정\s*펼치|상세일정|여행일정/u.test(t) && ariaExpanded === 'false'
}

/** 원본 schedule-live-fetch.ts:130-157 — 'N일차'가 2번 이상, 점수 = 개수×5000+길이(최대 120000), 로그인 안내 짧은 블록 제외 */
export const SCHEDULE_BLOCK_SELECTOR = 'div, section, article, main, table'
export const SCHEDULE_DAY_TOKEN = /\d+\s*일차|제\s*\d+\s*일차/gu
export function scheduleBlockScore(innerText: string): number {
  const t = innerText.replace(/\r/g, '')
  const matches = t.match(SCHEDULE_DAY_TOKEN)
  if (!matches || matches.length < 2) return 0
  const head = t.slice(0, 400)
  if (/로그인\s*후|회원가입|고객센터\s*1588/u.test(head) && t.length < 800) return 0
  return matches.length * 5000 + Math.min(t.length, 120000)
}
export function hasScheduleDayToken(text: string | null): boolean {
  return !!text && /\d+\s*일차|제\s*\d+\s*일차/u.test(text)
}

/** 한 상품에서 누를 출발일 칸 수 상한: 이미 누른 수(used)를 빼고 남은 만큼만 앞에서부터. max 가 없으면 전부 */
export function limitDateCells<T>(cells: readonly T[], max: number | undefined, used: number): T[] {
  return max == null ? [...cells] : cells.slice(0, Math.max(0, max - used))
}
