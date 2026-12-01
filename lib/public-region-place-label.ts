// REGRESSION-FREEZE[public-region-label-single-country]: 단일 국가 상품은 국가, 다국가만 지역 묶음 — manifest
/**
 * 공개 화면 지역·국가 라벨 SSOT (사장님 2026-12-01 17:30 「아직도 봉투어 오스트리아가 유럽으로 나와」).
 *
 * 공급사가 목적지를 「유럽」「동남아」처럼 권역 이름으로만 준 상품이 있다(Product.primaryDestination).
 * 이 값이 그대로 목록 섹션 제목(countryRowLabel)·사진 위 문구 첫 토큰으로 나가면,
 * 단일 국가 상품도 「유럽」으로 묶여 보이고 다국가 상품도 너무 넓은 「유럽」으로 보인다.
 *
 * 규칙(표시 단계에서만 — DB 값은 바꾸지 않는다):
 * - 라벨이 권역 이름이 아니면 그대로 둔다(도시·국가·일본 지방 등).
 * - 단일 국가 상품(국가 태그 1개, 제목에 「N국/N개국」 없음) → 그 나라 이름.
 * - 다국가 상품 + 넓은 권역(유럽·아시아·동남아·미주 등) → 제목의 메가메뉴 열 이름(동유럽 등),
 *   없으면 국가 태그가 모두 들어 있는 메가메뉴 열 이름. 둘 다 없으면 그대로.
 * - 다국가 상품 + 이미 좁은 권역(동유럽·코카서스 3국·중남미 등) → 그대로(지역 묶음 유지).
 */
import { isUmbrellaMegaRegionPlaceLabel } from '@/lib/bongtour-product-display-title-ssot'
import { classifyMegaMenuDestinationLabel, firstMegaMenuGroupInText } from '@/lib/align-destination-to-mega-menu-leaf'
import { koreanCountryLabelFromBrowseSlug } from '@/lib/location-url-slugs'
import { MEGA_MENU_TAB_DEFINITIONS } from '@/lib/mega-menu-regions.data'

/** 국가 키 → 한글 국가명 (location-url-slugs 에 없는 키만 보충) */
const COUNTRY_KEY_KO_SUPPLEMENT: Record<string, string> = {
  'united-states': '미국',
  'united-kingdom': '영국',
  'united-arab-emirates': '아랍에미리트',
  newzealand: '뉴질랜드',
}

/** 여러 나라를 묶는 권역 이름(국가·도시가 아님) */
const SUPRA_NATIONAL_REGION_WORD =
  /^(유럽|동유럽|서유럽|북유럽|남유럽|중부유럽|동부유럽|서부유럽|발칸|발트\s*3국|코카서스(?:\s*3국)?|스칸디나비아|지중해|중동|아프리카|북아프리카|남아프리카|동아프리카|중남미|남미|중미|카리브|미주|아메리카|아시아|동남아(?:시아)?|서남아(?:시아)?|남아시아|중앙아시아|동북아(?:시아)?|오세아니아|남태평양|대양주)$/u

/** 다국가 상품이어도 더 좁혀야 하는 넓은 권역(대륙·탭 수준) */
const BROAD_UMBRELLA_WORD = /^(유럽|아시아|동남아(?:시아)?|서남아(?:시아)?|미주|아메리카|오세아니아|대양주)$/u

