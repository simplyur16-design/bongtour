/**
 * 비슷한 일정 묶음 기준 (2026-12-11 사장님 승인 "추천 기준으로 묶음").
 * 상세 하단 '비슷한 일정 / 여행사별 비교'와 `/travel/similar-itinerary-compare`(from 기준 상품이 있을 때)가 같이 쓴다.
 *
 * REGRESSION-FREEZE[similar-group-criteria-1211]: 아래 네 가지가 모두 같아야 한 묶음 — manifest
 *  1) 같은 유형(패키지 / 항공+호텔 자유여행)
 *  2) 같은 박·일(하루 차이 넓히기 없음 — compareTripLengthMatch 그대로)
 *  3) 같은 출발공항(지방 출발은 같은 지방 공항끼리만, 출발공항 모르는 상품은 묶지 않음)
 *  4) 일차별 머무는 도시 순서가 대부분 같음(LCS ÷ 긴 쪽 길이 ≥ 0.8, 도시 4개 이하면 사실상 똑같아야 함)
 * 저장된 칸만 읽는다(스키마·새 칸 없음, 공급사·외부 요청 0, LLM 없음).
 */
import { compareTripLengthMatch, deriveTripNightsDays, type DeriveTripNightsDaysInput } from '@/lib/derive-trip-nights-days'
import { compareHomeTabOfDestination, resolveStayCityClusterFromToken } from '@/lib/similar-itinerary-compare-cluster'
import { isSimilarItineraryCompareFitProduct } from '@/lib/similar-itinerary-compare-kind'
import { airportOfKoreanText } from '@/lib/parse2/common/departure-raw'
import { isCanonicalOverseasSupplierKey, type CanonicalOverseasSupplierKey } from '@/lib/overseas-supplier-canonical-keys'

export const SIMILAR_GROUP_STAY_SEQ_MIN = 0.8
/** 일차 중 도시가 풀린 비율이 이보다 낮으면 도시 순서를 모르는 것으로 보고 묶지 않는다 */
export const SIMILAR_GROUP_STAY_RESOLVED_MIN = 0.5

export type SimilarGroupKind = 'package' | 'fit'

const AIRPORT_KEYS = new Set(['incheon', 'gimpo', 'busan', 'daegu', 'cheongju', 'jeju', 'muan', 'yangyang', 'gwangju'])
const REGIONAL_TAGS = new Set(['busan', 'cheongju', 'daegu', 'jeju'])

export function similarGroupKind(p: { listingKind?: string | null; productType?: string | null; slug?: string | null }): SimilarGroupKind {
  return isSimilarItineraryCompareFitProduct(p) ? 'fit' : 'package'
}

/**
 * 출발공항 키 — 지방출발 태그 → departureAirportLabel → 출발일 행 outboundDepartureAirport(한 공항으로 모일 때만).
 * 아무 것도 없으면 null(모름) — 인천으로 짐작하지 않는다.
 */
export function similarGroupDepartureAirport(p: {
  localDepartureTag?: readonly string[] | null
  departureAirportLabel?: string | null
  departureAirports?: ReadonlyArray<string | null | undefined> | null
}): string | null {
  const tags = [...new Set((p.localDepartureTag ?? []).map((t) => String(t).trim().toLowerCase()).filter((t) => REGIONAL_TAGS.has(t)))].sort()
  if (tags.length) return tags.join('+')
  const label = String(p.departureAirportLabel ?? '').trim().toLowerCase()
  if (AIRPORT_KEYS.has(label)) return label
  const fromRows = new Set<string>()
  for (const raw of p.departureAirports ?? []) {
    const s = String(raw ?? '').trim()
    if (!s) continue
    const k = AIRPORT_KEYS.has(s.toLowerCase()) ? s.toLowerCase() : airportOfKoreanText(s)
    if (k) fromRows.add(k)
  }
  return fromRows.size === 1 ? [...fromRows][0]! : null
}

export type StayScheduleRow = { day: number; cities?: readonly string[] | null; routeText?: string | null }

/** Product.schedule(JSON 문자열)에서 일차·도시 칸만 꺼낸다. 깨진 JSON이면 빈 배열. */
export function parseStayScheduleRows(schedule: string | null | undefined): StayScheduleRow[] {
  if (!schedule) return []
  let arr: unknown
  try {
    arr = JSON.parse(schedule)
  } catch {
    return []
  }
  if (!Array.isArray(arr)) return []
  const out: StayScheduleRow[] = []
  for (const r of arr) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const day = Number(o.day)
    if (!Number.isFinite(day)) continue
    const cities = Array.isArray(o.cities) ? o.cities.filter((c): c is string => typeof c === 'string') : null
    const routeText = typeof o.routeText === 'string' ? o.routeText : null
    out.push({ day, cities, routeText })
  }
  return out
}

