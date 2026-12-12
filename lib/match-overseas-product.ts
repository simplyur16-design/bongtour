/**
 * 해외 목적지 트리 ↔ 상품 매칭.
 * 우선순위: primaryDestination → destinationRaw → 레거시 destination → title → originSource (문자열 힙).
 * @see lib/overseas-location-tree.ts 트리 토큰
 */
import {
  buildCaucasusPackageTreeMatch,
  detectCaucasusPackageFromHaystack,
  detectCaucasusPackageFromKeys,
} from '@/lib/caucasus-package-detect'
import { SINGLE_CHAR_GEO_TERMS, termAppearsInHaystack } from '@/lib/geo-haystack-match'
import {
  OVERSEAS_LOCATION_TREE_CLEAN,
  matchTokensForCountryShallow,
  matchTokensForGroupShallow,
  matchTokensForLeaf,
  type OverseasRegionGroupNode,
} from '@/lib/overseas-location-tree'
import {
  resolveBrowseCityParamToCountryTagNodeKeys,
  resolveBrowseCountryParamToCountryKeySlugs,
} from '@/lib/browse-country-url-resolve'
import { resolveBrowseCityKeysForFilter } from '@/lib/browse-country-url-resolve'
import type { OverseasCountryNode, OverseasLeafNode } from '@/lib/overseas-location-tree.types'

/** G-3 / I-4: browse·트리 OR 매칭용 (Prisma select 최소 필드) */
export type CountryTagMatchSlice = {
  countryKey: string
  nodeKey: string | null
  /** browse include에서 생략 가능 — match는 countryKey·nodeKey만 사용 */
  groupKey?: string | null
  country?: { continentKey: string } | null
}

export type CityTagMatchSlice = {
  cityKey: string
}

/** 갤러리·API 등 최소 필드 */
export type OverseasProductMatchInput = {
  title: string
  originSource: string
  primaryDestination?: string | null
  destinationRaw?: string | null
  /** 레거시 DB 필드 */
  destination?: string | null
  /** 동남아·유럽 등 1차 권역 메타 */
  primaryRegion?: string | null
  country?: string | null
  city?: string | null
  /** 트리·마스터와 동일 스펙의 국가 슬러그 (`Product.countryKey`) */
  countryKey?: string | null
  /** I-3: SSOT 대륙·도시 FK */
  continentKey?: string | null
  cityKey?: string | null
  /** 마스터 도시 노드 키 (`Product.nodeKey`) */
  nodeKey?: string | null
  /** G-3: `ProductCountryTag` 보조 (없으면 기존 단일 geo만) */
  countryTags?: readonly CountryTagMatchSlice[]
  /** I-4: `ProductCityTag` 보조 */
  cityTags?: readonly CityTagMatchSlice[]
}

/**
 * 매칭용 단일 소문자 문자열. 필드 순서는 운영 우선순위와 동일.
 */
export function buildOverseasProductMatchHaystack(p: OverseasProductMatchInput): string {
  const parts = [
    p.primaryDestination,
    p.destinationRaw,
    p.primaryRegion,
    p.destination,
    p.title,
    p.originSource,
  ].filter((x): x is string => Boolean(x && String(x).trim()))
  return parts.join(' \n ').toLowerCase()
}

export type BrowseUrlGeo = {
  region: string | null
  country: string | null
  city: string | null
  /** `buildOverseasBrowseGeoResolution` — MegaMenuGroupCardCountry 기준 */
  regionCountryKeys?: readonly string[]
}

