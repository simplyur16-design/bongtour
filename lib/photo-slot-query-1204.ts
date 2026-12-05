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
import { SIGHT_ALIAS_GROUPS, foldPhotoText, scheduleOtherDaysText, scheduleRowSupplierText, sightProfile, sightSearchQueries, verifiedNativeSightAliases } from '@/lib/photo-autofill-sight'
import { photoCountryConflictsPrimaryDay, primaryDayPlaceText } from '@/lib/photo-slot-country-1204'
import { nativeLangForDestination, pixabayLangForNativeText, queryHasHangul } from '@/lib/photo-query-language-1205'
import { SOURCED_SIGHT_NAMES_1205, sourcedSightByEnglish, type SourcedSightName } from '@/lib/photo-sight-native-names-1205'
import { PLACE_NAMES } from '@/lib/register-photo-match-gate'

/** 한 칸에서 부르는 검색어 수 상한(첫 검색어로 맞는 사진이 없을 때만 둘째를 부른다). */
export const PHOTO_SLOT_MAX_QUERIES = 2
const QUERY_MAX_LEN = 60

/**
 * 영어 검색어 뒤에 붙는 현지어 검색어까지 합친 한 칸의 호출 상한(사장님 12/05 13:45 '영어와 현지(원어)로').
 * 순서: 명소1 영어 → 명소1 현지어 → 명소2 영어. 앞 검색어로 맞는 사진을 고르면 뒤는 부르지 않는다. 호출 간격·429 중단은 그대로(pixabayFillRun).
 */
export const PHOTO_SLOT_MAX_ATTEMPTS = 3

/**
 * cityTerms = 일차 판정이 찾은 도시(영문). 후보 판정(evaluateAutofillCandidate)의 도시 앵커로만 쓰고 검색어에는 넣지 않는다.
 * sight 는 항상 영문 명소명(후보 판정용). 현지어 검색어는 q 가 현지어이고 lang 에 Pixabay 문서 lang 값이 있다.
 */
export type SlotSearchQuery = { q: string; sight: string; cityTerms: string[]; lang?: string; native?: boolean }
/** queries = 영어 검색어(최대 2, 예전과 같음), nativeQueries = 같은 명소의 현지어 검색어(명소당 최대 1). */
export type SlotQueryPlan = { queries: SlotSearchQuery[]; nativeQueries: SlotSearchQuery[]; sights: string[]; reason: string }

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

/**
 * 도시 설명 문구(사전의 'Da Lat Vietnam highland city', 'Nha Trang beach Vietnam turquoise sea' 에서 도시를 뺀 나머지)는 명소 이름이 아니다.
 * 낱말이 모두 이 묘사어면 검색하지 않는다(다른 곳 바다·도시 사진이 걸린다).
 */
const CITY_DESCRIPTION_WORDS = new Set([
  'city', 'town', 'highland', 'highlands', 'coastal', 'beach', 'beaches', 'sea', 'ocean', 'turquoise', 'mountain', 'mountains', 'resort', 'old', 'ancient', 'historic',
  'modern', 'port', 'harbor', 'harbour', 'night', 'view', 'scenic', 'wide', 'angle', 'bay', 'island', 'lake', 'river', 'skyline', 'downtown', 'landscape', 'nature', 'blue', 'white', 'sand',
])
export function isCityDescriptionQuery(q: string): boolean {
  const toks = foldPhotoText(q).split(' ').filter(Boolean)
  return toks.length > 0 && toks.every((t) => CITY_DESCRIPTION_WORDS.has(t))
}

