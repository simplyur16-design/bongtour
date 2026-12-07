/**
 * 교원이지 내용 수집 트리거 — 요청 행 `parse2-recollect-1207-kyowontour-content2:request` 가 생기면 5분 안에(워커 크론) 한 번 시작한다.
 * 실행 행 `…:run` 선점은 평생 1번. 이 실행이 쓰는 DB 는 `…:run` 행(시작·끝 표시)뿐. 상품·출발·가격 칸 쓰기 0.
 * 슬롯 5개(지역·유형이 겹치지 않게, 1개는 자유일정=에어텔)에서 아직 등록 안 된 상품을 1개씩 고른다. 가격 확인은 1상품의 미래 출발 최대 3개.
 * 공급사 요청은 가드(동시 1·5~8초·고정 UA·403/429/5xx/빈 응답 즉시 정지)를 거친다. 실행 중 정기 공급사 작업은 미룬다(active-1206.ts).
 */
import type { PrismaClient } from '@prisma/client'
import { createRecollectGuard } from '@/lib/parse2/recollect/guard'
import { isRecollect1206OwnerContext, markRecollect1206Active, runAsRecollect1206Owner, waitRecollect1206End } from '@/lib/parse2/recollect/active-1206'
import { runKyowonContent, type KyowonContentOps, type KyowonContentReport, type KyowonSlot } from '@/lib/parse2/recollect/run-1207-kyowontour-content'

export const RECOLLECT_1207_KYOWONTOUR_CONTENT_ID = 'parse2-recollect-1207-kyowontour-content2'

/** 지역·유형이 겹치지 않는 슬롯 5개(검색어 = 사이트 해외여행 메가메뉴 나라 글자). 자유일정 1개는 FIT 메뉴 */
export const KYOWONTOUR_CONTENT_SLOTS: readonly KyowonSlot[] = [
  { id: 'kyowon-1207-eu-spain', searchWord: '스페인', kind: 'package' },
  { id: 'kyowon-1207-sea-vietnam', searchWord: '베트남', kind: 'package' },
  { id: 'kyowon-1207-jp', searchWord: '일본', kind: 'package' },
  { id: 'kyowon-1207-oceania-aus', searchWord: '호주', kind: 'package' },
  { id: 'kyowon-1207-free-thailand', searchWord: '태국', kind: 'air_hotel_free' },
]

export const RECOLLECT_1207_KYOWONTOUR_CONTENT = {
  runId: RECOLLECT_1207_KYOWONTOUR_CONTENT_ID,
  requestKey: `${RECOLLECT_1207_KYOWONTOUR_CONTENT_ID}:request`,
  runKey: `${RECOLLECT_1207_KYOWONTOUR_CONTENT_ID}:run`,
  reportKey: `${RECOLLECT_1207_KYOWONTOUR_CONTENT_ID}/report.json`,
  slots: KYOWONTOUR_CONTENT_SLOTS,
}

/** 승인 간격: 교원 5~8초(봉실장 05:13) */
export const KYOWONTOUR_CONTENT_GAP = { kyowontour: { minMs: 5_000, maxMs: 8_000 } } as const
/** 5상품×2 + 가격 1+3(다음 달 시드 +1) = 15회 이내. 코드 오류로 폭주하는 것을 막는 안전 상한(정상 실행의 2배 이상) */
export const KYOWONTOUR_CONTENT_SAFETY_HTTP_CAP = 40

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>

export type KyowonContentTickResult = { ran: false; why: 'not_requested' | 'already_claimed' } | { ran: true; report: KyowonContentReport }

function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002'
}

export async function tickRecollect1207KyowontourContent(
  db: StateClient,
  makeOps: (httpCalls: () => number) => KyowonContentOps,
  deps?: { fetchImpl?: typeof fetch; swapGlobalFetch?: boolean; sleep?: (ms: number) => Promise<void>; random?: () => number },
  run = RECOLLECT_1207_KYOWONTOUR_CONTENT,
): Promise<KyowonContentTickResult> {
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
    httpCap: KYOWONTOUR_CONTENT_SAFETY_HTTP_CAP,
    gapBySupplier: KYOWONTOUR_CONTENT_GAP,
    ...(deps?.sleep ? { sleep: deps.sleep } : {}),
    ...(deps?.random ? { random: deps.random } : {}),
  })
  const endActive = markRecollect1206Active()
  const swap = deps?.swapGlobalFetch !== false
  const prevGlobal = globalThis.fetch
  if (swap) globalThis.fetch = guard.fetch
  try {
    const report = await runAsRecollect1206Owner(() => runKyowonContent(makeOps(() => guard.callCount()), run.slots, { runId: run.runId, reportKey: run.reportKey }))
    return { ran: true, report }
  } finally {
    if (swap) globalThis.fetch = prevGlobal
    endActive()
    await db.scraperSupplierState.update({ where: { supplierKey: run.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
