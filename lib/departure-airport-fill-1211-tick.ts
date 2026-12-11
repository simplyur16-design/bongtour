/**
 * 출발공항 칸 채우기 서버 실행(요청 행이 있을 때만) — 사장님 2026-12-11 19:24 「출발공항 칸 먼저 채우고」.
 * 요청 행 `departure-airport-fill-1211:request`(scraperSupplierState.lastStartedAt) → 실행 행 `…:run` 선점.
 * 배포만으로는 돌지 않는다: 요청 행이 없으면 DB 조회 1번으로 끝(5분 확인은 lib/instrumentation-supplier7-fill-cron.ts).
 * 새 요청(요청 lastStartedAt > 지난 실행 시작)이면 다시 돈다 — 빈 칸만 채우므로 다시 돌아도 이미 채운 상품은 건너뜀.
 * 쓰기 전 상품별 백업: NCloud 비공개 `departure-airport-fill-1211/<run시각>/backup/<productId>.json`.
 * 결과: `…/table.md`·`table.json`·`results.json`·`report.json`, 실행 행 lastFinishedAt.
 * 공개 상세 캐시는 비우지 않는다.
 * REGRESSION-FREEZE[departure-airport-fill-1211]: manifest
 */
import type { PrismaClient } from '@prisma/client'
import { reclaimStaleRun } from '@/lib/scraper-state-stale-reclaim'
import { blankCells, SUPPLIER7, type FillProduct } from '@/lib/register-supplier7-fill'
import { liveSupplier7Deps } from '@/lib/register-supplier7-fill-tick'
import { DEPARTURE_AIRPORT_FILL_1211, renderDepFillTableMd, runDepartureAirportFill, type DepFillDeps, type DepFillTable } from '@/lib/departure-airport-fill-1211'
import { DEPARTURE_CACHE_OTR_LISTING_KIND } from '@/lib/product-departure-cache'

export function liveDepartureAirportFillDeps(prisma: PrismaClient, put: (key: string, v: unknown) => Promise<unknown>): DepFillDeps {
  const s7 = liveSupplier7Deps(prisma, put)
  return {
    async listProducts() {
      const { publicProductWhereClause } = await import('@/lib/product-sales-policy')
      return prisma.product.findMany({
        where: {
          AND: [
            { originSource: { in: [...SUPPLIER7] }, registrationStatus: 'registered', travelScope: 'overseas' },
            { OR: [{ listingKind: null }, { listingKind: { not: DEPARTURE_CACHE_OTR_LISTING_KIND } }] },
            publicProductWhereClause(new Date()),
          ],
        },
        select: { id: true, originSource: true, originCode: true },
        orderBy: [{ originSource: 'asc' }, { originCode: 'asc' }],
      })
    },
    loadProduct: s7.loadProduct,
    listRaw: s7.listRaw,
    readRaw: s7.readRaw,
    hasAdapter: s7.hasAdapter,
    normalizeRaw: s7.normalizeRaw,
    async backup(productId, data) {
      await put(`backup/${productId}.json`, data)
    },
    async write(productId, data) {
      return prisma.$transaction(async (tx) => {
        const cur = await tx.product.findUnique({
          where: { id: productId },
          select: { departureAirportLabel: true, localDepartureTag: true, departures: { select: { outboundDepartureAirport: true } } },
        })
        if (!cur || !blankCells({ ...(cur as unknown as FillProduct), schedule: null }).departureAirport) return 0
        const r = await tx.product.updateMany({
          where: { id: productId, localDepartureTag: { isEmpty: true }, OR: [{ departureAirportLabel: null }, { departureAirportLabel: '' }] },
          data,
        })
        // 쓴 행 수 확인 — 1이 아니면 트랜잭션 전체를 되돌린다
        if (r.count !== 1) throw new Error(`departure_airport_fill_count_mismatch:${r.count}`)
        return r.count
      }).catch((e: unknown) => {
        if (e instanceof Error && e.message.startsWith('departure_airport_fill_count_mismatch')) return 0
        throw e
      })
    },
    now: () => new Date(),
  }
}

export type DepFillTickResult = { ran: false; why: string } | { ran: true; prefix: string; table: DepFillTable; products: number; errors: number }

export async function tickDepartureAirportFill1211(prisma: PrismaClient): Promise<DepFillTickResult> {
  const k = DEPARTURE_AIRPORT_FILL_1211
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
    // 배포로 죽은 실행은 이어서(빈 칸만 채우므로 이어 돌아도 중복 쓰기 0)
    if (c.count !== 1 && !(await reclaimStaleRun(prisma, k.runKey, prev, now))) return { ran: false, why: 'already_claimed' }
  }
  const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
  const prefix = `${k.prefix}/${now.toISOString().replace(/[:.]/g, '-')}`
  const put = (key: string, v: unknown) =>
    uploadStorageObjectPrivate({
      objectKey: `${prefix}/${key}`,
      body: Buffer.from(typeof v === 'string' ? v : JSON.stringify(v), 'utf8'),
      contentType: typeof v === 'string' ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8',
    })
  const runAt = now.toISOString()
  try {
    const deps = liveDepartureAirportFillDeps(prisma, put)
    const { results, table, errors } = await runDepartureAirportFill(deps, {
      onProgress: async (done, total) => {
        await put('report.json', { runAt, finished: false, done, total })
      },
    })
    await put('table.json', table)
    await put('table.md', renderDepFillTableMd(table, { runAt }))
    await put('results.json', results)
    await put('report.json', { runAt, finished: true, products: results.length, errors })
    return { ran: true, prefix, table, products: results.length, errors }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: k.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
