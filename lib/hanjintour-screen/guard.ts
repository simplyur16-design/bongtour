/**
 * 한진 화면 수집 막힘 장치 (사장님 22:37 '화면녹화형으로 변경', 20:47 'B2C라 미친듯치면 블락된다').
 * - 동시 1: 한 세션(브라우저 1·탭 1)에서 동작을 하나씩만 한다.
 * - 페이지 열기·클릭 사이 4~7초 무작위(승인 한진 4~7초). 옛 화면 코드의 더 짧은 대기(0.5~4초)는 4초 아래로 내려가지 않게 올린다.
 * - 시간당 300 동작(승인 300/h): 넘으면 멈추지 않고 기다렸다 이어 간다(사장님 22:19 '완료될때까지').
 * - 고정 UA 1종(lib/hanjintour-http.ts 와 같은 문자열). 헤더 위장·IP 변경·캡차 풀기·스텔스 플러그인 없음.
 * - 한진 주소 응답 403·429, 문서 5xx, 차단 페이지 글자, 빈 화면이면 즉시 멈춤: 이후 동작은 하지 않고 던진다(재시도 없음).
 */
export const SCREEN_GAP_MIN_MS = 4_000
export const SCREEN_GAP_MAX_MS = 7_000
export const SCREEN_ACTIONS_PER_HOUR = 300
export const SCREEN_FIXED_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
/** 빈 화면 판정: 본문 글자 200자 미만 */
export const SCREEN_EMPTY_TEXT_MIN = 200

export type ScreenStopReason =
  | 'http_403'
  | 'http_429'
  | 'http_5xx'
  | 'block_page'
  | 'empty_screen'
  | 'detail_not_rendered'
  | 'nav_error'
  /** 이동 뒤 필요한 화면 요소(메뉴·목록 자료·상세·달력)가 제한 시간 안에 안 나옴 — 재시도 없이 멈춘다 */
  | 'element_missing'

export class HanjintourScreenStopError extends Error {
  constructor(readonly reason: ScreenStopReason, readonly url: string) {
    super(`hanjintour_screen_stop reason=${reason}`)
    this.name = 'HanjintourScreenStopError'
  }
}

/** 차단·확인 페이지 글자(Cloudflare 차단 페이지 2026-12-06 22:46 박스 실측 포함). 풀지 않고 멈춘다. */
const BLOCK_PAGE_RES = [
  /Sorry,\s*you have been blocked/i,
  /Attention Required!\s*\|\s*Cloudflare/i,
  /Just a moment\.\.\./i,
  /Checking (if the site connection is secure|your browser)/i,
  /cf-chl-|challenge-form/i,
  /Access Denied/i,
  /Request blocked/i,
  /You don't have permission to access/i,
]
export function looksLikeBlockPage(text: string | null | undefined): boolean {
  const t = String(text ?? '')
  return BLOCK_PAGE_RES.some((re) => re.test(t))
}

export function isHanjintravelHost(url: string): boolean {
  try {
    return /(^|\.)hanjintravel\.com$/i.test(new URL(url).hostname)
  } catch {
    return false
  }
}

/** 응답 하나를 보고 멈춤 사유를 돌려준다(없으면 null). 한진 호스트만 본다. */
export function stopReasonForResponse(url: string, status: number, resourceType: string): ScreenStopReason | null {
  if (!isHanjintravelHost(url)) return null
  if (status === 403) return 'http_403'
  if (status === 429) return 'http_429'
  if (resourceType === 'document' && status >= 500) return 'http_5xx'
  return null
}

export type ScreenPacerDeps = {
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  nowMs?: () => number
}

/** 동작 간격·시간당 상한. 상한은 멈춤이 아니라 대기. */
export function createScreenPacer(deps: ScreenPacerDeps = {}) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const random = deps.random ?? Math.random
  const nowMs = deps.nowMs ?? (() => Date.now())
  const stamps: number[] = []
  let actions = 0
  return {
    /** 다음 동작 전에 부른다. 첫 동작은 간격 없이. */
    async beforeAction(minMs = SCREEN_GAP_MIN_MS): Promise<void> {
      if (actions > 0) {
        const lo = Math.max(SCREEN_GAP_MIN_MS, minMs)
        const hi = Math.max(lo, SCREEN_GAP_MAX_MS)
        await sleep(lo + Math.floor(random() * (hi - lo + 1)))
      }
      for (;;) {
        const now = nowMs()
        while (stamps.length && now - stamps[0]! >= 3_600_000) stamps.shift()
        if (stamps.length < SCREEN_ACTIONS_PER_HOUR) break
        await sleep(3_600_000 - (now - stamps[0]!) + 1_000)
      }
      stamps.push(nowMs())
      actions += 1
    },
    actionCount: () => actions,
  }
}
export type ScreenPacer = ReturnType<typeof createScreenPacer>

/** 프로세스 안에서 한진 화면 동작 간격·시간당 상한을 하나로 센다(재수집 실행기·내용 전용 실행기가 같은 것을 쓴다) */
let sharedPacer: ScreenPacer | null = null
export function getSharedScreenPacer(): ScreenPacer {
  sharedPacer ??= createScreenPacer()
  return sharedPacer
}
