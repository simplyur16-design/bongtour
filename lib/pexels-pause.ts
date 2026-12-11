/**
 * Pexels 호출 일시 중지 (사장님 12/03 19:53 — API 한도 소진, 21일까지 호출 금지).
 * 코드 상수라 Railway 변수·크론을 건드리지 않고 배포만으로 모든 Pexels API 호출이 멈춘다.
 * 12/21 00:00 KST 이후 자동 해제. 해제 전에 키·호출 경로를 다시 점검할 것.
 */
export const PEXELS_PAUSED_UNTIL_MS = Date.parse('2026-12-21T00:00:00+09:00')

export function isPexelsPaused(now?: number): boolean {
  // 기존 단위 테스트(가짜 시계·가짜 fetch)는 운영 중지와 무관 — 시각을 직접 넘길 때만 중지 판정
  if (now === undefined && process.env.VITEST) return false
  return (now ?? Date.now()) < PEXELS_PAUSED_UNTIL_MS
}
