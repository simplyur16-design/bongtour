/**
 * 승인 재수집 1회 실행기 (사장님 2026-12-06 21:03 「재수집하고 DB 반영 진행해」·21:23 「서버에서 재수집 실행해」, 봉실장 21:38 결정).
 * - 상품 작업 62건 하드코딩(targets-1206.ts) + HTTP 80회 하드 정지(guard.ts).
 * - 작업은 순서대로 1건씩. 공급사 요청은 guard 를 거쳐 동시 1·4~8초·고정 UA·403/429/5xx/빈 응답 1회 즉시 정지.
 * - 오류·정지가 1번 나면 남은 작업은 하지 않는다(재시도 없음).
 * - DB 쓰기 전에 그 상품의 대상 칸 현재 값을 NCloud(비공개)에 백업하고, 백업이 실패하면 쓰지 않고 멈춘다.
 * - 받은 원문은 NCloud `공급사/코드/해시.json`(비공개)에 저장한다.
 * - 삭제(prune)·Playwright 화면 폴백 없음: 가격은 공급사 API 수집 함수만 쓰고 upsert 만 한다.
 * - 노랑 출발별 일정 2건은 원문 수집·저장과 출발일 upsert 까지만. Product.schedule 덮어쓰기는 일차 사진 칸을 지우므로
 *   이 실행기에서 하지 않는다(새 노랑 파서 PR 에서 저장 원문으로 반영).
 */
import { stripHanjintourScreenImages } from '@/lib/hanjintour-screen/strip-images'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

function isHanjinScreenRaw(x: unknown): x is HanjintourScreenRaw {
  return !!x && typeof x === 'object' && (x as { kind?: unknown }).kind === 'hanjintour-screen' && Array.isArray((x as { network?: unknown }).network)
}
import { createHash } from 'node:crypto'
import { RECOLLECT_1206_TARGETS, type RecollectTarget } from '@/lib/parse2/recollect/targets-1206'
import {
  RecollectHardStopError,
  type RecollectCapturedResponse,
  type RecollectGuard,
} from '@/lib/parse2/recollect/guard'

/** 상품 작업 하드 상한 — 봉실장 21:38 확정 */
export const RECOLLECT_PRODUCT_JOB_CAP = 62
export const RECOLLECT_1206_RUN_ID = 'parse2-recollect-1206'
export const RECOLLECT_1206_REPORT_KEY = `${RECOLLECT_1206_RUN_ID}/report.json`

export type RecollectJobStatus =
  | 'written'
  | 'no_value'
  | 'product_missing'
  | 'stopped'
  | 'error'
  | 'not_run'

export type RecollectJobRow = {
  kind: RecollectTarget['kind']
  supplier: string
  code: string
  productId: string
  status: RecollectJobStatus
  rawKeys: string[]
  backupKey: string | null
  written: Record<string, number | string | null>
  detail?: string
}

export type RecollectReport = {
  runId: string
  /** 2차(공급사별 정지) 실행에서 막힌 공급사별 사유 */
  stopsBySupplier?: Record<string, { reason: string; url: string }>
  startedAt: string
  finishedAt: string
  jobsPlanned: number
  jobsRun: number
  httpCalls: number
  stop: { reason: string; url: string } | null
  counts: Record<RecollectJobStatus, number>
  rows: RecollectJobRow[]
  httpLog: ReturnType<RecollectGuard['log']>
}

/** 운영 의존성 — 테스트에서는 가짜로 바꾼다 (ops-live-1206.ts 가 운영 구현). */
export type RecollectOps = {
  /** 대상 상품이 있으면 true */
  productExists(productId: string): Promise<boolean>
  /** 이 작업이 쓰는 칸의 현재 값(백업용) */
  snapshotTargetFields(target: RecollectTarget): Promise<unknown>
  putPrivateJson(objectKey: string, value: unknown): Promise<void>
  /** 한진: event-detail 원문 → 항공 구조. 공급사 요청은 fetchImpl(guard) 로만 */
  collectHanjinFlight(
    target: Extract<RecollectTarget, { kind: 'hanjin-flight' }>,
    fetchImpl: typeof fetch,
  ): Promise<{
    flight: unknown | null
    /** 한진 화면 원문(HanjintourScreenRaw) — 실행기가 hanjintour/<코드>/<해시>.json 으로 저장 */
    screenRaw?: unknown
    /** 화면 막힘 사유(있으면 정지) */
    screenStop?: string | null
    screenStopUrl?: string | null
    /** 막힘 때 저장한 그 화면 HTML·스크린샷 NCloud 키(hanjintour-screen-block/…) */
    screenBlockKeys?: string[]
    /** 막힘이 아닌 이유로 그 상품만 건너뜀(예: 'dsp_ctg_not_found tried=…' — 분류 번호를 목록에서 확인 못 함). 다른 상품은 계속 */
    skipReason?: string
  }>
  writeHanjinFlight(productId: string, flight: unknown, meta: { rawKeys: string[]; at: string }): Promise<void>
  /** 가격: 공급사 API 수집만(E2E 없음). 오늘~180일 창 안 출발 행 */
  collectDepartures(
    target: Extract<RecollectTarget, { kind: 'departure-price' | 'ybtour-schedule' }>,
    fetchImpl: typeof fetch,
  ): Promise<{ inputs: unknown[]; futureEvCd: string | null }>
  /** upsert 만(삭제 없음) + 출발 캐시 재계산. 반환: upsert 행 수 */
  writeDepartures(
    target: Extract<RecollectTarget, { kind: 'departure-price' | 'ybtour-schedule' }>,
    inputs: unknown[],
  ): Promise<number>
  /** 노랑: 미래 출발 evCd 의 일정 원문을 읽어 일차 수만 돌려준다(DB 쓰기 없음) */
  collectYbtourSchedule(
    target: Extract<RecollectTarget, { kind: 'ybtour-schedule' }>,
    evCd: string,
    fetchImpl: typeof fetch,
  ): Promise<{ dayCount: number | null }>
  now(): Date
}

