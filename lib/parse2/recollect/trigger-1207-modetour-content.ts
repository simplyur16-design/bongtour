/**
 * 모두투어 내용 수집 트리거 — 요청 행 `parse2-recollect-1207-modetour-content3:request` 가 생기면 5분 안에(워커 크론) 한 번 시작한다.
 * 실행 행 `…:run` 선점은 평생 1번. 이 실행이 쓰는 DB 는 `…:run` 행(시작·끝 표시)뿐. 상품·출발·가격 칸 쓰기 0.
 * 대상은 코드에 고정한 등록 대기 샘플 5건(실행 때 등록 상태면 건너뜀). 가격 확인은 AHP4017CDDP0SQ 1상품의 미래 출발 최대 3개.
 * 공급사 요청은 가드(동시 1·4~7초·고정 UA·403/429/5xx/빈 응답 즉시 정지)를 거친다. 실행 중 정기 공급사 작업은 미룬다(active-1206.ts).
 */
import type { PrismaClient } from '@prisma/client'
import { createRecollectGuard } from '@/lib/parse2/recollect/guard'
import { isRecollect1206OwnerContext, markRecollect1206Active, runAsRecollect1206Owner, waitRecollect1206End } from '@/lib/parse2/recollect/active-1206'
import { runInApprovedOneOffSupplierJob } from '@/lib/supplier-request-gate'
import { runModetourContent, type ModetourContentOps, type ModetourContentReport, type ModetourContentTarget } from '@/lib/parse2/recollect/run-1207-modetour-content'

export const RECOLLECT_1207_MODETOUR_CONTENT_ID = 'parse2-recollect-1207-modetour-content3'

/** 유럽·일본·동남아(자유일)·홍콩·중국 에어텔 — 전부 등록 대기(실행 때 등록 상태면 건너뜀). 상품 URL 은 저장된 originUrl */
export const MODETOUR_CONTENT_TARGETS: readonly ModetourContentTarget[] = [
  { code: 'EEP333KEPPP0SV', productId: 'cmwtcs49t1mmjqx3agikrhzr5', originUrl: 'https://www.modetour.com/package/114825777' },
  { code: 'BJP4017CCAP0S6', productId: 'cmwp0nf1d00pa15s6g3pw0d9v', originUrl: 'https://www.modetour.com/package/114575821' },
  { code: 'AIA803GAG6P0SI', productId: 'cmwqopo8s032ulkhknlj8qgb2', originUrl: 'https://www.modetour.com/package/114656776' },
  { code: 'AHP4017CDDP0SQ', productId: 'cmwz62nq100aae44lgek8hll0', originUrl: 'https://www.modetour.com/package/114774277' },
  { code: 'CSA201CZN3P0SQ', productId: 'cmwuvkdpo2hhjqx3azekjs1hx', originUrl: 'https://www.modetour.com/package/115055122' },
]
export const MODETOUR_PRICE_CHECK_CODE = 'AHP4017CDDP0SQ'

export const RECOLLECT_1207_MODETOUR_CONTENT = {
  runId: RECOLLECT_1207_MODETOUR_CONTENT_ID,
  requestKey: `${RECOLLECT_1207_MODETOUR_CONTENT_ID}:request`,
  runKey: `${RECOLLECT_1207_MODETOUR_CONTENT_ID}:run`,
  reportKey: `${RECOLLECT_1207_MODETOUR_CONTENT_ID}/report.json`,
  targets: MODETOUR_CONTENT_TARGETS,
  priceCheckCode: MODETOUR_PRICE_CHECK_CODE,
}

/**
 * 출발별 상세 요청 확인(#268 productNo=pId 수정 확인) — 요청 행 `parse2-recollect-1207-modetour-pidcheck:request`. 평생 1번.
 * 내용 수집 없이 AHP4017CDDP0SQ 1상품의 미래 출발 최대 3개: 달력 1회 + pId 상세 1회씩 = 최대 4회. 상품 칸 DB 쓰기 0.
 */
export const RECOLLECT_1207_MODETOUR_PIDCHECK_ID = 'parse2-recollect-1207-modetour-pidcheck'
export const RECOLLECT_1207_MODETOUR_PIDCHECK = {
  runId: RECOLLECT_1207_MODETOUR_PIDCHECK_ID,
  requestKey: `${RECOLLECT_1207_MODETOUR_PIDCHECK_ID}:request`,
  runKey: `${RECOLLECT_1207_MODETOUR_PIDCHECK_ID}:run`,
  reportKey: `${RECOLLECT_1207_MODETOUR_PIDCHECK_ID}/report.json`,
  targets: [] as readonly ModetourContentTarget[],
  priceCheckCode: MODETOUR_PRICE_CHECK_CODE,
  priceTarget: MODETOUR_CONTENT_TARGETS.find((t) => t.code === MODETOUR_PRICE_CHECK_CODE)!,
}

