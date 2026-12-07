/**
 * 일차별 장소(장소명·도시·나라) — 일정 원문(supplierOriginal.items: 방문지 줄·도시 줄)에서만 뽑는다. 이미지 키워드는 이 값에서만 나온다.
 * 상품명·제목·생성 문장·공급사 사진에서는 만들지 않는다.
 * 규칙(위에서부터, 먼저 맞는 것):
 *  1) 안내 카드(입국·항공 유의 안내, 여행 지도, 호텔 안내 등)는 방문지가 아니므로 뺀다.
 *  2) 도시: 방문지 이름 안에 그날 도시 줄의 도시가 들어 있으면 그 도시 → 이름이 도시 사전의 도시면 그 도시 →
 *     그날 도시가 하나(한국 출발지 제외)면 그 도시 → 도시 줄이 아예 없으면 전날 마지막 도시(이동 줄이 없으면 머무는 중) →
 *     이름 안에 사전 도시(3자 이상)가 있으면 그 도시. 그래도 여러 도시 중 어디인지 원문 순서가 저장돼 있지 않으면 AMBIGUOUS_IN_RAW(후보 표시).
 *  3) 나라: 도시 사전(마스터 City·Country + 보충)에서, 사전에 없으면 상품 국가 칸.
 *  4) 방문지 없이 도시 줄만 있는 일차(이동일): 도시 줄의 도시 자체가 장소(출발·귀국 공항 '인천'뿐인 날 포함).
 */
import { val, why, type Got, type RawRef } from './spec'
import type { Parse2Place } from './spec'
import { PLACE_DICT_SIGHTS, PLACE_DICT_CITIES, PLACE_DICT_COUNTRIES, PLACE_DICT_KOREA_ORIGINS, PLACE_DICT_SUPPLEMENT } from './place-dict'
import { stripNonVisitGeoPhrases } from '@/lib/geo-country-evidence-sanitize'

export type PlaceItem = { name?: string | null; text?: string | null; label?: string | null; city?: string | null }

const nospace = (s: string) => s.replace(/\([^)]*\)/g, '').replace(/[\s·,]+/g, '').toLowerCase()
const CITY_COUNTRY = new Map<string, string>()
for (const c of PLACE_DICT_CITIES) CITY_COUNTRY.set(nospace(c.label), c.countryKey)
for (const [k, v] of Object.entries(PLACE_DICT_SUPPLEMENT)) CITY_COUNTRY.set(nospace(k), v)
const ORIGINS = new Set(PLACE_DICT_KOREA_ORIGINS.map((x) => nospace(x.replace(/\s*출발$/, ''))))
const DICT_LABELS = [...CITY_COUNTRY.keys()].filter((k) => k.length >= 3 && !ORIGINS.has(k)).sort((a, b) => b.length - a.length)

/** 방문지가 아닌 안내 카드 */
const NOTICE_RE = /입국\s*규정|안내|유의\s*사항|여행\s*지도|입국\s*(?:시|심사)|투숙|휴식|가이드\s*미팅|미팅\s*안내|참고\s*사항|주의\s*사항|이용\s*안내/u

const SIGHT_KEYS = Object.keys(PLACE_DICT_SIGHTS).sort((a, b) => b.length - a.length)
export const placeCountryOf = (city: string): string | null => CITY_COUNTRY.get(nospace(city)) ?? null
export const placeCountryLabel = (countryKey: string): string => PLACE_DICT_COUNTRIES[countryKey] ?? countryKey
export const isKoreaOrigin = (city: string): boolean => ORIGINS.has(nospace(city.replace(/\s*출발$/, '')))
/** 사전 도시의 정규화 키 → 사전 표기(공백·괄호 보존) */
const CITY_LABEL = new Map<string, string>()
for (const c of PLACE_DICT_CITIES) CITY_LABEL.set(nospace(c.label), c.label)
for (const k of Object.keys(PLACE_DICT_SUPPLEMENT)) if (!CITY_LABEL.has(nospace(k))) CITY_LABEL.set(nospace(k), k)

