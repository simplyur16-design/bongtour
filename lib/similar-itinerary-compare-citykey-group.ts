/**
 * 메가메뉴에 도시 leaf 가 없는 상품의 목록 묶음·비교 키 — 저장된 Product.cityKey.
 * (사장님 2026-12-12: 메가메뉴 도시 링크는 없앴으므로 묶음이 메가메뉴 도시에 기대지 않게 — 봉실장 전달)
 * 표시 이름은 공용 도시·나라 사전(lib/parse2/common/place-dict.ts)의 한글 이름만 쓴다. 사전에 없으면 묶지 않는다(지어내지 않음).
 * 키는 'ck:<cityKey>' — 메가메뉴 leaf 키와 겹치지 않는다.
 */
import { PLACE_DICT_CITIES, PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'
import type { ComparePlaceCluster } from '@/lib/similar-itinerary-compare-cluster'
import { CITYKEY_GROUP_PREFIX, isCityKeyGroupParam } from '@/lib/similar-itinerary-compare-citykey-key'

let cityLabelByKey: Map<string, string> | null = null
function cityLabelOf(k: string): string | undefined {
  if (!cityLabelByKey) {
    cityLabelByKey = new Map()
    for (const c of PLACE_DICT_CITIES) if (c.cityKey && c.label && !cityLabelByKey.has(c.cityKey)) cityLabelByKey.set(c.cityKey, c.label)
  }
  return cityLabelByKey.get(k)
}

/** 공용 사전의 한글 이름: 도시 이름 → 없으면 나라 이름(cityKey 가 나라 단위로 저장된 경우). 없으면 '' */
export function cityKeyGroupLabel(cityKey: string | null | undefined): string {
  const k = String(cityKey ?? '').trim()
  if (!k) return ''
  return cityLabelOf(k) ?? PLACE_DICT_COUNTRIES[k] ?? ''
}

/** cityKey → 묶음 키·이름. 사전에 이름이 없으면 null */
export function cityKeyGroupCluster(cityKey: string | null | undefined): ComparePlaceCluster | null {
  const k = String(cityKey ?? '').trim()
  if (!isCityKeyGroupParam(k)) return null
  const label = cityKeyGroupLabel(k)
  return label ? { key: CITYKEY_GROUP_PREFIX + k, label } : null
}
