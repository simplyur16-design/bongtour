/**
 * 등록대기 자동 힐링(gate-v2) Pixabay 검색어 — 영문 명소 검색어(사장님 승인 전 로컬 초안, 2026-12-04).
 * 왜: 예전엔 일차 제목+동선+도시 한글을 그대로 붙여(평균 46자, 제목이 동선과 겹쳐 반복) 검색해
 *     Pixabay(영어 기본, 낱말 전부 맞아야 함)에서 대부분 hits 0 이었다.
 * 무엇: 이미 쓰는 일차 명소 판정(planDayPhotoSave) 의 영문 명소명 → sightSearchQueries(도시 낱말 뺀 공식 검색어) 로 최대 2개.
 *       출국·귀국·이동일, 명소 없는 날(plan skip/empty)은 호출하지 않는다.
 * 안전: 검색어는 도시명 단독·명소+도시 금지(REGRESSION-FREEZE[place-dict-1128] no-city-in-query) 규칙을 그대로 따른다
 *       (sightSearchQueries 결과만 쓴다). 고른 사진은 register-gate-v2-heal.pixabayCandidateMatchesSight 로 검색한 명소가 맞아야 한다.
 * 끄기: BONGTOUR_PHOTO_SLOT_QUERY_V2=0 (기본 켬). 이 파일은 결제·eSIM·DB 와 무관하다.
 */
import { planDayPhotoSave, type DaySaveRow } from '@/lib/photo-day-save-gate-1128'
import { foldPhotoText, scheduleOtherDaysText, scheduleRowSupplierText, sightProfile, sightSearchQueries } from '@/lib/photo-autofill-sight'
import { photoCountryConflictsPrimaryDay, primaryDayPlaceText } from '@/lib/photo-slot-country-1204'

/** 한 칸에서 부르는 검색어 수 상한(첫 검색어로 맞는 사진이 없을 때만 둘째를 부른다). */
export const PHOTO_SLOT_MAX_QUERIES = 2
const QUERY_MAX_LEN = 60

/** cityTerms = 일차 판정이 찾은 도시(영문). 후보 판정(evaluateAutofillCandidate)의 도시 앵커로만 쓰고 검색어에는 넣지 않는다. */
export type SlotSearchQuery = { q: string; sight: string; cityTerms: string[] }
export type SlotQueryPlan = { queries: SlotSearchQuery[]; sights: string[]; reason: string }

/**
 * 선택(기본 끔): 명소 검색어로 맞는 사진이 없을 때만 '명소 + 일차 도시(영문)' 검색어를 마지막에 한 번 더 부른다.
 * 동결 규칙(REGRESSION-FREEZE[place-dict-1128] no-city-in-query: 명소명에 도시를 덧붙인 검색어 금지)과 부딪히므로 BONGTOUR_PHOTO_SLOT_QUERY_CITY_FALLBACK=1 일 때만, 사장님·문과장 결정 뒤에 켠다.
 * 사진 판정은 그대로 명소 일치 + 공개 사진 관문이라 도시 사진만 걸리지는 않는다.
 */
export function photoSlotQueryCityFallbackEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.BONGTOUR_PHOTO_SLOT_QUERY_CITY_FALLBACK ?? '').trim() === '1'
}

export function photoSlotQueryV2Enabled(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.BONGTOUR_PHOTO_SLOT_QUERY_V2 ?? '').trim() !== '0'
}

/** 'Marble Mountains Da'(Da Nang 에서 도시 낱말을 떼다 남은 조각)·'Thousand Islands St' 처럼 끊긴 검색어는 버린다. */
function hasDanglingFragment(q: string): boolean {
  const toks = q.split(/\s+/).filter(Boolean)
  const frag = (t: string) => /^[A-Z][a-z]$/.test(t)
  const last = toks[toks.length - 1] ?? ''
  const first = toks[0] ?? ''
  if (toks.length >= 2 && frag(last)) return true
  if (toks.length >= 2 && frag(first) && !/^(?:Mt|St)$/.test(first)) return true
  return false
}

/** 여러 도시에 같은 이름이 있는 한 낱말 일반 지명(Chinatown 은 싱가포르·뉴욕·요코하마 모두) — 어느 도시 사진인지 확인할 수 없어 검색·채택하지 않는다. */
const CROSS_CITY_SINGLE_WORD = new Set(['chinatown', 'downtown', 'oldtown', 'harbor', 'harbour', 'marina', 'waterfront', 'skyline', 'beach', 'temple', 'market', 'cathedral', 'castle', 'palace', 'museum'])
export function isCrossCitySingleWord(sight: string): boolean {
  return CROSS_CITY_SINGLE_WORD.has(foldPhotoText(sight).replace(/ /g, ''))
}

