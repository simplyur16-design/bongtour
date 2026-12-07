/**
 * 한진 내용 전체 수집(1207) — 사장님 2026-12-07 23:10 「한진 147개 천천히 다시 받아」, 23:33 「한진 147 코드 바꾸고 배포해」.
 * 12/6 화면 방식(run-1206c-hanjin-content + ops-live-1206c-content) 그대로: 브라우저 1개·동시 1·동작 간격 4~7초(guard.ts)·
 * 한진 페이지가 스스로 부른 응답만 저장·달력/날짜 클릭·출발일별 가격 요청 0·403/429/5xx/빈 화면 즉시 정지·재시도 0·DB 상품 칸 쓰기 0.
 * 달라진 점:
 *  - 대상은 코드 고정 5건이 아니라 DB 의 한진 상품 전체(등록 상품 포함, 원문이 이미 있는 3개 제외). evtNo 는 가장 가까운 미래 출발의 공급사 출발 코드.
 *  - 실행 키를 다시 쓸 수 있다: 요청 행(lastStartedAt)이 이전 실행 시작보다 새것이고 이전 실행이 끝났으면 다시 돈다.
 *    이전 실행 보고서에서 이미 저장(saved·saved_partial)된 상품은 건너뛴다(이어 받기).
 *  - 01:45 KST 가 되면 새 상품을 열지 않고 멈춘다. 01:45~05:00 KST 에는 시작하지 않는다(02:00 정기 수집과 안 겹치게).
 * REGRESSION-FREEZE[hanjin-content-all-1207]: 동시 1·가격 0·차단 즉시 정지·01:45 정지·재요청 가능 — manifest
 */
import type { PrismaClient } from '@prisma/client'
import { isStaleRunRow, reclaimStaleRun } from '@/lib/scraper-state-stale-reclaim'
import { markRecollect1206Active } from '@/lib/parse2/recollect/active-1206'
import { runHanjinContent, type HanjinContentOps, type HanjinContentReport, type HanjinContentTarget } from '@/lib/parse2/recollect/run-1206c-hanjin-content'

export const RECOLLECT_1207_HANJIN_ALL_ID = 'parse2-recollect-1207-hanjin-content-all'
export const RECOLLECT_1207_HANJIN_ALL = {
  runId: RECOLLECT_1207_HANJIN_ALL_ID,
  requestKey: `${RECOLLECT_1207_HANJIN_ALL_ID}:request`,
  runKey: `${RECOLLECT_1207_HANJIN_ALL_ID}:run`,
  reportKey: `${RECOLLECT_1207_HANJIN_ALL_ID}/report.json`,
}
/** 저장 원문이 이미 있는 한진 3개(12/6 content 실행분) */
export const HANJIN_ALL_ALREADY_HAVE_RAW: readonly string[] = ['KW41285', 'KW41B17', 'KW42678']

const KST_MS = 9 * 3600_000
/** now 이후 첫 01:45 KST */
export function nextDeadline0145Kst(now: Date): Date {
  const k = new Date(now.getTime() + KST_MS)
  const d = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), 1, 45) - KST_MS
  return new Date(d > now.getTime() ? d : d + 24 * 3600_000)
}
/** 01:45~05:00 KST 에는 시작하지 않는다 */
export function inNoStartWindowKst(now: Date): boolean {
  const k = new Date(now.getTime() + KST_MS)
  const m = k.getUTCHours() * 60 + k.getUTCMinutes()
  return m >= 105 && m < 300
}

type StateRow = { supplierKey: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }
type Deps = {
  findState(key: string): Promise<StateRow | null>
  /** 실행 행 선점: 없으면 만들고, 있으면 (끝났고 시작이 요청보다 이전일 때만) 다시 시작으로 바꾼다. 선점 성공이면 true */
  claimRun(key: string, requestedAt: Date, now: Date): Promise<boolean>
  finishRun(key: string, now: Date): Promise<void>
  loadTargets(): Promise<HanjinContentTarget[]>
  /** 이전 실행 보고서(없으면 null) */
  readPrevReport(): Promise<HanjinContentReport | null>
  /** 죽은 실행 행인지(배포로 프로세스 교체) — 없으면 이어 받기 안 함 */
  isStale?(prev: StateRow, now: Date): boolean
  /** 죽은 실행 행 원자적 되찾기 */
  reclaimStale?(key: string, prev: StateRow, now: Date): Promise<boolean>
}

export type HanjinAllTickResult =
  | { ran: false; why: 'not_requested' | 'already_claimed' | 'no_start_window' | 'no_targets' }
  | { ran: true; report: HanjinContentReport }

