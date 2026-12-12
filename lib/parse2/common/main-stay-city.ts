/**
 * 일정 원문 기준 대표 도시 = 가장 많이 묵는 도시 (사장님 2026-12-12 「도시별 분류」「일정 원문 기준」「파서가 정보를 다 잡아와야」, 봉실장 18:20·18:24 규칙 1).
 * - 일차마다 그날 묵는 도시 = 그날 이동 줄(routeText → 일차 제목 → 일차 도시 칸)에 나온 마지막 사전 도시. 마지막 날(귀국)은 세지 않는다.
 * - 경유·공항만 들르는 도시, 기내 박, 여행 나라(저장 나라 + 제목에 적힌 나라·도시의 나라)가 아닌 나라의 도시(예: 포르투갈 여행의 아부다비)는 세지 않는다.
 * - 나라 이름 항목(PLACE_DICT_COUNTRY_ONLY_KEYS)은 도시가 아니다 — 카드 이름이 될 수 없다.
 * - 가장 많이 묵는 도시, 같으면 먼저 나온 도시. 사전(place-dict)에 없는 이름은 쓰지 않는다(지어내지 않음).
 * 저장 원문만 읽는다(공급사·외부 요청 0, LLM 없음).
 */
import { PLACE_DICT_CITIES, PLACE_DICT_COUNTRIES, PLACE_DICT_COUNTRY_ONLY_KEYS, PLACE_DICT_SUPPLEMENT, PLACE_DICT_SUPPLEMENT_CITY_KEYS } from './place-dict'

export type MainStayDay = { day?: number | null; routeText?: string | null; title?: string | null; city?: string | null }
export type MainStayCityResult = { label: string; cityKey: string; countryKey: string; nights: number; perDay: (string | null)[] }
type DictCity = { label: string; cityKey: string | null; countryKey: string }

const norm = (s: string) => s.replace(/\([^)]*\)/g, '').replace(/[\s·,]+/g, '').toLowerCase()
// 나라 단위 묶음 키(uk-mix·norway-mix 등, 이름이 나라 이름)도 도시가 아니다
const COUNTRY_ONLY = new Set<string>([...PLACE_DICT_COUNTRY_ONLY_KEYS, ...PLACE_DICT_CITIES.filter((c) => /-mix$/.test(c.cityKey)).map((c) => c.cityKey)])
const BY_NAME = new Map<string, DictCity>()
for (const c of PLACE_DICT_CITIES) {
  if (COUNTRY_ONLY.has(c.cityKey)) continue
  for (const part of [c.label, ...c.label.split(/\s*·\s*/)]) if (norm(part).length >= 1 && !BY_NAME.has(norm(part))) BY_NAME.set(norm(part), { label: c.label, cityKey: c.cityKey, countryKey: c.countryKey })
}
for (const [label, countryKey] of Object.entries(PLACE_DICT_SUPPLEMENT)) {
  const n = norm(label)
  if (!n || BY_NAME.has(n)) continue
  BY_NAME.set(n, { label, cityKey: PLACE_DICT_SUPPLEMENT_CITY_KEYS[label] ?? null, countryKey })
}
const COUNTRY_BY_LABEL = new Map(Object.entries(PLACE_DICT_COUNTRIES).map(([k, v]) => [norm(v), k]))

/** 나라 이름 항목(오스트리아·스위스 등)인 cityKey — 카드 도시가 될 수 없다 */
export function isCountryOnlyCityKey(cityKey: string | null | undefined): boolean {
  return COUNTRY_ONLY.has(String(cityKey ?? '').trim())
}

const CITY_KEYS = new Set([...BY_NAME.values()].map((c) => c.cityKey).filter((k): k is string => !!k))
const BY_KEY = new Map([...BY_NAME.values()].filter((c) => c.cityKey).map((c) => [c.cityKey as string, c]))
/** cityKey → 사전 도시 */
export function dictCityByKey(cityKey: string): DictCity | null {
  return BY_KEY.get(cityKey) ?? null
}
/** 카드 도시가 될 수 있는 cityKey(사전 도시, 나라 이름 항목 아님) */
export function isDictCityKey(cityKey: string | null | undefined): boolean {
  return CITY_KEYS.has(String(cityKey ?? '').trim())
}

/** 사전 도시(나라 이름 항목 제외)를 이름으로 찾기 — 괄호·공백 무시, 정확히 같은 이름만 */
export function dictCityByName(name: string): DictCity | null {
  return BY_NAME.get(norm(name)) ?? null
}

/** 장거리 노선 경유지가 많은 나라 — 여행 나라가 아니면 그 도시는 경유로 본다 */
const HUB_COUNTRIES = new Set(['united-arab-emirates', 'qatar', 'ethiopia', 'singapore', 'uzbekistan', 'hongkong', 'taiwan', 'china', 'japan', 'korea'])
const TRANSIT_RE = /공항|경유|기내|환승|트랜짓|transit|airport|숙박\s*없음|귀국/i
const SUFFIX_RE = /(의|에서|에|으로|로|행|향발|도착|출발|이동|시내|근교|관광|입국|일대|지역)$/u