export function slotQueryIsUsable(q: string): boolean {
  const s = String(q ?? '').trim()
  if (s.length < 4 || s.length > QUERY_MAX_LEN) return false
  if (/[^\x20-\x7e]/.test(s)) return false // 영문(ASCII)만: 한글·현지어 문자열은 Pixabay(영어)에서 맞지 않는다
  if (hasDanglingFragment(s)) return false
  if (isCrossCitySingleWord(s)) return false
  return sightProfile(s).kind === 'sight'
}

/**
 * 출발 항구(부산항 국제여객터미널 등)가 동선에 들어 있어 명소 판정이 한국 항구 도시의 명소(Busan Gamcheon Village)를 고른 경우,
 * 그날 제목에 그 항구 도시가 없으면(대마도 · 에보시타케 전망대) 그 명소는 그날 방문지가 아니다 — 검색하지 않는다(틀린 사진보다 빈칸).
 * 제목에 항구 도시가 있는 날(부산항)은 그대로 둔다. 마크 문구가 없는 일반 일차에는 적용하지 않는다.
 * 문과장 1204 검수: pkg-vg-0146 d1 에서 대마도 일차에 감천문화마을(부산) 사진이 채택됨.
 */
const PORT_MARKER_RE = /여객\s*터미널|국제\s*여객|연안\s*여객|부두|출항|입항|승선|페리|훼리|선착장/u
const KOREA_PORT_CITIES: ReadonlyArray<{ ko: RegExp; en: RegExp }> = [
  { ko: /부산/u, en: /\bbusan\b/i },
  { ko: /인천/u, en: /\bincheon\b/i },
  { ko: /제주/u, en: /\bjeju\b/i },
  { ko: /목포/u, en: /\bmokpo\b/i },
  { ko: /포항/u, en: /\bpohang\b/i },
  { ko: /속초/u, en: /\bsokcho\b/i },
  { ko: /동해/u, en: /\bdonghae\b/u },
  { ko: /군산/u, en: /\bgunsan\b/i },
  { ko: /여수/u, en: /\byeosu\b/i },
  { ko: /통영/u, en: /\btongyeong\b/i },
]
export function sightIsDeparturePortCityNotOnDay(sight: string, row: { title?: string | null; routeText?: string | null }): boolean {
  const text = `${row.title ?? ''} ${row.routeText ?? ''}`
  if (!PORT_MARKER_RE.test(text)) return false
  const title = String(row.title ?? '')
  return KOREA_PORT_CITIES.some((c) => c.en.test(sight) && !c.ko.test(title))
}

/** 일차 하나의 Pixabay 검색어(영문 명소). rows 는 그 상품의 전체 일정(다른 일차 명소 제외·원문 판정용). */
export function buildPixabaySlotQueries(
  row: DaySaveRow,
  opts: { destinationText?: string | null; maxDay: number; allRows: ReadonlyArray<DaySaveRow & Record<string, unknown>>; cityFallback?: boolean },
): SlotQueryPlan {
  const day = Number(row.day) || 0
  const allRows = opts.allRows
  const plan = planDayPhotoSave(
    {
      ...row,
      supplierText: scheduleRowSupplierText(row as never),
      otherDaysText: scheduleOtherDaysText(allRows as never, day),
    },
    { destinationText: opts.destinationText ?? '', maxDay: opts.maxDay, allRows },
  )
  if (plan.action !== 'search') {
    return { queries: [], sights: [], reason: plan.action === 'empty' ? `empty:${plan.reason}` : `skip:${plan.reason}` }
  }
  const queries: SlotSearchQuery[] = []
  const primaryPlace = primaryDayPlaceText(row)
  for (const sight of plan.sights) {
    if (sightIsDeparturePortCityNotOnDay(sight, row)) continue
    // 제목 앞자리 나라와 다른 명소(리마 일차의 테오티우아칸, 멕시코시티 일차의 이과수)는 검색하지 않는다.
    if (primaryPlace && photoCountryConflictsPrimaryDay(primaryPlace, sight)) continue
    const q = sightSearchQueries(sight)[0]
    if (!q || !slotQueryIsUsable(q)) continue
    if (queries.some((x) => x.q.toLowerCase() === q.toLowerCase())) continue
    queries.push({ q, sight, cityTerms: [...plan.derived.cityTerms] })
    if (queries.length >= PHOTO_SLOT_MAX_QUERIES) break
  }
  const city = plan.derived.cityTerms[0]
  if (opts.cityFallback && queries.length > 0 && city && !queries[0]!.q.toLowerCase().includes(city.toLowerCase())) {
    queries.push({ q: `${queries[0]!.q} ${city}`.slice(0, QUERY_MAX_LEN), sight: queries[0]!.sight, cityTerms: [...plan.derived.cityTerms] })
  }
  return { queries, sights: plan.sights, reason: queries.length > 0 ? `search:${plan.route}` : 'no_usable_query' }
}