/** ProductCountryTag / ProductCityTag만으로 browse URL geo 일치 여부 */
export function productMatchesBrowseUrlGeo(
  product: OverseasProductMatchInput,
  geo: BrowseUrlGeo,
): boolean {
  const regionKeys = (geo.regionCountryKeys ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean)
  const cRaw = (geo.country ?? '').trim()
  const ctRaw = (geo.city ?? '').trim()
  const rRaw = (geo.region ?? '').trim()

  const hasRegion = regionKeys.length > 0 || Boolean(rRaw)
  const hasCountry = Boolean(cRaw)
  const hasCity = Boolean(ctRaw)
  if (!hasRegion && !hasCountry && !hasCity) return true

  const tags = product.countryTags ?? []
  const cityTags = product.cityTags ?? []

  if (regionKeys.length > 0) {
    const wantR = new Set(regionKeys)
    const regionOk = tags.some((t) => wantR.has((t.countryKey ?? '').trim().toLowerCase()))
    if (!regionOk) return false
  } else if (rRaw) {
    return false
  }

  if (hasCountry) {
    let wantC = resolveBrowseCountryParamToCountryKeySlugs(cRaw).map((x) => x.toLowerCase())
    if (regionKeys.length > 0) {
      const rSet = new Set(regionKeys)
      wantC = wantC.filter((k) => rSet.has(k))
    }
    if (wantC.length === 0) return false
    const wantSet = new Set(wantC)
    const countryOk = tags.some((t) => wantSet.has((t.countryKey ?? '').trim().toLowerCase()))
    if (!countryOk) return false
  }

  if (hasCity) {
    const wantCity = new Set(resolveBrowseCityKeysForFilter(ctRaw).map((x) => x.toLowerCase()))
    if (wantCity.size === 0) return false
    const cityTagOk = cityTags.some((t) => wantCity.has((t.cityKey ?? '').trim().toLowerCase()))
    let countryScope = regionKeys
    if (hasCountry) {
      const wantC = resolveBrowseCountryParamToCountryKeySlugs(cRaw).map((x) => x.toLowerCase())
      const rSet = new Set(regionKeys)
      countryScope =
        regionKeys.length > 0 ? wantC.filter((k) => rSet.has(k)) : wantC
    }
    const scopeSet = new Set(countryScope)
    const nodeOk =
      scopeSet.size > 0
        ? tags.some((t) => {
            const ck = (t.countryKey ?? '').trim().toLowerCase()
            const nk = (t.nodeKey ?? '').trim().toLowerCase()
            return scopeSet.has(ck) && Boolean(nk) && wantCity.has(nk)
          })
        : tags.some((t) => {
            const nk = (t.nodeKey ?? '').trim().toLowerCase()
            return Boolean(nk) && wantCity.has(nk)
          })
    if (!cityTagOk && !nodeOk) return false
  }

  return true
}

export function productMatchesOverseasDestinationTerms(
  product: OverseasProductMatchInput,
  terms: string[],
  urlGeo?: BrowseUrlGeo,
): boolean {
  const haystack = buildOverseasProductMatchHaystack(product)
  const termsMatch = (): boolean => {
    if (terms.length === 0) return true
    return terms.some((t) => {
      const k = t.trim().toLowerCase()
      return k.length > 0 && haystack.includes(k)
    })
  }

  if (!urlGeo) return termsMatch()

  const cRaw = (urlGeo.country ?? '').trim()
  const ctRaw = (urlGeo.city ?? '').trim()
  const rRaw = (urlGeo.region ?? '').trim()
  const hasUrlGeo = Boolean(rRaw || cRaw || ctRaw)
  if (!hasUrlGeo) return termsMatch()

  if (!productMatchesBrowseUrlGeo(product, urlGeo)) return false
  return termsMatch()
}

/** 메가메뉴 트리 leaf 활성화 — 태그로 동일 국가·리프(또는 국가 전체 태그) 매칭 */
export function productCountryTagMatchesLeafNode(
  country: OverseasCountryNode,
  leaf: OverseasLeafNode,
  tags?: readonly CountryTagMatchSlice[]
): boolean {
  if (!tags?.length) return false
  const wantCountry = country.countryKey.trim().toLowerCase()
  const leafKey = leaf.nodeKey.trim().toLowerCase()
  for (const t of tags) {
    const ck = (t.countryKey ?? '').trim().toLowerCase()
    if (ck !== wantCountry) continue
    const nk = (t.nodeKey ?? '').trim().toLowerCase()
    if (!nk) return true
    if (nk === leafKey) return true
    const leafTerms = matchTokensForLeaf(country, leaf)
    for (const term of leafTerms) {
      const low = term.trim().toLowerCase()
      if (!low) continue
      if (low === nk || nk.includes(low) || low.includes(nk)) return true
    }
  }
  return false
}

