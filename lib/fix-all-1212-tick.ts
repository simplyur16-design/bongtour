/**
 * fix-all-1212 서버 실행(요청 행이 있을 때만) — lib/fix-all-1212.ts. departure-airport-fill-1211 과 같은 틀.
 * 요청 행 `fix-all-1212:request`(scraperSupplierState.lastStartedAt) → 실행 행 `…:run` 선점. 배포만으로는 돌지 않는다.
 * 요청 행의 lastFinishedAt 이 채워져 있으면 dry-run(쓰기 0)으로만 돈다 — 실제 쓰기는 lastFinishedAt 이 빈 요청 행일 때.
 * 백업: NCloud 비공개 `fix-all-1212/<run시각>/backup/<productId>.json`(삭제 1건은 상품+딸린 행 전부). 결과: table.md·table.json·results.json·report.json.
 * REGRESSION-FREEZE[fix-all-1212]: manifest
 */
import type { PrismaClient } from '@prisma/client'
import { reclaimStaleRun } from '@/lib/scraper-state-stale-reclaim'
import { blankCells, optionalStructuredBlank, SUPPLIER7, type FillProduct } from '@/lib/register-supplier7-fill'
import { liveSupplier7Deps } from '@/lib/register-supplier7-fill-tick'
import { FIX_ALL_1212, renderFixAllTableMd, runFixAll1212, sameTagSet, type FixAllDeps, type FixAllProduct, type FixAllTable } from '@/lib/fix-all-1212'

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export function liveFixAllDeps(prisma: PrismaClient, put: (key: string, v: unknown) => Promise<unknown>): FixAllDeps {
  const s7 = liveSupplier7Deps(prisma, put)
  return {
    async listProducts() {
      return prisma.product.findMany({
        where: { originSource: { in: [...SUPPLIER7] }, travelScope: 'overseas', registrationStatus: { in: ['registered', 'pending', 'pre_photo_blocked', 'auto_unpublished', 'rejected', 'on_hold'] } },
        select: { id: true, originSource: true, originCode: true },
        orderBy: [{ originSource: 'asc' }, { originCode: 'asc' }],
      })
    },
    async loadProduct(id) {
      const p = (await s7.loadProduct(id)) as FillProduct | null
      if (!p) return null
      const x = await prisma.product.findUnique({
        where: { id },
        select: {
          hasOptionalTours: true,
          sportsThemeTag: true,
          countryKey: true,
          cityKey: true,
          countryTags: { select: { countryKey: true, nodeKey: true, groupKey: true, isPrimary: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } },
          cityTags: { select: { cityKey: true, isPrimary: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } },
        },
      })
      return { ...p, hasOptionalTours: x?.hasOptionalTours ?? null, countryKey: x?.countryKey ?? null, cityKey: x?.cityKey ?? null, countryTags: x?.countryTags ?? [], cityTags: x?.cityTags ?? [], sportsThemeTag: x?.sportsThemeTag ?? [] } as FixAllProduct
    },
    listRaw: s7.listRaw,
    async listCities() {
      return prisma.city.findMany({ select: { cityKey: true, countryKey: true, koreanLabel: true } })
    },
    readRaw: s7.readRaw,
    hasAdapter: s7.hasAdapter,
    normalizeRaw: s7.normalizeRaw,
    async backup(productId, data) {
      await put(`backup/${productId}.json`, data)
    },
    async write(p, plan) {
      return prisma
        .$transaction(async (tx) => {
          const cur = await tx.product.findUnique({
            where: { id: p.id },
            select: { sportsThemeTag: true, tripNights: true, optionalToursStructured: true, highlightPointsRaw: true, highlightPoints: true, departureAirportLabel: true, localDepartureTag: true, country: true, countryKey: true, destination: true, primaryDestination: true, cityKey: true, registrationStatus: true, departures: { select: { outboundDepartureAirport: true } } },
          })
          if (!cur) return 0
          // 읽은 뒤 바뀐 칸이 있으면 쓰지 않는다(빈 칸만·덮어쓰기 0)
          const d = plan.data
          if ('tripNights' in d && cur.tripNights != null) return 0
          if ('optionalToursStructured' in d && !sameJson(cur.optionalToursStructured, p.optionalToursStructured ?? null) && !optionalStructuredBlank(cur.optionalToursStructured)) return 0
          if ('highlightPointsRaw' in d && ((cur.highlightPointsRaw ?? '').trim() || (cur.highlightPoints ?? '').trim())) return 0
          if ('departureAirportLabel' in d && !blankCells({ ...(cur as unknown as FillProduct), schedule: null, itineraryDays: [] }).departureAirport) return 0
          if ('countryKey' in d && (cur.country !== p.country || cur.countryKey !== (p.countryKey ?? null))) return 0
          if ('country' in d && String(p.country ?? '').trim() === '' && String(cur.country ?? '').trim() !== '') return 0
          if ('country' in d && (cur.country ?? null) !== (p.country ?? null)) return 0
          if (('destination' in d || 'primaryDestination' in d || 'cityKey' in d) && (cur.destination !== (p.destination ?? null) || cur.primaryDestination !== (p.primaryDestination ?? null) || cur.cityKey !== (p.cityKey ?? null))) return 0
          if ('registrationStatus' in d && cur.registrationStatus !== p.registrationStatus) return 0
          if ('sportsThemeTag' in d && (cur.sportsThemeTag ?? []).length > 0) return 0
          // 나라·도시 태그 교정(FIX_ALL_1212_TAG_FIX 1건): 읽은 뒤 태그가 바뀌었으면 쓰지 않고, 그 상품 태그만 지우고 새로 넣는다(지운 수·넣은 수가 다르면 되돌림)
          if (plan.tags) {
            const [ct, yt] = await Promise.all([
              tx.productCountryTag.findMany({ where: { productId: p.id }, select: { countryKey: true, nodeKey: true, groupKey: true, isPrimary: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } }),
              tx.productCityTag.findMany({ where: { productId: p.id }, select: { cityKey: true, isPrimary: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } }),
            ])
            if (!sameTagSet({ countryTags: ct, cityTags: yt }, plan.tags.before)) return 0
            const dc = await tx.productCountryTag.deleteMany({ where: { productId: p.id } })
            const dy = await tx.productCityTag.deleteMany({ where: { productId: p.id } })
            if (dc.count !== plan.tags.before.countryTags.length || dy.count !== plan.tags.before.cityTags.length) throw new Error('fix_all_count_mismatch:tags_delete')
            const ic = await tx.productCountryTag.createMany({ data: plan.tags.after.countryTags.map((t) => ({ productId: p.id, ...t })) })
            const iy = await tx.productCityTag.createMany({ data: plan.tags.after.cityTags.map((t) => ({ productId: p.id, ...t })) })
            if (ic.count !== plan.tags.after.countryTags.length || iy.count !== plan.tags.after.cityTags.length) throw new Error('fix_all_count_mismatch:tags_insert')
          }
          if (!Object.keys(d).length) return plan.tags ? 1 : 0
          const r = await tx.product.updateMany({
            where: { id: p.id, registrationStatus: p.registrationStatus ?? undefined },
            data: { ...d, ...('registrationStatus' in d ? { autoUnpublishedAt: new Date() } : {}) } as never,
          })
          if (r.count !== 1) throw new Error(`fix_all_count_mismatch:${r.count}`)
          return r.count
        })
        .catch((e: unknown) => {
          if (e instanceof Error && e.message.startsWith('fix_all_count_mismatch')) return 0
          throw e
        })
    },
    async loadForDelete(productId) {
      return prisma.product.findUnique({
        where: { id: productId },
        include: { departures: true, prices: true, itineraries: true, itineraryDays: true, optionalTours: true, countryTags: true, cityTags: true, bongSpots: true, bookings: true, inquiries: true, monthlyCurationItems: true, assetUsageLogs: true },
      })
    },
    async deleteOne(productId, originSource, originCode) {
      return prisma
        .$transaction(async (tx) => {
          const p = await tx.product.findFirst({ where: { id: productId, originSource, originCode }, select: { id: true, _count: { select: { bookings: true, inquiries: true } } } })
          // 예약·문의가 딸린 상품은 지우지 않는다
          if (!p || p._count.bookings > 0 || p._count.inquiries > 0) return 0
          const r = await tx.product.deleteMany({ where: { id: productId, originSource, originCode } })
          if (r.count !== 1) throw new Error(`fix_all_delete_count_mismatch:${r.count}`)
          return r.count
        })
        .catch(() => 0)
    },
    now: () => new Date(),
  }
}

