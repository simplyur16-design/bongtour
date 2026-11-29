/**
 * 회차 순서·한도·이어가기(사장님 2026-11-29 00:14 Wikimedia·불일치 교체, 봉실장 12:38).
 * - 공개 잔여(Wikimedia·확정 불일치·출처 메타 불일치)는 빈칸 채움보다 앞
 * - 단계별 한도 + 회차 전체 상한 50분(다음 매시 :30 틱이 겹침 보호로 건너뛰지 않게 10분 여유)
 * - 다음 회차는 직전 회차가 남긴 커서(기존 ScraperSupplierState 키, 스키마 변경 없음)부터 이어감
 * REGRESSION-FREEZE[photo-run-order-cap-1129]: 공개 잔여를 빈칸 채움 앞, 회차 50분 상한, 커서 이어가기 — manifest
 */
import { photoIsConfirmedWrong } from '@/lib/photo-banned-source-1129'
import {
  SOURCE_META_MISMATCH_DETAIL,
  STORED_SIGHT_MISMATCH_DETAIL,
  type RegistrationPhotoBlock,
} from '@/lib/register-photo-registration-gate'

/** 회차 전체 상한. 매시 :30 틱 사이 60분 중 10분을 남겨 다음 틱이 시작될 수 있게 한다. */
export const PHOTO_RUN_TOTAL_BUDGET_MS = 50 * 60 * 1000
export const PUBLIC_WRONG_STAGE_BUDGET_MS = 20 * 60 * 1000
export const PENDING_WRONG_STAGE_BUDGET_MS = 8 * 60 * 1000
export const PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS = 5 * 60 * 1000
export const PUBLIC_WRONG_CONTINUED_STAGE_BUDGET_MS = 12 * 60 * 1000
export const FILL_STAGE_BUDGET_MS = 5 * 60 * 1000

export function overallDeadlineAtMs(runStartedAtMs: number): number {
  return runStartedAtMs + PHOTO_RUN_TOTAL_BUDGET_MS
}

/** 단계 한도와 회차 잔여 한도 중 먼저 오는 시각 */
export function clipDeadlineAtMs(stageStartedAtMs: number, stageBudgetMs: number, overallDeadlineAtMs: number): number {
  return Math.min(stageStartedAtMs + stageBudgetMs, overallDeadlineAtMs)
}

/** 단계 하나를 시작하려면 회차 잔여가 이보다 짧으면 건너뛴다(상한 직전 무의미한 시작 방지). */
export const PHOTO_RUN_STAGE_MIN_REMAINING_MS = 30 * 1000

/** 회차 50분 상한이 지났거나 잔여가 단계 최소치보다 적으면 그 단계를 시작하지 않는다. */
export function shouldSkipStageForOverallCap(
  nowMs: number,
  overallDeadlineAtMs: number,
  minRemainingMs: number = PHOTO_RUN_STAGE_MIN_REMAINING_MS,
): boolean {
  return nowMs >= overallDeadlineAtMs || overallDeadlineAtMs - nowMs < minRemainingMs
}

/**
 * 회차 상한으로 fill 단계를 건너뛸 때 잔여 커서를 다시 쓸지.
 * 기존 열린 커서는 그대로 두면 다음 회차 이어가기에 충분하다. 20:30 회차는 skip 경로가 fill 커서 191건을 다시 저장해 상한 뒤 1분 26초를 썼다.
 * REGRESSION-FREEZE[photo-run-cap-fix-1129]: 상한으로 fill 을 건너뛰면 커서를 다시 쓰지 않는다 — manifest
 */
export function shouldRewriteFillCursorsOnCapSkip(_resumeCount: number = 0, _queueCount: number = 0): boolean {
  return false
}

/** Wikimedia·확정 명소 불일치·출처 메타 불일치(C) 상품을 공개 교체 큐 앞으로 */
export function isPriorityPublicWrong(productId: string, blocks: readonly RegistrationPhotoBlock[], externalIdFor?: (day: number | null) => unknown): boolean {
  for (const b of blocks) {
    if (b.reason === 'photo_banned_source') return true
    if (b.reason === 'photo_sight_mismatch' && (b.detail.startsWith(STORED_SIGHT_MISMATCH_DETAIL) || b.detail.startsWith(SOURCE_META_MISMATCH_DETAIL))) return true
    if (photoIsConfirmedWrong(productId, b.day, externalIdFor?.(b.day))) return true
  }
  return false
}

/**
 * 이어갈 상품을 맨 앞에, 그다음 우선 대상(대표 Wikimedia·B·C), 나머지는 기존 순서.
 * 이미 앞에 넣은 id 는 다시 넣지 않는다.
 */
export function prioritizePublicWrongIds(ids: readonly string[], isPriority: (id: string) => boolean, resumeIds: readonly string[] = []): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (id: string) => {
    if (!id || seen.has(id)) return
    seen.add(id)
    out.push(id)
  }
  for (const id of resumeIds) push(id)
  for (const id of ids) if (isPriority(id)) push(id)
  for (const id of ids) push(id)
  return out
}
