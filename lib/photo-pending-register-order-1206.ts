/**
 * REGRESSION-FREEZE[photo-pending-register-stage-1206]: 등록대기 처리 단계의 처리 순서(순수 함수).
 * 사장님 12/06 10:42: 공개 상품은 등록 과정에서 뺀다 — 등록대기만 대상.
 * 2026-12-11 ① (사장님 22:48 "사진 작업 순서 고쳐"): 예전에는 채움 호출이 필요 없는 빠른 행을 모두 앞에, 채움이 필요한 행(대표사진 없음·일차 빈 칸)을
 * 모두 뒤에 두어, 단계가 매번 시간 초과로 끝나면 사진이 필요한 상품은 차례가 오지 않았다(12-10 밤 수집 26개가 24시간 동안 한 번도 처리 안 됨).
 * 이제 빠른 행과 채움 필요 행을 하나씩 번갈아 둔다(각각 기존 updatedAt 순서 유지, 빠른 행부터 시작).
 * 빠른 행은 여전히 처음부터 판정되므로 판정 0건이 되지 않고, 채움 필요 행도 매 회차 앞쪽에서 처리된다.
 */
export function orderPendingQuickFirst<T extends { id: string }>(rows: readonly T[], needsFill: (row: T) => boolean): T[] {
  const quick = rows.filter((r) => !needsFill(r))
  const fill = rows.filter((r) => needsFill(r))
  const out: T[] = []
  for (let i = 0; i < Math.max(quick.length, fill.length); i++) {
    if (i < quick.length) out.push(quick[i]!)
    if (i < fill.length) out.push(fill[i]!)
  }
  return out
}
