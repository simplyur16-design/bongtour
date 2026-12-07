/**
 * 해외여행 목록의 지방출발(부산·청주·대구·제주) 구분 — 한 곳에서만 정한다.
 *
 * 규칙(2026-12-07 사장님 "지방출발 메뉴정리"):
 * - 해외 메인·대륙/국가/도시 목록·메가메뉴 수에는 지방출발 상품을 넣지 않는다.
 * - 지방출발 상품은 '지방출발' 메뉴(`region=busan_dep|cheongju_dep|daegu_dep|jeju_dep`)에서만 보이고,
 *   그 안에서 대륙별로 나뉜다.
 * - 판별 기준은 저장된 `Product.localDepartureTag`(없으면 `departureAirportLabel`)뿐이다. 제목으로 추론하지 않는다.
 *   출발지 정보가 없는 상품은 메인에 둔다(인천·김포 포함).
 * - 자유여행(항공+호텔) 허브에는 적용하지 않는다(지방출발 메뉴가 패키지만 보여 주기 때문).
 * 클라이언트 번들 안전(서버 전용 import 없음).
 */
import { localDepartureTagForBrowseRegion } from '@/lib/browse-master-geo-continents'
import {
  LOCAL_DEPARTURE_TAG_VALUES,
  type LocalDepartureTag,
} from '@/lib/product-listing-kind'

type ItemWithRegionalTags = {
  localDepartureTags?: readonly string[] | null
  mobileDepartureGroup?: 'capital' | 'regional' | 'unknown' | null
}

const TAG_SET = new Set<string>(LOCAL_DEPARTURE_TAG_VALUES)

/** 카드가 가진 지방출발 태그(허용값만). 옛 캐시 카드(태그 필드 없음)는 모바일 출발 그룹 'regional'을 지방출발로 본다. */
export function regionalDepartureTagsOfItem(item: ItemWithRegionalTags): LocalDepartureTag[] {
  if (Array.isArray(item.localDepartureTags)) {
    return item.localDepartureTags.filter((t): t is LocalDepartureTag => TAG_SET.has(t))
  }
  return []
}

export function isRegionalDepartureItem(item: ItemWithRegionalTags): boolean {
  if (Array.isArray(item.localDepartureTags)) return regionalDepartureTagsOfItem(item).length > 0
  return item.mobileDepartureGroup === 'regional'
}

/** 해외 메인·대륙·국가 목록용 — 지방출발 상품 제거 */
export function excludeRegionalDepartureItems<T extends ItemWithRegionalTags>(items: readonly T[]): T[] {
  return items.filter((it) => !isRegionalDepartureItem(it))
}

/** 지방출발 메뉴(`region=busan_dep` 등)용 — 그 공항 태그를 가진 상품만 */
export function pickRegionalDepartureItems<T extends ItemWithRegionalTags>(
  items: readonly T[],
  tag: LocalDepartureTag,
): T[] {
  return items.filter((it) => {
    if (Array.isArray(it.localDepartureTags)) return regionalDepartureTagsOfItem(it).includes(tag)
    return false
  })
}

/** URL region 이 지방출발 메뉴 탭이면 그 태그, 아니면 null */
export function regionalDepartureTagForRegion(region: string | null | undefined): LocalDepartureTag | null {
  return localDepartureTagForBrowseRegion(region)
}