/** 한진 화면 막힘 정지(브라우저 요청은 guard 를 거치지 않아 guard 정지와 따로 둔다). 보고서 status 는 'stopped' */
export class RecollectScreenStopError extends Error {
  constructor(readonly reason: string, readonly url: string) {
    super(`recollect_screen_stop reason=${reason}`)
    this.name = 'RecollectScreenStopError'
  }
}

export function rawObjectKey(supplier: string, code: string, body: string): string {
  const hash = createHash('sha256').update(body).digest('hex').slice(0, 16)
  const safeCode = code.replace(/[^A-Za-z0-9._-]/g, '_')
  return `${supplier}/${safeCode}/${hash}.json`
}

async function saveRaw(
  ops: RecollectOps,
  target: RecollectTarget,
  captured: RecollectCapturedResponse[],
  runId: string = RECOLLECT_1206_RUN_ID,
): Promise<string[]> {
  const keys: string[] = []
  for (const c of captured) {
    const key = rawObjectKey(target.supplier, target.code, c.body)
    await ops.putPrivateJson(key, {
      supplier: target.supplier,
      code: target.code,
      productId: target.productId,
      runId,
      url: c.url,
      method: c.method,
      status: c.status,
      fetchedAt: c.at,
      body: c.body,
    })
    keys.push(key)
  }
  return keys
}

async function backupBeforeWrite(ops: RecollectOps, target: RecollectTarget, runId: string = RECOLLECT_1206_RUN_ID): Promise<string> {
  const key = `${runId}/backup/${target.productId}-${target.kind}.json`
  const snapshot = await ops.snapshotTargetFields(target)
  await ops.putPrivateJson(key, { runId, target, at: ops.now().toISOString(), snapshot })
  return key
}

/** 수집 함수가 공급사 오류를 안에서 삼켜 빈 값으로 돌려줘도, 가드가 멈췄으면 그 작업은 '정지'다(빈 값으로 쓰지 않음). */
function throwIfStopped(guard: RecollectGuard, supplier?: string): void {
  const s = supplier ? guard.stoppedFor(supplier) : guard.stopped()
  if (s) throw new RecollectHardStopError(s.reason, s.url)
}

export type RecollectRunOptions = {
  runId?: string
  reportKey?: string
  /**
   * true(2차 실행 1206b, 봉실장 22:35 「멈춤은 막힌 공급사에만, 다른 공급사는 계속」):
   * 막힘 신호·오류가 난 공급사의 남은 작업만 건너뛰고 다른 공급사 작업은 계속한다. guard 도 stopScope 'supplier' 여야 한다.
   */
  perSupplierStop?: boolean
}

