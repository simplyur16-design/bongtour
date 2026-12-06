/**
 * CIP1107 대만 gate 원문 1회 녹화 (봉실장 21:38: 노랑 3~4회, 13~15시 KST, 간격 4~7초, 고정 UA, 403/429/빈 응답 즉시 정지).
 * - 실행 시각이 KST 13:00~14:59 가 아니면 호출 0으로 끝난다.
 * - 실제 공급사 호출 하드 상한 4 (같은 URL 재요청은 녹화본으로 답해 호출 수에 안 셈). 상한·정지 시 fixture 를 쓰지 않고 필요한 호출 수를 보고.
 * - 재수집(62작업/HTTP 80)과 별도 집계.
 * - 이미 fixture 가 있으면 다시 치지 않는다(--force 없음).
 *
 * npx tsx scripts/record-ybtour-taiwan-gate-fixture.ts
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  YBTOUR_TAIWAN_GATE_FIXTURE,
  runYbtourTaiwanGateAssertions,
} from './verify-register-ybtour-taiwan-fixture-gate'
import { createRecordingFetch, type SupplierFixtureFile } from '@/lib/test-support/supplier-fetch-recording'

export const YBTOUR_GATE_RECORD_CALL_CAP = 4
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

async function main() {
  if (existsSync(YBTOUR_TAIWAN_GATE_FIXTURE)) {
    console.log(JSON.stringify({ ok: false, why: 'fixture_exists', calls: 0 }))
    return
  }
  if (!insideYbtourRecordWindow(new Date())) {
    console.log(JSON.stringify({ ok: false, why: 'outside_13_15_kst', calls: 0 }))
    process.exitCode = 2
    return
  }
  const original = globalThis.fetch
  const rec = createRecordingFetch({
    fetchImpl: original.bind(globalThis),
    callCap: YBTOUR_GATE_RECORD_CALL_CAP,
    gapMinMs: YBTOUR_GATE_RECORD_GAP_MIN_MS,
    gapMaxMs: YBTOUR_GATE_RECORD_GAP_MAX_MS,
    userAgent: FIXED_UA,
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
  const summary = {
    calls: rec.calls(),
    stop: stopped,
    urls: rec.exchanges().map((x) => `${x.status} ${x.url}`),
    assertionError,
  }
  if (stopped) {
    console.log(JSON.stringify({ ok: false, why: 'stopped_no_fixture_written', ...summary }))
    process.exitCode = 3
    return
  }
  const file: SupplierFixtureFile = {
    description: 'ybtour CIP1107-260624ZE00 대만 gate 원문 1회 녹화 (verify-register-ybtour-taiwan-fixture-gate.ts 재생용)',
    recordedAt: new Date().toISOString(),
    calls: rec.calls(),
    exchanges: rec.exchanges(),
  }
  mkdirSync(path.dirname(YBTOUR_TAIWAN_GATE_FIXTURE), { recursive: true })
  writeFileSync(YBTOUR_TAIWAN_GATE_FIXTURE, JSON.stringify(file, null, 1))
  console.log(JSON.stringify({ ok: !assertionError, why: assertionError ? 'recorded_but_assertion_failed' : 'recorded', ...summary }))
}

if (process.argv[1] && /record-ybtour-taiwan-gate-fixture/.test(process.argv[1])) {
  void main()
}
