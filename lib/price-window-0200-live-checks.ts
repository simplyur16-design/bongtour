/**
 * 공급사 실시간 검사 — CI·빌드에서 빼서 02:00 정기 창 안에서 돈다(사장님 2026-12-12 09:09
 * 「제안대로 빌드·CI 실시간 검사와 서버 크론 3개는 02:00 안으로 옮기고」).
 * 검사 내용·기준은 각 스크립트 그대로다(여기서는 도는 곳만 바뀜). 출발일이 지난 검사는 스크립트가 스스로 SKIP 한다.
 * 속도: 검사는 하나씩(동시 1), 자식 프로세스 안 공급사 요청은 관문이 동시 1·5초 이상으로 세우고 403·429·빈 응답이면
 * 그 자식이 바로 끝나며(재시도 0) 남은 검사는 돌리지 않는다. 결과는 NCloud 비공개 price-window-0200/live-checks/<KST 날짜>.json.
 * REGRESSION-FREEZE[supplier-request-gate-1212]: manifest
 */
import { spawn as nodeSpawn } from 'node:child_process'
import path from 'node:path'
import { assertSupplierRequestAllowed, issueSupplierChildTicket, SUPPLIER_CHILD_STOP_EXIT_CODE } from '@/lib/supplier-request-gate'

export type PriceWindowLiveCheck = { id: string; npmScript: string; file: string; supplier: string; externalNetworkSkip?: true }

/** CI(tier ci)에서 공급사에 실제로 요청하던 검사 18개 — manifest 에서는 tier window0200 으로 옮겼다 */
export const PRICE_WINDOW_LIVE_CHECKS: readonly PriceWindowLiveCheck[] = [
  { id: 'nz-pnp101-image-keyword-live', npmScript: 'verify:nz-pnp101-image-keyword-live', file: 'scripts/verify-nz-pnp101-image-keyword-live.ts', supplier: 'hanatour' },
  { id: 'mongolia-cqp111-image-keyword-live', npmScript: 'verify:mongolia-cqp111-image-keyword-live', file: 'scripts/verify-mongolia-cqp111-image-keyword-live.ts', supplier: 'hanatour' },
  { id: 'hanatour-price-api-anchor-gate', npmScript: 'verify:hanatour-price-api-anchor-gate', file: 'scripts/verify-hanatour-price-api-anchor-gate.ts', supplier: 'hanatour' },
  { id: 'register-hanatour-kk-live-gate', npmScript: 'verify:register-hanatour-kk-live-gate', file: 'scripts/verify-register-hanatour-kk-live-gate.ts', supplier: 'hanatour' },
  { id: 'register-hanatour-samples-live-gate', npmScript: 'verify:register-hanatour-samples-live-gate', file: 'scripts/verify-register-hanatour-samples-live-gate.ts', supplier: 'hanatour' },
  { id: 'register-modetour-105133652-live-gate', npmScript: 'verify:register-modetour-105133652-live-gate', file: 'scripts/verify-register-modetour-105133652-live-gate.ts', supplier: 'modetour' },
  { id: 'register-modetour-danang-live-gate', npmScript: 'verify:register-modetour-danang-live-gate', file: 'scripts/verify-register-modetour-danang-live-gate.ts', supplier: 'modetour' },
  { id: 'register-modetour-samples-live-gate', npmScript: 'verify:register-modetour-samples-live-gate', file: 'scripts/verify-register-modetour-samples-live-gate.ts', supplier: 'modetour' },
  { id: 'register-ybtour-taiwan-fixture-gate', npmScript: 'verify:register-ybtour-taiwan-fixture-gate', file: 'scripts/verify-register-ybtour-taiwan-fixture-gate.ts', supplier: 'ybtour' },
  { id: 'ybtour-by-goods-price', npmScript: 'verify:ybtour-by-goods-price', file: 'scripts/run-ybtour-by-goods-price-verify.ts', supplier: 'ybtour' },
  { id: 'register-lottetour-xiamen-live-gate', npmScript: 'verify:register-lottetour-xiamen-live-gate', file: 'scripts/verify-register-lottetour-xiamen-live-gate.ts', supplier: 'lottetour' },
  { id: 'register-lottetour-xiamen-260703-live-gate', npmScript: 'verify:register-lottetour-xiamen-260703-live-gate', file: 'scripts/verify-register-lottetour-xiamen-260703-live-gate.ts', supplier: 'lottetour' },
  { id: 'register-lottetour-godid-hokkaido-live-gate', npmScript: 'verify:register-lottetour-godid-hokkaido-live-gate', file: 'scripts/verify-register-lottetour-godid-hokkaido-live-gate.ts', supplier: 'lottetour' },
  { id: 'register-kyowontour-turkey-260627-live-gate', npmScript: 'verify:register-kyowontour-turkey-260627-live-gate', file: 'scripts/verify-register-kyowontour-turkey-260627-live-gate.ts', supplier: 'kyowontour' },
  { id: 'register-verygoodtour-app0671-260628-live-gate', npmScript: 'verify:register-verygoodtour-app0671-260628-live-gate', file: 'scripts/verify-register-verygoodtour-app0671-260628-live-gate.ts', supplier: 'verygoodtour' },
  { id: 'register-naeiltour-mezz32084-live-gate', npmScript: 'verify:register-naeiltour-mezz32084-live-gate', file: 'scripts/verify-register-naeiltour-mezz32084-live-gate.ts', supplier: 'naeiltour', externalNetworkSkip: true },
  { id: 'register-naeiltour-2azz3346-airtel-live-gate', npmScript: 'verify:register-naeiltour-2azz3346-airtel-live-gate', file: 'scripts/verify-register-naeiltour-2azz3346-airtel-live-gate.ts', supplier: 'naeiltour' },
  { id: 'register-six-suppliers-live-gate', npmScript: 'verify:register-six-suppliers-live-gate', file: 'scripts/verify-register-six-suppliers-live-gate.ts', supplier: 'multi' },
]

