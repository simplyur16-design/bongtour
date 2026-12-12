/**
 * 전체 검사(fix-all-1212-audit) 목록 카드 항목 — 목록 화면과 같은 코드(buildOverseasListEntries → buildOverseasCountryCityNightsView)로 카드를 만든 뒤
 * auditOverseasListCards(작은 글씨·블록 나라·사진 장소·같은 사진·사진 없음)를 센다 (봉실장 12/12 20:57). CI 는 lib/overseas-list-card-checks.test.ts.
 * DB 읽기만 + 우리 NCloud 사진 지문 읽기. 공급사·외부 요청 0, DB 쓰기 0.
 */
import type { PrismaClient } from '@prisma/client'
import { buildOverseasCountryCityNightsView, type OverseasListCatalogItem, type OverseasListEntry } from '@/lib/overseas-country-city-nights-list'
import { auditOverseasListCards } from '@/lib/overseas-list-card-checks'

export const LIST_CARD_AUDIT_ITEMS = ['listSubtitleNotCity', 'listCityNotInBlock', 'listPhotoNotCity', 'listDuplicatePhoto', 'listNoPhoto'] as const
export type ListCardAuditItem = (typeof LIST_CARD_AUDIT_ITEMS)[number]
export type ListCardAudit = { blocks: number; cards: number; total: Record<ListCardAuditItem, number>; rows: { item: ListCardAuditItem; country: string; label: string; at: string }[] }

/** 카탈로그(공개 목록 상품) + 서버 항목 → 카드 검사 요약 — 순수 함수(CI 테스트) */
export function summarizeListCardAudit(catalog: readonly OverseasListCatalogItem[], entries: readonly OverseasListEntry[]): ListCardAudit {
  return summarizeBlocks(buildOverseasCountryCityNightsView(catalog, entries))
}

function summarizeBlocks(blocks: ReturnType<typeof buildOverseasCountryCityNightsView>): ListCardAudit {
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

/** 서버: 목록 화면과 같은 카드(항목은 목록 서버와 같은 loadOverseasListEntriesFresh — 저장 사진 ① 붙이기·내용 지문 포함) */
export async function listCardsLive(_prisma: PrismaClient) {
  const { loadOverseasListEntriesFresh } = await import('@/lib/overseas-list-entries-server')
  const { productsBrowseBuildPayload } = await import('@/lib/products-browse-build-payload')
  const { filterOverseasHubCatalogByUrl } = await import('@/lib/overseas-hub-client-catalog-filter')
  const entries = await loadOverseasListEntriesFresh()
  const payload = (await productsBrowseBuildPayload('scope=overseas&hubCatalog=15&limit=10000')) as { items?: unknown[] }
  const catalog = filterOverseasHubCatalogByUrl((payload.items ?? []) as never, new URLSearchParams('')) as unknown as OverseasListCatalogItem[]
  return buildOverseasCountryCityNightsView(catalog, entries)
}

/** 서버 실행 — 목록 화면과 같은 카드로 검사 */
export async function auditOverseasListCardsLive(prisma: PrismaClient): Promise<ListCardAudit> {
  const blocks = await listCardsLive(prisma)
  const a = summarizeBlocks(blocks)
  return a
}

export function renderListCardAuditMd(a: ListCardAudit): string {
  const l = ['', '## 목록 카드 검사 (블록 ' + a.blocks + ' · 카드 ' + a.cards + ')', '', '| 항목 | 건수 |', '|---|---|']
  for (const k of LIST_CARD_AUDIT_ITEMS) l.push('| ' + k + ' | ' + a.total[k] + ' |')
  return l.join('\n')
}
