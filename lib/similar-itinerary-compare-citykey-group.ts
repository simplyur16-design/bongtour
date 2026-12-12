/**
 * 메가메뉴에 도시 leaf 가 없는 상품의 목록 묶음·비교 키 — 저장된 Product.cityKey.
 * (사장님 2026-12-12: 메가메뉴 도시 링크는 없앴으므로 묶음이 메가메뉴 도시에 기대지 않게 — 봉실장 전달)
 * 표시 이름은 공용 도시·나라 사전(lib/parse2/common/place-dict.ts)의 한글 이름만 쓴다. 사전에 없으면 묶지 않는다(지어내지 않음).
 * 키는 'ck:<cityKey>' — 메가메뉴 leaf 키와 겹치지 않는다.
 */
import * as PLACE_DICT from '@/lib/parse2/common/place-dict'
import { PLACE_DICT_CITIES, PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'

/** 사전의 보충 도시 키·나라 이름 항목(사전 갱신본에 있으면 쓴다) */
const PD_EXTRA = PLACE_DICT as unknown as { PLACE_DICT_SUPPLEMENT_CITY_KEYS?: Record<string, string>; PLACE_DICT_COUNTRY_ONLY_KEYS?: readonly string[] }
const COUNTRY_ONLY_KEYS = new Set<string>(PD_EXTRA.PLACE_DICT_COUNTRY_ONLY_KEYS ?? [])

/** 나라 이름 항목(at·ch·it…) — 도시가 아니므로 카드 도시가 될 수 없다(봉실장 12/12 18:24 규칙 1) */
export function isCountryOnlyKey(cityKey: string | null | undefined): boolean {
  return COUNTRY_ONLY_KEYS.has(String(cityKey ?? '').trim())
}
const COUNTRY_LABELS = new Set(Object.values(PLACE_DICT_COUNTRIES))
/** 나라 이름이면서 도시인 곳(도시 국가·섬) */
const CITY_STATE_LABELS = new Set(['싱가포르', '홍콩', '마카오', '괌', '사이판', '모나코'])

/** 카드 이름이 도시가 아님: 나라 이름(도시 국가 제외)·여러 곳을 이은 이름('호주/뉴질랜드', 'A · B')·'도시 미정' */
export function isNonCityCardLabel(label: string | null | undefined): boolean {
  const s = String(label ?? '').trim()
  if (!s || s === '도시 미정') return true
  if (/[/·]/.test(s)) return true
  // 묶음 이름(「코카서스 3국」「발칸 일주」「북유럽」 같은 권역)
  if (/\d+\s*(국|개국)$|일주$|^(북|동|서|남|중)(유럽|남미)$|^중남미$|^아프리카$/.test(s)) return true
  if (COUNTRY_LABELS.has(s)) return !CITY_STATE_LABELS.has(s)
  return false
}
import type { ComparePlaceCluster } from '@/lib/similar-itinerary-compare-cluster'
import { CITYKEY_GROUP_PREFIX, isCityKeyGroupParam } from '@/lib/similar-itinerary-compare-citykey-key'

let cityLabelByKey: Map<string, string> | null = null
function cityLabelOf(k: string): string | undefined {
  if (!cityLabelByKey) {
    cityLabelByKey = new Map()
    for (const c of PLACE_DICT_CITIES) if (c.cityKey && c.label && !cityLabelByKey.has(c.cityKey)) cityLabelByKey.set(c.cityKey, c.label)
    for (const [label, k] of Object.entries(PD_EXTRA.PLACE_DICT_SUPPLEMENT_CITY_KEYS ?? {})) if (!cityLabelByKey.has(k)) cityLabelByKey.set(k, label)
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
  if (!isCityKeyGroupParam(k) || isCountryOnlyKey(k)) return null
  const label = cityKeyGroupLabel(k)
  return label ? { key: CITYKEY_GROUP_PREFIX + k, label } : null
}
