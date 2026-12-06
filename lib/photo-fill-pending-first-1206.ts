/**
 * 채움 단계 처리 순서(2026-12-06 봉실장 10:25, 사장님 10:20 '봉투어 진행확인'): 등록대기 상품이 매 회차 채움·힐·등록 판정을 실제로 받는다.
 * 12/06 09:30 회차(DB 00:30 UTC): 채움 단계 16분(01:03:18~01:19:27 UTC) 동안 앞쪽 공개 상품(점검 재채움·비운 칸 우선, 미처리 ≥142개)만 돌아
 * 등록대기 50개는 한 개도 처리되지 않았고(fill 커서에 50개 전부 남음) autoRegisterCheckedAt 도 12/05 14:38 UTC 이후 0건 → 등록 0.
 * (FILL 이 꺼져 있던 12/05 06~14 UTC 에는 매시 50개를 판정했다.)
 * 이 파일은 순서와 등록대기 몫의 마감만 정한다. 공개 상품 채움·사진 게이트·등록 조건·시간 한도 상수는 바꾸지 않는다(단계 시간은 나눠 쓸 뿐 늘리지 않는다).
 * REGRESSION-FREEZE[photo-fill-pending-first-1206]: 등록대기 먼저 + 등록대기 몫은 채움 구간의 절반, 못 끝낸 등록대기는 공개 뒤에 이어서 — manifest
 */

/** 채움 단계 시간 중 등록대기 몫(%). 몫을 다 쓰면 남은 등록대기는 공개 상품 뒤로 미루고, 공개가 끝난 뒤 남은 시간이 있으면 이어서 처리한다. */
export const FILL_PENDING_SHARE_PERCENT = 50

/**
 * 등록대기 행을 앞으로(공개 행은 기존 순서 그대로 뒤). 등록대기 안에서는 채움 호출이 필요 없는 행(빈 칸 없음·대표 있음 — 힐·판정만 하면 되는 빠른 행)을 먼저,
 * 채움이 필요한 행을 그 뒤에 둔다(각각 기존 순서 유지). needsFill 을 주지 않으면 등록대기 순서는 그대로다.
 */
export function orderFillQueuePendingFirst<T extends { publicRow: boolean }>(queue: readonly T[], needsFill?: (row: T) => boolean): T[] {
  const pending = queue.filter((r) => !r.publicRow)
  const quick = needsFill ? pending.filter((r) => !needsFill(r)) : pending
  const slow = needsFill ? pending.filter((r) => needsFill(r)) : []
  return [...quick, ...slow, ...queue.filter((r) => r.publicRow)]
}

/** 등록대기 몫이 끝나는 시각 = 채움 시작 + (채움 마감 − 채움 시작) × 50%. 채움 마감 자체는 바꾸지 않는다. */
export function pendingFillCapAtMs(fillStartedAtMs: number, fillDeadlineAtMs: number): number {
  const span = Math.max(0, fillDeadlineAtMs - fillStartedAtMs)
  return fillStartedAtMs + Math.floor((span * FILL_PENDING_SHARE_PERCENT) / 100)
}

/** 등록대기 판정 패스(채움 호출이 필요 없는 행의 힐·검사·판정)가 매 회차 쓰는 최대 시간. 전체 50분 한도 안에서 쓰고, 단계 한도 상수는 늘리지 않는다. */
export const PENDING_JUDGE_STAGE_BUDGET_MS = 6 * 60 * 1000

/** 판정 패스 마감: 작업 마감과 (지금 + 6분) 중 먼저 오는 시각. */
export function pendingJudgeDeadlineAtMs(nowMs: number, workDeadlineAtMs: number): number {
  return Math.min(workDeadlineAtMs, nowMs + PENDING_JUDGE_STAGE_BUDGET_MS)
}
