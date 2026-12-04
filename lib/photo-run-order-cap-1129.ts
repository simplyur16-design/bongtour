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
/** 채움 단계 예산을 분 단위로 조절. 없거나 비정상이면 기본 5분. 1~40분만 허용(회차 50분 상한은 clipDeadlineAtMs가 지킴). */
export const AUTO_PHOTO_FILL_STAGE_MIN_ENV = 'BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN'
export const FILL_STAGE_BUDGET_MAX_MIN = 40

export function autoPhotoFillStageBudgetMs(env: Record<string, string | undefined> = {}): number {
  const raw = Number(env[AUTO_PHOTO_FILL_STAGE_MIN_ENV])
  if (!Number.isFinite(raw) || raw <= 0) return FILL_STAGE_BUDGET_MS
  return Math.min(FILL_STAGE_BUDGET_MAX_MIN, Math.max(1, raw)) * 60_000
}

export function overallDeadlineAtMs(runStartedAtMs: number): number {
  return runStartedAtMs + PHOTO_RUN_TOTAL_BUDGET_MS
}

/** 단계 한도와 회차 잔여 한도 중 먼저 오는 시각 */
export function clipDeadlineAtMs(stageStartedAtMs: number, stageBudgetMs: number, overallDeadlineAtMs: number): number {
  return Math.min(stageStartedAtMs + stageBudgetMs, overallDeadlineAtMs)
}

/** 단계 하나를 시작하려면 회차 잔여가 이보다 짧으면 건너뛴다(상한 직전 무의미한 시작 방지). */
export const PHOTO_RUN_STAGE_MIN_REMAINING_MS = 30 * 1000

/** 기존 HEAD/probe Abort 한도. 늘리지 않고, 회차 잔여가 더 짧으면 그 값으로만 줄인다. */
export const PHOTO_RUN_HEAD_TIMEOUT_MS = 15_000
/** ScraperSupplierState upsert 한 건 한도(lib/photo-run-state-1129 STORE_TIMEOUT_MS). 늘리지 않는다. */
export const PHOTO_RUN_STATE_UPSERT_TIMEOUT_MS = 3_000
/**
 * 단계 행·커서 일괄 저장·lastFinishedAt 을 상한 안에 남기기 위한 종료 예산.
 * 근거(04:30, result-0430.json): 끝난 public-wrong 커서 28건을 건건이 저장해 05:20:04.975–05:20:16.244(11.3초)가 상한을 넘겼다.
 * 일괄 저장은 upsert 한도(3초) 한 번 + 단계 행(3초) + finish(3초) = 9초를 남긴다. 타임아웃은 늘리지 않는다.
 * REGRESSION-FREEZE[photo-run-cap-all-1130]
 */
export const PHOTO_RUN_CLOSEOUT_BUDGET_MS = PHOTO_RUN_STATE_UPSERT_TIMEOUT_MS * 3
/**
 * 칸/항목 하나를 시작하기 전 최소 여유: HEAD 15초(기존 한도) + 기록·예외 저장 5초.
 * 상한 *이후*만 보던 heal 칸 확인(04:30 예외 05:20:03.723)을 막는다. 타임아웃은 늘리지 않는다.
 * REGRESSION-FREEZE[photo-run-cap-all-1130]
 */
export const PHOTO_RUN_SLOT_MIN_REMAINING_MS = PHOTO_RUN_HEAD_TIMEOUT_MS + 5_000

/** 작업(칸·상품·외부 호출)은 이 시각 전에 끝낸다. 남은 시간은 일괄 저장과 finish 몫. */
export function workDeadlineAtMs(overallDeadlineAtMs: number): number {
  return overallDeadlineAtMs - PHOTO_RUN_CLOSEOUT_BUDGET_MS
}

/** 회차 50분 상한이 지났거나 잔여가 단계 최소치보다 적으면 그 단계를 시작하지 않는다. */
export function shouldSkipStageForOverallCap(
  nowMs: number,
  overallDeadlineAtMs: number,
  minRemainingMs: number = PHOTO_RUN_STAGE_MIN_REMAINING_MS,
): boolean {
  return nowMs >= overallDeadlineAtMs || overallDeadlineAtMs - nowMs < minRemainingMs
}

/**
 * 칸·상품·외부 호출을 시작하기 전 공통 확인. 기본 여유는 칸 하나 최대 소요(HEAD 15초+기록 5초).
 * deadline 에는 보통 workDeadlineAtMs(회차 상한)를 넣는다.
 * REGRESSION-FREEZE[photo-run-cap-all-1130]
 */
export function shouldSkipItemForOverallCap(
  nowMs: number,
  deadlineAtMs: number,
  minRemainingMs: number = PHOTO_RUN_SLOT_MIN_REMAINING_MS,
): boolean {
  return shouldSkipStageForOverallCap(nowMs, deadlineAtMs, minRemainingMs)
}

/** 외부 호출 Abort 한도: 기존 한도를 넘기지 않고, 작업 마감까지 남은 시간으로만 줄인다. */
export function remainingTimeoutMs(nowMs: number, deadlineAtMs: number, capMs: number = PHOTO_RUN_HEAD_TIMEOUT_MS): number {
  return Math.max(0, Math.min(capMs, deadlineAtMs - nowMs))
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

/** 저장된 사진 확인만 동시에 한다(기본 6개). Pixabay 검색에는 쓰지 않는다. */
export const PROBE_STORED_IMAGE_CONCURRENCY = 6

export async function mapWithConcurrency<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  concurrency = PROBE_STORED_IMAGE_CONCURRENCY,
): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency)
    out.push(...(await Promise.all(chunk.map((item) => fn(item)))))
  }
  return out
}