/** 검사 하나 최대 20분(12/12 1회 실행 최장 767초), 검사 사이 5초 */
export const PRICE_WINDOW_LIVE_CHECK_TIMEOUT_MS = 20 * 60_000
export const PRICE_WINDOW_LIVE_CHECK_GAP_MS = 5_000

export type LiveCheckStatus = 'pass' | 'skip' | 'skip_external' | 'fail' | 'timeout' | 'stopped' | 'not_run'
export type LiveCheckRow = { id: string; status: LiveCheckStatus; exitCode: number | null; ms: number; tail: string; stop?: string }
export type LiveChecksReport = { startedAt: string; finishedAt: string; rows: LiveCheckRow[]; stop: string | null }

type SpawnResult = { exitCode: number | null; output: string; timedOut: boolean }
export type LiveChecksDeps = {
  runScript?: (file: string, env: Record<string, string>, timeoutMs: number) => Promise<SpawnResult>
  upload?: (objectKey: string, body: string) => Promise<void>
  sleep?: (ms: number) => Promise<void>
  now?: () => Date
  issueTicket?: typeof issueSupplierChildTicket
}

function defaultRunScript(file: string, env: Record<string, string>, timeoutMs: number): Promise<SpawnResult> {
  assertSupplierRequestAllowed('https://www.modetour.com/', 'spawn:price-window-live-check')
  return new Promise((resolve) => {
    const child = nodeSpawn(process.execPath, ['--import', 'tsx', path.join(process.cwd(), file)], {
      cwd: process.cwd(),
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    const keep = (c: Buffer | string) => {
      output = (output + String(c)).slice(-6_000)
    }
    child.stdout?.on('data', keep)
    child.stderr?.on('data', keep)
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    child.on('error', (e) => keep(`\n[spawn error] ${e.message}`))
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ exitCode: code, output, timedOut })
    })
  })
}

function kstDate(d: Date): string {
  return new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10)
}

export async function runPriceWindowLiveChecks(deps: LiveChecksDeps = {}): Promise<LiveChecksReport> {
  const runScript = deps.runScript ?? defaultRunScript
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const now = deps.now ?? (() => new Date())
  const issue = deps.issueTicket ?? issueSupplierChildTicket
  const startedAt = now().toISOString()
  const rows: LiveCheckRow[] = []
  let stop: string | null = null
  for (const [i, c] of PRICE_WINDOW_LIVE_CHECKS.entries()) {
    if (stop) {
      rows.push({ id: c.id, status: 'not_run', exitCode: null, ms: 0, tail: '' })
      continue
    }
    if (i > 0) await sleep(PRICE_WINDOW_LIVE_CHECK_GAP_MS)
    const t0 = Date.now()
    const ticket = issue(PRICE_WINDOW_LIVE_CHECK_TIMEOUT_MS + 60_000)
    let r: SpawnResult
    let stopped: string | null = null
    try {
      r = await runScript(c.file, ticket.env, PRICE_WINDOW_LIVE_CHECK_TIMEOUT_MS)
    } finally {
      stopped = ticket.stopped()
      ticket.cleanup()
    }
    const tail = r.output.slice(-1_500)
    let status: LiveCheckStatus
    if (r.timedOut) status = 'timeout'
    else if (stopped || r.exitCode === SUPPLIER_CHILD_STOP_EXIT_CODE) status = 'stopped'
    else if (r.exitCode === 78 && c.externalNetworkSkip) status = 'skip_external'
    else if (r.exitCode === 0) status = /^SKIP\b/m.test(r.output) ? 'skip' : 'pass'
    else status = 'fail'
    const row: LiveCheckRow = { id: c.id, status, exitCode: r.exitCode, ms: Date.now() - t0, tail }
    if (status === 'stopped') {
      stop = `${c.id}: ${stopped ?? `exit ${r.exitCode}`}`
      row.stop = stop
    }
    rows.push(row)
  }
  const report: LiveChecksReport = { startedAt, finishedAt: now().toISOString(), rows, stop }
  const upload =
    deps.upload ??
    (async (objectKey: string, body: string) => {
      const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
      await uploadStorageObjectPrivate({ objectKey, body: Buffer.from(body, 'utf8'), contentType: 'application/json; charset=utf-8' })
    })
  try {
    await upload(`price-window-0200/live-checks/${kstDate(new Date(startedAt))}.json`, JSON.stringify(report, null, 2))
  } catch (e) {
    console.warn('[price-window-0200-live-checks] result upload failed', e instanceof Error ? e.name : 'error')
  }
  return report
}