const SPLIT = /\s*(?:\s-\s|–|—|→|->|>|~|·|,|\/)\s*/
const leafCache = new Map<string, string | null>()
/** 머무는 도시 토큰 — 활동어·「리틀 ○○」 별명·상품 권역 밖 도시는 도시로 받지 않는다(2026-12-12) */
function leafOf(tok: string, homeTab: string | null): string | null {
  const t = tok.trim()
  if (!t) return null
  const ck = `${homeTab ?? ''}\u0000${t}`
  const hit = leafCache.get(ck)
  if (hit !== undefined) return hit
  const v = resolveStayCityClusterFromToken(t, homeTab)?.label ?? null
  if (leafCache.size > 5000) leafCache.clear()
  leafCache.set(ck, v)
  return v
}

/** 하루에 마지막으로 풀리는 도시 = 그날 밤 머무는 곳. 순서: 일정 cities → 일정 routeText → ItineraryDay.city */
function stayCityOfDay(parts: Array<string | readonly string[] | null | undefined>, homeTab: string | null): string | null {
  for (const p of parts) {
    if (!p || (Array.isArray(p) && p.length === 0)) continue
    const toks = Array.isArray(p) ? p : String(p).split(SPLIT)
    let last: string | null = null
    for (const t of toks) {
      const l = leafOf(String(t), homeTab)
      if (l) last = l
    }
    if (last) return last
  }
  return null
}

export type StaySequence = { seq: string[]; resolvedRatio: number }

/** 일차별 머무는 도시 순서(연속 같은 도시는 하나로). 저장 일정·일차 도시 칸만 읽는다. */
export function deriveStayCitySequence(input: {
  scheduleRows?: readonly StayScheduleRow[] | null
  itineraryDays?: ReadonlyArray<{ day: number; city?: string | null }> | null
  tripDays?: number | null
  /** 상품 목적지 글자(primaryDestination·destination) — 권역 밖 도시를 거른다. 없으면 거르지 않음 */
  destinationHay?: string | null
}): StaySequence {
  const sc = input.scheduleRows ?? []
  const homeTab = compareHomeTabOfDestination(input.destinationHay)
  const idays = input.itineraryDays ?? []
  const nDays = Math.max(input.tripDays ?? 0, idays.length, sc.length)
  const seq: string[] = []
  let resolved = 0
  for (let d = 1; d <= nDays; d++) {
    const s = sc.find((x) => Number(x.day) === d)
    const i = idays.find((x) => Number(x.day) === d)
    const c = stayCityOfDay([s?.cities ?? null, s?.routeText ?? null, i?.city ?? null], homeTab)
    if (!c) continue
    resolved++
    if (seq[seq.length - 1] !== c) seq.push(c)
  }
  return { seq, resolvedRatio: nDays ? resolved / nDays : 0 }
}

function lcsLen(a: readonly string[], b: readonly string[]): number {
  const dp = new Array<number>(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    let prev = 0
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!
      dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(dp[j]!, dp[j - 1]!)
      prev = tmp
    }
  }
  return dp[b.length]!
}

/** LCS ÷ 긴 쪽 길이 */
export function staySequenceSimilarity(a: readonly string[], b: readonly string[]): number {
  const mx = Math.max(a.length, b.length)
  return mx ? lcsLen(a, b) / mx : 0
}

export function staySequenceUsable(s: StaySequence): boolean {
  return s.seq.length > 0 && s.resolvedRatio >= SIMILAR_GROUP_STAY_RESOLVED_MIN
}

export function staySequencesMostlyMatch(a: StaySequence, b: StaySequence): boolean {
  if (!staySequenceUsable(a) || !staySequenceUsable(b)) return false
  return staySequenceSimilarity(a.seq, b.seq) >= SIMILAR_GROUP_STAY_SEQ_MIN
}

export type SimilarGroupFacts = {
  id: string
  kind: SimilarGroupKind
  length: DeriveTripNightsDaysInput
  airport: string | null
  stay: StaySequence
}

/** 박·일 키(통계·묶음 버킷용). 일수를 모르면 null → 묶지 않음 */
export function similarGroupLengthKey(length: DeriveTripNightsDaysInput): string | null {
  const d = deriveTripNightsDays(length)
  if (d.tripDays == null) return null
  return `${d.tripNights ?? '?'}N${d.tripDays}D`
}

