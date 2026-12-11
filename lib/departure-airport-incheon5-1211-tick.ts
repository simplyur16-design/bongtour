/**
 * 출발공항 충돌 5개 → 인천 서버 실행(요청 행이 있을 때만, 한 번) — lib/departure-airport-incheon5-1211.ts.
 * 5분 확인은 lib/instrumentation-supplier7-fill-cron.ts. 요청 행이 없으면 DB 조회 1번으로 끝.
 * REGRESSION-FREEZE[departure-airport-incheon5-1211]: manifest
 */
import type { PrismaClient } from '@prisma/client'
import { DEPARTURE_AIRPORT_INCHEON5_1211, runIncheon5, type Incheon5Result, type Incheon5Row } from '@/lib/departure-airport-incheon5-1211'

export type Incheon5TickResult = { ran: false; why: string } | { ran: true; prefix: string; result: Incheon5Result }

export async function tickDepartureAirportIncheon5(prisma: PrismaClient): Promise<Incheon5TickResult> {
  const k = DEPARTURE_AIRPORT_INCHEON5_1211
  const req = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: k.requestKey } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  const now = new Date()
  const prev = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: k.runKey } })
  if (!prev) {
    try {
      await prisma.scraperSupplierState.create({ data: { supplierKey: k.runKey, lastStartedAt: now } })
    } catch {
      return { ran: false, why: 'already_claimed' }
    }
  } else {
    const c = await prisma.scraperSupplierState.updateMany({
      where: { supplierKey: k.runKey, lastFinishedAt: { not: null }, lastStartedAt: { lt: req.lastStartedAt } },
      data: { lastStartedAt: now, lastFinishedAt: null },
    })
    if (c.count !== 1) return { ran: false, why: 'already_ran' }
  }
  const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
  const prefix = `${k.prefix}/${now.toISOString().replace(/[:.]/g, '-')}`
  const put = async (key: string, v: unknown) => {
    await uploadStorageObjectPrivate({
      objectKey: `${prefix}/${key}`,
      body: Buffer.from(JSON.stringify(v), 'utf8'),
      contentType: 'application/json; charset=utf-8',
    })
  }
  try {
    const result = await runIncheon5({
      async load(ids) {
        return (await prisma.product.findMany({
          where: { id: { in: ids } },
          select: { id: true, departureAirportLabel: true, localDepartureTag: true, rawMeta: true },
        })) as Incheon5Row[]
      },
      backup: (id, data) => put(`backup/${id}.json`, data),
      async writeAll(items) {
        return prisma.$transaction(async (tx) => {
          let n = 0
          for (const it of items) {
            const r = await tx.product.updateMany({
              where: { id: it.id, departureAirportLabel: it.fromLabel },
              data: { departureAirportLabel: 'incheon', localDepartureTag: [] },
            })
            n += r.count
          }
          // 쓴 행 수가 5가 아니면 트랜잭션 전체를 되돌린다
          if (n !== items.length || n !== 5) throw new Error(`departure_airport_incheon5_count_mismatch:${n}`)
          return n
        })
      },
      put,
    })
    await put('result.json', {
      runAt: now.toISOString(),
      status: result.status,
      written: result.written,
      checks: result.checks,
      after: result.status === 'written' ? result.after.map((r) => ({ id: r.id, departureAirportLabel: r.departureAirportLabel, localDepartureTag: r.localDepartureTag })) : null,
      error: 'error' in result ? (result.error ?? null) : null,
    })
    return { ran: true, prefix, result }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: k.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
