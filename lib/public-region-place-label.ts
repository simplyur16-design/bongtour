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
import { countrySlugFromLabel, koreanCountryLabelFromBrowseSlug } from '@/lib/location-url-slugs'
import { MEGA_MENU_TAB_DEFINITIONS } from '@/lib/mega-menu-regions.data'
import { resolveEvidencedDestinationPlace } from '@/lib/public-title-place-evidence'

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
  /** Product.cityKey — 목적지가 혜택 문구뿐이거나 상품명과 어긋날 때만 근거로 씀 (public-title-place-evidence) */
  cityKey?: string | null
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

// ---------------------------------------------------------------------------
// REGRESSION-FREEZE[public-place-label-geo-consistent]: 목적지 나라가 상품 국가(태그·countryKey)와 다르면 표시 교정 — manifest
/**
 * 사장님 2026-12-01 18:21 「https://bongtour.com/products/pkg-lt-0076 왜 이게 프랑스 7박 10일일까?」
 *
 * 롯데관광 pkg-lt-0076(코카서스 3개국 10일, 국가 태그 조지아·아제르바이잔·아르메니아, countryKey=caucasus)의
 * DB primaryDestination·destination·destinationRaw 가 「프랑스」였다(제목 「[비즈니스/클래스]」의 「비즈니스」 속
 * 「니스」를 프랑스 니스로 읽은 옛 목적지 정리 값 — 그 부분일치는 2026-11-22 이후 코드에서 막혔지만 DB 값은 남음).
 * 상세 큰 제목·카드 제목·사진 위 문구가 이 값을 그대로 써서 「프랑스 7박 10일」로 나왔다.
 *
 * 규칙(표시 단계에서만 — DB 값은 바꾸지 않는다, 일정·국가 데이터 기반, 추정 없음):
 * - 목적지 라벨이 나라 이름(또는 「프랑스, 스위스」처럼 나라 이름 목록)이고,
 * - 그 나라가 상품의 국가 태그·countryKey 어디에도 없고, 상품 제목에도 지명으로 나오지 않으면
 *   → 상품 국가 데이터로 다시 정한다: 단일 국가 = 그 나라, 다국가 = 좁은 권역(PR204 기준과 동일).
 * - 국가 데이터가 없거나 한글 이름으로 풀 수 없는 키가 섞여 있으면 그대로 둔다(판단 근거 부족).
 */

/** 한글 나라 이름 → 그 이름 자체가 browse 국가 라벨인지(국가 키로 왕복되는지) */
export function isKnownCountryLabel(label: string): boolean {
  const t = clean(label)
  if (!t) return false
  const slug = countrySlugFromLabel(t)
  if (koreanCountryLabelFromBrowseSlug(slug) === t) return true
  return Object.values(COUNTRY_KEY_KO_SUPPLEMENT).includes(t)
}

