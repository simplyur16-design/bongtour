/**
 * 재수집 3차(1206c) — 한진 39건을 화면 방식으로. 봉실장 23:15 결정(사장님 22:37 「한진은 API가 안될거야 화면녹화형으로 변경해」,
 * 22:19 「계속해서 완료될때까지해라」): 배포 SUCCESS 뒤 **한진 1건만** 먼저 화면 수집 → 성공이면 비교표 → 나머지 38건.
 * - 1206c-hanjin1: 1차(1206) 보고서에서 not_run 이었던 한진 39건 중 첫 1건(KW41B17). 달력 첫 달 칸·카드·일정까지 남겨
 *   비교표(출발일 수·성인/아동/유아·상태·항공)를 만들 원문을 저장한다.
 * - 1206c-hanjin-rest: 나머지 38건(항공용 상세 화면만). **hanjin1 실행이 끝난(lastFinishedAt) 뒤에만** 돈다.
 * - 1차에서 written 이었던 KW41B10, error 였던 KW41B71 은 지시 건수(39 = 1+38)에 없어 넣지 않는다.
 * - 각 키는 1206b 와 같은 1회 플래그: 요청 행 `…:request` → 실행 행 `…:run` 선점(평생 1번).
 * - 화면 막힘(403·429·5xx·차단 페이지·메인 넘어감·빈 화면)은 즉시 정지, 그 화면 HTML·스크린샷은 hanjintour-screen-block/<코드>/<시각>.html·.png
 *   (보고서 rows[].rawKeys 에 경로). 재시도·회피 없음. 동작 간격 4~7초·시간당 300(닿으면 대기)·동시 1·고정 UA 는 lib/hanjintour-screen/guard.ts.
 * - 횟수 상한으로 멈추지 않는다(HTTP 상한 없음).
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

/** 1차(1206) 22:30 실행에서 이미 처리된 한진 2건(written KW41B10, error KW41B71) — 1206c 39건에서 뺀다 */
export const RECOLLECT_1206C_HANJIN_DONE_IN_1206 = ['KW41B10', 'KW41B71'] as const

export const RECOLLECT_1206C_HANJIN_TARGETS: readonly RecollectTarget[] = RECOLLECT_1206_TARGETS.filter(
  (t) => t.supplier === 'hanjintour' && !(RECOLLECT_1206C_HANJIN_DONE_IN_1206 as readonly string[]).includes(t.code),
)

export type HanjinScreenScope = { months: number; schedule: boolean; /** 달력에서 누를 출발일 수 상한(1건 시험은 3) */ maxDateClicks?: number }

export type Recollect1206cRun = {
  runId: string
  requestKey: string
  runKey: string
  reportKey: string
  targets: readonly RecollectTarget[]
  screen: HanjinScreenScope
  /** 이 실행 행이 끝나야 돈다 */
  requiresFinishedRunKey: string | null
}

const mk = (
  runId: string,
  targets: readonly RecollectTarget[],
  screen: HanjinScreenScope,
  requiresFinishedRunKey: string | null,
): Recollect1206cRun => ({
  runId,
  requestKey: `${runId}:request`,
  runKey: `${runId}:run`,
  reportKey: `${runId}/report.json`,
  targets,
  screen,
  requiresFinishedRunKey,
})

export const RECOLLECT_1206C_HANJIN1 = mk(
  'parse2-recollect-1206c-hanjin1',
  RECOLLECT_1206C_HANJIN_TARGETS.slice(0, 1),
  { months: 1, schedule: true, maxDateClicks: 3 },
  null,
)
/**
 * 1차 1건 시험(hanjin1)은 12/7 01:40 서버 실행에서 '출발일 변경' 누르기가 순번 밀림(슬라이더 버튼을 누름)으로 실패해 달력·카드를 못 읽었다.
 * 누르기를 요소 핸들 방식으로 고친 뒤 같은 1건을 새 실행 키로 한 번 더 한다(hanjin1 키는 평생 1번이라 재사용 불가). 출발일 최대 3개.
 */
export const RECOLLECT_1206C_HANJIN1B = mk(
  'parse2-recollect-1206c-hanjin1b',
  RECOLLECT_1206C_HANJIN_TARGETS.slice(0, 1),
  { months: 1, schedule: true, maxDateClicks: 3 },
  null,
)
export const RECOLLECT_1206C_HANJIN_REST = mk(
  'parse2-recollect-1206c-hanjin-rest',
  RECOLLECT_1206C_HANJIN_TARGETS.slice(1),
  { months: 0, schedule: false },
  RECOLLECT_1206C_HANJIN1.runKey,
)

/** 승인 간격 한진 4~7초·시간당 300(브라우저 동작은 lib/hanjintour-screen/guard.ts 가 같은 값으로 따로 지킨다) */
export const RECOLLECT_1206C_GAP_BY_SUPPLIER = { hanjintour: { minMs: 4_000, maxMs: 7_000 } }
export const RECOLLECT_1206C_HOURLY_CAP_BY_SUPPLIER = { hanjintour: 300 }

type StateClient = Pick<PrismaClient, 'scraperSupplierState'>

export type Recollect1206cTickResult =
  | { ran: false; why: 'not_requested' | 'already_claimed' | 'waiting_previous_run' }
  | { ran: true; report: RecollectReport }

function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002'
}

export async function tickRecollect1206c(
  run: Recollect1206cRun,
  db: StateClient,
  opsFactory: (screen: HanjinScreenScope) => RecollectOps,
  deps?: { fetchImpl?: typeof fetch; swapGlobalFetch?: boolean; sleep?: (ms: number) => Promise<void>; random?: () => number },
): Promise<Recollect1206cTickResult> {
  const req = await db.scraperSupplierState.findUnique({ where: { supplierKey: run.requestKey } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  if (run.requiresFinishedRunKey) {
    const prev = await db.scraperSupplierState.findUnique({ where: { supplierKey: run.requiresFinishedRunKey } })
    if (!prev?.lastFinishedAt) return { ran: false, why: 'waiting_previous_run' }
  }
  const done = await db.scraperSupplierState.findUnique({ where: { supplierKey: run.runKey } })
  if (done) return { ran: false, why: 'already_claimed' }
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
    httpCap: Number.POSITIVE_INFINITY,
    gapBySupplier: RECOLLECT_1206C_GAP_BY_SUPPLIER,
    hourlyCapBySupplier: RECOLLECT_1206C_HOURLY_CAP_BY_SUPPLIER,
    ...(deps?.sleep ? { sleep: deps.sleep } : {}),
    ...(deps?.random ? { random: deps.random } : {}),
  })
  const endActive = markRecollect1206Active()
  const swap = deps?.swapGlobalFetch !== false
  const prevGlobal = globalThis.fetch
  if (swap) globalThis.fetch = guard.fetch
  try {
    const report = await runAsRecollect1206Owner(() =>
      runRecollect1206(opsFactory(run.screen), guard, run.targets, {
        runId: run.runId,
        reportKey: run.reportKey,
        perSupplierStop: true,
      }),
    )
    return { ran: true, report }
  } finally {
    if (swap) globalThis.fetch = prevGlobal
    endActive()
    await db.scraperSupplierState.update({ where: { supplierKey: run.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
