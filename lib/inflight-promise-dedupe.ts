/**
 * 같은 키의 진행 중 Promise 공유(프로세스 메모리).
 * - 완료·실패 시 Map에서 삭제 → 결과를 여기서 보관하지 않음(캐시는 호출자 책임).
 * - 실패는 합류한 호출자 모두에게 같은 reject로 전파되고, 다음 호출은 새로 실행한다.
 * - 동기 throw도 reject로 바꿔 Map에 남기지 않는다.
 *
 * REGRESSION-FREEZE[browse-cache-miss-inflight-dedupe]: in-flight 합류 SSOT — manifest
 */
export type InflightPromiseDedupe<T> = {
  run(key: string, start: () => Promise<T>): Promise<T>
  /** 진행 중 키 수(테스트·진단용) */
  size(): number
}

export function createInflightPromiseDedupe<T>(): InflightPromiseDedupe<T> {
  const inflight = new Map<string, Promise<T>>()
  return {
    run(key, start) {
      const existing = inflight.get(key)
      if (existing) return existing
      let started: Promise<T>
      try {
        started = Promise.resolve(start())
      } catch (e) {
        started = Promise.reject(e)
      }
      const work = started.finally(() => {
        if (inflight.get(key) === work) inflight.delete(key)
      })
      inflight.set(key, work)
      return work
    },
    size() {
      return inflight.size
    },
  }
}
