import { koreanCountryLabelFromBrowseSlug } from '@/lib/location-url-slugs'
import { termAppearsInHaystack } from '@/lib/geo-haystack-match'
import {
  buildOverseasProductMatchHaystack,
  type OverseasProductMatchInput,
} from '@/lib/match-overseas-product'
import { OVERSEAS_LOCATION_TREE_CLEAN } from '@/lib/overseas-location-tree'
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

/**
 * 메뉴 데이터에 도시가 적은 나라의 주요 도시·관광지 보강(일정 도시 칸 근거용).
 * 환승 허브(이스탄불·두바이·아부다비)는 목록에 있어도 환승 위치(첫날·마지막 날 등)는 일정 쪽에서 이미 뺀다.
 */
const EXTRA_COUNTRY_TERMS: Record<string, string[]> = {
  'united-arab-emirates': ['두바이', '아부다비', 'uae'],
  turkey: ['터키', 'turkey', 'türkiye'],
  spain: [
    '세비야', '그라나다', '톨레도', '발렌시아', '말라가', '론다', '코르도바', '사라고사', '빌바오',
    '산세바스티안', '팜플로나', '부르고스', '폰페라다', '레온', '산티아고 콤포스텔라', '포르토마린',
    '팔라스 데 레이', '사리아', '몬세라트', '세고비아', '살라망카', '아빌라', '마요르카', '이비자',
  ],
  portugal: ['리스본', '포르투', '파티마', '브라가', '신트라', '코임브라', '에보라', '나자레'],
  germany: [
    '하이델베르크', '칼스루에', '함부르크', '쾰른', '드레스덴', '로텐부르크', '퓌센', '슈투트가르트',
    '바덴바덴', '뒤셀도르프', '라이프치히', '하노버', '브레멘', '밤베르크',
  ],
  france: [
    '파리', '니스', '리옹', '마르세유', '엑상프로방스', '아비뇽', '스트라스부르', '콜마르', '몽생미셸',
    '보르도', '툴루즈', '벨포트', '칸', '루르드', '생장 피드 포르', '그라스', '고르드',
  ],
  italy: [
    '로마', '피렌체', '베니스', '베네치아', '밀라노', '폼페이', '소렌토', '나폴리', '시에나', '피사',
    '볼로냐', '베로나', '아말피', '카프리', '친퀘테레', '산레모', '루카', '라스페치아', '몬탈치노',
  ],
}

export function countryLabelForTagKey(countryKey: string): string | null {
  const k = countryKey.trim().toLowerCase()
  if (!k) return null
  return koreanCountryLabelFromBrowseSlug(k) ?? EXTRA_COUNTRY_LABELS[k] ?? null
}

/**
 * 국가 키 → 근거 문구(나라 이름 + 도시·별칭 + 소속 메뉴 그룹 이름).
 * 메가메뉴에서 이탈리아·프랑스 등은 '서유럽' 그룹의 도시라, 그룹 라벨만 보면 로마·파리·시칠리아가 빠진다.
 * 라벨을 모르는 국가는 null(판정 불가 → 근거 있는 것으로 둔다).
 */
export function countryEvidenceTerms(countryKey: string): string[] | null {
  const key = countryKey.trim().toLowerCase()
  const label = countryLabelForTagKey(key)
  if (!label) return null
  const out = new Set<string>([label])
  for (const t of EXTRA_COUNTRY_TERMS[key] ?? []) out.add(t)
  for (const region of TOP_NAV_MEGA_REGIONS) {
    for (const g of region.countryGroups ?? []) {
      const cities = g.cities ?? []
      const cityIsThis = cities.some((c) => c.label === label)
      if (g.countryLabel !== label && !cityIsThis) continue
      // 그룹 이름 자체(서유럽·코카서스 3국·중남미)도 소속 국가의 근거로 쓴다
      if (g.countryLabel.trim()) out.add(g.countryLabel)
      for (const c of cities) {
        if (g.countryLabel === label || c.label === label || c.label === g.countryLabel) {
          for (const t of c.terms ?? []) if (t.trim()) out.add(t)
        }
      }
    }
  }
  for (const g of OVERSEAS_LOCATION_TREE_CLEAN) {
    for (const c of g.countries) {
      if (c.countryKey.trim().toLowerCase() !== key) continue
      for (const a of c.aliases ?? []) if (a.trim()) out.add(a)
      for (const leaf of c.children ?? []) {
        if (leaf.nodeLabel.trim()) out.add(leaf.nodeLabel)
        for (const a of leaf.aliases ?? []) if (a.trim()) out.add(a)
      }
    }
  }
  return [...out]
}

