import type { ResultItem } from '@/components/products/ProductResultsList'
import type { OverseasDisplayBucketId } from '@/lib/overseas-display-buckets'
import {
  MEGA_MENU_REGION_CITY_GROUP_TAB_IDS,
  type MegaMenuRegionCityGroupTabId,
} from '@/lib/overseas-mega-region-city-group'

/** 메가메뉴 대분류 탭 → 허브 `overseasBucket` (클라이언트 트리 매칭 금지) */
const MEGA_TAB_TO_BUCKET: Record<MegaMenuRegionCityGroupTabId, OverseasDisplayBucketId> = {
  japan: 'japan',
  'southeast-asia': 'sea_taiwan',
  'china-hk-mo': 'china_hk_mo',
  oceania: 'oceania',
  'europe-me': 'europe_me_af',
  americas: 'americas',
  'south-america': 'americas',
}

export function isMegaRegionCityGroupTabId(id: string): id is MegaMenuRegionCityGroupTabId {
  return (MEGA_MENU_REGION_CITY_GROUP_TAB_IDS as readonly string[]).includes(id)
}

/** O(n) 필드 비교만 — `matchProductToOverseasNode` 호출 없음 */
export function itemBelongsToMegaRegionTab(item: ResultItem, regionTab: string): boolean {
  const tab = regionTab.trim()
  if (!tab || !isMegaRegionCityGroupTabId(tab)) return false

  // 테마 상품도 지리 탭에 포함한다(2026-12-07 사장님 "테마를 왜 빼니?"). 테마여행 탭은 sportsThemeTags로 따로 거른다.
  // 옛 캐시 카드(탭 id가 'sports_theme')는 지리 탭 정보가 없으므로 overseasBucket 으로 판단한다.
  const itemTab = (item.browseMegaRegionTabId ?? '').trim()
  if (itemTab && itemTab !== 'sports_theme') return itemTab === tab

  const bucket = item.overseasBucket
  if (!bucket) return false
  return bucket === MEGA_TAB_TO_BUCKET[tab]
}

export function filterCatalogByMegaRegionTab(items: readonly ResultItem[], regionTab: string): ResultItem[] {
  const tab = regionTab.trim()
  if (!tab) return [...items]
  return items.filter((item) => itemBelongsToMegaRegionTab(item, tab))
}