export type FixAllTickResult = { ran: false; why: string } | { ran: true; prefix: string; dryRun: boolean; table: FixAllTable; products: number; errors: number }

export async function tickFixAll1212(prisma: PrismaClient): Promise<FixAllTickResult> {
  const k = FIX_ALL_1212
  const req = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: k.requestKey } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  const dryRun = req.lastFinishedAt != null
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
    const { results, table, errors } = await runFixAll1212(liveFixAllDeps(prisma, put), {
      dryRun,
      onProgress: async (done, total) => {
        await put('report.json', { runAt, dryRun, finished: false, done, total })
      },
    })
    await put('table.json', table)
    await put('table.md', renderFixAllTableMd(table, { runAt, dryRun }))
    await put('results.json', results)
    {
      const { renderCountryItineraryMd } = await import('@/lib/itinerary-country-contradiction')
      await put('country-itinerary.md', renderCountryItineraryMd(results.filter((r) => r.fields.includes('countryItinerary') || r.fields.includes('countryEmpty') || r.fields.includes('countryTags')).map((r) => ({ code: r.code, src: r.src, status: r.status, evidence: [r.evidence?.countryItinerary ?? r.evidence?.countryEmpty, r.evidence?.countryTags].filter(Boolean).join(' · ') }))))
    }
    await put('report.json', { runAt, dryRun, finished: true, products: results.length, errors })
    return { ran: true, prefix, dryRun, table, products: results.length, errors }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: k.runKey }, data: { lastFinishedAt: new Date() } })
  }
}