function clean(s: string | null | undefined): string {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function splitRegionParts(t: string): string[] {
  return t
    .split(/\s*[·/,]\s*|\s+-\s+/u)
    .map((x) => x.trim())
    .filter(Boolean)
}

/** 「유럽」「동남아」「유럽/중동/아프리카」 같은 권역 라벨인지 (도시·국가·일본 지방 등은 false) */
export function isSupraNationalRegionPlaceLabel(label: string | null | undefined): boolean {
  const t = clean(label)
  if (!t) return false
  if (SUPRA_NATIONAL_REGION_WORD.test(t)) return true
  const parts = splitRegionParts(t)
  if (parts.length >= 2 && parts.every((p) => SUPRA_NATIONAL_REGION_WORD.test(p))) return true
  return false
}

/** 대륙·탭 수준의 넓은 권역(유럽·아시아·동남아·미주 등) — 다국가여도 좁혀야 하는 라벨 */
export function isBroadUmbrellaRegionPlaceLabel(label: string | null | undefined): boolean {
  const t = clean(label)
  if (!t || !isSupraNationalRegionPlaceLabel(t)) return false
  return isBroadUmbrellaLabel(t)
}

function isBroadUmbrellaLabel(t: string): boolean {
  if (BROAD_UMBRELLA_WORD.test(t)) return true
  const parts = splitRegionParts(t)
  if (parts.length >= 2 && parts.every((p) => SUPRA_NATIONAL_REGION_WORD.test(p))) return true
  return isUmbrellaMegaRegionPlaceLabel(t) && SUPRA_NATIONAL_REGION_WORD.test(parts[0] ?? '')
}

export function koreanCountryLabelForCountryKey(key: string | null | undefined): string | null {
  const k = clean(key).toLowerCase()
  if (!k) return null
  return koreanCountryLabelFromBrowseSlug(k) ?? COUNTRY_KEY_KO_SUPPLEMENT[k] ?? null
}

/** 제목의 「3국」「7개국」「4개 국」 — 다국가 신호 */
const TITLE_MULTI_COUNTRY = /\d+\s*개?\s*국(?![가-힣])|\d+\s*개국/u

export type PublicRegionPlaceGeo = {
  title?: string | null
  /** Product.country (한글 국가명 또는 레거시 값) */
  country?: string | null
  countryKey?: string | null
  /** ProductCountryTag.countryKey 목록(순서 무관, 중복 허용) */
  countryTagKeys?: readonly (string | null | undefined)[] | null
}

/** 상품의 서로 다른 나라 키 (태그 우선, 태그가 없으면 countryKey) */
export function distinctProductCountryKeys(geo: PublicRegionPlaceGeo): string[] {
  const tags = [...new Set((geo.countryTagKeys ?? []).map((k) => clean(k).toLowerCase()).filter(Boolean))]
  if (tags.length > 0) return tags
  const ck = clean(geo.countryKey).toLowerCase()
  return ck ? [ck] : []
}

/** 단일 국가 상품이면 그 나라 한글명, 아니면 null */
export function resolveSingleCountryLabelForProduct(geo: PublicRegionPlaceGeo): string | null {
  if (TITLE_MULTI_COUNTRY.test(clean(geo.title))) return null
  const keys = distinctProductCountryKeys(geo)
  if (keys.length !== 1) return null
  const fromKey = koreanCountryLabelForCountryKey(keys[0])
  if (fromKey) return fromKey
  const c = clean(geo.country)
  if (c && classifyMegaMenuDestinationLabel(c) === 'country' && !isSupraNationalRegionPlaceLabel(c)) return c
  return null
}

let groupCountrySets: { label: string; countries: Set<string> }[] | null = null
function megaMenuGroupCountrySets(): { label: string; countries: Set<string> }[] {
  if (groupCountrySets) return groupCountrySets
  const out: { label: string; countries: Set<string> }[] = []
  for (const tab of MEGA_MENU_TAB_DEFINITIONS) {
    if (tab.localDeparture) continue
    for (const g of tab.groups) {
      const countries = new Set(g.cities.filter((c) => c.kind === 'country').map((c) => c.label))
      if (countries.size >= 2) out.push({ label: g.countryLabel, countries })
    }
  }
  groupCountrySets = out
  return out
}

/** 다국가 상품 — 제목 권역 → 국가 태그가 모두 속한 메가메뉴 열 */
export function resolveMultiCountryRegionLabel(geo: PublicRegionPlaceGeo): string | null {
  const fromTitle = firstMegaMenuGroupInText(clean(geo.title))
  if (fromTitle && isSupraNationalRegionPlaceLabel(fromTitle) && !isBroadUmbrellaLabel(fromTitle)) return fromTitle
  const labels = distinctProductCountryKeys(geo)
    .map((k) => koreanCountryLabelForCountryKey(k))
    .filter((x): x is string => Boolean(x))
  if (labels.length < 2) return null
  const hit = megaMenuGroupCountrySets().find((g) => labels.every((l) => g.countries.has(l)))
  return hit?.label ?? null
}

/**
 * 공개 화면 지역 라벨 교정 — 권역 라벨일 때만 바꾼다.
 * 단일 국가 → 국가명, 다국가 + 넓은 권역 → 좁은 권역, 그 밖에는 입력 그대로.
 */
export function resolvePublicRegionPlaceLabel(label: string | null | undefined, geo: PublicRegionPlaceGeo): string {
  const t = clean(label)
  if (!t || !isSupraNationalRegionPlaceLabel(t)) return t
  const single = resolveSingleCountryLabelForProduct(geo)
  if (single) return single
  if (!isBroadUmbrellaLabel(t)) return t
  return resolveMultiCountryRegionLabel(geo) ?? t
}
