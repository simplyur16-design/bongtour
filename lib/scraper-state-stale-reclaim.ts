/**
 * 배포(프로세스 교체)로 죽은 실행 행 되찾기 — 사장님 2026-12-08 00:16 「지금 도는 Gemini 생성 멈추지 말고」.
 * 실행 행이 끝나지 않았는데(lastFinishedAt null) 시작 시각이 이 프로세스 시작보다 앞서고, 이 프로세스가 뜬 지 5분이 지났으면
 * (배포 겹침 시간 동안 옛 프로세스가 아직 돌 수 있으니 기다림) 옛 프로세스의 실행은 죽은 것으로 보고 같은 시작 시각 조건으로 원자적으로 되찾는다.
 * 동시 실행 0 은 그대로(되찾기는 updateMany 조건 1건만 성공).
 * REGRESSION-FREEZE[scraper-state-stale-reclaim-1208]: 프로세스 시작 이전·5분 경과·원자적 — manifest
 */
import type { PrismaClient } from '@prisma/client'

export const PROCESS_STARTED_AT = new Date(Date.now() - Math.round(process.uptime() * 1000))
export const STALE_RECLAIM_MIN_UPTIME_MS = 5 * 60_000

type Row = { lastStartedAt: Date | null; lastFinishedAt: Date | null }

export function isStaleRunRow(prev: Row | null | undefined, now: Date, processStartedAt: Date = PROCESS_STARTED_AT): boolean {
  if (!prev || prev.lastFinishedAt || !prev.lastStartedAt) return false
  if (now.getTime() - processStartedAt.getTime() < STALE_RECLAIM_MIN_UPTIME_MS) return false
  return prev.lastStartedAt.getTime() < processStartedAt.getTime()
}

export async function reclaimStaleRun(prisma: Pick<PrismaClient, 'scraperSupplierState'>, runKey: string, prev: Row | null | undefined, now: Date): Promise<boolean> {
  if (!isStaleRunRow(prev, now)) return false
  const c = await prisma.scraperSupplierState.updateMany({
    where: { supplierKey: runKey, lastFinishedAt: null, lastStartedAt: prev!.lastStartedAt },
    data: { lastStartedAt: now },
  })
  return c.count === 1
}