/**
 * 이름 안 사전 도시 찾기 — 부분 문자열 오류 수정(2026-12-07, 한진 150·하나 0026 점검).
 * 옛 방식은 공백을 지운 이름에 사전 도시가 '들어 있기만' 하면 맞다고 봤다. 그래서 '그랜빌 아일랜드'→아일랜드(나라), '네덜란드 광장'→네덜란드,
 * '산티아고 요새'→산티아고(칠레), '옥스퍼드 크라이스트 처치 칼리지'→크라이스트처치(뉴질랜드), '조지아 스톤 마운틴'→조지아(나라)로 갔다.
 * 지금은 장소 이름 속 지명 문구(비방문 지명·아래 FALSE_FRIEND)를 먼저 지운 다음 사전 도시를 찾는다.
 */
const FALSE_FRIEND_RE: RegExp[] = [
  /[가-힣A-Za-z]{2,}\s*아일랜드/g, // 그랜빌 아일랜드·빅/리틀 아일랜드·북아일랜드 — 섬 이름이지 나라 아일랜드가 아님
  /옥스퍼드\s*크라이스트\s*처치|크라이스트\s*처치\s*칼리지|Christ\s*Church\s*College/gi, // 영국 옥스퍼드 대학 칼리지
  /조지아\s*(?:스톤|주(?![가-힣]))|Stone\s*Mountain/gi, // 미국 조지아주(스톤마운틴)
  /시드니\s*\(?\s*(?:캐나다|노바\s*스코샤)|Sydney,?\s*Nova\s*Scotia/gi, // 캐나다 노바스코샤 시드니
]
const spacedLower = (s: string) => s.replace(/\([^)]*\)/g, ' ').replace(/[·,]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
const LABEL_RES: Array<{ key: string; re: RegExp }> = DICT_LABELS.map((key) => {
  // 글자 사이 공백은 있어도 없어도 같은 이름('체스키 크룸로프'=체스키크룸로프). 앞에 다른 글자가 붙은 호텔명('윈덤가든하노이')도 도시로 읽는 기존 동작은 유지한다.
  const body = [...spacedLower(CITY_LABEL.get(key) ?? key).replace(/\s+/g, '')].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')
  return { key, re: new RegExp(body, 'u') }
})
/** 이름(공백 보존)에서 사전 도시 키(공백 없는 정규형) 하나를 찾는다. 가장 긴 것 우선. 없으면 null */
export function findDictLabelInName(rawName: string): string | null {
  let s = String(rawName ?? '')
  for (const re of FALSE_FRIEND_RE) s = s.replace(re, ' ')
  s = spacedLower(stripNonVisitGeoPhrases(s))
  if (!s) return null
  return LABEL_RES.find((x) => x.re.test(s))?.key ?? null
}

/** 이름 안에서 사전 도시를 찾는다: 이름(괄호 영문 제외)이 도시와 같으면 그 도시, 아니면 3자 이상 사전 도시 중 가장 긴 것이 이름 안에 들어 있을 때(한국 출발지 제외). 없으면 null. 반환은 사전 표기 */
export const findDictCityInName = (name: string): string | null => {
  const n = nospace(name)
  if (!n) return null
  if (!ORIGINS.has(n) && CITY_LABEL.has(n)) return CITY_LABEL.get(n)!
  const lab = findDictLabelInName(name)
  return lab ? (CITY_LABEL.get(lab) ?? null) : null
}
export const isPlaceNoticeCard = (name: string): boolean => NOTICE_RE.test(name)

/**
 * 저장 routeText('A - B - C' — 도시·방문지 나열, 한진 2026-11-22 이후 등록분은 이것만 저장)를 일차 항목으로 읽는다.
 * 사전 도시·한국 출발지는 도시 줄({text}), 나머지는 방문지 이름({name}). 도시가 아닌 토큰을 도시로 만들지 않는다.
 */
export function routeTextToItems(routeText: string | null | undefined, productTitle?: string | null): PlaceItem[] {
  const titleN = nospace(String(productTitle ?? ''))
  return String(routeText ?? '')
    .split(/\s+(?:-|→)\s+/)
    .map((x) => x.trim())
    // 상품명·해시태그가 일차 경로에 섞여 들어온 토큰('체코 일주 7일 #소그룹여행 …')과 '숙박 없음(귀국)' 같은 안내는 장소가 아니다
    .filter((x) => x && !/[#＃]/.test(x) && !/^숙박\s*없음|^※/.test(x) && !(titleN.length >= 4 && nospace(x).length >= 4 && (titleN.includes(nospace(x)) || nospace(x).includes(titleN.slice(0, 6)))))
    .map((tok) => (isKoreaOrigin(tok) || CITY_COUNTRY.has(nospace(tok)) ? { name: null, text: tok } : { name: tok, text: null }))
}
/** 'A(English / 日本語)' → 'A' */
export const cleanPlaceName = (name: string): string => name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || name.trim()

export type DayPlacesInput = {
  day: number
  items: PlaceItem[]
  routeText?: string | null
  /** 전날 마지막 도시(이동 줄 없는 날 이어받기) */
  prevCity?: string | null
  countryKey: Got<string>
  S: RawRef
}
export type DayPlacesResult = { places: Parse2Place[]; lastCity: string | null; skippedNotices: number; kind: 'visit' | 'city_only' | 'none' }

const splitCities = (text: string): string[] => text.split(/\s+(?:-|→)\s+/).map((x) => x.trim()).filter(Boolean)
/** 도시 이동 줄: 라벨 '이동', 'A → B' 구간, 또는 이름 없는 도시 줄 */
const isMoveItem = (x: PlaceItem): boolean => {
  const name = String(x.name ?? '').trim()
  if (!name) return !!String(x.text ?? '').trim()
  return /^이동$/u.test(String(x.label ?? '').trim()) || /\s→\s/.test(name)
}
/** 도시 별칭(같은 도시의 다른 표기) */
const ALIASES: Array<[string, string]> = [['비엔나', '빈'], ['베네치아', '베니스'], ['체스케부데요비체', '체스키부데요비치'], ['체스키크룸로프', '체스키크룸로프'], ['타이베이', '타이페이']]
const aliasOf = (n: string): string[] => ALIASES.flatMap(([a, b]) => (n === nospace(a) ? [nospace(b)] : n === nospace(b) ? [nospace(a)] : []))
/** 한 글자 도시(빈 등)는 조사가 붙은 경우에만 이름 안에서 찾는다 */
const nameHasCity = (nameN: string, rawName: string, city: string): boolean => {
  const c = nospace(city)
  if (c.length >= 2) return nameN.includes(c) || aliasOf(c).some((a) => nameN.includes(a))
  return new RegExp(`(^|[\\s'"])${city}(의|에서|에|으로|로|$|[\\s'"])`, 'u').test(rawName) || aliasOf(c).some((a) => nameN.includes(a))
}
const NOTE_RE = /^※|변경\s*될\s*수|변경될\s*수/u

export function extractDayPlaces(inp: DayPlacesInput): DayPlacesResult {
  const SO: RawRef = { ...inp.S, path: `day${inp.day} supplierOriginal.items` }
  const mkCountry = (city: string | null): Got<string> => {
    const c = city ? (isKoreaOrigin(city) ? 'korea' : placeCountryOf(city)) : null
    if (c) return val(c, { raw: 'dict:place-dict', path: city! })
    return inp.countryKey
  }
  // 도시 줄(저장 순서 유지)과 방문지 줄을 가르고, 순서가 저장돼 있으면(라벨 있는 원문) 방문지마다 '그 시점의 도시'를 붙인다
  const allCities: string[] = []
  type Visit = { raw: string; note: string; city: string | null }
  const visitList: Visit[] = []
  let skipped = 0
  let current: string | null = null
  // 이동 줄과 방문지 줄이 원문 순서대로 섞여 저장된 경우(라벨 있는 원문)에만 '그 시점의 도시'를 쓴다. 도시 줄이 한데 모여 저장된 옛 형식은 순서를 믿지 않는다.
  const ordered = inp.items.some((x) => String(x?.label ?? '').trim() !== '')
  for (const it of inp.items) {
    const name = String(it?.name ?? '').trim()
    const text = String(it?.text ?? '').trim()
    if (isMoveItem(it)) {
      const toks = splitCities(name || text)
      for (const t of toks) if (!allCities.includes(t)) allCities.push(t)
      const last = toks[toks.length - 1]
      if (last) current = last
      continue
    }
    if (!name) continue
    if (isPlaceNoticeCard(name) || NOTE_RE.test(name)) { skipped++; continue }
    visitList.push({ raw: name, note: text, city: String(it.city ?? '').trim() || (ordered && current && !isKoreaOrigin(current) ? current : null) })
  }
  const dayCities = allCities.filter((c) => !isKoreaOrigin(c))
  const lastCity = dayCities[dayCities.length - 1] ?? inp.prevCity ?? null
  const routeTokens = String(inp.routeText ?? '').split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean)

  if (visitList.length === 0) {
    if (allCities.length === 0) return { places: [], lastCity, skippedNotices: skipped, kind: 'none' }
    return {
      places: allCities.map((c) => ({ country: mkCountry(c), city: val(c, SO), name: val(c, SO) })),
      lastCity,
      skippedNotices: skipped,
      kind: 'city_only',
    }
  }

  const places: Parse2Place[] = visitList.map((v) => {
    // 장소명: 짧은 이름은 그대로(괄호 영문 제거), 긴 문구형 이름('황실의 품격과 …, 빈의 두 궁전')은 그 문구·메모 안에 실제로 들어 있는 방문지 토큰으로
    let name = cleanPlaceName(v.raw)
    const hay = nospace(v.raw + ' ' + v.note)
    if (name.length > 14 || /[,'"]/.test(name)) {
      const tok = [...routeTokens].sort((a, b) => b.length - a.length).find((t) => nospace(t).length >= 2 && hay.includes(nospace(t)) && !allCities.includes(t))
      if (tok) name = tok
      else {
        const q = v.raw.match(/['"‘“]([^'"’”]{2,20})['"’”]/)
        if (q) name = q[1]!.trim()
        else if (name.includes(',')) name = name.split(',').pop()!.trim()
      }
    }
    const n = nospace(v.raw)
    let city: string | null = v.city
    let how = city ? '원문 순서상 직전 이동 도시' : ''
    if (!city) {
      const inName = [...dayCities].sort((a, b) => b.length - a.length).find((c) => nameHasCity(n, v.raw, c))
      if (inName) { city = inName; how = '이름 안의 도시' }
      else if (CITY_COUNTRY.has(n) || CITY_COUNTRY.has(nospace(name))) { city = name; how = '이름이 도시' }
      else if (dayCities.length === 1) { city = dayCities[0]!; how = '그날 도시 하나' }
      else {
        // 이름 자체가 가리키는 도시(명소 사전·이름 안 사전 도시)가 전날 도시 이어받기보다 먼저다(새 나라로 넘어간 날의 명소가 전날 나라로 붙지 않게)
        const sight = SIGHT_KEYS.find((k) => n.includes(k))
        const lab = sight ? null : findDictLabelInName(v.raw)
        if (sight) { city = PLACE_DICT_SIGHTS[sight]!; how = '장소 사전(명소→도시)' }
        else if (lab) { city = lab; how = '이름 안의 사전 도시' }
        else if (dayCities.length === 0 && inp.prevCity) { city = inp.prevCity; how = '이동 줄 없음 — 전날 도시 이어받음' }
      }
    }
    if (city) return { country: mkCountry(city), city: val(city, { ...SO, path: `${SO.path} (${how})` }), name: val(name, SO) }
    return {
      country: inp.countryKey,
      city: dayCities.length
        ? why<string>('AMBIGUOUS_IN_RAW', `도시 줄 ${dayCities.join('·')} 중 어느 도시인지 저장 원문에 순서 없음`, SO)
        : why<string>('NOT_IN_RAW', '도시 줄 없음', SO),
      name: val(name, SO),
    }
  })
  return { places, lastCity, skippedNotices: skipped, kind: 'visit' }
}