/**
 * cmx6 1건 다시 읽기 — 사장님 2026-12-12 08:55 KST(봉실장 전달) 「재수집 장치에 이 상품 1건 넣고 차단 예외로 허용해서 다시 읽어」.
 * 요청 행 `parse2-recollect-1212-modetour-cmx6:request` 가 있을 때만, 평생 1번. 대상은 SWZQ18KE77(cmx6) 1건, 가격 단계 끔.
 * 간격·동시 1·막히면 정지·재시도 0 은 위 설정 그대로. DB 쓰기는 실행 행뿐(상품 칸 0), 원문은 NCloud 비공개 저장.
 * 공급사 요청 관문(lib/supplier-request-gate.ts SUPPLIER_APPROVED_ONE_OFF_JOBS)이 이 키·이 대상만 예외로 연다.
 */
export const RECOLLECT_1212_MODETOUR_CMX6_ID = 'parse2-recollect-1212-modetour-cmx6'
export const RECOLLECT_1212_MODETOUR_CMX6 = {
  runId: RECOLLECT_1212_MODETOUR_CMX6_ID,
  requestKey: `${RECOLLECT_1212_MODETOUR_CMX6_ID}:request`,
  runKey: `${RECOLLECT_1212_MODETOUR_CMX6_ID}:run`,
  reportKey: `${RECOLLECT_1212_MODETOUR_CMX6_ID}/report.json`,
  targets: [{ code: 'SWZQ18KE77', productId: 'cmx6ohrka1ynkrparrsb2kecs', originUrl: 'https://www.modetour.com/package/111108842' }] as readonly ModetourContentTarget[],
  /** 가격 단계 끔: 대상에 없는 코드 → runModetourContent 가 가격 확인을 하지 않는다 */
  priceCheckCode: '',
}

/** 승인 간격: 모두투어 5~8초(사장님 지시 값) */
export const MODETOUR_CONTENT_GAP = { modetour: { minMs: 5_000, maxMs: 8_000 } } as const
/** 5상품×7 + 가격 1+3 = 39회. 코드 오류로 폭주하는 것을 막는 안전 상한(정상 실행의 2배 이상) */
export const MODETOUR_CONTENT_SAFETY_HTTP_CAP = 80

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>

export type ModetourContentTickResult = { ran: false; why: 'not_requested' | 'already_claimed' } | { ran: true; report: ModetourContentReport }

function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002'
}

export async function tickRecollect1207ModetourContent(
  db: StateClient,
  makeOps: (httpCalls: () => number) => ModetourContentOps,
  deps?: { fetchImpl?: typeof fetch; swapGlobalFetch?: boolean; sleep?: (ms: number) => Promise<void>; random?: () => number },
  run: typeof RECOLLECT_1207_MODETOUR_CONTENT & { priceTarget?: ModetourContentTarget } = RECOLLECT_1207_MODETOUR_CONTENT,
): Promise<ModetourContentTickResult> {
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
    httpCap: MODETOUR_CONTENT_SAFETY_HTTP_CAP,
    gapBySupplier: MODETOUR_CONTENT_GAP,
    ...(deps?.sleep ? { sleep: deps.sleep } : {}),
    ...(deps?.random ? { random: deps.random } : {}),
  })
  const endActive = markRecollect1206Active()
  const swap = deps?.swapGlobalFetch !== false
  const prevGlobal = globalThis.fetch
  if (swap) globalThis.fetch = guard.fetch
  try {
    const go = () => runAsRecollect1206Owner(() => runModetourContent(makeOps(() => guard.callCount()), run.targets, { runId: run.runId, reportKey: run.reportKey, priceCheckCode: run.priceCheckCode, ...(run.priceTarget ? { priceTarget: run.priceTarget } : {}) }))
    // 공급사 요청 관문: 승인 목록의 1회성 작업(cmx6 1건)만 문맥을 연다. 다른 키는 문맥 없이 돌아 공급사 요청이 막힌다.
    const report = run.runId === RECOLLECT_1212_MODETOUR_CMX6_ID ? await runInApprovedOneOffSupplierJob(run, go) : await go()
    return { ran: true, report }
  } finally {
    if (swap) globalThis.fetch = prevGlobal
    endActive()
    await db.scraperSupplierState.update({ where: { supplierKey: run.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