export async function runRecollect1206(
  ops: RecollectOps,
  guard: RecollectGuard,
  targets: readonly RecollectTarget[] = RECOLLECT_1206_TARGETS,
  opts: RecollectRunOptions = {},
): Promise<RecollectReport> {
  const runId = opts.runId ?? RECOLLECT_1206_RUN_ID
  const reportKey = opts.reportKey ?? RECOLLECT_1206_REPORT_KEY
  const perSupplier = opts.perSupplierStop === true
  const haltedSuppliers = new Set<string>()
  if (targets.length > RECOLLECT_PRODUCT_JOB_CAP) {
    throw new Error(`recollect_targets_over_cap ${targets.length}>${RECOLLECT_PRODUCT_JOB_CAP}`)
  }
  const startedAt = ops.now().toISOString()
  const rows: RecollectJobRow[] = []
  let halted = false

  for (const target of targets) {
    const row: RecollectJobRow = {
      kind: target.kind,
      supplier: target.supplier,
      code: target.code,
      productId: target.productId,
      status: 'not_run',
      rawKeys: [],
      backupKey: null,
      written: {},
    }
    rows.push(row)
    if (perSupplier ? haltedSuppliers.has(target.supplier) || guard.stoppedFor(target.supplier) : halted || guard.stopped()) continue
    const sup = perSupplier ? target.supplier : undefined

    try {
      if (!(await ops.productExists(target.productId))) {
        row.status = 'product_missing'
        continue
      }
      if (target.kind === 'hanjin-flight') {
        const got = await ops.collectHanjinFlight(target, guard.fetch)
        // 한진은 화면 방식(사장님 22:37): 화면 원문은 브라우저가 받아 guard 를 거치지 않으므로 여기서 따로 저장한다.
        if (got.screenRaw !== undefined) {
          // 공급사 사진 주소는 저장하지 않는다(lib/hanjintour-screen/strip-images.ts)
          const stripped = isHanjinScreenRaw(got.screenRaw) ? stripHanjintourScreenImages(got.screenRaw).raw : got.screenRaw
          const body = JSON.stringify(stripped)
          const key = rawObjectKey(target.supplier, target.code, body)
          await ops.putPrivateJson(key, stripped)
          row.rawKeys.push(key)
        }
        // 막힘(차단·메인 넘어감·빈 화면)이면 그 화면 HTML·스크린샷 경로를 남기고 정지(1206b 이후: 그 공급사만)
        if (got.screenBlockKeys?.length) row.rawKeys.push(...got.screenBlockKeys)
        if (!got.screenStop && got.skipReason) {
          row.status = 'no_value'
          row.detail = `hanjintour_screen_skip ${got.skipReason}`.slice(0, 300)
          continue
        }
        if (got.screenStop) throw new RecollectScreenStopError(`hanjintour_screen_${got.screenStop}`, got.screenStopUrl ?? target.code)
        throwIfStopped(guard, sup)
        row.rawKeys.push(...(await saveRaw(ops, target, guard.takeCaptured(), runId)))
        if (!got.flight) {
          row.status = 'no_value'
          row.detail = 'event-detail 에 항공 구간 없음'
          continue
        }
        row.backupKey = await backupBeforeWrite(ops, target, runId)
        await ops.writeHanjinFlight(target.productId, got.flight, { rawKeys: row.rawKeys, at: ops.now().toISOString() })
        row.status = 'written'
        row.written = { 'rawMeta.structuredSignals.flightStructured': 1 }
        continue
      }

      const dep = await ops.collectDepartures(target, guard.fetch)
      throwIfStopped(guard, sup)
      row.rawKeys = await saveRaw(ops, target, guard.takeCaptured(), runId)
      if (dep.inputs.length > 0) {
        row.backupKey = await backupBeforeWrite(ops, target, runId)
        const n = await ops.writeDepartures(target, dep.inputs)
        row.written = { ProductDeparture: n }
        row.status = 'written'
      } else {
        row.status = 'no_value'
        row.detail = '창 안 출발 0건(삭제하지 않음)'
      }

      if (target.kind === 'ybtour-schedule') {
        if (!dep.futureEvCd) {
          row.detail = `${row.detail ?? ''} 미래 출발 evCd 없음 — 일정 원문 미수집`.trim()
          continue
        }
        const sch = await ops.collectYbtourSchedule(target, dep.futureEvCd, guard.fetch)
        throwIfStopped(guard, sup)
        row.rawKeys.push(...(await saveRaw(ops, target, guard.takeCaptured(), runId)))
        row.written = { ...row.written, scheduleDayCountInRaw: sch.dayCount, 'Product.schedule': 0 }
        row.detail = `일정 원문 evCd=${dep.futureEvCd} 저장, schedule 쓰기 0(새 노랑 파서 PR 에서 반영)`
      }
    } catch (e) {
      // 정지·오류 모두 그 자리에서 멈춘다. 받은 원문은 남긴다.
      try {
        row.rawKeys.push(...(await saveRaw(ops, target, guard.takeCaptured(), runId)))
      } catch {
        /* 원문 저장 실패는 보고서에 정지 사유로 남는다 */
      }
      if (perSupplier) haltedSuppliers.add(target.supplier)
      else halted = true
      if (e instanceof RecollectHardStopError || e instanceof RecollectScreenStopError) {
        row.status = 'stopped'
        row.detail = e.reason
      } else {
        row.status = 'error'
        row.detail = (e instanceof Error ? e.message : String(e)).slice(0, 300)
      }
    }
  }

  const counts: Record<RecollectJobStatus, number> = {
    written: 0,
    no_value: 0,
    product_missing: 0,
    stopped: 0,
    error: 0,
    not_run: 0,
  }
  for (const r of rows) counts[r.status] += 1
  const report: RecollectReport = {
    runId,
    ...(perSupplier ? { stopsBySupplier: guard.stops() } : {}),
    startedAt,
    finishedAt: ops.now().toISOString(),
    jobsPlanned: targets.length,
    jobsRun: rows.filter((r) => r.status !== 'not_run').length,
    httpCalls: guard.callCount(),
    stop: guard.stopped(),
    counts,
    rows,
    httpLog: guard.log(),
  }
  await ops.putPrivateJson(reportKey, report)
  return report
}
