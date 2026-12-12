/**
 * 필리핀 상품 저장값 고치기 서버 실행(요청 행이 있을 때만, 한 번) — lib/ph-datafix-1212.ts.
 * 5분 확인은 lib/instrumentation-supplier7-fill-cron.ts. 요청 행이 없으면 DB 조회 1번으로 끝.
 * REGRESSION-FREEZE[ph-datafix-1212]: manifest
 */
import type { PrismaClient } from '@prisma/client'
import { PH_DATAFIX_1212, runDatafix, type DatafixResult } from '@/lib/ph-datafix-1212'

export type DatafixTickResult = { ran: false; why: string } | { ran: true; prefix: string; result: DatafixResult }

export async function tickPhDatafix1212(prisma: PrismaClient): Promise<DatafixTickResult> {
  const k = PH_DATAFIX_1212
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
  const productIds = [...new Set([...k.airport.map((a) => a.id), ...k.schedule.map((s) => s.id)])]
  const dayOps = [...k.itineraryCity, ...k.itinerarySummary, ...k.itineraryText]
  const dayProductIds = [...new Set(dayOps.map((c) => c.productId))]
  const dayNums = [...new Set(dayOps.map((c) => c.day))]
  try {
    const result = await runDatafix({
      async load() {
        const ps = await prisma.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, departureAirportLabel: true, localDepartureTag: true, schedule: true },
        })
        const deps = await prisma.productDeparture.findMany({
          where: { productId: { in: k.airport.map((a) => a.id) } },
          select: { productId: true, outboundDepartureAirport: true },
        })
        const days = await prisma.itineraryDay.findMany({
          where: { productId: { in: dayProductIds }, day: { in: dayNums } },
          select: { productId: true, day: true, city: true, summaryTextRaw: true, rawBlock: true, heroImageBundle: true },
        })
        return {
          products: ps.map((p) => ({
            id: p.id,
            departureAirportLabel: p.departureAirportLabel,
            localDepartureTag: p.localDepartureTag ?? [],
            schedule: p.schedule,
            departureAirports: deps.filter((d) => d.productId === p.id).map((d) => d.outboundDepartureAirport),
          })),
          days,
        }
      },
      async backupAll() {
        // 대상 행 전체(전 칸) — 상품별 1파일, 일차 행은 상품별 1파일
        for (const id of productIds) {
          const full = await prisma.product.findUnique({ where: { id } })
          if (!full) throw new Error(`backup_not_found:${id}`)
          await put(`backup/product/${id}.json`, full)
        }
        for (const productId of dayProductIds) {
          const rows = await prisma.itineraryDay.findMany({ where: { productId, day: { in: dayNums } } })
          await put(`backup/itineraryDay/${productId}.json`, rows)
        }
      },
      async writeAll(writes) {
        return prisma.$transaction(async (tx) => {
          let product = 0
          let itineraryDay = 0
          for (const w of writes) {
            if (w.kind === 'airport') {
              const r = await tx.product.updateMany({
                where: { id: w.id, departureAirportLabel: null },
                data: { departureAirportLabel: 'incheon' },
              })
              product += r.count
            } else if (w.kind === 'schedule') {
              const r = await tx.product.updateMany({ where: { id: w.id, schedule: w.fromSchedule }, data: { schedule: w.toSchedule } })
              product += r.count
            } else if (w.kind === 'itineraryCity') {
              const r = await tx.itineraryDay.updateMany({
                where: { productId: w.productId, day: w.day, city: w.from },
                data: { city: w.to },
              })
              itineraryDay += r.count
            } else if (w.kind === 'itineraryText') {
              // rawBlock·heroImageBundle — 지금 값이 확인한 옛 값과 정확히 같을 때만, 공지 글자만 뺀 값으로
              const r =
                w.field === 'rawBlock'
                  ? await tx.itineraryDay.updateMany({ where: { productId: w.productId, day: w.day, rawBlock: w.from }, data: { rawBlock: w.to } })
                  : await tx.itineraryDay.updateMany({ where: { productId: w.productId, day: w.day, heroImageBundle: w.from }, data: { heroImageBundle: w.to } })
              itineraryDay += r.count
            } else {
              // 1일차 설명(summaryTextRaw) — 지금 값이 정해 둔 옛 값과 정확히 같을 때만
              const r = await tx.itineraryDay.updateMany({
                where: { productId: w.productId, day: w.day, summaryTextRaw: w.from },
                data: { summaryTextRaw: w.to },
              })
              itineraryDay += r.count
            }
          }
          // 쓴 행 수가 계획과 다르면 트랜잭션 전체를 되돌린다
          if (product !== k.plannedProductRows || itineraryDay !== k.plannedItineraryRows) {
            throw new Error(`ph_datafix_1212_count_mismatch:${product}+${itineraryDay}`)
          }
          return { product, itineraryDay }
        })
      },
    })
    await put('result.json', {
      runAt: now.toISOString(),
      status: result.status,
      written: result.written,
      planned: { product: k.plannedProductRows, itineraryDay: k.plannedItineraryRows },
      counts: result.status === 'written' ? result.counts : null,
      checks: result.checks,
      after: result.status === 'written' ? result.after : null,
      error: 'error' in result ? (result.error ?? null) : null,
    })
    return { ran: true, prefix, result }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: k.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
