/**
 * 재수집 2차 실행(parse2-recollect-1206b) — 봉실장 2026-12-06 22:35 결정, 사장님 22:19 「계속해서 완료될때까지해라」.
 * 1차(1206) 22:30 실행이 한진 2번째 요청 연결 실패(network_error)로 전체 정지 → 62건 중 60건 미실행.
 * - 대상: 1차 목록에서 한진(39건 남음)을 뺀 하나·모두·참좋은·노랑 21건. 한진은 키로 분리해 이번 실행에서 제외(내일 별도 지시).
 * - 막힘 신호(403·429·5xx·빈 응답·연결 실패)는 그 공급사만 정지, 다른 공급사는 계속(guard stopScope 'supplier').
 * - 횟수 상한으로 멈추지 않는다(HTTP 상한 없음). 대신 승인 간격(공급사별)·승인 시간당 상한(닿으면 기다림)·동시 1·고정 UA.
 * - 1차와 같은 1회 플래그 패턴: 요청 행 `parse2-recollect-1206b:request` → 실행 행 `parse2-recollect-1206b:run` 선점(평생 1번).
 * - 백업·원문·보고서는 NCloud `parse2-recollect-1206b/…`(비공개), 원문은 `공급사/코드/해시.json`.
 */
import type { PrismaClient } from '@prisma/client'
import { createRecollectGuard } from '@/lib/parse2/recollect/guard'
import {
  isRecollect1206OwnerContext,
  markRecollect1206Active,
  runAsRecollect1206Owner,
  waitRecollect1206End,
} from '@/lib/parse2/recollect/active-1206'
import { runRecollect1206, type RecollectOps, type RecollectReport } from '@/lib/parse2/recollect/run-1206'
import { RECOLLECT_1206_TARGETS, type RecollectTarget } from '@/lib/parse2/recollect/targets-1206'

export const RECOLLECT_1206B_RUN_ID = 'parse2-recollect-1206b'
export const RECOLLECT_1206B_REQUEST_KEY = `${RECOLLECT_1206B_RUN_ID}:request`
export const RECOLLECT_1206B_RUN_KEY = `${RECOLLECT_1206B_RUN_ID}:run`
export const RECOLLECT_1206B_REPORT_KEY = `${RECOLLECT_1206B_RUN_ID}/report.json`

/** 이번 실행에서 빼는 공급사(봉실장 22:35: 한진 39건은 내일 10:30 정기 수집 정상 확인 뒤 별도 지시) */
export const RECOLLECT_1206B_EXCLUDED_SUPPLIERS = ['hanjintour'] as const

export const RECOLLECT_1206B_TARGETS: readonly RecollectTarget[] = RECOLLECT_1206_TARGETS.filter(
  (t) => !(RECOLLECT_1206B_EXCLUDED_SUPPLIERS as readonly string[]).includes(t.supplier),
)

/** 승인 간격(봉실장 전달 승인값: 하나·노랑 4~7초, 모두·참좋은 5~8초) */
export const RECOLLECT_1206B_GAP_BY_SUPPLIER: Record<string, { minMs: number; maxMs: number }> = {
  hanatour: { minMs: 4_000, maxMs: 7_000 },
  ybtour: { minMs: 4_000, maxMs: 7_000 },
  modetour: { minMs: 5_000, maxMs: 8_000 },
  verygoodtour: { minMs: 5_000, maxMs: 8_000 },
}

/** 승인 시간당 상한(하나 400, 모두·참좋은·노랑 300) — 닿으면 정지가 아니라 대기 */
export const RECOLLECT_1206B_HOURLY_CAP_BY_SUPPLIER: Record<string, number> = {
  hanatour: 400,
  modetour: 300,
  verygoodtour: 300,
  ybtour: 300,
}

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>

export type Recollect1206bTickResult =
  | { ran: false; why: 'not_requested' | 'already_claimed' }
  | { ran: true; report: RecollectReport }

function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002'
}

export async function tickRecollect1206b(
  db: StateClient,
  opsFactory: () => RecollectOps,
  deps?: { fetchImpl?: typeof fetch; swapGlobalFetch?: boolean; sleep?: (ms: number) => Promise<void>; random?: () => number },
): Promise<Recollect1206bTickResult> {
  const req = await db.scraperSupplierState.findUnique({ where: { supplierKey: RECOLLECT_1206B_REQUEST_KEY } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  const done = await db.scraperSupplierState.findUnique({ where: { supplierKey: RECOLLECT_1206B_RUN_KEY } })
  if (done) return { ran: false, why: 'already_claimed' }
  try {
    await db.scraperSupplierState.create({ data: { supplierKey: RECOLLECT_1206B_RUN_KEY, lastStartedAt: new Date() } })
  } catch (e) {
    if (isUniqueViolation(e)) return { ran: false, why: 'already_claimed' }
    throw e
  }

  const original = deps?.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const guard = createRecollectGuard({
    fetchImpl: original,
    isOwner: isRecollect1206OwnerContext,
    waitNonOwner: waitRecollect1206End,
    stopScope: 'supplier',
    httpCap: Number.POSITIVE_INFINITY,
    gapBySupplier: RECOLLECT_1206B_GAP_BY_SUPPLIER,
    hourlyCapBySupplier: RECOLLECT_1206B_HOURLY_CAP_BY_SUPPLIER,
    ...(deps?.sleep ? { sleep: deps.sleep } : {}),
    ...(deps?.random ? { random: deps.random } : {}),
  })
  const endActive = markRecollect1206Active()
  const swap = deps?.swapGlobalFetch !== false
  const prevGlobal = globalThis.fetch
  if (swap) globalThis.fetch = guard.fetch
  try {
    const report = await runAsRecollect1206Owner(() =>
      runRecollect1206(opsFactory(), guard, RECOLLECT_1206B_TARGETS, {
        runId: RECOLLECT_1206B_RUN_ID,
        reportKey: RECOLLECT_1206B_REPORT_KEY,
        perSupplierStop: true,
      }),
    )
    return { ran: true, report }
  } finally {
    if (swap) globalThis.fetch = prevGlobal
    endActive()
    await db.scraperSupplierState.update({
      where: { supplierKey: RECOLLECT_1206B_RUN_KEY },
      data: { lastFinishedAt: new Date() },
    })
  }
}
