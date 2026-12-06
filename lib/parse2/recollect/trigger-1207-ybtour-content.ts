/**
 * 노랑풍선 내용 수집 트리거 — 요청 행 `parse2-recollect-1207-ybtour-content:request` 가 생기면 5분 안에(워커 크론) 한 번 시작한다.
 * 실행 행 `…:run` 선점은 평생 1번. 이 실행이 쓰는 DB 는 `…:run` 행(시작·끝 표시)뿐. 상품·출발·가격 칸 쓰기 0.
 * 대상은 코드에 고정한 등록 대기 샘플 6건(실행 때 등록 상태면 건너뜀). 가격 확인은 PAP1316 1상품의 미래 출발 최대 3개.
 * 공급사 요청은 가드(동시 1·4~7초·고정 UA·403/429/5xx/빈 응답 즉시 정지)를 거친다. 실행 중 정기 공급사 작업은 미룬다(active-1206.ts).
 */
import type { PrismaClient } from '@prisma/client'
import { createRecollectGuard } from '@/lib/parse2/recollect/guard'
import { isRecollect1206OwnerContext, markRecollect1206Active, runAsRecollect1206Owner, waitRecollect1206End } from '@/lib/parse2/recollect/active-1206'
import { runYbtourContent, type YbtourContentOps, type YbtourContentReport, type YbtourContentTarget } from '@/lib/parse2/recollect/run-1207-ybtour-content'

export const RECOLLECT_1207_YBTOUR_CONTENT_ID = 'parse2-recollect-1207-ybtour-content'

/** 유럽·일본·베트남·호주(선택관광·쇼핑)·중국 + 일본 하루자유(자유일) — 전부 등록 대기. evCd 는 저장된 미래 출발(상세 URL 용) */
export const YBTOUR_CONTENT_TARGETS: readonly YbtourContentTarget[] = [
  { code: 'EEP1316', productId: 'cmwtey9901sh4qx3aq08i7nnt', evCd: 'EEP1316-261224OZ00' },
  { code: 'JKP1434', productId: 'cmwz8y8vr01w19brqlvcuwmkr', evCd: 'JKP1434-261208BX00' },
  { code: 'AVP7103', productId: 'cmwzaajrx09bh9brqt64i71dv', evCd: 'AVP7103-261207KE00' },
  { code: 'PAP1316', productId: 'cmwzbnzm50264gr9aa42uccy2', evCd: 'PAP1316-270109KE00' },
  { code: 'CCP1031', productId: 'cmwnlc45f157sx5n7of58uhzw', evCd: 'CCP1031-261207KE03' },
  { code: 'JTP1120', productId: 'cmwnlkh87164fx5n7qc4ffgck', evCd: 'JTP1120-261213BX00' },
]
export const YBTOUR_PRICE_CHECK_CODE = 'PAP1316'

export const RECOLLECT_1207_YBTOUR_CONTENT = {
  runId: RECOLLECT_1207_YBTOUR_CONTENT_ID,
  requestKey: `${RECOLLECT_1207_YBTOUR_CONTENT_ID}:request`,
  runKey: `${RECOLLECT_1207_YBTOUR_CONTENT_ID}:run`,
  reportKey: `${RECOLLECT_1207_YBTOUR_CONTENT_ID}/report.json`,
  targets: YBTOUR_CONTENT_TARGETS,
  priceCheckCode: YBTOUR_PRICE_CHECK_CODE,
}

/** 승인 간격: 노랑 4~7초(1206b 와 같은 값) */
export const YBTOUR_CONTENT_GAP = { ybtour: { minMs: 4_000, maxMs: 7_000 } } as const
/** 6상품×4 + 가격 3 = 27회. 코드 오류로 폭주하는 것을 막는 안전 상한(정상 실행의 2배 이상) */
export const YBTOUR_CONTENT_SAFETY_HTTP_CAP = 60

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>

export type YbtourContentTickResult = { ran: false; why: 'not_requested' | 'already_claimed' } | { ran: true; report: YbtourContentReport }

function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002'
}

export async function tickRecollect1207YbtourContent(
  db: StateClient,
  makeOps: (httpCalls: () => number) => YbtourContentOps,
  deps?: { fetchImpl?: typeof fetch; swapGlobalFetch?: boolean; sleep?: (ms: number) => Promise<void>; random?: () => number },
  run = RECOLLECT_1207_YBTOUR_CONTENT,
): Promise<YbtourContentTickResult> {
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
    httpCap: YBTOUR_CONTENT_SAFETY_HTTP_CAP,
    gapBySupplier: YBTOUR_CONTENT_GAP,
    ...(deps?.sleep ? { sleep: deps.sleep } : {}),
    ...(deps?.random ? { random: deps.random } : {}),
  })
  const endActive = markRecollect1206Active()
  const swap = deps?.swapGlobalFetch !== false
  const prevGlobal = globalThis.fetch
  if (swap) globalThis.fetch = guard.fetch
  try {
    const report = await runAsRecollect1206Owner(() => runYbtourContent(makeOps(() => guard.callCount()), run.targets, { runId: run.runId, reportKey: run.reportKey, priceCheckCode: run.priceCheckCode }))
    return { ran: true, report }
  } finally {
    if (swap) globalThis.fetch = prevGlobal
    endActive()
    await db.scraperSupplierState.update({ where: { supplierKey: run.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