export async function tickRecollect1207HanjinAll(
  deps: Deps,
  makeOps: () => HanjinContentOps & { close?(): Promise<void> },
  now: () => Date = () => new Date(),
): Promise<HanjinAllTickResult> {
  const run = RECOLLECT_1207_HANJIN_ALL
  const req = await deps.findState(run.requestKey)
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  if (inNoStartWindowKst(now())) return { ran: false, why: 'no_start_window' }
  const prev = await deps.findState(run.runKey)
  // 배포로 죽은 실행(끝나지 않은 실행 행이 이 프로세스 시작 전 것, 프로세스 5분 경과)은 이어 받는다 — scraper-state-stale-reclaim-1208
  const stale = !!prev && !!deps.isStale?.(prev, now())
  if (!stale && prev && (!prev.lastFinishedAt || (prev.lastStartedAt && prev.lastStartedAt.getTime() >= req.lastStartedAt.getTime()))) {
    return { ran: false, why: 'already_claimed' }
  }
  const prevReport = prev ? await deps.readPrevReport().catch(() => null) : null
  const priorRows = (prevReport?.rows ?? []).filter((r) => r.status === 'saved' || r.status === 'saved_partial')
  const done = new Set(priorRows.map((r) => r.code))
  const targets = (await deps.loadTargets()).filter((t) => !HANJIN_ALL_ALREADY_HAVE_RAW.includes(t.code) && !done.has(t.code))
  if (!targets.length) return { ran: false, why: 'no_targets' }
  const claimed = stale ? await deps.reclaimStale!(run.runKey, prev!, now()) : await deps.claimRun(run.runKey, req.lastStartedAt, now())
  if (!claimed) return { ran: false, why: 'already_claimed' }
  const endActive = markRecollect1206Active()
  const ops = makeOps()
  try {
    const report = await runHanjinContent(ops, targets, {
      runId: run.runId,
      reportKey: run.reportKey,
      allowRegistered: true,
      deadline: nextDeadline0145Kst(now()),
      priorRows,
    })
    return { ran: true, report }
  } finally {
    await ops.close?.().catch(() => undefined)
    endActive()
    await deps.finishRun(run.runKey, now())
  }
}

/** 실제 DB·저장소 연결 */
export function liveHanjinAllDeps(prisma: PrismaClient): Deps {
  return {
    findState: (key) => prisma.scraperSupplierState.findUnique({ where: { supplierKey: key } }),
    async claimRun(key, requestedAt, now) {
      const existing = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: key } })
      if (!existing) {
        try {
          await prisma.scraperSupplierState.create({ data: { supplierKey: key, lastStartedAt: now } })
          return true
        } catch {
          return false
        }
      }
      const r = await prisma.scraperSupplierState.updateMany({
        where: { supplierKey: key, lastFinishedAt: { not: null }, lastStartedAt: { lt: requestedAt } },
        data: { lastStartedAt: now, lastFinishedAt: null },
      })
      return r.count === 1
    },
    async finishRun(key, now) {
      await prisma.scraperSupplierState.update({ where: { supplierKey: key }, data: { lastFinishedAt: now } })
    },
    async loadTargets() {
      const today = new Date(Date.now() - 24 * 3600_000)
      const rows = await prisma.product.findMany({
        where: { originSource: 'hanjintour', registrationStatus: { not: null } },
        select: {
          id: true,
          originCode: true,
          departures: {
            where: { departureDate: { gte: today }, supplierDepartureCodeCandidate: { not: null } },
            select: { departureDate: true, supplierDepartureCodeCandidate: true },
            orderBy: { departureDate: 'asc' },
            take: 1,
          },
        },
        orderBy: { originCode: 'asc' },
      })
      return rows
        .filter((r) => r.departures[0]?.supplierDepartureCodeCandidate)
        .map((r) => ({
          kind: 'hanjin-flight' as const,
          supplier: 'hanjintour' as const,
          code: r.originCode,
          productId: r.id,
          evtNo: String(r.departures[0].supplierDepartureCodeCandidate),
          departureDate: r.departures[0].departureDate.toISOString().slice(0, 10),
        }))
    },
    isStale: (prev, now) => isStaleRunRow(prev, now),
    reclaimStale: (key, prev, now) => reclaimStaleRun(prisma, key, prev, now),
    async readPrevReport() {
      const { readStorageObject } = await import('@/lib/object-storage')
      const buf = await readStorageObject(RECOLLECT_1207_HANJIN_ALL.reportKey)
      return JSON.parse(buf.toString('utf8')) as HanjinContentReport
    },
  }
}