/** 전체 검사 서버 실행 — 요청 행 `fix-all-1212-audit:request` 이 있을 때만, DB 읽기만(쓰기는 실행 행·NCloud 결과뿐) */
export async function tickFixAll1212Audit(prisma: PrismaClient): Promise<{ ran: false; why: string } | { ran: true; prefix: string; total: Record<string, number> }> {
  const { FIX_ALL_1212_AUDIT, auditOverseasProducts, renderAuditMd } = await import('@/lib/fix-all-1212-audit')
  const k = FIX_ALL_1212_AUDIT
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
    if (c.count !== 1 && !(await reclaimStaleRun(prisma, k.runKey, prev, now))) return { ran: false, why: 'already_claimed' }
  }
  const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
  const prefix = `${k.prefix}/${now.toISOString().replace(/[:.]/g, '-')}`
  const put = (key: string, v: unknown) =>
    uploadStorageObjectPrivate({ objectKey: `${prefix}/${key}`, body: Buffer.from(typeof v === 'string' ? v : JSON.stringify(v), 'utf8'), contentType: typeof v === 'string' ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8' })
  try {
    const deps = liveFixAllDeps(prisma, async () => undefined)
    const refs = await deps.listProducts()
    const products: FixAllProduct[] = []
    for (const r of refs) {
      const p = await deps.loadProduct(r.id)
      if (p) products.push(p)
    }
    const report = auditOverseasProducts(products, { cities: deps.listCities ? await deps.listCities().catch(() => []) : [] })
    // 응답 시간 항목(우리 사이트 공개 주소만, 공급사 요청 0) — lib/fix-all-1212-audit-timing.ts
    const { timeSiteEndpointsLive, renderTimingMd, LIST_GROUP_SPLIT_HOOK } = await import('@/lib/fix-all-1212-audit-timing')
    const timing = await timeSiteEndpointsLive().catch(() => [])
    await put('audit.json', { ...report, timing, listGroupSplit: LIST_GROUP_SPLIT_HOOK })
    await put('audit.md', renderAuditMd(report, { runAt: now.toISOString() }) + '\n\n' + renderTimingMd(timing))
    return { ran: true, prefix, total: report.total }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: k.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