export type CountryTextEvidenceInput = OverseasProductMatchInput & {
  destination?: string | null
  destinationRaw?: string | null
}

function firstTermIndex(haystack: string, terms: readonly string[]): number {
  const h = haystack.toLowerCase()
  if (!h) return Number.POSITIVE_INFINITY
  let best = Number.POSITIVE_INFINITY
  for (const raw of terms) {
    const t = raw.trim()
    if (t.length < 2 || !termAppearsInHaystack(t, haystack)) continue
    const at = h.indexOf(t.toLowerCase())
    if (at >= 0 && at < best) best = at
  }
  return best
}

/**
 * 태그 국가 중 제목·목적지 문구가 뒷받침하는 국가 키(소문자).
 * 근거 문구를 알 수 없는 국가(라벨 없음)는 뒷받침되는 것으로 둔다.
 */
export function computeGeoTextCountryKeys(
  input: CountryTextEvidenceInput,
  countryTagKeys: readonly string[],
  /** 일정 도시 칸에서 환승·경유를 뺀 방문지 문구(`itineraryVisitHaystack`). 없으면 제목·목적지만으로 판정 */
  itineraryVisitText?: string | null,
): string[] {
  const haystack = [buildOverseasProductMatchHaystack(input), itineraryVisitText ?? '']
    .filter((x) => x.trim())
    .join('\n')
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of countryTagKeys) {
    const key = raw.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    const terms = countryEvidenceTerms(key)
    // termAppearsInHaystack — 「발리사파리」⊃파리, 「터키항공」⊃터키 같은 부분문자열 오탐을 includes로 보지 않는다
    if (!terms || terms.some((t) => termAppearsInHaystack(t, haystack))) out.push(key)
  }
  return out
}

type EvidenceItem = {
  title?: string | null
  primaryDestination?: string | null
  destination?: string | null
  destinationRaw?: string | null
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

/**
 * 복합 상품 카드의 두 나라 이름(예: 그리스 · 튀르키예).
 * 순서는 목적지(pd)에 맞는 나라 우선, 없으면 제목에 먼저 나온 나라, 그다음 태그 순서.
 * 뒷받침 국가가 2개 미만이면 null.
 */
export function compoundCountryNamePair(item: EvidenceItem): [string, string] | null {
  const tagKeys = distinctTagKeys(item)
  if (tagKeys.length < 2) return null
  const evidenced = item.geoTextCountryKeys
    ? tagKeys.filter((k) => item.geoTextCountryKeys!.some((e) => e.trim().toLowerCase() === k))
    : tagKeys
  const pd = `${item.primaryDestination ?? ''} ${item.destination ?? ''} ${item.destinationRaw ?? ''}`
  const title = item.title ?? ''
  const ranked = evidenced
    .map((k, idx) => {
      const terms = countryEvidenceTerms(k) ?? [k]
      return { k, pdAt: firstTermIndex(pd, terms), titleAt: firstTermIndex(title, terms), idx }
    })
    .sort((a, b) => a.pdAt - b.pdAt || a.titleAt - b.titleAt || a.idx - b.idx)
  const labels: string[] = []
  for (const { k } of ranked) {
    const label = countryLabelForTagKey(k)
    if (label && !labels.includes(label)) labels.push(label)
    if (labels.length === 2) break
  }
  return labels.length === 2 ? [labels[0]!, labels[1]!] : null
}

/**
 * 대표(히어로) 후보 — 그 나라 페이지의 "자기 나라" 상품.
 * 태그(또는 근거 필드로 걸러진 태그)가 그 나라 하나뿐일 때만 true. 그리스+튀르키예처럼 근거가 2개국이면
 * 어느 쪽 나라 페이지에서도 히어로 우선 대상이 아니다(자기 나라 단독 상품이 있을 때 뒤로 보낸다).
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