/** 국가 shallow(리프 없이 국가만) — 해당 국가키 태그가 있으면 활성 */
export function productCountryTagMatchesCountryShallowNode(
  country: OverseasCountryNode,
  tags?: readonly CountryTagMatchSlice[]
): boolean {
  if (!tags?.length) return false
  const want = country.countryKey.trim().toLowerCase()
  return tags.some((t) => (t.countryKey ?? '').trim().toLowerCase() === want)
}

/** I-4: 마스터 도시 키·다도시 태그 ↔ 트리 leaf */
export function productCityTagMatchesLeafNode(
  leaf: OverseasLeafNode,
  cityKey: string | null | undefined,
  cityTags?: readonly CityTagMatchSlice[],
): boolean {
  const lk = leaf.nodeKey.trim().toLowerCase()
  const pk = (cityKey ?? '').trim().toLowerCase()
  if (pk && pk === lk) return true
  return cityTags?.some((t) => (t.cityKey ?? '').trim().toLowerCase() === lk) ?? false
}

export type OverseasTreeMatchScope = 'leaf' | 'country' | 'group'

export type MatchProductToOverseasNodeResult = {
  scope: OverseasTreeMatchScope
  groupKey: string
  groupLabel: string
  countryKey?: string
  countryLabel?: string
  leafKey?: string
  leafLabel?: string
  /** 매칭에 사용된 토큰 (가장 긴 term 우선) */
  matchedTerm: string
  /** 나이아가라 폭포는 미국·캐나다 두 나라에 걸친다 — 캐나다 고유 근거(캐나다·토론토·퀘벡 등) 없이 '나이아가라' 하나만으로 캐나다로 읽은 결과(일차 나라 세기에서 약한 근거) */
  niagaraBorderOnly?: true
}

function bestTermInHaystack(haystack: string, terms: string[]): string | null {
  let best: string | null = null
  let bestLen = 0
  for (const t of terms) {
    const trimmed = t.trim()
    if (trimmed.length < 2 && !SINGLE_CHAR_GEO_TERMS.has(trimmed)) continue
    if (!termAppearsInHaystack(trimmed, haystack)) continue
    if (trimmed.length > bestLen) {
      best = trimmed
      bestLen = trimmed.length
    }
  }
  return best
}

/** 제목 선두·목적지에만 있는 1글자 국명(괌) — 긴 leaf 토큰(닛코)보다 우선 */
const SHORT_COUNTRY_LEAF_HINTS: Array<{
  term: string
  groupKey: string
  countryKey: string
  leafKey: string
  leafLabel: string
  countryLabel: string
}> = [
  {
    term: '괌',
    groupKey: 'guam-au-nz',
    countryKey: 'guam',
    leafKey: 'guam',
    leafLabel: '괌',
    countryLabel: '괌',
  },
]

/**
 * 필리핀 세부·제이파크 등 — 제목/목적지의 「아일랜드」는 EU 아일랜드(ireland)가 아님.
 * `세부 아일랜드`, `제이파크 아일랜드`, `인천세부인천` 등이 EU `아일랜드` leaf보다 우선.
 * REGRESSION-FREEZE[cebu-island-geo-priority]: 세부 아일랜드 → philippines/cebu — manifest
 */