/** 네 기준이 모두 같을 때만 true. 출발공항·도시 순서를 모르면 false. */
export function sameSimilarGroup(a: SimilarGroupFacts, b: SimilarGroupFacts): boolean {
  if (a.kind !== b.kind) return false
  if (!compareTripLengthMatch(a.length, b.length)) return false
  if (!a.airport || !b.airport || a.airport !== b.airport) return false
  return staySequencesMostlyMatch(a.stay, b.stay)
}

export type SimilarSeries<T extends SimilarGroupFacts> = { key: string; kind: SimilarGroupKind; airport: string; members: T[] }

/**
 * 전체 상품을 묶음(series)으로 나눈다 — 통계용. 버킷(유형·박일·공항) 안에서 id 순으로 첫 상품을 대표로 두고
 * 대표와 도시 순서가 대부분 같으면 넣는다. 공항·박일·도시 순서를 모르는 상품은 넣지 않는다(ungrouped 로 돌려준다).
 */
export function buildSimilarSeries<T extends SimilarGroupFacts>(items: readonly T[]): { series: SimilarSeries<T>[]; ungrouped: T[] } {
  const buckets = new Map<string, T[]>()
  const ungrouped: T[] = []
  for (const p of items) {
    const lk = similarGroupLengthKey(p.length)
    if (!lk || !p.airport || !staySequenceUsable(p.stay)) {
      ungrouped.push(p)
      continue
    }
    const k = `${p.kind}|${lk}|${p.airport}`
    const arr = buckets.get(k)
    if (arr) arr.push(p)
    else buckets.set(k, [p])
  }
  const series: SimilarSeries<T>[] = []
  for (const [key, ms] of buckets) {
    const groups: T[][] = []
    for (const p of [...ms].sort((x, y) => x.id.localeCompare(y.id))) {
      let best = -1
      let bestS = -1
      for (let gi = 0; gi < groups.length; gi++) {
        const s = staySequenceSimilarity(groups[gi]![0]!.stay.seq, p.stay.seq)
        if (s >= SIMILAR_GROUP_STAY_SEQ_MIN && s > bestS) {
          best = gi
          bestS = s
        }
      }
      if (best >= 0) groups[best]!.push(p)
      else groups.push([p])
    }
    const [kind, , airport] = key.split('|') as [SimilarGroupKind, string, string]
    for (const g of groups) series.push({ key, kind, airport, members: g })
  }
  return { series, ungrouped }
}

/**
 * 비교 공급사 — 기존 7개 목록은 그대로 두고 한진만 더한다(사장님 2026-12-11 22:18 「한진도 넣어」).
 * 묶음·상세 여행사별 비교·비교 페이지가 같이 쓴다. 등록·수집 공급사 목록(CANONICAL_OVERSEAS_SUPPLIER_KEYS)은 바꾸지 않는다.
 */
export type SimilarCompareSupplierKey = CanonicalOverseasSupplierKey | 'hanjintour'

export function isSimilarCompareSupplierKey(k: string | null | undefined): k is SimilarCompareSupplierKey {
  const s = String(k ?? '')
  return isCanonicalOverseasSupplierKey(s) || s === 'hanjintour'
}

/**
 * 기준 상품(from) 없이 연 비교 페이지(사장님 2026-12-11 22:18 「새 기준으로 바꿔」) — 후보를 묶음(series)으로 나누고
 * 여행사가 가장 많은 묶음 하나만 보인다(같으면 상품 수 많은 쪽, 그다음 묶음 키·첫 id 순). 공항·박일·도시 순서를 모르는 상품은 넣지 않는다.
 */
export function pickSimilarSeriesForCompare<T extends SimilarGroupFacts & { supplierKey: string }>(items: readonly T[]): T[] {
  const { series } = buildSimilarSeries(items)
  let best: SimilarSeries<T> | null = null
  let bestAgencies = -1
  for (const s of series) {
    const agencies = new Set(s.members.map((m) => m.supplierKey)).size
    const better =
      !best ||
      agencies > bestAgencies ||
      (agencies === bestAgencies && s.members.length > best.members.length) ||
      (agencies === bestAgencies &&
        s.members.length === best.members.length &&
        `${s.key}|${s.members[0]!.id}`.localeCompare(`${best.key}|${best.members[0]!.id}`) < 0)
    if (better) {
      best = s
      bestAgencies = agencies
    }
  }
  return best ? [...best.members] : []
}
