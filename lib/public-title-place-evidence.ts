/**
 * REGRESSION-FREEZE[public-place-label-geo-consistent]: 공개 짧은 제목·목적지 — 상품 데이터 근거 대조 — manifest
 *
 * 봉실장 12/01 19:54 (사장님 「당연히고쳐야지」): affected.csv B분류 제목 오류 전수 교정, 일정·상품 데이터 기반
 * (LLM 추정 금지), 근거 불충분이면 바꾸지 않음. 모든 공급사 수집·등록 상품은 공개 표시 시점에 같은 규칙을 탄다.
 *
 * 규칙 (표시 시점만 — DB·Product.title 불변):
 * - 짧은 제목 place 의 메가메뉴 계보(지명 + 상위 그룹)가 상품 국가 데이터(countryKey·국가 태그·국가 열·목적지)와
 *   전혀 겹치지 않으면 모순 → 상품 데이터 쪽 지명으로 (「예술의 나라」→ 나라(일본) ≠ 이탈리아, 「#동북지방」→ 대련(중국) ≠ 센다이(일본)).
 * - 목적지 값이 지명 없이 혜택 문구만(「5성 · 42만원 · 상당」)이면 상품 대표 도시(cityKey)로.
 * - 목적지 도시가 상품명에 없고, 상품 대표 도시(cityKey)가 상품명에 지명으로 나오면 대표 도시로 (청도 → 황산).
 * 판단할 데이터가 없으면 아무것도 바꾸지 않는다.
 */
import { megaMenuDiscoverParentsForLabel } from '@/lib/mega-menu-discover-parents'
import { MEGA_MENU_TAB_DEFINITIONS } from '@/lib/mega-menu-regions.data'
import {
  classifyMegaMenuDestinationLabel,
  firstMegaMenuLeafInText,
  megaMenuLeafMentionedInHaystack,
} from '@/lib/align-destination-to-mega-menu-leaf'
import { megaMenuClickLabelForCityKey } from '@/lib/mega-menu-click-label'
import { isKnownCountryLabel, koreanCountryLabelForCountryKey } from '@/lib/public-region-place-label'

/** 계보 비교에서 빼는 대륙·탭 줄기 (같은 대륙이라는 이유만으로 「일치」로 보지 않음) */
const BROAD_STEMS = new Set([
  '유럽',
  '중동',
  '아프리카',
  '동남아',
  '동남아시아',
  '서남아',
  '아시아',
  '오세아니아',
  '미주',
  '중남미',
  '남미',
])

