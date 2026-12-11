/**
 * 테스트 전용: 메모리 저장소 + 가짜 시계(sleep 은 시간을 앞으로 돌림) + worker 역할 관문.
 * 관문 규칙(동시 1·5초·상한·멈춤·보관)은 그대로 적용된다. 실제 네트워크는 테스트가 넣은 transport(목)만 쓴다.
 */
import { memoryPhotoApiGateStore, PhotoApiGate, type PhotoApiGateStore } from '@/lib/photo-api-gate'

export function testPhotoApiGate(opts: { now?: () => number; store?: PhotoApiGateStore; isWorker?: () => boolean } = {}) {
  const store = opts.store ?? memoryPhotoApiGateStore()
  const base = opts.now ?? Date.now
  let offset = 0
  const sleeps: number[] = []
  const gate = new PhotoApiGate({
    store,
    clock: {
      now: () => base() + offset,
      sleep: async (ms) => {
        sleeps.push(ms)
        offset += ms
      },
    },
    isWorker: opts.isWorker ?? (() => true),
  })
  return Object.assign(gate, { testStore: store, sleeps })
}