const PHILIPPINES_CEBU_ISLAND_CONTEXT_RE =
  /(?:^|[\s#·/,，、])세부(?:\s*아일랜드|[\s#·/,，、]|$)|(?:^|[\s#·/,，、])세부[\s#·/,，、]|인천세부인천|\bcebu\b|제이파크|jpark|\bCEB\b/i

function earlyMatchPhilippinesCebuIslandContext(
  product: OverseasProductMatchInput,
): MatchProductToOverseasNodeResult | null {
  const haystack = buildOverseasProductMatchHaystack(product)
  if (!PHILIPPINES_CEBU_ISLAND_CONTEXT_RE.test(haystack)) return null

  const group = OVERSEAS_LOCATION_TREE_CLEAN.find((g) => g.groupKey === 'sea-taiwan-south-asia')
  const country = group?.countries.find((c) => c.countryKey === 'philippines')
  const leaf = country?.children.find((l) => l.nodeKey === 'cebu')
  if (!group || !country || !leaf) return null

  return {
    scope: 'leaf',
    groupKey: group.groupKey,
    groupLabel: group.groupLabel,
    countryKey: country.countryKey,
    countryLabel: country.countryLabel,
    leafKey: leaf.nodeKey,
    leafLabel: leaf.nodeLabel,
    matchedTerm: '세부',
  }
}

/**
 * 사이판 상품의 「아일랜드관광」(섬 관광)은 EU 아일랜드(ireland)가 아님.
 * REGRESSION-FREEZE[saipan-island-tour-geo-priority]: 사이판+아일랜드관광 → saipan — manifest
 */
const SAIPAN_ISLAND_TOUR_CONTEXT_RE = /사이판|\bsaipan\b/i

function earlyMatchSaipanIslandTourContext(
  product: OverseasProductMatchInput,
): MatchProductToOverseasNodeResult | null {
  const haystack = buildOverseasProductMatchHaystack(product)
  if (!SAIPAN_ISLAND_TOUR_CONTEXT_RE.test(haystack)) return null

  const group = OVERSEAS_LOCATION_TREE_CLEAN.find((g) => g.groupKey === 'guam-au-nz')
  const country = group?.countries.find((c) => c.countryKey === 'saipan')
  const leaf = country?.children.find((l) => l.nodeKey === 'saipan')
  if (!group || !country || !leaf) return null

  return {
    scope: 'leaf',
    groupKey: group.groupKey,
    groupLabel: group.groupLabel,
    countryKey: country.countryKey,
    countryLabel: country.countryLabel,
    leafKey: leaf.nodeKey,
    leafLabel: leaf.nodeLabel,
    matchedTerm: '사이판',
  }
}

/** 코카서스 3국(+두바이 연계) — `두바이` leaf가 더 길게 잡히기 전에 country 고정 */
function earlyMatchCaucasusPackage(
  product: OverseasProductMatchInput,
): MatchProductToOverseasNodeResult | null {
  const haystack = buildOverseasProductMatchHaystack(product)
  const keys = [
    product.countryKey,
    product.cityKey,
    product.nodeKey,
    ...(product.cityTags ?? []).map((t) => t.cityKey),
    ...(product.countryTags ?? []).map((t) => t.countryKey),
  ].filter((k): k is string => Boolean(k?.trim()))
  if (!detectCaucasusPackageFromHaystack(haystack) && !detectCaucasusPackageFromKeys(keys)) return null
  return buildCaucasusPackageTreeMatch()
}

function earlyMatchShortCountryLeaf(
  product: OverseasProductMatchInput,
): MatchProductToOverseasNodeResult | null {
  const haystack = buildOverseasProductMatchHaystack(product)
  const structuredHay = buildOverseasProductMatchHaystack({ ...product, title: '' })
  const title = (product.title ?? '').trim()

  for (const h of SHORT_COUNTRY_LEAF_HINTS) {
    const inStructured = termAppearsInHaystack(h.term, structuredHay)
    const titleLeads =
      title.startsWith(h.term) ||
      title.startsWith(`${h.term} `) ||
      title.includes(` ${h.term} `)
    if (!inStructured && !(termAppearsInHaystack(h.term, haystack) && titleLeads)) continue
    const group = OVERSEAS_LOCATION_TREE_CLEAN.find((g) => g.groupKey === h.groupKey)
    if (!group) continue
    return {
      scope: 'leaf',
      groupKey: h.groupKey,
      groupLabel: group.groupLabel,
      countryKey: h.countryKey,
      countryLabel: h.countryLabel,
      leafKey: h.leafKey,
      leafLabel: h.leafLabel,
      matchedTerm: h.term,
    }
  }
  return null
}

/**
 * 상품 문자열과 가장 잘 맞는 트리 노드( leaf → country → group )를 역추적.
 * 큐레이션·관리자 툴·로그용. 클라이언트 필터에는 `productMatchesOverseasDestinationTerms` 권장.
 */
/** 제목에서 나라 이름(국가 노드 한글 라벨·aliases, 하위 도시 제외)이 처음 나오는 위치 */
function titleCountryNamePositions(title: string, tree: OverseasRegionGroupNode[]): Array<{ group: OverseasRegionGroupNode; country: OverseasCountryNode; index: number }> {
  const t = title.toLowerCase()
  const out: Array<{ group: OverseasRegionGroupNode; country: OverseasCountryNode; index: number }> = []
  for (const group of tree) {
    for (const country of group.countries) {
      let best = -1
      for (const term of matchTokensForCountryShallow(country)) {
        const tt = term.trim().toLowerCase()
        if (tt.length < 2 || !/[가-힣]/.test(tt)) continue
        if (!termAppearsInHaystack(tt, t)) continue
        const i = t.indexOf(tt)
        if (i >= 0 && (best < 0 || i < best)) best = i
      }
      if (best >= 0) out.push({ group, country, index: best })
    }
  }
  return out.sort((a, b) => a.index - b.index)
}

/** 제목에 나라 이름이 2개 이상(서로 다른 나라) 적혀 있으면 먼저 적힌 나라 — 그 나라 leaf 가 원문에 있으면 leaf, 없으면 나라 단위 */
export function earlyMatchTitleListedMainCountry(
  product: OverseasProductMatchInput,
  tree: OverseasRegionGroupNode[] = OVERSEAS_LOCATION_TREE_CLEAN,
): MatchProductToOverseasNodeResult | null {
  const title = String(product.title ?? '').trim()
  if (!title) return null
  const pos = titleCountryNamePositions(title, tree)
  const distinct = new Set(pos.map((x) => x.country.countryKey))
  if (distinct.size < 2) return null
  const { group, country } = pos[0]!
  const haystack = buildOverseasProductMatchHaystack({ ...product, primaryDestination: null, destination: null, destinationRaw: null } as OverseasProductMatchInput)
  let leafBest: { leaf: OverseasLeafNode; term: string } | null = null
  for (const leaf of country.children) {
    const term = bestTermInHaystack(haystack, matchTokensForLeaf(country, leaf))
    if (term && (!leafBest || term.length > leafBest.term.length)) leafBest = { leaf, term }
  }
  const countryTerm = bestTermInHaystack(title.toLowerCase(), matchTokensForCountryShallow(country)) ?? country.countryLabel
  if (leafBest) {
    return { scope: 'leaf', groupKey: group.groupKey, groupLabel: group.groupLabel, countryKey: country.countryKey, countryLabel: country.countryLabel, leafKey: leafBest.leaf.nodeKey, leafLabel: leafBest.leaf.nodeLabel, matchedTerm: leafBest.term }
  }
  return { scope: 'country', groupKey: group.groupKey, groupLabel: group.groupLabel, countryKey: country.countryKey, countryLabel: country.countryLabel, matchedTerm: countryTerm }
}

export function matchProductToOverseasNode(
  product: OverseasProductMatchInput,
  tree: OverseasRegionGroupNode[] = OVERSEAS_LOCATION_TREE_CLEAN
): MatchProductToOverseasNodeResult | null {
  const caucasusPackage = earlyMatchCaucasusPackage(product)
  if (caucasusPackage) return caucasusPackage

  const philippinesCebu = earlyMatchPhilippinesCebuIslandContext(product)
  if (philippinesCebu) return philippinesCebu

  const saipanIslandTour = earlyMatchSaipanIslandTourContext(product)
  if (saipanIslandTour) return saipanIslandTour

  const shortCountry = earlyMatchShortCountryLeaf(product)
  if (shortCountry) return shortCountry

  // REGRESSION-FREEZE[multi-country-title-main-country-1212]: 제목에 나라 이름이 둘 이상 적힌 다국가 상품은 제목에 먼저 적힌 나라가 대표 — 글자 길이(잘츠부르크·부다페스트 5자)·트리 순서로 오스트리아가 이기던 문제(12/12 47개). 트리 데이터 뜻은 그대로 — manifest
  const titleMain = earlyMatchTitleListedMainCountry(product, tree)
  if (titleMain) return titleMain

  const haystack = buildOverseasProductMatchHaystack(product)

  let best: MatchProductToOverseasNodeResult | null = null
  const leafHits: MatchProductToOverseasNodeResult[] = []

  for (const group of tree) {
    for (const country of group.countries) {
      for (const leaf of country.children) {
        const term = bestTermInHaystack(haystack, matchTokensForLeaf(country, leaf))
        if (!term) continue
        const hit: MatchProductToOverseasNodeResult = {
          scope: 'leaf',
          groupKey: group.groupKey,
          groupLabel: group.groupLabel,
          countryKey: country.countryKey,
          countryLabel: country.countryLabel,
          leafKey: leaf.nodeKey,
          leafLabel: leaf.nodeLabel,
          matchedTerm: term,
        }
        leafHits.push(hit)
        if (!best || term.length > best.matchedTerm.length) best = hit
      }
    }
  }
  // REGRESSION-FREEZE[niagara-border-1212]: 나이아가라 폭포는 미국·캐나다에 걸친다. 가장 긴 글자가 이긴다는 규칙 때문에 '뉴욕, 워싱턴, 나이아가라'(미동부) 제목이
  // 캐나다 나이아가라로 잡혀 캐나다 목록에 뉴욕 카드가 생겼다(사장님 12/12 17:00). 캐나다 고유 근거(캐나다·토론토·퀘벡·밴쿠버 …)가 없으면
  // 나이아가라는 다른 나라 도시가 함께 있을 때 그 나라를 따르고, 나이아가라뿐이면 기존대로 캐나다(약한 근거 표시).
  if (best && best.countryKey === 'canada' && best.leafKey === 'niagara') {
    const canadaOnlyEvidence = !!canadaOnlyEvidenceTerm(haystack, tree)
    if (!canadaOnlyEvidence) {
      const others = leafHits.filter((h) => h.countryKey !== 'canada')
      const alt = others.reduce<MatchProductToOverseasNodeResult | null>((a, h) => (!a || h.matchedTerm.length > a.matchedTerm.length ? h : a), null)
      best = alt ?? { ...best, niagaraBorderOnly: true }
    }
  }
  if (best) return best

  for (const group of tree) {
    for (const country of group.countries) {
      const term = bestTermInHaystack(haystack, matchTokensForCountryShallow(country))
      if (!term) continue
      if (!best || term.length > best.matchedTerm.length) {
        best = {
          scope: 'country',
          groupKey: group.groupKey,
          groupLabel: group.groupLabel,
          countryKey: country.countryKey,
          countryLabel: country.countryLabel,
          matchedTerm: term,
        }
      }
    }
  }
  if (best) return best

  // REGRESSION-FREEZE[stored-country-fallback-1212]: 제목·목적지 글자로 나라를 못 찾으면 상품에 저장된 나라(countryKey·country)로 트리 나라를 찾는다 — '그 외'·권역만 0건(사장님 2026-12-12 12:58)
  // 나라 태그가 둘 이상인 다국가 상품(동유럽 3국 등)은 저장된 대표 나라 하나로 좁히지 않는다 — 아래 권역 매칭으로 동유럽 같은 묶음이 된다(12/12 pkg-yb-0175·0154·0237)
  const storedCountry = countryTagKeyCount(product) >= 2 ? null : matchStoredCountryToTree(product, tree)
  if (storedCountry) return storedCountry

  for (const group of tree) {
    const term = bestTermInHaystack(haystack, matchTokensForGroupShallow(group))
    if (!term) continue
    if (!best || term.length > best.matchedTerm.length) {
      best = {
        scope: 'group',
        groupKey: group.groupKey,
        groupLabel: group.groupLabel,
        matchedTerm: term,
      }
    }
  }

  return best
}

/**
 * 캐나다를 직접 가리키는 글자(트리 캐나다 나라 이름 토큰 또는 나이아가라가 아닌 캐나다 도시 토큰)가 글 안에 있으면 그 글자, 없으면 null.
 * 나이아가라는 미국·캐나다 양쪽이라 캐나다 근거로 세지 않는다 — 제목 매칭·전체 검사(캐나다 태그 근거)가 같은 규칙을 쓴다(niagara-border-1212).
 */
export function canadaOnlyEvidenceTerm(text: string, tree: OverseasRegionGroupNode[] = OVERSEAS_LOCATION_TREE_CLEAN): string | null {
  const hay = String(text ?? '').toLowerCase()
  if (!hay.trim()) return null
  for (const group of tree) {
    for (const country of group.countries) {
      if (country.countryKey !== 'canada') continue
      const ct = bestTermInHaystack(hay, matchTokensForCountryShallow(country))
      if (ct) return ct
      for (const leaf of country.children) {
        if (leaf.nodeKey === 'niagara') continue
        const lt = bestTermInHaystack(hay, matchTokensForLeaf(country, leaf))
        if (lt) return lt
      }
    }
  }
  return null
}

/** 상품 나라 태그(ProductCountryTag)의 서로 다른 나라 수 */
function countryTagKeyCount(product: Pick<OverseasProductMatchInput, 'countryTags'>): number {
  return new Set((product.countryTags ?? []).map((t) => String(t.countryKey ?? '').trim().toLowerCase()).filter(Boolean)).size
}

const normCountryWord = (v: string | null | undefined) => String(v ?? '').trim().toLowerCase().replace(/[\s·_]+/g, '').replace(/-/g, '')

/** 저장된 countryKey·country 가 트리 나라(키·이름·별칭·dbCountryValues) 또는 나라 안 지역(키·별칭)과 정확히 같을 때만 — 부분 일치·추정 없음 */
export function matchStoredCountryToTree(
  product: Pick<OverseasProductMatchInput, 'countryKey' | 'country'>,
  tree: OverseasRegionGroupNode[] = OVERSEAS_LOCATION_TREE_CLEAN
): MatchProductToOverseasNodeResult | null {
  const want = [product.countryKey, product.country].map(normCountryWord).filter((v) => v.length >= 2)
  if (!want.length) return null
  for (const w of want) {
    const hits: MatchProductToOverseasNodeResult[] = []
    for (const group of tree) {
      for (const country of group.countries) {
        const names = [country.countryKey, country.countryLabel, ...(country.aliases ?? []), ...(country.dbCountryValues ?? [])].map(normCountryWord)
        if (names.includes(w) && !['동유럽', '서유럽', '북유럽', '남유럽'].includes(w)) {
          hits.push({ scope: 'country', groupKey: group.groupKey, groupLabel: group.groupLabel, countryKey: country.countryKey, countryLabel: country.countryLabel, matchedTerm: w })
        }
      }
    }
    // 같은 이름이 여러 나라 칸에 걸리면(예: 일본 → 지방 여러 칸) 고르지 않는다 — 짐작 금지
    if (hits.length === 1) return hits[0]!
    if (hits.length > 1) continue
    for (const group of tree) {
      for (const country of group.countries) {
        for (const leaf of country.children) {
          const names = [leaf.nodeKey, leaf.nodeLabel, ...(leaf.aliases ?? [])].map(normCountryWord)
          if (names.includes(w)) {
            return { scope: 'leaf', groupKey: group.groupKey, groupLabel: group.groupLabel, countryKey: country.countryKey, countryLabel: country.countryLabel, leafKey: leaf.nodeKey, leafLabel: leaf.nodeLabel, matchedTerm: w } as MatchProductToOverseasNodeResult
          }
        }
      }
    }
  }
  return null
}
