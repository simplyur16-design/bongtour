/**
 * 7곳 빈 칸 채우기 서버 실행(요청 행이 있을 때만) — 사장님 2026-12-08 00:37 「그걸왜 니가하냐고 서버로하게해야지」.
 * 요청 행 `register-supplier7-fill-1208:request`(lastStartedAt) → 실행 행 `…:run` 선점. **새 요청이면 언제든 다시 돈다**(이전 실행이 끝났을 때, 평생 1번 아님).
 * 배포로 죽은 실행은 되찾아 이어서 돈다(lib/scraper-state-stale-reclaim.ts; 빈 칸만 채우므로 이어 돌아도 중복 쓰기 0).
 * 읽는 곳: DB(Product·ProductDeparture·ItineraryDay·Fit 일차)·NCloud 비공개 저장소의 이미 저장된 원문. 공급사 요청 0(이 경로에 네트워크 호출 코드 없음).
 * 쓰기 전 상품별 백업: NCloud 비공개 `supplier7-fill-1208/<run시각>/backup/<productId>.json`.
 * 결과 표: `…/table.md`·`table.json`, 상품별 결과 `…/results.json`, 진행·최종 보고 `…/report.json`.
 * 공개 상세 캐시는 비우지 않는다(표의 '캐시 오래됨' 건수만 센다).
 * REGRESSION-FREEZE[register-supplier7-fill-1208]: manifest
 */
import type { PrismaClient } from '@prisma/client'
import { reclaimStaleRun } from '@/lib/scraper-state-stale-reclaim'
import { runSupplier7Fill, renderSupplier7TableMd, SUPPLIER7, type FillProduct, type Supplier7, type Supplier7Deps, type ProductResult, type Supplier7Table } from '@/lib/register-supplier7-fill'
import { normalizeSupplier7Raw, SUPPLIER7_ADAPTERS } from '@/lib/register-supplier7-raw'

export const SUPPLIER7_FILL_1208 = { requestKey: 'register-supplier7-fill-1208:request', runKey: 'register-supplier7-fill-1208:run', prefix: 'supplier7-fill-1208' }

export function liveSupplier7Deps(prisma: PrismaClient, put: (key: string, v: unknown) => Promise<unknown>): Supplier7Deps {
  const select = {
    id: true,
    originSource: true,
    originCode: true,
    originUrl: true,
    registrationStatus: true,
    travelScope: true,
    listingKind: true,
    productType: true,
    title: true,
    originalTitle: true,
    rawTitle: true,
    country: true,
    primaryDestination: true,
    destination: true,
    airline: true,
    duration: true,
    includedText: true,
    excludedText: true,
    hotelSummaryRaw: true,
    hotelSummaryText: true,
    shoppingCount: true,
    shoppingItems: true,
    tripNights: true,
    tripDays: true,
    optionalToursStructured: true,
    highlightPointsRaw: true,
    highlightPoints: true,
    schedule: true,
    rawMeta: true,
    flightAdminJson: true,
    departureAirportLabel: true,
    localDepartureTag: true,
    publicDetailPayloadBuiltAt: true,
    departures: {
      select: { departureDate: true, carrierName: true, outboundDepartureAirport: true, outboundFlightNo: true, meetingInfoRaw: true, meetingPointRaw: true, boardingPlace: true, departureTimeText: true, transportSegmentRaw: true, outboundDepartureAt: true, outboundArrivalAt: true, inboundDepartureAt: true, inboundArrivalAt: true },
      orderBy: { departureDate: 'desc' as const },
      take: 500,
    },
    itineraryDays: { select: { day: true, summaryTextRaw: true, city: true, hotelText: true }, orderBy: { day: 'asc' as const } },
    fitMaster: { select: { days: { select: { dayNumber: true, title: true, summary: true }, orderBy: { dayNumber: 'asc' as const } } } },
  }
  return {
    async listProducts() {
      return prisma.product.findMany({
        where: { originSource: { in: [...SUPPLIER7] }, registrationStatus: { in: ['registered', 'pending', 'pre_photo_blocked'] }, travelScope: 'overseas' },
        select: { id: true, originSource: true, originCode: true, registrationStatus: true },
        orderBy: [{ originSource: 'asc' }, { originCode: 'asc' }],
      })
    },
    async loadProduct(id) {
      const r = await prisma.product.findUnique({ where: { id }, select })
      if (!r) return null
      const { fitMaster, ...rest } = r
      return { ...rest, fitDays: fitMaster?.days ?? [] } as FillProduct
    },
    async listRaw(supplier: Supplier7) {
      const { listStorageObjectKeysRecursive } = await import('@/lib/object-storage')
      const { objects } = await listStorageObjectKeysRecursive({ prefix: `${supplier}/` })
      const byCode = new Map<string, Array<{ key: string; at: string }>>()
      for (const o of objects) {
        const parts = o.objectKey.split('/')
        if (parts.length < 3 || !parts[2]!.endsWith('.json')) continue
        const arr = byCode.get(parts[1]!) ?? []
        arr.push({ key: o.objectKey, at: o.updated_at ?? '' })
        byCode.set(parts[1]!, arr)
      }
      return new Map([...byCode.entries()].map(([code, arr]) => [code, arr.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).map((x) => x.key)]))
    },
    async readRaw(key) {
      const { readStorageObject } = await import('@/lib/object-storage')
      return JSON.parse((await readStorageObject(key)).toString('utf8')) as unknown
    },
    hasAdapter: (s) => SUPPLIER7_ADAPTERS.has(s),
    normalizeRaw: normalizeSupplier7Raw,
    async backup(productId, data) {
      await put(`backup/${productId}.json`, data)
    },
    async write(productId, expectedSchedule, data) {
      const r = await prisma.product.updateMany({ where: { id: productId, schedule: expectedSchedule }, data: data as never })
      return r.count
    },
    now: () => new Date(),
  }
}

export type Supplier7TickResult = { ran: false; why: string } | { ran: true; prefix: string; table: Supplier7Table; products: number; errors: number }

export async function tickSupplier7Fill1208(prisma: PrismaClient): Promise<Supplier7TickResult> {
  const k = SUPPLIER7_FILL_1208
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
    const deps = liveSupplier7Deps(prisma, put)
    const { results, table, errors } = await runSupplier7Fill(deps, {
      onProgress: async (rs: ProductResult[], total: number) => {
        await put('report.json', { runAt, finished: false, done: rs.length, total })
      },
    })
    await put('table.json', table)
    await put('table.md', renderSupplier7TableMd(table, { runAt }))
    await put('results.json', results.map(({ before, after, ...r }) => ({ ...r, blankBefore: { ...before, dayItems: before.dayItems.length, dayHotel: before.dayHotel.length, dayMeal: before.dayMeal.length }, blankAfter: { ...after, dayItems: after.dayItems.length, dayHotel: after.dayHotel.length, dayMeal: after.dayMeal.length } })))
    await put('report.json', { runAt, finished: true, products: results.length, errors })
    return { ran: true, prefix, table, products: results.length, errors }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: k.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
