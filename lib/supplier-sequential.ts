/**
 * 공급사 요청 순차 발송 도구 — 사장님 규칙「동시 1개」(봉실장 05:13).
 * Promise.all·워커 풀로 공급사 요청을 한꺼번에 보내지 않고, 앞 요청이 끝난 뒤 다음을 보낸다.
 * 앞 요청이 던지면(막힘·연결 실패) 뒤 요청은 시작도 하지 않는다.
 * 간격: 한진·하나·노랑 4~7초, 그 밖의 공급사 5~8초(요청 사이에만). 재수집 러너 안에서는 가드(guard.ts)가 이미 간격을 두므로 중복해서 쉬지 않는다.
 */
/**
 * 이 파일은 화면(클라이언트) 번들로도 들어올 수 있다(modetour-departures ← supplier-listing-title-unacceptable ← admin/pending 화면).
 * node:async_hooks 를 쓰는 active-1206.ts 를 여기서 import 하면 webpack 이 UnhandledSchemeError 로 빌드를 멈춘다(#259 배포 실패, 2026-12-07).
 * 그래서 재수집 러너 안인지 여부는 active-1206.ts 가 불러올 때 등록하는 판정 함수(setSeqOwnerCheck)로만 받는다.
 */

export type SeqSupplier = 'hanatour' | 'hanjintour' | 'ybtour' | 'modetour' | 'verygoodtour' | 'kyowontour' | 'lottetour' | 'naeiltour'

const FAST_GAP: ReadonlySet<SeqSupplier> = new Set(['hanatour', 'hanjintour', 'ybtour'])

export function seqGapRangeMs(supplier: SeqSupplier): { minMs: number; maxMs: number } {
  return FAST_GAP.has(supplier) ? { minMs: 4_000, maxMs: 7_000 } : { minMs: 5_000, maxMs: 8_000 }
}

export type SeqDeps = { sleep?: (ms: number) => Promise<void>; random?: () => number; skipGap?: boolean }

/**
 * 대기 함수 주입(라이브 게이트 스크립트 전용): CI 라이브 게이트가 실제 사이트에 요청을 보내며 간격 규칙(5~8초)을 진짜 시간으로 기다리면
 * 샤드 하나가 4분 → 12분이 되므로(2026-12-07 #259 실측), 게이트는 이 함수로 대기만 건너뛴다. 요청은 여전히 한 번에 1개씩 순차다.
 * 운영 코드에서는 호출하지 않는다.
 */
let sleepOverride: ((ms: number) => Promise<void>) | null = null
export function setSupplierSeqSleep(fn: ((ms: number) => Promise<void>) | null): void {
  sleepOverride = fn
}

let ownerCheck: () => boolean = () => false
/** 서버 전용 active-1206.ts 가 모듈 로드 때 호출한다. 등록 전(= 러너가 없는 프로세스)에는 항상 '러너 밖'이다 */
export function setSeqOwnerCheck(fn: () => boolean): void {
  ownerCheck = fn
}

/** 요청 사이 간격. 러너(가드가 간격을 둠)·단위 시험(VITEST) 안에서는 쉬지 않는다 */
export async function seqGap(supplier: SeqSupplier, deps?: SeqDeps): Promise<void> {
  if (deps?.skipGap) return
  if (!deps?.sleep && (ownerCheck() || process.env.VITEST)) return
  const { minMs, maxMs } = seqGapRangeMs(supplier)
  const ms = minMs + Math.floor((deps?.random ?? Math.random)() * (maxMs - minMs + 1))
  await (deps?.sleep ?? sleepOverride ?? ((t: number) => new Promise<void>((r) => setTimeout(r, t))))(ms)
}

/** 보내지 않을 칸(조건부 요청이 꺼진 경우) — null 을 돌려주고 간격도 두지 않는다 */
export const seqSkip = (): null => null

type SeqResult<T extends readonly (() => unknown)[]> = { -readonly [K in keyof T]: T[K] extends () => infer R ? Awaited<R> : never }

/** Promise.all 대신: 작업을 앞에서부터 하나씩 실행해 결과를 같은 순서로 돌려준다 */
export async function seqAll<T extends readonly (() => unknown)[]>(supplier: SeqSupplier, tasks: readonly [...T], deps?: SeqDeps): Promise<SeqResult<T>> {
  const out: unknown[] = []
  let sent = false
  for (const task of tasks) {
    if (task === seqSkip) {
      out.push(null)
      continue
    }
    if (sent) await seqGap(supplier, deps)
    out.push(await task())
    sent = true
  }
  return out as SeqResult<T>
}

/** 워커 풀·청크 Promise.all 대신: 항목을 하나씩 처리한다(항목 사이 간격은 pauseMs 가 있으면 그 값, 없으면 공급사 규칙) */
export async function seqMap<I, R>(supplier: SeqSupplier, items: readonly I[], worker: (item: I, index: number) => Promise<R>, deps?: SeqDeps & { gapOverride?: () => Promise<void> }): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += 1) {
    if (i > 0) await (deps?.gapOverride ? deps.gapOverride() : seqGap(supplier, deps))
    out.push(await worker(items[i]!, i))
  }
  return out
}
