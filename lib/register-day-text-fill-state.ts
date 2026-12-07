/**
 * 서버 일차 글 채우기 진행 상태(사장님·봉실장 2026-12-08 03:03) — 배포로 재시작해도 처음부터가 아니라 진행 지점부터,
 * 같은 날 실패를 중복으로 세지 않고(서로 다른 날 기준), 같은 날이 반복 실패하면 상한에서 더는 유료 호출을 하지 않는다.
 * 상태는 NCloud 비공개 `day-text-fill-1207/state-1208.json` 한 파일(DB 쓰기 0).
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 진행 지점부터 이어 하기·같은 날 반복 실패 상한 — manifest
 */
export const DAY_TEXT_FILL_STATE_KEY = 'day-text-fill-1207/state-1208.json'
/** 같은 날 실패 상한 — 고침 뒤 2회(교정 요청까지 해도 실패한 것이 한 번) */
export const DAY_TEXT_MAX_FAIL_ATTEMPTS = 2

export type DayTextFailing = { kind: string; issues: string[] }
export type DayTextFillState = {
  /** 이 상태가 속한 요청(요청 행 lastStartedAt ISO). 요청이 바뀌면 처리한 상품 목록만 비운다 */
  requestAt: string
  visited: string[]
  attempts: Record<string, number>
  failing: Record<string, DayTextFailing>
  /** 실패한 날만 다시 하는 요청이면 그 날 목록(productId:day). 없으면 전체 대상 */
  retryOnly?: string[]
}

export const dayKey = (productId: string, day: number) => `${productId}:${day}`

export function loadDayTextFillState(raw: unknown, requestAt: string): DayTextFillState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<DayTextFillState>
  return {
    requestAt,
    visited: r.requestAt === requestAt && Array.isArray(r.visited) ? r.visited.filter((x) => typeof x === 'string') : [],
    attempts: r.attempts && typeof r.attempts === 'object' ? { ...r.attempts } : {},
    failing: r.failing && typeof r.failing === 'object' ? { ...r.failing } : {},
    retryOnly: r.requestAt === requestAt && Array.isArray(r.retryOnly) ? r.retryOnly.filter((x) => typeof x === 'string') : undefined,
  }
}

/** 앞 요청(다른 requestAt)이 대상 상품을 모두 처리했는가 — 그렇다면 새 요청은 실패한 날만 다시 한다 */
export function prevRequestCompleted(raw: unknown, requestAt: string, allIds: readonly string[]): boolean {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<DayTextFillState>
  if (!r.requestAt || r.requestAt === requestAt || !Array.isArray(r.visited)) return false
  const v = new Set(r.visited)
  return allIds.every((id) => v.has(id))
}

export function shouldSkipDayTextDay(st: DayTextFillState, productId: string, day: number): boolean {
  return (st.attempts[dayKey(productId, day)] ?? 0) >= DAY_TEXT_MAX_FAIL_ATTEMPTS
}

type ResultLike = {
  status: string
  written: number[]
  failures?: Array<{ day: number; kind: string; issues: string[] }>
}

/** 상품 하나의 결과를 상태에 반영 — 실패는 일차 단위로 한 번만(서로 다른 날), 통과하면 실패 목록에서 뺀다 */
export function applyDayTextResult(st: DayTextFillState, productId: string, r: ResultLike): void {
  if (r.status === 'generated') {
    for (const d of r.written) {
      delete st.failing[dayKey(productId, d)]
      delete st.attempts[dayKey(productId, d)]
    }
    for (const f of r.failures ?? []) {
      const k = dayKey(productId, f.day)
      st.attempts[k] = (st.attempts[k] ?? 0) + 1
      st.failing[k] = { kind: f.kind, issues: f.issues.length ? f.issues.map((i) => i.replace(/:.*/, '')) : ['empty'] }
    }
  }
  // 호출이 실패(503 등)하거나 멈춘 상품은 처리한 것으로 치지 않아 재시작 때 다시 시도한다
  if ((r.status === 'generated' || r.status === 'nothing_to_do' || r.status === 'skipped_domestic') && !st.visited.includes(productId)) st.visited.push(productId)
}

export function summarizeDayTextFailing(st: DayTextFillState): { stillFailingDays: number; stillFailingProducts: number; byIssue: Record<string, number>; capped: number } {
  const byIssue: Record<string, number> = {}
  const products = new Set<string>()
  for (const [k, v] of Object.entries(st.failing)) {
    products.add(k.split(':')[0])
    for (const i of v.issues) byIssue[`${v.kind}:${i}`] = (byIssue[`${v.kind}:${i}`] ?? 0) + 1
  }
  const capped = Object.values(st.attempts).filter((n) => n >= DAY_TEXT_MAX_FAIL_ATTEMPTS).length
  return { stillFailingDays: Object.keys(st.failing).length, stillFailingProducts: products.size, byIssue, capped }
}
