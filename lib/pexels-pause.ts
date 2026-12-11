/**
 * Pexels 영구 끔 (사장님 2026-12-11 15:00 원문 "Pexels는 계속 꺼 두고, ...").
 * 12/03 19:53 의 '12/21 까지 일시 중지'를 대신한다 — 자동 해제 날짜 없음. 시계·환경(VITEST 포함)과 무관하게 항상 꺼짐.
 * 코드 상수라 Railway 변수·크론을 건드리지 않는다. 다시 켜려면 사장님 지시로 코드를 바꿔야 한다.
 * REGRESSION-FREEZE[pexels-off-1211]: 항상 true, 자동 해제 없음 — manifest
 */
export const PEXELS_DISABLED = true as const

/** 예전 이름 유지(호출부 호환). 인자(시각)는 무시한다 — 항상 꺼짐. */
export function isPexelsPaused(_now?: number): boolean {
  return PEXELS_DISABLED
}
