/**
 * CIP1107 대만 gate 원문 1회 녹화 (봉실장 21:38: 노랑 3~4회, 13~15시 KST, 간격 4~7초, 고정 UA, 403/429/빈 응답 즉시 정지).
 * - 실행 시각이 KST 13:00~14:59 가 아니면 호출 0으로 끝난다.
 *   예외: 사장님이 시각을 지정한 1회는 `--window-override=<사유>` 로만 연다(사유는 fixture 에 남김).
 *   2026-12-06 22:1x 1회: 사장님 22:06 「왜내일이야 지금그냥해」(봉실장 전달). 다른 안전장치(상한 4·4~7초·고정 UA·403/429/빈응답 즉시 정지)는 그대로.
 * - 실제 공급사 호출 하드 상한 4 (같은 URL 재요청은 녹화본으로 답해 호출 수에 안 셈). 상한·정지 시 fixture 를 쓰지 않고 필요한 호출 수를 보고.
 * - 재수집(62작업/HTTP 80)과 별도 집계.
 * - 이미 fixture 가 있으면 다시 치지 않는다(--force 없음).
 *
 * npx tsx scripts/record-ybtour-taiwan-gate-fixture.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  YBTOUR_TAIWAN_GATE_FIXTURE,
  runYbtourTaiwanGateAssertions,
} from './verify-register-ybtour-taiwan-fixture-gate'
import { createRecordingFetch, type RecordedExchange, type SupplierFixtureFile } from '@/lib/test-support/supplier-fetch-recording'

/** 상한·정지로 끝난 회차의 응답(재생 테스트는 안 씀) — 다음 회차가 같은 URL 을 다시 치지 않게 seed 로 쓴다 */
export const YBTOUR_TAIWAN_GATE_PARTIAL = `${YBTOUR_TAIWAN_GATE_FIXTURE}.partial.json`

/**
 * 이번 회차 새 호출 상한(부분 녹화 seed 재사용분은 안 셈).
 * 이력: 22:10 상한 4 정지(응답 버려짐) → 22:16 총 10 정지(10건 partial 저장) → 봉실장 22:19 '저장 10건 재사용 + 신규 최대 6회'(사장님 22:06 '지금그냥해').
 */
export const YBTOUR_GATE_RECORD_CALL_CAP = 6
export const YBTOUR_GATE_RECORD_GAP_MIN_MS = 4_000
export const YBTOUR_GATE_RECORD_GAP_MAX_MS = 7_000
/** 노랑풍선 승인 시간대 13~15시 KST */
export const YBTOUR_GATE_RECORD_WINDOW_KST = { startHour: 13, endHour: 15 }
const FIXED_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

export function kstHour(now: Date): number {
  return new Date(now.getTime() + 9 * 3600_000).getUTCHours()
}

export function insideYbtourRecordWindow(now: Date): boolean {
  const h = kstHour(now)
  return h >= YBTOUR_GATE_RECORD_WINDOW_KST.startHour && h < YBTOUR_GATE_RECORD_WINDOW_KST.endHour
}

export type YbtourGateRecordResult = {
  ok: boolean
  why: string
  calls: number
  seeded: number
  stop: ReturnType<ReturnType<typeof createRecordingFetch>['stopped']>
  urls: string[]
  assertionError: string | null
}

/**
 * 녹화 1회. 부분 녹화(partialPath)가 있으면 seed 로 재사용(같은 요청 재호출 0), 정지하면 seed+이번 응답을 partialPath 에 다시 저장.
 * 끝까지 가면 fixturePath 에 전체를 쓴다. 시간대 검사는 main() 에서만.
 */
export async function runYbtourGateRecording(opts: {
  fetchImpl: typeof fetch
  partialPath: string
  fixturePath: string
  callCap: number
  windowOverride?: string | null
  sleep?: (ms: number) => Promise<void>
  random?: () => number
}): Promise<YbtourGateRecordResult> {
  const seed: RecordedExchange[] = existsSync(opts.partialPath)
    ? (JSON.parse(readFileSync(opts.partialPath, 'utf8')) as SupplierFixtureFile).exchanges
    : []
  const original = globalThis.fetch
  const rec = createRecordingFetch({
    seed,
    fetchImpl: opts.fetchImpl,
    callCap: opts.callCap,
    gapMinMs: YBTOUR_GATE_RECORD_GAP_MIN_MS,
    gapMaxMs: YBTOUR_GATE_RECORD_GAP_MAX_MS,
    userAgent: FIXED_UA,
    ...(opts.sleep ? { sleep: opts.sleep } : {}),
    ...(opts.random ? { random: opts.random } : {}),
  })
  globalThis.fetch = rec.fetch
  let assertionError: string | null = null
  try {
    await runYbtourTaiwanGateAssertions()
  } catch (e) {
    assertionError = (e instanceof Error ? e.message : String(e)).slice(0, 300)
  } finally {
    globalThis.fetch = original
  }
  const stopped = rec.stopped()
  const base = {
    calls: rec.calls(),
    seeded: seed.length,
    stop: stopped,
    urls: rec.exchanges().slice(seed.length).map((x) => `${x.status} ${x.url}`),
    assertionError,
  }
  if (stopped) {
    mkdirSync(path.dirname(opts.partialPath), { recursive: true })
    const partial: SupplierFixtureFile = {
      description: 'partial (정지 회차) — 재생 테스트는 안 씀, 다음 회차 seed',
      recordedAt: new Date().toISOString(),
      calls: seed.length + rec.calls(),
      exchanges: rec.exchanges(),
    }
    writeFileSync(opts.partialPath, JSON.stringify(partial, null, 1))
    return { ok: false, why: 'stopped_no_fixture_written', ...base }
  }
  const file: SupplierFixtureFile = {
    description: 'ybtour CIP1107-260624ZE00 대만 gate 원문 1회 녹화 (verify-register-ybtour-taiwan-fixture-gate.ts 재생용)',
    recordedAt: new Date().toISOString(),
    ...(opts.windowOverride ? { windowOverride: opts.windowOverride } : {}),
    calls: seed.length + rec.calls(),
    exchanges: rec.exchanges(),
  }
  mkdirSync(path.dirname(opts.fixturePath), { recursive: true })
  writeFileSync(opts.fixturePath, JSON.stringify(file, null, 1))
  return { ok: !assertionError, why: assertionError ? 'recorded_but_assertion_failed' : 'recorded', ...base }
}

async function main() {
  if (existsSync(YBTOUR_TAIWAN_GATE_FIXTURE)) {
    console.log(JSON.stringify({ ok: false, why: 'fixture_exists', calls: 0 }))
    return
  }
  const override = process.argv.find((a) => a.startsWith('--window-override='))?.slice('--window-override='.length).trim() || null
  if (!insideYbtourRecordWindow(new Date()) && !override) {
    console.log(JSON.stringify({ ok: false, why: 'outside_13_15_kst', calls: 0 }))
    process.exitCode = 2
    return
  }
  const r = await runYbtourGateRecording({
    fetchImpl: globalThis.fetch.bind(globalThis),
    partialPath: YBTOUR_TAIWAN_GATE_PARTIAL,
    fixturePath: YBTOUR_TAIWAN_GATE_FIXTURE,
    callCap: YBTOUR_GATE_RECORD_CALL_CAP,
    windowOverride: override,
  })
  console.log(JSON.stringify(r))
  if (!r.ok) process.exitCode = 3
}

if (process.argv[1] && /record-ybtour-taiwan-gate-fixture/.test(process.argv[1])) {
  void main()
}
