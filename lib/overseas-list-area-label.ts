/**
 * 해외여행 목록 — 도시를 못 정한 상품 카드의 이름(봉실장 2026-12-12 13:55 전달).
 * - 카드 이름은 도시 이름. 도시가 없으면 공용 사전(lib/parse2/common/place-dict.ts)의 나라 이름 하나(예: 브루나이).
 * - 여러 나라 상품이고 도시가 없으면 그 나라들이 모두 들어 있는 메가메뉴 묶음 이름(예: 중앙아시아). 짧은 이름만 — '·'·'/' 로 이은 이름은 쓰지 않는다.
 * - 화면 칸 이름(예: 「반다르 세리 베가완 · 나이트 · …」, 「다카마츠 · 나오시마」, 「중국 주요 도시」)은 쓰지 않는다.
 * 저장된 칸(목적지·대표 나라)만 읽는다. 사전에 없으면 null(지어내지 않음).
 */
import { PLACE_DICT_CITIES, PLACE_DICT_COUNTRIES, PLACE_DICT_SUPPLEMENT } from '@/lib/parse2/common/place-dict'
import { MEGA_MENU_TAB_DEFINITIONS } from '@/lib/mega-menu-regions.data'
import { resolveMegaMenuGroupCountryKeySlugs } from '@/lib/mega-menu-browse-group'
import { megaMenuGroupToDisplayLabel } from '@/lib/overseas-mega-region-city-group'
import { countrySlugFromLabel } from '@/lib/location-url-slugs'

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()

let countryByName: Map<string, string> | null = null
function countryKeyOfName(name: string): string | null {
  if (!countryByName) {
    const m = new Map<string, string>()
    const put = (n: string, k: string) => {
      const key = norm(n)
      if (key && k && !m.has(key)) m.set(key, k)
    }
    for (const [k, label] of Object.entries(PLACE_DICT_COUNTRIES)) put(label, k)
    for (const c of PLACE_DICT_CITIES) for (const part of c.label.split('·')) put(part, c.countryKey)
    for (const [n, k] of Object.entries(PLACE_DICT_SUPPLEMENT)) if (PLACE_DICT_COUNTRIES[k]) put(n, k)
    countryByName = m
  }
  return countryByName.get(norm(name)) ?? null
}

/** 목적지 칸('A · B · C', 'A/B', '… 외 13도시')과 대표 나라 키에서 공용 사전으로 알아본 나라 키들 */
export function overseasListCountryKeysOf(row: {
  primaryDestination?: string | null
  destination?: string | null
  countryKey?: string | null
}): string[] {
  const keys = new Set<string>()
  const ck = String(row.countryKey ?? '').trim()
  if (ck && PLACE_DICT_COUNTRIES[ck]) keys.add(ck)
  for (const field of [row.primaryDestination, row.destination]) {
    for (const raw of String(field ?? '').split(/[·/,|]/)) {
      const tok = raw.replace(/외\s*\d+\s*(개\s*)?도시/g, '').trim()
      if (!tok) continue
      const k = countryKeyOfName(tok)
      if (k) keys.add(k)
    }
  }
  return [...keys]
}

const isShortName = (s: string) => Boolean(s) && !/[·/]/.test(s)

/** 여러 나라가 모두 들어 있는 메가메뉴 묶음의 짧은 이름. 없으면 null */
export function megaMenuGroupNameForCountries(countryKeys: readonly string[]): string | null {
  if (countryKeys.length === 0) return null
  for (const tab of MEGA_MENU_TAB_DEFINITIONS) {
    if (tab.localDeparture) continue
    for (const g of tab.groups) {
      const inGroup = new Set(resolveMegaMenuGroupCountryKeySlugs(tab.id, countrySlugFromLabel(g.countryLabel)))
      if (inGroup.size === 0 || !countryKeys.every((k) => inGroup.has(k))) continue
      const name = megaMenuGroupToDisplayLabel(tab.id, g.countryLabel).trim()
      if (isShortName(name)) return name
    }
  }
  return null
}

/** 도시를 못 정한 상품의 카드 이름: 나라 하나 → 사전 나라 이름, 여러 나라 → 메가메뉴 묶음 이름. 못 정하면 null */
export function overseasListAreaLabel(row: {
  primaryDestination?: string | null
  destination?: string | null
  countryKey?: string | null
}): string | null {
  const keys = overseasListCountryKeysOf(row)
  if (keys.length === 1) return PLACE_DICT_COUNTRIES[keys[0]!] ?? null
  if (keys.length > 1) {
    const group = megaMenuGroupNameForCountries(keys)
    if (group) return group
    const own = String(row.countryKey ?? '').trim()
    return own && PLACE_DICT_COUNTRIES[own] ? PLACE_DICT_COUNTRIES[own]! : null
  }
  return null
}
