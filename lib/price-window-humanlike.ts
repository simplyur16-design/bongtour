/**
 * 02시 가격 수집 창 '사람처럼 천천히' 설정 (사장님 2026-12-07 19:24 「사람하듯 천천히하라고」, 19:33 「가격가져오는것 차단안되게 셋팅」).
 *
 * - 요청 사이 8~20초 무작위, 상품 사이 20~45초 더. 간격을 줄이는 옵션·환경변수는 없다(상수만).
 * - 공급사별 하루 상품 수·하루 요청 예산 상한 — 닿으면 남은 상품은 다음 날로 넘긴다(due 는 마지막 수집이 오래된 순).
 * - 첫 막힘(403·429·5xx·빈 응답·연결 실패·시간 초과) 즉시 그 공급사 멈춤. 멈춘 뒤 같은 sweep 이 다음 상품으로 넘어가거나
 *   브라우저(E2E) 폴백으로 공급사에 다시 가지 않는다.
 * - 창 안에서는 브라우저(E2E) 폴백을 쓰지 않는다(상품당 달력 월 순회 수십 화면이 가드 밖이었음). 못 읽은 상품은 건너뛰고 쓰기 0.
 * - 창 안 재시도 1회(= 재시도 0).
 * 창 밖(관리자 수동·등록 등) 동작은 그대로다 — 이 모듈의 함수는 창 컨텍스트가 없으면 아무 일도 하지 않는다.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { RecollectHardStopError } from '@/lib/parse2/recollect/guard'

export const HUMANLIKE_REQUEST_GAP_MS = { minMs: 8_000, maxMs: 20_000 } as const
export const HUMANLIKE_PRODUCT_GAP_MS = { minMs: 20_000, maxMs: 45_000 } as const
/** 공급사별 시간당 상한(안전망) */
export const HUMANLIKE_HOURLY_CAP = 180

/** 공급사별 하루 처리 상품 수(왼쪽 due 순서대로) */
export const HUMANLIKE_DAILY_PRODUCT_CAP = {
  hanatour: 40,
  modetour: 30,
  verygoodtour: 30,
  ybtour: 20,
  lottetour: 10,
  kyowontour: 8,
  hanjintour: 25,
} as const

/** 공급사별 하루 요청 예산 — 상품 하나를 시작하기 전에 확인한다(넘으면 새 상품을 시작하지 않음, 막힘 아님). 한진은 화면 가드 별도. */
export const HUMANLIKE_DAILY_REQUEST_BUDGET = {
  hanatour: 260,
  modetour: 70,
  verygoodtour: 260,
  ybtour: 300,
  lottetour: 200,
  kyowontour: 200,
} as const

type StopInfo = ConstructorParameters<typeof RecollectHardStopError>
export type PriceWindowGuardView = {
  stoppedFor: (supplier: string) => { reason: StopInfo[0]; url: string; detail?: StopInfo[2]; info?: StopInfo[3] } | null
  callCountFor: (supplier: string) => number
}
type Ctx = { guard: PriceWindowGuardView; browserBlocked: number }

const als = new AsyncLocalStorage<Ctx>()

export class PriceWindowBrowserE2eBlockedError extends Error {
  constructor() {
    super('price_window_browser_e2e_blocked')
    this.name = 'PriceWindowBrowserE2eBlockedError'
  }
}

export function runInPriceWindowHumanlike<T>(guard: PriceWindowGuardView, fn: () => Promise<T>): Promise<T> {
  return als.run({ guard, browserBlocked: 0 }, fn)
}

export function isPriceWindowHumanlikeActive(): boolean {
  return als.getStore() != null
}

/** 상품 사이 대기(창 안일 때만). 창 밖이면 null → 기존 값 */
export function priceWindowProductGapMs(): { minMs: number; maxMs: number } | null {
  return als.getStore() ? { ...HUMANLIKE_PRODUCT_GAP_MS } : null
}

/** 새 상품을 시작하지 말아야 하는 이유(없으면 null). 막힘이면 'guard_stop:<사유>', 예산 초과면 'daily_request_budget' */
export function priceWindowShouldStopSupplier(supplier: string): string | null {
  const c = als.getStore()
  if (!c) return null
  const stop = c.guard.stoppedFor(supplier)
  if (stop) return `guard_stop:${stop.reason}`
  const budget = (HUMANLIKE_DAILY_REQUEST_BUDGET as Record<string, number>)[supplier]
  if (budget != null && c.guard.callCountFor(supplier) >= budget) return 'daily_request_budget'
  return null
}

/**
 * 수집 호출 직후(DB 쓰기 전) 호출: 이 상품을 모으는 동안 공급사가 막혔거나 브라우저 폴백이 차단됐으면 던져서 건너뛴다.
 * (월별·상세 요청 안쪽 catch 가 막힘 오류를 삼켜 부분 결과가 나와도 삭제·판매종료 판정이 나가지 않게 한다.)
 */
export function assertPriceWindowCollectOk(supplier: string): void {
  const c = als.getStore()
  if (!c) return
  const stop = c.guard.stoppedFor(supplier)
  if (stop) throw new RecollectHardStopError(stop.reason, stop.url, stop.detail, stop.info)
  if (c.browserBlocked > 0) {
    c.browserBlocked = 0
    throw new PriceWindowBrowserE2eBlockedError()
  }
}

/** 브라우저(python/Playwright) 실행 직전 호출 — 창 안이면 막고 표시한다 */
export function assertPriceWindowBrowserE2eAllowed(): void {
  const c = als.getStore()
  if (!c) return
  c.browserBlocked += 1
  throw new PriceWindowBrowserE2eBlockedError()
}

/** 재시도 횟수 상한 — 창 안에서는 1(재시도 없음) */
export function priceWindowMaxRetries(defaultRetries: number): number {
  return als.getStore() ? 1 : defaultRetries
}

/**
 * 상품당 꼭 필요한 월만: 이미 아는 미래 출발이 있는 달 + 마지막 아는 달 다음 달 1개(새로 열린 출발 확인).
 * 아는 출발이 없으면 앞 3개월. 아는 출발이 있는 달은 빠뜨리지 않으므로 월 제한 때문에 기존 출발이 지워지지 않는다.
 * allMonths 는 오름차순 'YYYY-MM'.
 */
export function humanlikeMonthsForProduct(allMonths: readonly string[], knownDepartureYmds: readonly string[]): string[] {
  const all = [...allMonths]
  if (all.length === 0) return all
  const known = new Set(knownDepartureYmds.map((d) => d.slice(0, 7)))
  const knownInAll = all.filter((m) => known.has(m))
  if (knownInAll.length === 0) return all.slice(0, 3)
  const last = knownInAll[knownInAll.length - 1]!
  const next = all.find((m) => m > last)
  const out = new Set(knownInAll)
  if (next) out.add(next)
  return all.filter((m) => out.has(m))
}
