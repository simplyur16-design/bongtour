/**
 * 목록 카드 외부 사진 채우기 서버 실행(요청 행이 있을 때만) — lib/list-cover-external-fill-1213.ts. departure-airport-fill-1211 과 같은 틀.
 * 요청 행 'list-cover-external-fill-1213:request'(scraperSupplierState.lastStartedAt) → 실행 행 '…:run' 선점. 배포만으로는 돌지 않는다.
 * 요청 행의 lastFinishedAt 이 채워져 있으면 dry-run(외부 검색은 하되 사진 라이브러리 쓰기 0)으로만 돈다.
 * 백업: NCloud 비공개 'list-cover-external-fill-1213/<run시각>/backup/pool-<도시>.json'. 결과: table.md·results.json·report.json. 상품 DB 쓰기 0.
 */
import type { PrismaClient } from '@prisma/client'
import { reclaimStaleRun } from '@/lib/scraper-state-stale-reclaim'
import { analyzeImageBytes, createHostDownloader, LIST_COVER_EXTERNAL_FILL_1213, renderExtFillMd, runListCoverExternalFill, type ExtCandidate, type ExtFillDeps, type ExtProvider } from '@/lib/list-cover-external-fill-1213'
import type { AutofillCandidate } from '@/lib/photo-autofill-gate'

const toExt = (provider: ExtProvider, xs: readonly AutofillCandidate[]): ExtCandidate[] =>
  xs.map((c) => ({ provider, id: c.id, url: c.url, pageUrl: c.originalLink ?? c.pageUrl ?? null, title: String(c.title || c.altText || ''), license: String(c.description ?? ''), tags: c.tags ?? [], description: c.altText ?? null }))

export function liveListCoverExternalFillDeps(prisma: PrismaClient, put: (key: string, v: unknown) => Promise<unknown>, opts: { dryRun: boolean }): ExtFillDeps {
  const dl = createHostDownloader()
  return {
    async emptyCities() {
      const { listCardsLive } = await import('@/lib/fix-all-1212-audit-list-cards')
      const blocks = await listCardsLive(prisma)
      const by = new Map<string, string[]>()
      for (const b of blocks) for (const c of b.cards) if (!c.coverUrl && c.city) by.set(c.city, [...(by.get(c.city) ?? []), c.label])
      return [...by].map(([city, cards]) => ({ city, cards }))
    },
    async search(provider, query) {
      const { sharedPhotoApiGate } = await import('@/lib/photo-api-gate')
      const gate = sharedPhotoApiGate()
      if (provider === 'Pixabay') { const { searchPixabayCandidates } = await import('@/lib/pixabay-service'); return toExt(provider, await searchPixabayCandidates(query, 20, { gate })) }
      if (provider === 'Openverse') { const { searchNoAttributionCc0 } = await import('@/lib/photo-autofill-openverse'); return toExt(provider, await searchNoAttributionCc0(query, 20, fetch, { gate })) }
      const { searchWikimediaCc0 } = await import('@/lib/photo-autofill-cc0')
      return toExt(provider, await searchWikimediaCc0(query, 20, fetch, { gate }))
    },
    download: (url) => dl.download(url),
    analyze: analyzeImageBytes,
    async knownHashes() {
      const { imageDHashMany } = await import('@/lib/image-dhash-server')
      const { STORED_PHOTO_PREFIX } = await import('@/lib/overseas-list-photos')
      const rows = await prisma.photoPool.findMany({ where: { filePath: { startsWith: STORED_PHOTO_PREFIX } }, select: { filePath: true }, take: 20000 })
      return [...(await imageDHashMany(rows.map((r) => r.filePath), 600_000)).values()]
    },
    async backupPool(city) {
      const rows = await prisma.photoPool.findMany({ where: { cityName: city } })
      await put('backup/pool-' + encodeURIComponent(city) + '.json', { city, rows })
    },
    async savePhoto({ city, cityEn, c, a }) {
      const name = city + '_' + cityEn.replace(/\s+/g, '_') + '_' + c.provider + '__' + Date.now().toString(36) + '.webp'
      if (opts.dryRun) return { filePath: 'dry-run:' + name }
      const { uploadStorageObjectRaw } = await import('@/lib/object-storage')
      const up = await uploadStorageObjectRaw({ objectKey: 'photo-pool/' + name, body: a.webp, contentType: 'image/webp' })
      const filePath = up.publicUrl
      await prisma.photoPool.create({ data: { cityName: city, attractionName: c.title.slice(0, 200) || cityEn, source: c.provider === 'Pixabay' ? 'Pixabay' : 'CC0', filePath, sourceUrl: c.pageUrl ?? c.url, sourcePhotoId: c.id, photographer: null, sortOrder: 0 } })
      return { filePath }
    },
  }
}

export type ExtFillTickResult = { ran: false; why: string } | { ran: true; prefix: string; filled: Record<ExtProvider, number>; empty: number; dryRun: boolean }

export async function tickListCoverExternalFill1213(prisma: PrismaClient): Promise<ExtFillTickResult> {
  const k = LIST_COVER_EXTERNAL_FILL_1213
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
  const dryRun = !!req.lastFinishedAt
  const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
  const prefix = k.prefix + '/' + now.toISOString().replace(/[:.]/g, '-')
  const put = (key: string, v: unknown) =>
    uploadStorageObjectPrivate({
      objectKey: prefix + '/' + key,
      body: Buffer.from(typeof v === 'string' ? v : JSON.stringify(v), 'utf8'),
      contentType: typeof v === 'string' ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8',
    })
  const runAt = now.toISOString()
  try {
    const r = await runListCoverExternalFill(liveListCoverExternalFillDeps(prisma, put, { dryRun }))
    await put('results.json', r.rows)
    await put('table.md', renderExtFillMd(r, runAt))
    await put('report.json', { runAt, finished: true, dryRun, filled: r.filled, empty: r.empty })
    return { ran: true, prefix, filled: r.filled, empty: r.empty, dryRun }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: k.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
