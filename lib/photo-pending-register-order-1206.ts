/**
 * REGRESSION-FREEZE[photo-pending-register-stage-1206]: 등록대기 처리 단계의 처리 순서(순수 함수).
 * 사장님 12/06 10:42: 공개 상품은 등록 과정에서 뺀다 — 등록대기만 대상으로, 채움 호출이 필요 없는 빠른 행(빈 칸 없음·대표 있음)을 먼저,
 * 채움 호출이 필요한 행을 뒤에(각각 기존 updatedAt 순서 유지) 둔다. 빠른 행은 몇 초면 판정·기록되므로 느린 행이 앞에서 시간을 다 써도 판정 0건이 되지 않는다.
 */
export function orderPendingQuickFirst<T extends { id: string }>(rows: readonly T[], needsFill: (row: T) => boolean): T[] {
  return [...rows.filter((r) => !needsFill(r)), ...rows.filter((r) => needsFill(r))]
}
