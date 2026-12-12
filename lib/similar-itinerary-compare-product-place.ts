/**
 * 상품 → 비교 도시(메가메뉴 leaf). 해외여행 목록 묶음 키와 비교 페이지가 같이 쓴다(같은 상품은 같은 도시).
 * 1) 목적지·제목(resolveComparePlaceCluster, 기존 규칙 그대로)
 * 2) 그걸로 못 정할 때만 저장된 대표 도시 Product.cityKey → 메가메뉴 leaf
 *    (예: 한진 상품은 primaryDestination 이 나라 이름(「일본」)이고 제목에 같은 길이의 도시가 여럿이라 1)이 모호 → null)
 * 저장된 칸만 읽는다(공급사·외부 요청 0). 메가메뉴에 없는 도시(leaf 없음)는 null 그대로 — 지어내지 않는다.
 */
import { megaMenuClickLabelForCityKey } from '@/lib/mega-menu-click-label'
import { resolveComparePlaceCluster, type ComparePlaceCluster } from '@/lib/similar-itinerary-compare-cluster'
import { cityKeyGroupCluster } from '@/lib/similar-itinerary-compare-citykey-group'

export function resolveProductComparePlaceCluster(p: {
  primaryDestination?: string | null
  destination?: string | null
  title?: string | null
  cityKey?: string | null
}): ComparePlaceCluster | null {
  const fromFields = resolveComparePlaceCluster({
    primaryDestination: p.primaryDestination,
    destination: p.destination,
    title: p.title,
  })
  if (fromFields) return fromFields
  const key = String(p.cityKey ?? '').trim()
  if (!key) return null
  const label = megaMenuClickLabelForCityKey(key)
  return label ? resolveComparePlaceCluster({ placeQuery: label }) : null
}

/**
 * 해외여행 목록 묶음·목록 묶음 비교(listGroup)의 도시 키 — 목록과 비교 페이지가 같이 쓴다.
 * 1) 메가메뉴 leaf(resolveProductComparePlaceCluster)
 * 2) leaf 가 없으면 저장된 cityKey('ck:<cityKey>', 공용 사전 한글 이름). 사전에 이름이 없으면 null
 */
export function resolveProductListGroupPlace(p: {
  primaryDestination?: string | null
  destination?: string | null
  title?: string | null
  cityKey?: string | null
}): ComparePlaceCluster | null {
  return resolveProductComparePlaceCluster(p) ?? cityKeyGroupCluster(p.cityKey)
}
