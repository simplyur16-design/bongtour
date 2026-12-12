/**
 * 한 회차(메가메뉴 링크 수 계산 등) 안에서만 쓰는 메모. 회차 밖에서는 메모 없이 매번 계산한다(동작 그대로).
 * 2026-12-12: 메가메뉴 265링크마다 메뉴·지역 정의 전체를 다시 훑던 열(menuGroup)·도시 슬러그 해석을 회차 안에서 한 번만.
 *
 * 주의: 정적 데이터(코드에 든 메뉴·지역 트리)만 읽는 순수 함수에만 쓴다 — 회차가 겹치면 같은 메모를 같이 쓰므로
 * DB·시간·요청에 따라 값이 바뀌는 함수에는 쓰지 않는다. 클라이언트 번들에도 들어갈 수 있어 node 모듈을 쓰지 않는다.
 */
let active: Map<string, string[]> | null = null
let depth = 0

export async function withRunScopedMemo<T>(fn: () => Promise<T>): Promise<T> {
  if (depth === 0) active = new Map()
  depth++
  try {
    return await fn()
  } finally {
    depth--
    if (depth === 0) active = null
  }
}

/** 회차 안이면 key 로 한 번만 계산(복사본을 돌려줌), 밖이면 그냥 계산 */
export function runScopedMemoArray(key: string, compute: () => string[]): string[] {
  const m = active
  if (!m) return compute()
  let v = m.get(key)
  if (!v) {
    v = compute()
    m.set(key, v)
  }
  return [...v]
}
