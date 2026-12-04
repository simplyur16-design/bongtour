import { koreanCountryLabelFromBrowseSlug } from '@/lib/location-url-slugs'
import {
  productMatchesOverseasDestinationTerms,
  type OverseasProductMatchInput,
} from '@/lib/match-overseas-product'
import { TOP_NAV_MEGA_REGIONS } from '@/lib/top-nav-resolve'

/**
 * 복합(2개국 이상 태그) 상품이 "그 나라 페이지"에 들어갈 자격이 있는지 — 서버 browse(제목·목적지 문구 근거)와
 * 허브 클라이언트 필터(태그)를 같은 규칙으로 맞춘다.
 * - 서버 허브 카탈로그가 상품별 `geoTextCountryKeys`(태그 국가 중 제목·목적지 문구가 뒷받침하는 국가)를 내려준다.
 * - 클라이언트는 태그가 2개국 이상인 상품만 이 목록으로 걸러낸다(단일 국가 상품은 태그 그대로).
 * - 필드가 없는 예전 캐시 응답은 걸러내지 않는다(호환).
 */

/** 국가 라벨이 BROWSE_SLUG_TO_KR_LABEL에 없는 키 보강 */
const EXTRA_COUNTRY_LABELS: Record<string, string> = {
  'united-arab-emirates': '아랍에미리트',
  'united-states': '미국',
  'united-kingdom': '영국',
  newzealand: '뉴질랜드',
}

const EXTRA_COUNTRY_TERMS: Record<string, string[]> = {
  'united-arab-emirates': ['두바이', '아부다비', 'uae'],
  turkey: ['터키', 'turkey', 'türkiye'],
}

export function countryLabelForTagKey(countryKey: string): string | null {
  const k = countryKey.trim().toLowerCase()
  if (!k) return null
  return koreanCountryLabelFromBrowseSlug(k) ?? EXTRA_COUNTRY_LABELS[k] ?? null
}

/** 국가 키 → 근거 문구(나라 이름 + 그 나라 메뉴 그룹 도시 용어). 라벨을 모르는 국가는 null(판정 불가). */
export function countryEvidenceTerms(countryKey: string): string[] | null {
  const label = countryLabelForTagKey(countryKey)
  if (!label) return null
  const out = new Set<string>([label])
  for (const t of EXTRA_COUNTRY_TERMS[countryKey.trim().toLowerCase()] ?? []) out.add(t)
  for (const region of TOP_NAV_MEGA_REGIONS) {
    for (const g of region.countryGroups ?? []) {
      if (g.countryLabel !== label) continue
      for (const c of g.cities) for (const t of c.terms) out.add(t)
    }
  }
  return [...out]
}

export type CountryTextEvidenceInput = OverseasProductMatchInput & {
  destination?: string | null
  destinationRaw?: string | null
}

/**
 * 태그 국가 중 제목·목적지 문구가 뒷받침하는 국가 키(소문자).
 * 근거 문구를 알 수 없는 국가(라벨 없음)는 뒷받침되는 것으로 둔다.
 */
export function computeGeoTextCountryKeys(
  input: CountryTextEvidenceInput,
  countryTagKeys: readonly string[],
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of countryTagKeys) {
    const key = raw.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    const terms = countryEvidenceTerms(key)
    if (!terms || productMatchesOverseasDestinationTerms(input, terms, undefined)) out.push(key)
  }
  return out
}

type EvidenceItem = {
  countryTags?: Array<{ countryKey: string }>
  geoTextCountryKeys?: string[] | null
}

function distinctTagKeys(item: EvidenceItem): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const t of item.countryTags ?? []) {
    const k = (t.countryKey ?? '').trim().toLowerCase()
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(k)
  }
  return out
}

/**
 * 국가 페이지 목록에서, 그 나라를 태그만 갖고 문구 근거가 없는 복합 상품을 뺀다.
 * 결과가 비면(근거 필드 오류 방지) 원본을 그대로 돌려준다.
 */
export function dropCompoundWithoutCountryTextEvidence<T extends EvidenceItem>(
  items: T[],
  pageCountryKeys: readonly string[],
): T[] {
  const keys = new Set(pageCountryKeys.map((k) => k.trim().toLowerCase()).filter(Boolean))
  if (keys.size === 0) return items
  const kept = items.filter((it) => {
    const evidence = it.geoTextCountryKeys
    if (!evidence) return true
    if (distinctTagKeys(it).length < 2) return true
    return evidence.some((k) => keys.has(k.trim().toLowerCase()))
  })
  return kept.length > 0 ? kept : items
}

/** 복합 상품 카드의 두 나라 이름(예: 그리스 · 튀르키예). 뒷받침 국가가 2개 미만이면 null. */
export function compoundCountryNamePair(item: EvidenceItem): [string, string] | null {
  const tagKeys = distinctTagKeys(item)
  if (tagKeys.length < 2) return null
  const evidenced = item.geoTextCountryKeys
    ? tagKeys.filter((k) => item.geoTextCountryKeys!.some((e) => e.trim().toLowerCase() === k))
    : tagKeys
  const labels: string[] = []
  for (const k of evidenced) {
    const label = countryLabelForTagKey(k)
    if (label && !labels.includes(label)) labels.push(label)
    if (labels.length === 2) break
  }
  return labels.length === 2 ? [labels[0]!, labels[1]!] : null
}

/**
 * 대표(히어로) 후보 — 그 나라 페이지의 "자기 나라" 상품(태그가 그 나라 하나뿐이거나, 복합이어도 첫 근거 국가가 그 나라).
 * 서버 geo 응답처럼 태그가 없는 목록은 모두 자기 나라로 본다.
 */
export function isOwnCountryProduct(item: EvidenceItem, pageCountryKeys: readonly string[]): boolean {
  const keys = new Set(pageCountryKeys.map((k) => k.trim().toLowerCase()).filter(Boolean))
  const tagKeys = distinctTagKeys(item)
  if (keys.size === 0 || tagKeys.length === 0) return true
  const evidence = item.geoTextCountryKeys?.map((k) => k.trim().toLowerCase())
  const effective = evidence ? tagKeys.filter((k) => evidence.includes(k)) : tagKeys
  return effective.length === 1 && keys.has(effective[0]!)
}

/** 자기 나라 상품을 앞으로(상대 순서 유지). 자기 나라 상품이 없으면 원본 그대로. */
export function orderOwnCountryFirst<T extends EvidenceItem>(
  items: T[],
  pageCountryKeys: readonly string[],
): T[] {
  const own = items.filter((it) => isOwnCountryProduct(it, pageCountryKeys))
  if (own.length === 0 || own.length === items.length) return items
  return [...own, ...items.filter((it) => !isOwnCountryProduct(it, pageCountryKeys))]
}