/** 토큰 안 낱말마다 사전 도시 찾기(조사·'도착/출발/이동' 같은 꼬리는 떼고 정확히 같은 이름만) */
function wordHits(tok: string): DictCity[] {
  const out: DictCity[] = []
  const whole = BY_NAME.get(norm(tok))
  if (whole) return [whole]
  for (const w0 of tok.split(/[\s()\[\]{}#|:'"“”‘’.!?*]+/)) {
    let w = w0.trim()
    for (let k = 0; k < 3 && w; k++) {
      const c = BY_NAME.get(norm(w))
      if (c) { out.push(c); break }
      const nx = w.replace(SUFFIX_RE, '')
      if (nx === w) break
      w = nx
    }
  }
  return out
}

function tokens(text: string): string[] {
  return String(text ?? '')
    .split(/\s*(?:-|→|>|\/|·|,|~|\n)\s*/)
    .map((t) => t.trim())
    .filter(Boolean)
}

/** 여행 나라: 저장 나라(사전 나라만) + 제목에 적힌 나라 이름. 제목의 도시 이름은 쓰지 않는다(산티아고 순례길→칠레 같은 동명 도시 오판 방지) */
export function tourCountryKeys(input: { countryKey?: string | null; title?: string | null }): Set<string> {
  const out = new Set<string>()
  if (input.countryKey && PLACE_DICT_COUNTRIES[input.countryKey]) out.add(input.countryKey)
  for (const t of String(input.title ?? '').split(/[\s/,·()\[\]#+&]+/)) {
    const n = norm(t)
    if (!n) continue
    const c = COUNTRY_BY_LABEL.get(n)
    if (c) out.add(c)
  }
  return out
}

/**
 * 경유지 도시: 경유 허브 나라(두바이·도하·아디스아바바 등) 도시인데 여행 나라(저장 나라·제목의 나라 이름)에 그 나라가 없음.
 * 묶음 나라(여러 나라) 상품의 저장 cityKey 가 경유지면 카드 도시가 될 수 없다 — 등록 경로·fix-all 이 같이 쓴다(봉실장 12/12 20:57, F04A260906EK000 두바이).
 */
export function isStopoverCityKey(cityKey: string | null | undefined, tour: { countryKey?: string | null; title?: string | null }): boolean {
  const k = String(cityKey ?? '').trim()
  const c = k ? dictCityByKey(k) : null
  if (!c || !HUB_COUNTRIES.has(c.countryKey)) return false
  return !tourCountryKeys(tour).has(c.countryKey)
}

/** 이동·귀국일: 묵는 도시가 없고 일정 글에 출발·공항·기내·귀국 표시만 있는 날(모르는 날로 세지 않음) */
export function isTransitDay(d: MainStayDay): boolean {
  const t = [d.routeText, d.title].map((x) => String(x ?? '')).join(' ')
  return /기내|귀국|숙박\s*없음|공항|출발|도착|인천|김해|김포|비행|항공/.test(t)
}

/** 그날 묵는 도시 — 경유·공항 토큰과 여행 나라 밖 도시는 뺀다 */
export function overnightCityOfDay(d: MainStayDay, countries: ReadonlySet<string>): DictCity | null {
  for (const t of [d.routeText, d.title, d.city]) {
    const hits: DictCity[] = []
    for (const tok of tokens(String(t ?? ''))) {
      if (TRANSIT_RE.test(tok)) continue
      for (const c of wordHits(tok)) {
        // 여행 나라(저장 나라·제목의 나라 이름) 밖의 도시는 묵는 도시로 세지 않는다(다나라 상품은 저장 나라에 남고 그 나라 도시가 카드 — 규칙 2). 여행 나라를 모르면(묶음 나라 키) 경유 허브 나라 도시만 뺀다
        if (countries.size ? !countries.has(c.countryKey) : HUB_COUNTRIES.has(c.countryKey)) continue
        hits.push(c)
      }
    }
    if (hits.length) return hits[hits.length - 1]!
  }
  return null
}

/** 일정 일차 → 가장 많이 묵는 도시(키 있는 사전 도시만). 없으면 null */
export function mainStayCity(days: readonly MainStayDay[], tour: { countryKey?: string | null; title?: string | null }): MainStayCityResult | null {
  const sorted = [...days].sort((a, b) => (a.day ?? 0) - (b.day ?? 0))
  if (sorted.length < 2) return null
  const strict = tourCountryKeys(tour)
  const perDay = sorted.slice(0, -1).map((d) => overnightCityOfDay(d, strict))
  // 여행 나라 안에서 묵는 도시를 못 찾으면 다른 나라 도시로 채우지 않는다(규칙 2 — 남의 나라 도시 카드 금지). 저장 나라가 틀린 상품은 fix-all 나라 판정이 먼저 고친다
  const count = new Map<string, { c: DictCity; n: number; first: number }>()
  perDay.forEach((c, i) => {
    if (!c || !c.cityKey) return
    const cur = count.get(c.cityKey)
    if (cur) cur.n++
    else count.set(c.cityKey, { c, n: 1, first: i })
  })
  const best = [...count.values()].sort((a, b) => b.n - a.n || a.first - b.first)[0]
  return best ? { label: best.c.label, cityKey: best.c.cityKey!, countryKey: best.c.countryKey, nights: best.n, perDay: perDay.map((c) => c?.label ?? null) } : null
}

/** 저장 일정(schedule JSON 문자열/배열 또는 ItineraryDay[]) → MainStayDay[] */
export function mainStayDaysFromStored(schedule: unknown, itineraryDays?: readonly { day?: number | null; city?: string | null }[] | null): MainStayDay[] {
  let s: unknown = schedule
  if (typeof s === 'string') { try { s = JSON.parse(s) } catch { s = [] } }
  if (Array.isArray(s) && s.length) return (s as any[]).map((x) => ({ day: Number(x?.day) || null, routeText: x?.routeText ?? null, title: x?.title ?? null, city: x?.city ?? null }))
  return (itineraryDays ?? []).map((d) => ({ day: d.day ?? null, city: d.city ?? null }))
}