/** 짧은 한글 지명이 더 긴 단어(비즈니스⊃니스) 안에 끼지 않고 나오는지 */
function placeTokenMentionedInTitle(title: string, token: string): boolean {
  const h = clean(title)
  const t = clean(token)
  if (!h || !t || !h.includes(t)) return false
  if (t.length >= 3) return true
  const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![가-힣])${esc}(?![가-힣])`, 'u').test(h)
}

let countryTermsIndex: Map<string, string[]> | null = null
/** 메가메뉴 국가 열의 한글 지명 term (프랑스 → 파리·니스·보르도 …). 2글자 이상 한글만 */
function countryMegaMenuTerms(countryLabel: string): string[] {
  if (!countryTermsIndex) {
    const m = new Map<string, string[]>()
    for (const tab of MEGA_MENU_TAB_DEFINITIONS) {
      if (tab.localDeparture) continue
      for (const g of tab.groups) {
        for (const leaf of g.cities) {
          if (leaf.kind !== 'country') continue
          const terms = (leaf.terms ?? []).map((x) => clean(x)).filter((x) => /^[가-힣]{2,}$/u.test(x))
          m.set(leaf.label, [...new Set([...(m.get(leaf.label) ?? []), ...terms])])
        }
      }
    }
    countryTermsIndex = m
  }
  return countryTermsIndex.get(clean(countryLabel)) ?? []
}

/** 상품 국가 데이터(태그 + countryKey)의 한글 라벨. 풀 수 없는 키가 있으면 null(판단 보류) */
export function productCountryLabelsFromGeo(geo: PublicRegionPlaceGeo): Set<string> | null {
  const keys = new Set<string>(distinctProductCountryKeys(geo))
  const ck = clean(geo.countryKey).toLowerCase()
  if (ck) keys.add(ck)
  if (keys.size === 0) return null
  const out = new Set<string>()
  for (const k of keys) {
    const ko = koreanCountryLabelForCountryKey(k)
    if (!ko) return null
    out.add(ko)
  }
  return out
}

/**
 * 목적지 라벨의 나라가 상품 국가 데이터와 모순인지.
 * 모순이면 교정 라벨(단일 국가명/좁은 권역), 아니면 null.
 */
export function resolveGeoContradictedPlaceLabel(
  label: string | null | undefined,
  geo: PublicRegionPlaceGeo,
): string | null {
  const t = clean(label)
  if (!t) return null
  const tokens = splitRegionParts(t)
  // 메가메뉴 국가 열(LC)이면서 browse 국가 라벨인 것만 — 오키나와·간사이·하와이 같은 지방·도시 라벨은 판단하지 않음
  if (
    tokens.length === 0 ||
    !tokens.every((x) => isKnownCountryLabel(x) && classifyMegaMenuDestinationLabel(x) === 'country')
  ) {
    return null
  }
  // 국가 태그(공급사 일정 기반 동기화 목록)가 있어야 판단 — countryKey 하나만으로는 다국가 상품을 오판할 수 있음
  if (!(geo.countryTagKeys ?? []).some((k) => clean(k))) return null
  if (tokens.some((x) => isSupraNationalRegionPlaceLabel(x))) return null
  const productLabels = productCountryLabelsFromGeo(geo)
  if (!productLabels || productLabels.size === 0) return null
  if (tokens.some((x) => productLabels.has(x))) return null
  // 상품 국가 데이터가 권역(서유럽·코카서스 3국 등)이면 그 메가메뉴 열에 속한 나라는 모순 아님
  const groups = megaMenuGroupCountrySets().filter((g) => productLabels.has(g.label))
  if (groups.some((g) => tokens.some((x) => g.countries.has(x)))) return null
  const title = clean(geo.title)
  if (tokens.some((x) => placeTokenMentionedInTitle(title, x))) return null
  // 제목에 그 나라의 메가메뉴 지명(파리·프라하 등)이 지명으로 나오면 공급사 원문 근거 — 그대로
  if (tokens.some((x) => countryMegaMenuTerms(x).some((term) => placeTokenMentionedInTitle(title, term)))) return null
  const single = resolveSingleCountryLabelForProduct(geo)
  if (single) return single
  const region = resolveMultiCountryRegionLabel(geo)
  if (region) return region
  const fromKey = koreanCountryLabelForCountryKey(geo.countryKey)
  return fromKey && fromKey !== t ? fromKey : null
}

/**
 * 공개 화면 목적지 라벨 SSOT — (1) 나라가 상품 국가와 모순이면 국가 데이터로 교정,
 * (2) 권역 라벨이면 PR204 규칙(단일 국가=국가, 다국가=좁은 권역).
 */
export function resolvePublicProductPlaceLabel(label: string | null | undefined, geo: PublicRegionPlaceGeo): string {
  const fixed = resolveGeoContradictedPlaceLabel(label, geo)
  if (fixed) return fixed
  return resolvePublicRegionPlaceLabel(label, geo)
}

export type PublicDestinationFields = {
  primaryDestination?: string | null
  destination?: string | null
  destinationRaw?: string | null
}

/**
 * 공개 화면에 넘기는 목적지 3필드를 한 번에 교정 — (1) 나라가 상품 국가와 모순인 값(pkg-lt-0076 프랑스),
 * (2) 넓은 권역 라벨(유럽·동남아 등)은 PR204 규칙(단일 국가=국가, 다국가=좁은 권역).
 * 공백·줄바꿈만 다른 결과는 교정으로 보지 않고 원값 유지. 모든 공개 표시 경로(상세·메타·카드·갤러리·시즌·SSR 목록)의 SSOT.
 * (봉실장 12/01 19:06 — pkg-yb-0175 meta/og description 「(유럽)의 일정·출발 정보」 포함)
 */
export function resolveGeoConsistentDestinationFields<T extends PublicDestinationFields>(
  fields: T,
  geo: PublicRegionPlaceGeo | null | undefined,
  opts?: { scheduleDayTexts?: readonly string[] | null },
): T {
  if (!geo) return fields
  let out: T | null = null
  for (const k of ['primaryDestination', 'destination', 'destinationRaw'] as const) {
    const v = fields[k]
    if (typeof v !== 'string' || !v.trim()) continue
    // REGRESSION-FREEZE[public-place-label-geo-consistent]: 혜택 문구 목적지·상품명과 어긋난 도시 → 대표 도시(cityKey) — manifest
    const fixed = resolveEvidencedDestinationPlaceForGeo(v, geo, opts?.scheduleDayTexts) || resolvePublicProductPlaceLabel(v, geo)
    if (fixed && fixed.replace(/\s+/g, ' ').trim() !== v.replace(/\s+/g, ' ').trim()) {
      out ??= { ...fields }
      ;(out as PublicDestinationFields)[k] = fixed
    }
  }
  return out ?? fields
}

/** 목적지 필드 근거 교정 — cityKey 가 있을 때만 (public-title-place-evidence) */
export function resolveEvidencedDestinationPlaceForGeo(
  value: string | null | undefined,
  geo: PublicRegionPlaceGeo,
  scheduleDayTexts?: readonly string[] | null,
): string | null {
  if (!geo.cityKey) return null
  return resolveEvidencedDestinationPlace(value, {
    scheduleDayTexts: scheduleDayTexts ?? null,
    title: geo.title,
    countryKey: geo.countryKey,
    countryTagKeys: geo.countryTagKeys,
    countryRowLabel: geo.country,
    cityKey: geo.cityKey,
  })
}

/** 다국가 좁은 권역(동유럽·코카서스 3국 등)이면 그 라벨, 넓은 권역(유럽)·국가·도시면 null */
export function narrowMultiCountryRegionLabelOrNull(label: string | null | undefined): string | null {
  const t = String(label ?? '').replace(/\s+/g, ' ').trim()
  if (!t || !isSupraNationalRegionPlaceLabel(t) || isBroadUmbrellaRegionPlaceLabel(t)) return null
  return t
}

/** 일정 행 → 일차별 본문(제목·설명·동선) — 목적지 근거 대조용 */
export function scheduleDayTextsForPlaceEvidence(
  rows: readonly Record<string, unknown>[] | null | undefined,
): string[] {
  if (!rows) return []
  return rows.map((r) =>
    ['title', 'description', 'routeText', 'imageDisplayName']
      .map((k) => (typeof r?.[k] === 'string' ? (r[k] as string) : ''))
      .join(' '),
  )
}
