/**
 * 긴 동기 판정 루프가 web 프로세스의 이벤트 루프를 붙잡지 않도록 N개마다 한 번 macrotask(setImmediate)로 양보한다.
 * 양보는 순서·결과·조건을 바꾸지 않는다(판정은 그대로, 사이에 다른 요청·I/O 콜백이 돌 틈만 준다).
 * 배경: 2026-12-01 09:35~09:41 KST 무응답 — 매시 30분 사진 작업의 공개 상품 755개 판정 루프가 await 없이 돌았다.
 * REGRESSION-FREEZE 없음(새 CI 검사 추가 안 함). 테스트: lib/event-loop-yield-1201.test.ts
 */

/** 루프에서 몇 개마다 양보할지(20~50 범위 중 25) */
export const EVENT_LOOP_YIELD_EVERY = 25

/** 대기 중인 I/O·타이머·다른 HTTP 요청이 먼저 돌 수 있게 한 번 양보한다 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(resolve))
}

/**
 * 호출할 때마다 1씩 세고 every 번째 호출마다 한 번 양보하는 함수를 만든다.
 * 루프마다 새로 만들어 쓴다(루프 시작 시 카운터 0).
 */
export function createEventLoopYielder(
  every: number = EVENT_LOOP_YIELD_EVERY,
  yieldFn: () => Promise<void> = yieldToEventLoop,
): () => Promise<void> {
  const n = Math.max(1, Math.floor(every))
  let count = 0
  return async () => {
    count++
    if (count % n === 0) await yieldFn()
  }
}