export function slotQueryIsUsable(q: string): boolean {
  const s = String(q ?? '').trim()
  if (s.length < 4 || s.length > QUERY_MAX_LEN) return false
  if (/[^\x20-\x7e]/.test(s)) return false // 영문(ASCII)만: 한글·현지어 문자열은 Pixabay(영어)에서 맞지 않는다
  if (isCityDescriptionQuery(s)) return false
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

/** 현지어 검색어로 쓸 수 있나: 한글 0, 길이 2~60, 도시·나라 이름만 아님(확인된 별칭·자료 표기만 들어온다). */
export function nativeSlotQueryIsUsable(q: string): boolean {
  const s = String(q ?? '').trim()
  if (s.length < 2 || s.length > QUERY_MAX_LEN) return false
  if (queryHasHangul(s)) return false
  return true
}

/**
 * 영문 명소 하나의 현지어 검색어(최대 1). 출처: ① 위키데이터 표기 자료(photo-sight-native-names-1205, QID 근거)
 * ② 기존 확인 별칭(verifiedNativeSightAliases: SIGHT_ALIAS_GROUPS·schedule-poi-regex-ssot 리터럴). 추측 번역은 넣지 않는다.
 * 상품 나라의 현지어(nativeLangForDestination)를 알면 그 언어 표기만 쓴다(일본 상품=일본어, 이탈리아 상품=이탈리아어).
 */
export function nativeQueryForSight(sight: string, destinationText: string | null | undefined): { q: string; lang: string } | null {
  const destLang = nativeLangForDestination(destinationText)
  const fromData = sourcedSightByEnglish(sight)
  const candidates: Array<{ text: string; entryLang: string | null }> = []
  if (fromData?.native && fromData.lang) candidates.push({ text: fromData.native, entryLang: fromData.lang })
  for (const a of verifiedNativeSightAliases(sight)) candidates.push({ text: a.alias, entryLang: null })
  for (const c of candidates) {
    if (!nativeSlotQueryIsUsable(c.text)) continue
    // 영어와 같은 표기(Manado·Prague Castle 처럼 현지어도 라틴 같은 글자)는 현지어 검색으로 따로 부르지 않는다
    if (foldPhotoText(c.text) === foldPhotoText(sight)) continue
    const lang = pixabayLangForNativeText(c.text, destinationText, c.entryLang)
    if (!lang || lang === 'en') continue
    if (destLang && lang !== destLang) continue
    if (!destLang && !c.entryLang) continue
    return { q: c.text.trim(), lang }
  }
  return null
}

/**
 * 명소 영문명에 들어 있는 도시가 그날 일정·상품 목적지 어디에도 없으면 다른 도시 명소다(사파 일차의 'Phu Quoc Hon Thom Cable Car').
 * 판정은 사전(PLACE_NAMES)의 도시 영문·한글 표기로만 한다. 도시를 모르는 명소는 건드리지 않는다.
 */
export function sightNamesCityOffDay(sight: string, allowedText: string): boolean {
  const s = ` ${foldPhotoText(sight)} `
  const allowedFold = ` ${foldPhotoText(allowedText)} `
  const allowedCompact = String(allowedText ?? '').replace(/\s+/g, '')
  for (const names of Object.values(PLACE_NAMES)) {
    const en = names.filter((n) => !queryHasHangul(n)).map((n) => foldPhotoText(n)).filter((n) => n.length >= 4)
    if (!en.some((n) => s.includes(` ${n} `))) continue
    const present = names.some((n) => (queryHasHangul(n) ? n.replace(/\s+/g, '').length >= 2 && allowedCompact.includes(n.replace(/\s+/g, '')) : !!foldPhotoText(n) && allowedFold.includes(` ${foldPhotoText(n)} `)))
    if (!present) return true
  }
  return false
}

/** 그날 원문(제목·동선·공급사 원문)에 나열된 이름 중 위키데이터 표기 자료에 있는 명소(한글 표기 일치). 일정 사전에 없어 '명소 없음'이던 날에만 쓴다. */
export function sourcedSightsInDayText(row: { title?: string | null; routeText?: string | null; supplierText?: string | null }): SourcedSightName[] {
  const text = [row.title, row.routeText, row.supplierText].map((x) => String(x ?? '')).join(' ').replace(/\s+/g, '')
  if (!text) return []
  const out: SourcedSightName[] = []
  for (const e of SOURCED_SIGHT_NAMES_1205) {
    if (!e.ko.some((k) => k.replace(/\s+/g, '').length >= 3 && text.includes(k.replace(/\s+/g, '')))) continue
    if (out.some((o) => o.qid === e.qid)) continue
    out.push(e)
  }
  return out
}

/**
 * 그날 원문에 기존 별칭 사전(SIGHT_ALIAS_GROUPS)의 한글 표기(3자 이상)가 있으면 그 그룹의 영문 표기(첫 라틴 표기)를 명소로 쓴다(왓프라탓 도이수텝 → doi suthep).
 * 새 번역이 아니라 이미 확인된 별칭 자료만 쓴다.
 */
export function aliasGroupSightsInDayText(row: { title?: string | null; routeText?: string | null; supplierText?: string | null }): string[] {
  const text = [row.title, row.routeText, row.supplierText].map((x) => String(x ?? '')).join(' ').replace(/\s+/g, '')
  if (!text) return []
  const out: string[] = []
  for (const g of SIGHT_ALIAS_GROUPS) {
    const ko = g.filter((m) => queryHasHangul(m)).map((m) => m.replace(/\s+/g, '')).filter((m) => m.length >= 3)
    if (!ko.some((k) => text.includes(k))) continue
    const en = g.find((m) => /^[\x20-\x7e]+$/.test(m) && /[a-z]/i.test(m))
    if (!en) continue
    const title = en.replace(/\b([a-z])/g, (c) => c.toUpperCase())
    if (!out.some((o) => foldPhotoText(o) === foldPhotoText(title))) out.push(title)
  }
  return out
}

/** 한 칸에서 실제로 부를 순서: 명소마다 영어 → 같은 명소 현지어. 최대 PHOTO_SLOT_MAX_ATTEMPTS. */
export function slotSearchAttempts(plan: Pick<SlotQueryPlan, 'queries' | 'nativeQueries'>): SlotSearchQuery[] {
  const out: SlotSearchQuery[] = []
  for (const en of plan.queries) {
    out.push(en)
    const nat = plan.nativeQueries.find((n) => n.sight === en.sight)
    if (nat) out.push(nat)
  }
  const seen = new Set<string>()
  return out
    .filter((x) => {
      const k = `${x.q.toLowerCase()}|${x.lang ?? ''}`
      if (queryHasHangul(x.q) || seen.has(k)) return false
      seen.add(k)
      return true
    })
    .slice(0, PHOTO_SLOT_MAX_ATTEMPTS)
}

/** 일차 하나의 Pixabay 검색어(영문 명소 + 현지어). rows 는 그 상품의 전체 일정(다른 일차 명소 제외·원문 판정용). */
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
  const supplierText = scheduleRowSupplierText(row as never)
  // 일정 사전에 없어 '명소 없음'이던 날: 그날 원문에 나열된 이름이 위키데이터 표기 자료에 있으면 그 명소로 찾는다(1순위 = 그날 원문 명소, R03-01).
  const sourcedForDay = () => {
    const dayRow = { title: row.title, routeText: row.routeText, supplierText }
    const list = [...sourcedSightsInDayText(dayRow).map((e) => e.en), ...aliasGroupSightsInDayText(dayRow)]
    return list.filter((x, i) => list.findIndex((y) => foldPhotoText(y) === foldPhotoText(x)) === i)
  }
  let sights: string[]
  let route: string
  let cityTerms: string[]
  if (plan.action === 'search') {
    sights = [...plan.sights]
    route = plan.route
    cityTerms = [...plan.derived.cityTerms]
  } else if (plan.action === 'skip' && plan.reason === 'no_sight') {
    sights = sourcedForDay()
    route = 'own_sourced'
    cityTerms = [...plan.derived.cityTerms]
    if (sights.length === 0) return { queries: [], nativeQueries: [], sights: [], reason: `skip:${plan.reason}` }
  } else {
    return { queries: [], nativeQueries: [], sights: [], reason: plan.action === 'empty' ? `empty:${plan.reason}` : `skip:${plan.reason}` }
  }
  const allowedCityText = [row.title, row.routeText, row.description, supplierText, opts.destinationText].map((x) => String(x ?? '')).join(' ')
  const collect = (list: readonly string[]) => {
    const queries: SlotSearchQuery[] = []
    const nativeQueries: SlotSearchQuery[] = []
    const primaryPlace = primaryDayPlaceText(row)
    for (const sight of list) {
      if (sightIsDeparturePortCityNotOnDay(sight, row)) continue
      // 제목 앞자리 나라와 다른 명소(리마 일차의 테오티우아칸, 멕시코시티 일차의 이과수)는 검색하지 않는다.
      if (primaryPlace && photoCountryConflictsPrimaryDay(primaryPlace, sight)) continue
      // REGRESSION-FREEZE[photo-query-en-native-1205]: 명소 이름의 도시가 그날·상품 어디에도 없으면 다른 도시 명소(사파 일차의 푸꾸옥 혼텀) — manifest
      if (sightNamesCityOffDay(sight, allowedCityText)) continue
      const q = sightSearchQueries(sight)[0]
      if (!q || !slotQueryIsUsable(q)) continue
      if (queries.some((x) => x.q.toLowerCase() === q.toLowerCase())) continue
      queries.push({ q, sight, cityTerms: [...cityTerms] })
      const nat = nativeQueryForSight(sight, opts.destinationText)
      if (nat && !nativeQueries.some((x) => x.q === nat.q)) nativeQueries.push({ q: nat.q, sight, cityTerms: [...cityTerms], lang: nat.lang, native: true })
      if (queries.length >= PHOTO_SLOT_MAX_QUERIES) break
    }
    return { queries, nativeQueries }
  }
  let { queries, nativeQueries } = collect(sights)
  // 사전 명소가 모두 검색어로 못 쓰이면(잘림·일반명) 그날 원문의 위키데이터 표기 명소로 한 번 더 본다.
  if (queries.length === 0 && plan.action === 'search') {
    const extra = sourcedForDay().filter((s) => !sights.includes(s))
    if (extra.length > 0) {
      ;({ queries, nativeQueries } = collect(extra))
      if (queries.length > 0) {
        sights = [...sights, ...extra]
        route = 'own_sourced'
      }
    }
  }
  const city = cityTerms[0]
  if (opts.cityFallback && queries.length > 0 && city && !queries[0]!.q.toLowerCase().includes(city.toLowerCase())) {
    queries.push({ q: `${queries[0]!.q} ${city}`.slice(0, QUERY_MAX_LEN), sight: queries[0]!.sight, cityTerms: [...cityTerms] })
  }
  return { queries, nativeQueries, sights, reason: queries.length > 0 ? `search:${route}` : 'no_usable_query' }
}
