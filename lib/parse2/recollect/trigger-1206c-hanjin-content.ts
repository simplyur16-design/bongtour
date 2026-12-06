/**
 * 한진 내용 전용 수집 트리거 — 요청 행 `parse2-recollect-1206c-hanjin-content:request` 가 생기면 5분 안에(워커 크론) 한 번 시작한다.
 * 실행 행 `…:run` 선점은 평생 1번(이미 있으면 already_claimed). 한진 1건(1206c-hanjin1) 실행이 끝난(lastFinishedAt) 뒤에만 돈다(순서: 1건 → 내용 38).
 * 이 실행이 쓰는 DB 는 `…:run` 행(시작·끝 표시)뿐. 상품·출발·가격 칸 쓰기 0. 대상은 코드에 고정한 등록 대기 샘플 5건(KW41B17 제외, 38건 전부 받지 않음).
 * 실행 중에는 정기 공급사 작업을 미룬다(active-1206.ts markRecollect1206Active · isRecollect1206Active 의 내용 실행 행).
 */
import type { PrismaClient } from '@prisma/client'
import { markRecollect1206Active } from '@/lib/parse2/recollect/active-1206'
import { runHanjinContent, type HanjinContentOps, type HanjinContentReport, type HanjinContentTarget } from '@/lib/parse2/recollect/run-1206c-hanjin-content'
import { RECOLLECT_1206C_HANJIN1, RECOLLECT_1206C_HANJIN_REST } from '@/lib/parse2/recollect/trigger-1206c-hanjin'

/** content4 는 2026-12-07 04:33 메인 화면에서 nav.gnb 를 못 찾고(element_missing) 첫 상품에서 멈춘 채 닫혀 다시 못 쓴다 → 단계별 시각 기록 + 같은 화면 추가 대기 조건 보완한 일회용 키 content5.
 * content3 는 2026-12-07 03:55 dspCtgNo 없는 직접 진입이 한진 페이지 흐름에서 메인으로 돌려보내져(detail_not_rendered) 첫 상품에서 멈춘 채 닫혀 다시 못 쓴다 → 메인→목록→상세 경로를 되살린 일회용 키 content4.
 * content2 는 2026-12-07 03:25 메인 화면 앱이 안 그려져(empty_screen) 첫 상품에서 멈춘 채 실행 행이 닫혀 다시 못 쓴다 → 같은 대상 5개로 일회용 키 content3 */
export const RECOLLECT_1206C_HANJIN_CONTENT_ID = 'parse2-recollect-1206c-hanjin-content5'
/** 프랑스(패키지) · 스위스(패키지) · 이탈리아 돌로미티(테마여행) · 다뉴브 크루즈(독일/오스트리아/슬로바키아/헝가리) · 크로아티아 발칸(패키지) — 전부 등록 대기, 실행 때 DB 상태가 registered 면 건너뜀 */
export const HANJIN_CONTENT_SAMPLE_CODES: readonly string[] = ['KW41C10', 'KW41285', 'KW41B02', 'KW42678', 'KW42693']

export const RECOLLECT_1206C_HANJIN_CONTENT = {
  runId: RECOLLECT_1206C_HANJIN_CONTENT_ID,
  requestKey: `${RECOLLECT_1206C_HANJIN_CONTENT_ID}:request`,
  runKey: `${RECOLLECT_1206C_HANJIN_CONTENT_ID}:run`,
  reportKey: `${RECOLLECT_1206C_HANJIN_CONTENT_ID}/report.json`,
  /** 등록 대기 5개 샘플(사장님 01:06 「몇개 샘플링으로」 — 지역·유형이 겹치지 않게). 1건 시험 KW41B17 은 hanjin1 에서 함. 38건 전부 받지 않는다. */
  targets: RECOLLECT_1206C_HANJIN_REST.targets.filter((t) => HANJIN_CONTENT_SAMPLE_CODES.includes(t.code)) as readonly HanjinContentTarget[],
  requiresFinishedRunKey: RECOLLECT_1206C_HANJIN1.runKey,
}

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>

export type HanjinContentTickResult =
  | { ran: false; why: 'not_requested' | 'already_claimed' | 'waiting_previous_run' }
  | { ran: true; report: HanjinContentReport }

function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002'
}

export async function tickRecollect1206cContent(
  db: StateClient,
  makeOps: () => HanjinContentOps & { close?(): Promise<void> },
  run = RECOLLECT_1206C_HANJIN_CONTENT,
): Promise<HanjinContentTickResult> {
  const req = await db.scraperSupplierState.findUnique({ where: { supplierKey: run.requestKey } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  const prev = await db.scraperSupplierState.findUnique({ where: { supplierKey: run.requiresFinishedRunKey } })
  if (!prev?.lastFinishedAt) return { ran: false, why: 'waiting_previous_run' }
  if (await db.scraperSupplierState.findUnique({ where: { supplierKey: run.runKey } })) return { ran: false, why: 'already_claimed' }
  try {
    await db.scraperSupplierState.create({ data: { supplierKey: run.runKey, lastStartedAt: new Date() } })
  } catch (e) {
    if (isUniqueViolation(e)) return { ran: false, why: 'already_claimed' }
    throw e
  }
  const endActive = markRecollect1206Active()
  const ops = makeOps()
  try {
    const report = await runHanjinContent(ops, run.targets, { runId: run.runId, reportKey: run.reportKey })
    return { ran: true, report }
  } finally {
    await ops.close?.().catch(() => undefined)
    endActive()
    await db.scraperSupplierState.update({ where: { supplierKey: run.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