function clean(v: unknown): string {
  return String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function splitTokens(v: unknown): string[] {
  return clean(v)
    .split(/\s*[·,/|]\s*/)
    .map((x) => x.trim())
    .filter(Boolean)
}

/** 지명 + 메가메뉴 상위(그룹·나라) — 대륙 줄기 제외. 메가메뉴에 없는 지명이면 빈 집합(판단 보류). */
export function megaMenuPlaceLineage(label: string | null | undefined): Set<string> {
  const t = clean(label)
  const out = new Set<string>()
  if (!t) return out
  // 메가메뉴 상위가 없는 지명(울란바토르 표기 변형 등)은 판단 보류 — 자기 자신만으로는 모순을 말할 수 없음
  const parents = megaMenuDiscoverParentsForLabel(t)
  if (parents.length === 0) return out
  out.add(t)
  for (const p of parents) if (!BROAD_STEMS.has(p)) out.add(p)
  return out
}

export type ProductPlaceEvidence = {
  countryKey?: string | null
  countryTagKeys?: readonly (string | null | undefined)[] | null
  /** Product.country (국가 열) */
  countryRowLabel?: string | null
  primaryDestination?: string | null
  cityKey?: string | null
}

/**
 * 상품 국가 데이터(countryKey·국가 태그·국가 열)의 계보 합집합. 국가 데이터가 없으면 null(판단 보류).
 * 목적지·cityKey 는 넣지 않는다 — 틀린 목적지(대련)가 스스로를 정당화하지 않게.
 */
export function productPlaceLineage(ev: ProductPlaceEvidence): Set<string> | null {
  const out = new Set<string>()
  const addLabel = (l: string | null | undefined) => {
    const t = clean(l)
    if (!t) return
    out.add(t)
    for (const x of megaMenuPlaceLineage(t)) out.add(x)
  }
  addLabel(koreanCountryLabelForCountryKey(ev.countryKey))
  for (const k of ev.countryTagKeys ?? []) addLabel(koreanCountryLabelForCountryKey(k))
  for (const tok of splitTokens(ev.countryRowLabel)) addLabel(tok)
  return out.size ? out : null
}

let tabIndex: Map<string, Set<string>> | null = null

/** 지명·그룹·공급사 GNB 줄기(일본·미국 등) → 메가메뉴 탭 id (유럽·일본·중국·동남아·오세아니아·미주·중남미) */
function megaMenuTabsForLabel(label: string): Set<string> {
  if (!tabIndex) {
    const m = new Map<string, Set<string>>()
    const add = (l: string, tab: string) => {
      const k = clean(l)
      if (!k) return
      if (!m.has(k)) m.set(k, new Set())
      m.get(k)!.add(tab)
    }
    for (const tab of MEGA_MENU_TAB_DEFINITIONS) {
      if (tab.localDeparture || tab.id === 'sports_theme') continue
      for (const g of tab.groups) {
        add(g.countryLabel, tab.id)
        for (const leaf of g.cities) {
          add(leaf.label, tab.id)
          for (const par of megaMenuDiscoverParentsForLabel(leaf.label)) add(par, tab.id)
        }
      }
    }
    tabIndex = m
  }
  const out = new Set<string>()
  for (const x of megaMenuPlaceLineage(label)) for (const t of tabIndex.get(x) ?? []) out.add(t)
  for (const t of tabIndex.get(clean(label)) ?? []) out.add(t)
  return out
}

/**
 * place 가 상품 국가 데이터와 다른 메가메뉴 탭(대륙급)에만 속하면 true — 나라(일본 탭) ↔ 이탈리아(유럽 탭),
 * 대련(중국 탭) ↔ 일본. 같은 탭 안(짐바브웨↔프랑스 태그, 뉴욕↔미국)은 데이터 누락일 수 있어 판단하지 않는다.
 * 어느 쪽이든 판단 근거가 없으면 false.
 */
export function isPlaceContradictingProduct(place: string | null | undefined, ev: ProductPlaceEvidence): boolean {
  const placeTabs = megaMenuTabsForLabel(clean(place))
  if (placeTabs.size === 0) return false
  const prod = productPlaceLineage(ev)
  if (!prod) return false
  const prodTabs = new Set<string>()
  for (const x of prod) for (const t of megaMenuTabsForLabel(x)) prodTabs.add(t)
  if (prodTabs.size === 0) return false
  for (const t of placeTabs) if (prodTabs.has(t)) return false
  return true
}

/** 목적지 값이 지명 없이 혜택·숫자 문구뿐인지 (「5성 · 42만원 · 상당」). 지명이 하나라도 있으면 false. */
export function isNonPlaceBenefitDestinationLabel(v: string | null | undefined): boolean {
  const tokens = splitTokens(v)
  if (tokens.length === 0) return false
  for (const tok of tokens) {
    const kind = classifyMegaMenuDestinationLabel(tok)
    if (kind === 'city' || kind === 'country' || kind === 'group') return false
    if (megaMenuDiscoverParentsForLabel(tok).length > 0) return false
    if (isKnownCountryLabel(tok)) return false
  }
  // 숫자+단위(5성·42만원·3박) 같은 혜택 표기가 있어야 함 — 지명 사전에 없는 지명(하롱베이 등)은 건드리지 않음
  return tokens.some((tok) => /\d\s*(?:성급?|만\s*원|원|%|박|일|회|H)\b|\d\s*(?:성급?|만\s*원|원|박|일|회)/i.test(tok))
}

/** 상품 대표 도시(cityKey) 메가 도시 라벨 — 상품 국가와 모순이면 null */
export function productCityKeyPlaceLabel(ev: ProductPlaceEvidence): string | null {
  const ck = clean(megaMenuClickLabelForCityKey(ev.cityKey))
  if (!ck || classifyMegaMenuDestinationLabel(ck) !== 'city') return null
  const countryOnly: ProductPlaceEvidence = {
    countryKey: ev.countryKey,
    countryTagKeys: ev.countryTagKeys,
    countryRowLabel: ev.countryRowLabel,
  }
  if (isPlaceContradictingProduct(ck, countryOnly)) return null
  return ck
}

/**
 * 목적지 필드 교정 (표시 시점). 바꿀 근거가 없으면 null.
 * - 혜택 문구뿐 → 대표 도시
 * - 도시 1개인데 상품명에 없고, 대표 도시는 상품명에 지명으로 나옴 → 대표 도시
 */
export function resolveEvidencedDestinationPlace(
  value: string | null | undefined,
  ev: ProductPlaceEvidence & {
    title?: string | null
    /** 일정 일차별 본문(제목·설명·동선) — 혜택 문구 목적지를 대표 도시로 바꿀 때 일정 근거 */
    scheduleDayTexts?: readonly string[] | null
  },
): string | null {
  const v = clean(value)
  if (!v) return null
  const city = productCityKeyPlaceLabel(ev)
  if (!city) return null
  const title = clean(ev.title)
  if (isNonPlaceBenefitDestinationLabel(v)) {
    // 상품명에 다른 나라 지명(프로방스·토스카나 등)이 있으면 대표 도시 근거가 서로 어긋남 → 바꾸지 않음
    const titleLeaf = title ? firstMegaMenuLeafInText(title) : null
    if (titleLeaf) {
      const a = megaMenuPlaceLineage(titleLeaf)
      const b = megaMenuPlaceLineage(city)
      if (a.size && b.size && ![...a].some((x) => b.has(x))) return null
    }
    // 근거: 상품명에 대표 도시가 지명으로 나오거나, 일정(첫날·마지막 날 제외) 일차의 절반 이상에 대표 도시가 나옴
    // (경유지만인 도시 — 이스탄불 경유 프로방스 일정 등 — 는 근거 불충분으로 그대로)
    if (title && megaMenuLeafMentionedInHaystack(city, title)) return city
    // 첫날·마지막 날(출발·귀국 경유)은 빼고 본다 — 일정이 3일 미만이면 전체
    const all = (ev.scheduleDayTexts ?? []).map(clean)
    const days = all.length >= 3 ? all.slice(1, -1) : all
    if (days.length > 0 && days.filter((d) => d.includes(city)).length * 2 >= days.length) return city
    return null
  }
  const tokens = splitTokens(v)
  if (
    tokens.length === 1 &&
    tokens[0] !== city &&
    classifyMegaMenuDestinationLabel(tokens[0]) === 'city' &&
    title &&
    !megaMenuLeafMentionedInHaystack(tokens[0], title) &&
    megaMenuLeafMentionedInHaystack(city, title)
  ) {
    return city
  }
  return null
}

/**
 * 짧은 제목 place 가 상품 데이터와 모순일 때 대신 쓸 지명 — 목적지 → 대표 도시 → 국가 열 순,
 * 메가메뉴 지명이고 상품 국가와 모순이 아닌 것만.
 */
export function pickProductConsistentPlace(
  ev: ProductPlaceEvidence & { destination?: string | null },
  isAllowed: (place: string) => boolean,
): string | null {
  const countryOnly: ProductPlaceEvidence = {
    countryKey: ev.countryKey,
    countryTagKeys: ev.countryTagKeys,
    countryRowLabel: ev.countryRowLabel,
  }
  const cands: string[] = [
    ...splitTokens(ev.primaryDestination),
    ...splitTokens(ev.destination),
    megaMenuClickLabelForCityKey(ev.cityKey),
    ...splitTokens(ev.countryRowLabel),
    koreanCountryLabelForCountryKey(ev.countryKey) ?? '',
  ]
    .map(clean)
    .filter(Boolean)
  for (const c of cands) {
    const kind = classifyMegaMenuDestinationLabel(c)
    if (kind !== 'city' && kind !== 'country') continue
    if (!isAllowed(c)) continue
    if (isPlaceContradictingProduct(c, countryOnly)) continue
    return c
  }
  return null
}
