/**
 * 참좋은여행 가격 확인 트리거 — 요청 행 `parse2-recollect-1207-verygoodtour-content2:request` 가 생기면 5분 안에(워커 크론) 한 번 시작한다.
 * 실행 행 `…:run` 선점은 평생 1번. 이 실행이 쓰는 DB 는 `…:run` 행(시작·끝 표시)뿐. 상품·출발·가격 칸 쓰기 0.
 * 대상은 코드에 고정한 등록 대기 1상품(APP1982, 자유여행 5일). 출발일별 가격은 미래 출발 최대 3개(달력 → 출발별 상세 표).
 * 공급사 요청은 가드(동시 1·5~8초·고정 UA·403/429/5xx/빈 응답/연결 실패 즉시 정지)를 거친다. 실행 중 정기 공급사 작업은 미룬다(active-1206.ts).
 */
import type { PrismaClient } from '@prisma/client'
import { createRecollectGuard } from '@/lib/parse2/recollect/guard'
import { isRecollect1206OwnerContext, markRecollect1206Active, runAsRecollect1206Owner, waitRecollect1206End } from '@/lib/parse2/recollect/active-1206'
import { runVerygoodPriceCheck, type VerygoodPriceOps, type VerygoodPriceReport, type VerygoodPriceTarget } from '@/lib/parse2/recollect/run-1207-verygoodtour-price'

export const RECOLLECT_1207_VERYGOODTOUR_CONTENT_ID = 'parse2-recollect-1207-verygoodtour-content2'

/** 동남아 자유여행 5일(자유일 있음) — 등록 대기. 달력·상세 요청의 ProCode 는 저장된 originUrl */
export const VERYGOODTOUR_PRICE_TARGET: VerygoodPriceTarget = {
  code: 'APP1982',
  productId: 'cmwzftivp0a93gr9aafz8zzbr',
  originUrl: 'https://www.verygoodtour.com/Product/PackageDetail?ProCode=APP1982-2612037C35',
}

export const RECOLLECT_1207_VERYGOODTOUR_CONTENT = {
  runId: RECOLLECT_1207_VERYGOODTOUR_CONTENT_ID,
  requestKey: `${RECOLLECT_1207_VERYGOODTOUR_CONTENT_ID}:request`,
  runKey: `${RECOLLECT_1207_VERYGOODTOUR_CONTENT_ID}:run`,
  reportKey: `${RECOLLECT_1207_VERYGOODTOUR_CONTENT_ID}/report.json`,
  target: VERYGOODTOUR_PRICE_TARGET,
}

/** 승인 간격: 참좋은 5~8초(사장님 지시 값) */
export const VERYGOODTOUR_PRICE_GAP = { verygoodtour: { minMs: 5_000, maxMs: 8_000 } } as const
/** 상세 1 + 달력 ≤3 + 출발별 상세 3 = 최대 7회. 코드 오류로 폭주하는 것을 막는 안전 상한(정상 실행의 2배 이상) */
export const VERYGOODTOUR_PRICE_SAFETY_HTTP_CAP = 16

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>

export type VerygoodPriceTickResult = { ran: false; why: 'not_requested' | 'already_claimed' } | { ran: true; report: VerygoodPriceReport }

function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002'
}

export async function tickRecollect1207VerygoodPrice(
  db: StateClient,
  makeOps: (httpCalls: () => number) => VerygoodPriceOps,
  deps?: { fetchImpl?: typeof fetch; swapGlobalFetch?: boolean; sleep?: (ms: number) => Promise<void>; random?: () => number },
  run = RECOLLECT_1207_VERYGOODTOUR_CONTENT,
): Promise<VerygoodPriceTickResult> {
  const req = await db.scraperSupplierState.findUnique({ where: { supplierKey: run.requestKey } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  if (await db.scraperSupplierState.findUnique({ where: { supplierKey: run.runKey } })) return { ran: false, why: 'already_claimed' }
  try {
    await db.scraperSupplierState.create({ data: { supplierKey: run.runKey, lastStartedAt: new Date() } })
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
    httpCap: VERYGOODTOUR_PRICE_SAFETY_HTTP_CAP,
    gapBySupplier: VERYGOODTOUR_PRICE_GAP,
    ...(deps?.sleep ? { sleep: deps.sleep } : {}),
    ...(deps?.random ? { random: deps.random } : {}),
  })
  const endActive = markRecollect1206Active()
  const swap = deps?.swapGlobalFetch !== false
  const prevGlobal = globalThis.fetch
  if (swap) globalThis.fetch = guard.fetch
  try {
    const report = await runAsRecollect1206Owner(() => runVerygoodPriceCheck(makeOps(() => guard.callCount()), run.target, { runId: run.runId, reportKey: run.reportKey }))
    return { ran: true, report }
  } finally {
    if (swap) globalThis.fetch = prevGlobal
    endActive()
    await db.scraperSupplierState.update({ where: { supplierKey: run.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
