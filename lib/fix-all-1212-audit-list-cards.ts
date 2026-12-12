/**
 * 전체 검사(fix-all-1212-audit) 목록 카드 항목 — 목록 화면과 같은 코드(buildOverseasListEntries → buildOverseasCountryCityNightsView)로 카드를 만든 뒤
 * auditOverseasListCards(작은 글씨·블록 나라·사진 장소·같은 사진·사진 없음)를 센다 (봉실장 12/12 20:57). CI 는 lib/overseas-list-card-checks.test.ts.
 * DB 읽기만 + 우리 NCloud 사진 지문 읽기. 공급사·외부 요청 0, DB 쓰기 0.
 */
import type { PrismaClient } from '@prisma/client'
import { buildOverseasCountryCityNightsView, buildOverseasListEntries, type OverseasListCatalogItem, type OverseasListEntry, type OverseasListProductRow } from '@/lib/overseas-country-city-nights-list'
import { auditOverseasListCards } from '@/lib/overseas-list-card-checks'
import { storedPhotosOfProduct } from '@/lib/overseas-list-photos'

export const LIST_CARD_AUDIT_ITEMS = ['listSubtitleNotCity', 'listCityNotInBlock', 'listPhotoNotCity', 'listDuplicatePhoto', 'listNoPhoto'] as const
export type ListCardAuditItem = (typeof LIST_CARD_AUDIT_ITEMS)[number]
export type ListCardAudit = { blocks: number; cards: number; total: Record<ListCardAuditItem, number>; rows: { item: ListCardAuditItem; country: string; label: string; at: string }[] }

/** 카탈로그(공개 목록 상품) + 서버 항목 → 카드 검사 요약 — 순수 함수(CI 테스트) */
export function summarizeListCardAudit(catalog: readonly OverseasListCatalogItem[], entries: readonly OverseasListEntry[]): ListCardAudit {
  const blocks = buildOverseasCountryCityNightsView(catalog, entries)
  const a = auditOverseasListCards(blocks as never)
  const rows: ListCardAudit['rows'] = [
    ...a.subtitleNotCity.map((x) => ({ item: 'listSubtitleNotCity' as const, country: x.country, label: x.label, at: '작은 글씨 ' + x.subtitle })),
    ...a.cityNotInBlock.map((x) => ({ item: 'listCityNotInBlock' as const, country: x.country, label: x.label, at: '카드 도시 나라 ' + x.cityCountry })),
    ...a.photoNotCity.map((x) => ({ item: 'listPhotoNotCity' as const, country: x.country, label: x.label, at: x.coverUrl })),
    ...a.duplicatePhoto.map((x) => ({ item: 'listDuplicatePhoto' as const, country: x.country, label: x.label, at: '같은 사진 ' + x.sameAs })),
    ...a.noPhoto.map((x) => ({ item: 'listNoPhoto' as const, country: x.country, label: x.label, at: '카드 도시와 맞는 저장 사진 없음' })),
  ]
  const total = Object.fromEntries(LIST_CARD_AUDIT_ITEMS.map((k) => [k, rows.filter((r) => r.item === k).length])) as Record<ListCardAuditItem, number>
  return { blocks: blocks.length, cards: blocks.reduce((n, b) => n + b.cards.length, 0), total, rows }
}

/** 서버 실행 — 공개 해외 패키지 상품(목록과 같은 where)과 허브 카탈로그(목록과 같은 browse 조립)로 */
export async function auditOverseasListCardsLive(prisma: PrismaClient): Promise<ListCardAudit> {
  const { publicProductSsrIndexWhere } = await import('@/lib/public-product-ssr-index')
  const { productsBrowseBuildPayload } = await import('@/lib/products-browse-build-payload')
  const { filterOverseasHubCatalogByUrl } = await import('@/lib/overseas-hub-client-catalog-filter')
  const { imageDHashMany } = await import('@/lib/image-dhash-server')
  const rows = await prisma.product.findMany({
    where: publicProductSsrIndexWhere('overseas_package'),
    select: { id: true, slug: true, title: true, duration: true, tripNights: true, tripDays: true, listingKind: true, productType: true, originSource: true, primaryDestination: true, destination: true, cityKey: true, countryKey: true, bgImageUrl: true, bgImageSourceUrl: true, schedule: true, itineraryDays: { select: { day: true }, orderBy: { day: 'asc' }, take: 10 } },
    take: 3000,
  })
  // photos 칸은 목록 서버(lib/overseas-list-entries-server.ts)와 같은 저장 사진 후보 — 목록 코드가 그 칸을 읽는다
  const list = rows.map((r) => ({ id: r.id, slug: r.slug, title: r.title, duration: r.duration, tripNights: r.tripNights, tripDays: r.tripDays, listingKind: r.listingKind, productType: r.productType, originSource: r.originSource, primaryDestination: r.primaryDestination, destination: r.destination, cityKey: r.cityKey, countryKey: r.countryKey, scheduleDayCount: r.itineraryDays.length || null, photos: storedPhotosOfProduct(r) })) as unknown as OverseasListProductRow[]
  const entries = buildOverseasListEntries(list) as (OverseasListEntry & { photos?: { url: string; meta: string | null; hash?: string | null }[] })[]
  const hashes = await imageDHashMany(entries.flatMap((e) => (e.photos ?? []).map((ph) => ph.url)), 60_000)
  for (const e of entries) if (e.photos) e.photos = e.photos.map((ph) => ({ ...ph, hash: hashes.get(ph.url) ?? null }))
  const payload = (await productsBrowseBuildPayload('scope=overseas&hubCatalog=15&limit=10000')) as { items?: unknown[] }
  const catalog = filterOverseasHubCatalogByUrl((payload.items ?? []) as never, new URLSearchParams('')) as unknown as OverseasListCatalogItem[]
  return summarizeListCardAudit(catalog, entries)
}

export function renderListCardAuditMd(a: ListCardAudit): string {
  const l = ['', '## 목록 카드 검사 (블록 ' + a.blocks + ' · 카드 ' + a.cards + ')', '', '| 항목 | 건수 |', '|---|---|']
  for (const k of LIST_CARD_AUDIT_ITEMS) l.push('| ' + k + ' | ' + a.total[k] + ' |')
  return l.join('\n')
}
