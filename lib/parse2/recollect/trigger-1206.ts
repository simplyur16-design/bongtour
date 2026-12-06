/**
 * 재수집 1회 실행 플래그 (봉실장 21:38 「DB 1회 플래그 방식 OK」).
 * 저장 위치: 기존 ScraperSupplierState 행(상태 저장에 쓰는 기존 패턴: lib/stock-stop-persist.ts·lib/photo-run-state-1129.ts). 스키마 변경 없음.
 * - 요청 행 `parse2-recollect-1206:request` 가 있고 lastStartedAt 이 있으면 "실행 요청됨".
 *   (병합·배포 확인 뒤, 승인을 받고 넣는다. 이 PR 은 행을 넣지 않는다.)
 * - 실행 행 `parse2-recollect-1206:run` 을 create 로 선점한다. 이미 있으면(다른 인스턴스·이전 실행) 절대 다시 돌지 않는다.
 * - 끝나면 실행 행 lastFinishedAt 을 찍고 보고서를 NCloud `parse2-recollect-1206/report.json`(비공개)에 남긴다.
 */
import type { PrismaClient } from '@prisma/client'
import { createRecollectGuard } from '@/lib/parse2/recollect/guard'
import {
  isRecollect1206OwnerContext,
  markRecollect1206Active,
  runAsRecollect1206Owner,
  waitRecollect1206End,
} from '@/lib/parse2/recollect/active-1206'
import { runRecollect1206, RECOLLECT_1206_RUN_ID, type RecollectOps, type RecollectReport } from '@/lib/parse2/recollect/run-1206'

export const RECOLLECT_1206_REQUEST_KEY = `${RECOLLECT_1206_RUN_ID}:request`
export const RECOLLECT_1206_RUN_KEY = `${RECOLLECT_1206_RUN_ID}:run`

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>

export type Recollect1206TickResult =
  | { ran: false; why: 'not_requested' | 'already_claimed' }
  | { ran: true; report: RecollectReport }

function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002'
}

export async function tickRecollect1206(
  db: StateClient,
  opsFactory: () => RecollectOps,
  deps?: { fetchImpl?: typeof fetch; swapGlobalFetch?: boolean },
): Promise<Recollect1206TickResult> {
  const req = await db.scraperSupplierState.findUnique({ where: { supplierKey: RECOLLECT_1206_REQUEST_KEY } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  const done = await db.scraperSupplierState.findUnique({ where: { supplierKey: RECOLLECT_1206_RUN_KEY } })
  if (done) return { ran: false, why: 'already_claimed' }
  try {
    await db.scraperSupplierState.create({ data: { supplierKey: RECOLLECT_1206_RUN_KEY, lastStartedAt: new Date() } })
  } catch (e) {
    if (isUniqueViolation(e)) return { ran: false, why: 'already_claimed' }
    throw e
  }

  const original = deps?.fetchImpl ?? globalThis.fetch.bind(globalThis)
  // 실행 동안 다른 정기 수집은 틱 입구에서 다음 회차로 미루고(active-1206.ts), 이미 나가던 요청은 끝까지 붙잡는다
  const guard = createRecollectGuard({
    fetchImpl: original,
    isOwner: isRecollect1206OwnerContext,
    waitNonOwner: waitRecollect1206End,
  })
  const endActive = markRecollect1206Active()
  const swap = deps?.swapGlobalFetch !== false
  const prevGlobal = globalThis.fetch
  // 하나·모두·참좋은·노랑 수집 함수는 전역 fetch 를 쓴다 — 실행 동안만 공급사 호스트 요청을 guard 로 보낸다(다른 호스트는 그대로 통과).
  if (swap) globalThis.fetch = guard.fetch
  try {
    const report = await runAsRecollect1206Owner(() => runRecollect1206(opsFactory(), guard))
    return { ran: true, report }
  } finally {
    if (swap) globalThis.fetch = prevGlobal
    endActive()
    await db.scraperSupplierState.update({
      where: { supplierKey: RECOLLECT_1206_RUN_KEY },
      data: { lastFinishedAt: new Date() },
    })
  }
}
