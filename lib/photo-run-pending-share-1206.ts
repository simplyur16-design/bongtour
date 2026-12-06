/**
 * 회차 시간 배분(2026-12-06 봉실장 01:29): 등록대기 단계(틀린 칸·이어하기·빈칸 채움·대표만 빈 상품·등록 판정)가 매 회차 실제로 돈다.
 * 12/06 00:30 회차: site-health 5.5분 + 공개 틀린 칸 19.7분 + 공개 이어하기 12.0분이 50분 한도를 거의 다 써
 * 등록대기 틀린 칸은 8분에 1칸, 빈칸 채움은 01:19:56 에 시작하자마자 한도가 끝났다(pending 365→366, 등록 0).
 * 전체 50분 한도·단계별 기존 한도·겹침 보호·HEAD/upsert 타임아웃은 그대로 두고(늘리지 않음), 공개 단계와 점검이 뒤 단계 몫을 가져가지 못하게
 * "뒤 단계에 보장된 시간"만큼을 회차 끝에서 미리 빼 둔 마감(상한)을 더한다. 공개 단계는 그 마감과 기존 마감 중 먼저 오는 시각에 멈춘다.
 * REGRESSION-FREEZE[photo-run-pending-share-1206]: 점검 3분 상한 + 공개 단계는 등록대기 보장 시간을 남기고 멈춘다 — manifest
 */
import {
  PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS,
  PENDING_WRONG_STAGE_BUDGET_MS,
} from '@/lib/photo-run-order-cap-1129'

/** 사이트 점검(HEAD 점검 루프)이 쓸 수 있는 최대 시간. 12/06 00:30 회차에서 5.5분을 썼다. */
export const SITE_HEALTH_STAGE_BUDGET_MS = 3 * 60 * 1000

/**
 * 공개 틀린 칸(첫 단계)이 끝난 뒤 등록대기 단계가 보장받는 시간 = 등록대기 틀린 칸 + 이어하기 + 채움 단계 한도.
 * fillBudgetMs 는 autoPhotoFillStageBudgetMs(env)(기본 5분, env 로만 조절).
 */
export function pendingGuaranteedMs(fillBudgetMs: number): number {
  return PENDING_WRONG_STAGE_BUDGET_MS + PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS + fillBudgetMs
}

/** 공개 틀린 칸 단계가 멈춰야 하는 시각: 회차 끝에서 등록대기 보장 시간을 뺀 시각. */
export function publicWrongCapAtMs(runDeadlineAtMs: number, fillBudgetMs: number): number {
  return runDeadlineAtMs - pendingGuaranteedMs(fillBudgetMs)
}

/** 공개 이어하기 단계가 멈춰야 하는 시각: 회차 끝에서 채움 단계 한도를 뺀 시각(등록대기 틀린 칸·이어하기는 이미 앞서 돌았다). */
export function publicContinuedCapAtMs(runDeadlineAtMs: number, fillBudgetMs: number): number {
  return runDeadlineAtMs - fillBudgetMs
}

/** 점검 마감: 작업 마감과 (지금 + 3분) 중 먼저 오는 시각. */
export function siteHealthDeadlineAtMs(nowMs: number, workDeadlineAtMs: number): number {
  return Math.min(workDeadlineAtMs, nowMs + SITE_HEALTH_STAGE_BUDGET_MS)
}
