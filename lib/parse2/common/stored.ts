/**
 * parse2 공통 — DB 저장분(Product·ProductDeparture·ItineraryDay·rawMeta.structuredSignals) 공통 해석.
 * 하나·노랑·모두·교원·롯데 저장분은 같은 모양(Product.schedule 일차 JSON + supplierOriginal, structuredSignals.flightStructured)이라
 * 일차·장소·일수·대상·항공 구간 변환을 여기서 한 번만 정의하고, 공급사 고유 판정(가격 원문·코드 규칙)은 공급사 파서에서 한다.
 * 값은 저장 원문에서 읽은 것만. 가격 추정·LLM 보정·다른 칸 대입 없음.
 */
import { deriveDayStay, deriveStayFromCities, detectFreeDay } from '@/lib/parse2/common/free-day'
import { extractDayPlaces, isKoreaOrigin, placeCountryLabel, placeCountryOf } from './places'
import { assignDayKeywords } from './keywords'
import { itineraryKeywordOpts } from './register-keywords'
import { detectDomesticKoreaProduct } from '@/lib/register-ingest-reject-domestic-korea'
import {
  inferRegisterFactProductKindFromListingHaystack,
  inferRegisterFactProductKindFromOriginUrl,
  inferRegisterFactProductKindFromSupplierProductCode,
} from '@/lib/register-facts/product-kind'
import type { SupplierRegisterFactSource } from '@/lib/register-facts/types'
import { isHealComposed } from '@/lib/parse2/hanjintour/parse'
import { rawDayCountHints, rawFlightNoTokens } from '@/lib/parse2/common/validate'
import {
  hasValue,
  val,
  why,
  type Got,
  type Parse2Day,
  type Parse2Flights,
  type Parse2Leg,
  type Parse2Target,
  type RawRef,
} from '@/lib/parse2/common/spec'

export type StoredScheduleDay = {
  day: number
  title?: string | null
  description?: string | null
  routeText?: string | null
  hotelText?: string | null
  breakfastText?: string | null
  lunchText?: string | null
  dinnerText?: string | null
  supplierOriginal?: {
    items?: Array<{ name?: string | null; text?: string | null; label?: string | null; city?: string | null }> | null
    hotelText?: string | null
    breakfastText?: string | null
    lunchText?: string | null
    dinnerText?: string | null
  } | null
}

export type StoredItineraryDay = {
  day: number
  summary?: string | null
  city?: string | null
  poi?: string | null
  hotel?: string | null
}

export type StoredFlightLeg = {
  flightNo?: string | null
  departureAirport?: string | null
  departureAirportCode?: string | null
  departureDate?: string | null
  departureTime?: string | null
  arrivalAirport?: string | null
  arrivalAirportCode?: string | null
  arrivalDate?: string | null
  arrivalTime?: string | null
}

export type StoredFlightStructured = {
  airlineName?: string | null
  outbound?: StoredFlightLeg | null
  inbound?: StoredFlightLeg | null
  rawFlightLines?: string[] | null
  debug?: { status?: string | null; selectedOutRaw?: string | null; selectedInRaw?: string | null } | null
} | null

/** 관리자 항공 수동 보정(rawMeta.structuredSignals.flightManualCorrection). final 이 있으면 관리자가 확정한 값 */
export type StoredFlightManualCorrection = {
  outbound?: { final?: StoredManualLeg | null } | null
  inbound?: { final?: StoredManualLeg | null } | null
} | null
type StoredManualLeg = {
  airline?: string | null
  flightNo?: string | null
  departureAirport?: string | null
  departureDate?: string | null
  departureTime?: string | null
  arrivalAirport?: string | null
  arrivalDate?: string | null
  arrivalTime?: string | null
}

export const pos = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0

/** '3박 5일' → nights·days. '당일'·'0박 1일' 도 읽는다. */
export function durationOf(s: string | null | undefined): { nights: number | null; days: number | null } {
  const t = String(s ?? '')
  const m = t.match(/(\d{1,2})\s*박\s*(\d{1,2})\s*일/)
  if (m) return { nights: Number(m[1]), days: Number(m[2]) }
  if (/당일/.test(t)) return { nights: 0, days: 1 }
  const d = t.match(/(?<!\d)(\d{1,2})\s*일(?![차정])/)
  return { nights: null, days: d ? Number(d[1]) : null }
}

/** 일수: 저장 기간 표기 → 일정 일차 수와 대조. 다르면 AMBIGUOUS_IN_RAW(둘 다 원문 값, 고를 근거 없음). */
export function storedDayCount(
  duration: string | null | undefined,
  title: string,
  schLen: number,
): { dayCount: Got<number>; nightCount: Got<number> } {
  const dur = durationOf(duration)
  const DUR: RawRef = { raw: 'db:Product.duration' }
  let dayCount: Got<number>
  if (dur.days) dayCount = schLen && schLen !== dur.days ? why('AMBIGUOUS_IN_RAW', `기간 ${dur.days}일 vs 일정 ${schLen}일`, DUR) : val(dur.days, DUR)
  else if (!schLen) dayCount = why('NOT_IN_RAW', '기간 표기·일정 모두 없음')
  else {
    const hints = rawDayCountHints(title)
    dayCount = hints.length && !hints.includes(schLen)
      ? why('AMBIGUOUS_IN_RAW', `제목 ${hints.join('/')}일 vs 일정 ${schLen}일`)
      : val(schLen, { raw: 'db:Product.schedule', path: 'length' })
  }
  return { dayCount, nightCount: dur.nights != null ? val(dur.nights, DUR) : why('NOT_IN_RAW', '기간 표기에 박 없음', DUR) }
}

/**
 * 등록 마무리 단계 합성문(원문 아님): lib/register-schedule-day-summary-finalize.ts:169·271-272·294-296·320-327·401-406·432 이 만드는 틀 문장
 * ('X를 둘러봅니다.' 'Y를 이어서 방문합니다.' '이어서 W도 방문합니다.' '숙소는 Z입니다.' '식사는 M입니다.' 'A에서 출발해 B에 도착합니다.' 'C에서 출발해 귀국합니다.')과
 * 자가힐 합성문(isHealComposed). 문장이 전부 이 틀이면 공급사 본문이 아니다.
 */
const FINALIZE_SENTENCE_RE =
  /^(?:.+?(?:을|를)\s*(?:이어서\s*)?(?:둘러봅니다|방문합니다)|이어서\s*.+?도\s*방문합니다|숙소는\s*.+?입니다|식사는\s*.+?(?:입니다|으로\s*제공됩니다)|.+?에서\s*출발해\s*.+?(?:에|에서)\s*도착합니다|.+?에서\s*출발해\s*귀국합니다|.+?에서\s*일정을\s*마무리한\s*뒤\s*귀국\s*이동으로\s*이어갑니다)\.?$/u
export function isComposedScheduleBody(body: string): boolean {
  if (isHealComposed(body)) return true
  if (/_@@_|▣|\[\d{1,2}:\d{2}\]|\n/.test(body)) return false
  const sents = body.split(/(?<=\.)\s+/).map((s) => s.trim()).filter(Boolean)
  return sents.length > 0 && sents.every((s) => FINALIZE_SENTENCE_RE.test(s))
}

/** 일차 JSON → 규격 일차. 장소는 supplierOriginal.items(name=관광지, text=도시 줄) → 없으면 routeText ' - ' 구간. */
/** 저장 식사 칸이 '조식'·'중식'·'석식' 이름뿐 — 공급사 원문의 포함·불포함(하나투어 mealTypeNm 등)이 빠진 값 (12-07 라이브 1상품 대조 HCZ112270419ACZ 8일차 '조식' vs 원문 '조식 불포함') */
const BARE_MEAL_LABEL_RE = /^(조식|중식|석식)$/

const normPlace = (x: string) => x.replace(/\([^)]*\)/g, '').replace(/\s+/g, '').toLowerCase()

/**
 * 저장 일차 제목(routeText 계열) — 원문 items(관광지 이름·도시 줄)에 없는 토큰이 있으면 AMBIGUOUS_IN_RAW.
 * (12-07 라이브 1상품 대조 HCZ112270419ACZ: 8일차 제목이 1일차 밴쿠버 일정 복사, 2·6·7일차 끝에 '그랜빌 아일랜드' 덧붙음 — 원문엔 없음)
 */
export function storedDayTitle(title: string | null | undefined, rawItems: string[] | null, S: RawRef): Got<string> {
  const t = String(title ?? '').trim()
  if (!t) return why('NOT_IN_RAW', undefined, S)
  // 경로형 제목('A - B - C', routeText 복사)만 대조. '·' 합성 제목·문장형 제목은 대조 기준이 없어 그대로 둔다.
  if (!rawItems || !rawItems.length || !/\s-\s/.test(t)) return val(t, S)
  const pool = rawItems.map(normPlace).filter(Boolean)
  const miss = t
    .split(/\s+-\s+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .filter((tok) => {
      const n = normPlace(tok)
      return n && !pool.some((p) => p.includes(n) || n.includes(p))
    })
  return miss.length ? why('AMBIGUOUS_IN_RAW', `저장 제목 토큰이 원문 items 에 없음: ${miss.join('·')}`, S) : val(t, S)
}


/**
 * 일차 설명(우리가 다시 쓴 글)이 원문 사실과 어긋나는지 — 틀 문장(register-schedule-day-summary-finalize.ts:169·271-272·294-296·320-327)이 말하는
 * 숙소·식사·출발/도착 도시·방문지가 저장 원문(items·hotelText·식사)에 있는지만 본다. 어긋난 항목 목록(비면 0).
 */
/** 숙소 칸에 호텔명 대신 '호텔 미정·출발 전 확정' 안내문이 들어온 경우(노랑풍선) */
export const HOTEL_UNDECIDED_NOTICE_RE = /^예정\s*호텔|^※|미정|확정\s*(?:되며|됩니다|후)|출발\s*\d.*전.*(?:안내|확정)/u

export function dayBodyFactCheck(desc: string, raw: { names: string[]; cities: string[]; hotel: string; meals: string[] }): string[] {
  const n = (x: string) => x.replace(/\([^)]*\)/g, '').replace(/[\s·,/]+/g, '').toLowerCase()
  const out: string[] = []
  desc = desc.replace(/\([^)]*\)/g, ' ')
  const hotelN = n(raw.hotel)
  const m1 = desc.match(/숙소는\s*(.+?)입니다/u)
  if (m1 && hotelN && !hotelN.includes(n(m1[1]!)) && !n(m1[1]!).includes(hotelN)) out.push(`숙소 '${m1[1]}' ≠ 원문 '${raw.hotel}'`)
  if (m1 && !hotelN) out.push(`숙소 '${m1[1]}' 인데 원문 숙소 없음`)
  const m2 = desc.match(/식사는\s*(.+?)(?:입니다|으로\s*제공됩니다)/u)
  if (m2) {
    const mealN = n(raw.meals.join(''))
    for (const part of m2[1]!.split(/[,/]|\s{2,}/).map((x) => x.trim()).filter(Boolean)) {
      const t = n(part.replace(/^(조식|중식|석식)\s*/, ''))
      if (t && !mealN.includes(t)) out.push(`식사 '${part}' 가 원문 식사에 없음`)
    }
  }
  const cityN = raw.cities.flatMap((c) => c.split(/\s+-\s+/)).map(n)
  for (const m of desc.matchAll(/([^\s.]+?)에서\s*출발해\s*([^\s.]+?)(?:에|에서)\s*도착합니다/gu)) {
    for (const c of [m[1]!, m[2]!]) if (!cityN.some((x) => x && (x.includes(n(c)) || n(c).includes(x))) && !isKoreaOrigin(c)) out.push(`도시 '${c}' 가 원문 도시 줄에 없음`)
  }
  const nameN = raw.names.map(n)
  for (const m of desc.matchAll(/(?:^|\.\s*|이어서\s*)([^.]+?)(?:을|를|도)\s*(?:이어서\s*)?(?:둘러봅니다|방문합니다)/gu)) {
    for (const tok of m[1]!.split(/(?<=[가-힣A-Za-z0-9])(?:와|과)\s+|,\s*|\s+및\s+/u).map((x) => x.replace(/^\[선택관광\]\s*/, '').replace(/^이어서\s*/, '').trim()).filter(Boolean)) {
      const t = n(tok)
      if (t.length >= 2 && !/[)(]/.test(tok) && !nameN.some((x) => x.includes(t) || t.includes(x)) && !cityN.some((x) => x.includes(t) || t.includes(x))) out.push(`방문지 '${tok}' 가 원문 방문지 줄에 없음`)
    }
  }
  return out
}

/** 이미지 키워드 — 일정 장소(장소명·도시·나라)에서만 만든다. 상품명·제목·생성 문장은 쓰지 않는다 */
export function storedImageKeyword(places: Parse2Day['places'], day: number, S: RawRef): Got<string> {
  const kwPlace = places.find((x) => hasValue(x.name) && hasValue(x.city) && x.name.value !== x.city.value) ?? places.find((x) => hasValue(x.name))
  return kwPlace && hasValue(kwPlace.name)
    ? val(
        [kwPlace.name.value, hasValue(kwPlace.city) && kwPlace.city.value !== kwPlace.name.value ? kwPlace.city.value : null, hasValue(kwPlace.country) ? placeCountryLabel(kwPlace.country.value) : null].filter(Boolean).join(' '),
        { ...S, path: `day${day} places` },
      )
    : why<string>('NOT_IN_RAW', '일정 원문에 장소 없음', S)
}

export function storedDaysToSpec(
  sch: StoredScheduleDay[] | null | undefined,
  idays: StoredItineraryDay[] | null | undefined,
  countryKey: string | null | undefined,
  opts?: { titleVsItems?: boolean; /** 일정 JSON 에 도시 줄이 없는 공급사(노랑풍선): ItineraryDay.city(공급사 일정 TM cityNm)를 도시 줄로 쓴다 */ cityFromItineraryDay?: boolean },
): Parse2Day[] {
  const country = countryKey ? val(countryKey, { raw: 'db:Product.countryKey' }) : why<string>('NOT_IN_RAW', 'countryKey 없음')
  let prevCity: string | null = null
  const maxDay = Math.max(0, ...(sch ?? []).map((x) => x.day))
  const days: Parse2Day[] = (sch ?? [])
    .slice()
    .sort((a, b) => a.day - b.day)
    .map((d) => {
      const S: RawRef = { raw: 'db:Product.schedule', path: `day${d.day}` }
      const so = d.supplierOriginal ?? null
      const items = so?.items ?? []
      const route = items.length ? [] : String(d.routeText ?? '').split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean)
      const idayCity = String((idays ?? []).find((x) => x.day === d.day)?.city ?? '').trim()
      const baseItems = items.length ? items : route.map((n) => ({ name: n, text: null as string | null }))
      const hasCityLine = items.some((x) => !String(x?.name ?? '').trim() && String(x?.text ?? '').trim())
      const placeItems = opts?.cityFromItineraryDay && idayCity && !hasCityLine ? [{ name: null, text: idayCity.split(/\s+-\s+/).map((x) => x.trim()).filter((x) => x && !isKoreaOrigin(x)).join(' - ') } as (typeof baseItems)[number], ...baseItems] : baseItems
      const names = items.map((x) => String(x?.name ?? '').trim()).filter(Boolean)
      const notes = items.map((x) => String(x?.text ?? '').trim()).filter(Boolean)
      const cities0 = [...new Set(items.filter((x) => !String(x?.name ?? '').trim()).map((x) => String(x?.text ?? '').trim()).filter(Boolean).flatMap((l) => l.split(/\s+-\s+/)).map((x) => x.trim()).filter(Boolean))]
      const cities = opts?.cityFromItineraryDay && idayCity && cities0.length === 0 ? idayCity.split(/\s+-\s+/).map((x) => x.trim()).filter((x) => x && !isKoreaOrigin(x)) : cities0
      const ext = extractDayPlaces({ day: d.day, items: placeItems, routeText: d.routeText, prevCity, countryKey: country, S })
      prevCity = ext.lastCity
      const places = ext.places
      const desc = String(d.description ?? '').trim()
      const iday = (idays ?? []).find((x) => x.day === d.day)
      // 일정 요약·설명은 우리가 원문 사실로 다시 쓰는 글이다(사장님 11/7·12/7 기준). 원문과 같은지가 아니라 원문 사실과 어긋나는 것이 없는지로 판정한다.
      const bodyFacts = desc ? dayBodyFactCheck(desc, { names: [...names, ...notes], cities, hotel: String(so?.hotelText ?? d.hotelText ?? iday?.hotel ?? ''), meals: [so?.breakfastText ?? d.breakfastText, so?.lunchText ?? d.lunchText, so?.dinnerText ?? d.dinnerText].map((x) => String(x ?? '')) }) : null
      const body: Got<string> = !desc ? why('NOT_IN_RAW', undefined, S) : val(desc, S)
      const b = so?.breakfastText ?? d.breakfastText ?? null
      const l = so?.lunchText ?? d.lunchText ?? null
      const dn = so?.dinnerText ?? d.dinnerText ?? null
      const hotel = String(so?.hotelText ?? d.hotelText ?? iday?.hotel ?? '').trim()
      return {
        day: d.day,
        title: storedDayTitle(d.title, opts?.titleVsItems && items.length ? [...names, ...cities] : null, S),
        body,
        meals: !(b || l || dn)
          ? why('NOT_IN_RAW', undefined, S)
          : [b, l, dn].some((x) => BARE_MEAL_LABEL_RE.test(String(x ?? '').trim()))
            ? why('RAW_NOT_STORED', `식사 포함·불포함 미저장 — 저장값이 식사 이름만(${[b, l, dn].filter(Boolean).join('/')})`, S)
            : val({ breakfast: b, lunch: l, dinner: dn }, S),
        hotel: !hotel ? why('NOT_IN_RAW', undefined, S) : HOTEL_UNDECIDED_NOTICE_RE.test(hotel) ? why('NOT_IN_RAW', `호텔 미확정 안내문만 있음('${hotel.slice(0, 40)}…') — 옛 코드는 안내문을 호텔 칸에 저장(lib/ybtour-register-api-detail.ts:226-229)`, S) : val(hotel, S),
        places,
        free: detectFreeDay({ title: d.title, route: String(d.routeText ?? ''), body: desc, spots: names }),
        stay: opts?.cityFromItineraryDay && idayCity ? deriveStayFromCities(idayCity, hotel || iday?.hotel, d.day === maxDay) : deriveDayStay(places),
        ...(bodyFacts ? { bodyFacts: { composed: isComposedScheduleBody(desc), contradictions: bodyFacts } } : {}),
        ...(places.length ? {} : { placesReason: so == null && !d.routeText ? ('RAW_NOT_STORED' as const) : ('NOT_IN_RAW' as const) }),
      }
    })
  // 이미지 키워드는 일정 원문 장소에서만(상품명·제목·생성 문장 사용 안 함) — 규칙은 keywords.ts
  const kws = assignDayKeywords(days.map((d) => ({ day: d.day, places: d.places.filter((x) => hasValue(x.name)).map((x) => ({ name: (x.name as { value: string }).value, city: hasValue(x.city) ? x.city.value : null, countryLabel: hasValue(x.country) ? placeCountryLabel(x.country.value) : null, isCity: placeCountryOf((x.name as { value: string }).value) != null })) })), itineraryKeywordOpts)
  return days.map((d) => {
    const k = kws.find((x) => x.day === d.day)
    const S: RawRef = { raw: 'db:Product.schedule', path: `day${d.day} places` }
    return {
      ...d,
      imageKeyword: k?.imageKeyword ? val(k.imageKeyword, S) : why<string>('NOT_IN_RAW', '일정 원문에 장소 없음', S),
      ...(k?.imageKeyword2 ? { imageKeyword2: val(k.imageKeyword2, S) } : {}),
    }
  })
}

/**
 * 상품 유형: 기존 SSOT 순서 그대로 — 공급사 코드 3번째 글자(lib/register-facts/product-kind.ts:61) → 원문 URL(:84) → 제목(:48).
 * air_hotel_free → 'airtel', 그 외 'package'.
 */
export function storedKind(supplier: SupplierRegisterFactSource, code: string, originUrl: string | null | undefined, title: string): Parse2Target {
  const k =
    inferRegisterFactProductKindFromSupplierProductCode(supplier, code) ??
    (originUrl ? inferRegisterFactProductKindFromOriginUrl(supplier, originUrl) : null) ??
    inferRegisterFactProductKindFromListingHaystack(title)
  return k === 'air_hotel_free' ? 'airtel' : 'package'
}

/** 대상: 국내 판정은 기존 공통 SSOT(lib/register-ingest-reject-domestic-korea.ts detectDomesticKoreaProduct) 그대로 */
export function storedTarget(p: {
  title: string
  countryKey?: string | null
  travelScope?: string | null
  originSource: string
  code: string
  originUrl?: string | null
  sch?: StoredScheduleDay[] | null
  flightLegs?: Array<{ departureCity?: string | null; arrivalCity?: string | null }>
  kind?: Parse2Target
}): Got<Parse2Target> {
  const d = detectDomesticKoreaProduct({
    title: p.title,
    countryKey: p.countryKey,
    travelScope: p.travelScope,
    originSource: p.originSource,
    originCode: p.code,
    originUrl: p.originUrl,
    scheduleJson: p.sch ? JSON.stringify(p.sch) : null,
    flightLegs: p.flightLegs,
  })
  if (d.domestic) return why('NOT_TARGET_DOMESTIC', `국내 상품(${d.reason}, lib/register-ingest-reject-domestic-korea.ts detectDomesticKoreaProduct)`)
  return val(p.kind ?? 'package', { raw: 'db:Product', path: 'originCode·title·schedule' })
}

/** 저장 원문 쪽 편명 토큰(편 표기 + 'XX123 공항 → 공항' 구간 표기) */
export function storedFlightTokens(texts: Array<string | null | undefined>): string[] {
  const out: string[] = []
  const add = (t: string) => {
    if (!out.includes(t)) out.push(t)
  }
  for (const s of texts) {
    const t = String(s ?? '')
    for (const x of rawFlightNoTokens(t)) add(x)
    for (const m of t.matchAll(/(?<![A-Za-z0-9])((?:[A-Z]{2}|[A-Z][0-9]|[0-9][A-Z])\d{2,4})\s+[^\s/→]+[^/→]*→/g)) add(m[1]!)
  }
  return out
}

function legOf(
  leg: StoredFlightLeg | null | undefined,
  final: StoredManualLeg | null | undefined,
  airline: string | null,
  src: RawRef,
  unread: string[],
  side: string,
  legRawLine?: string | null,
): Got<Parse2Leg> {
  const F: RawRef = { raw: 'db:rawMeta.flightManualCorrection.final', path: side }
  const has = (l: { flightNo?: string | null; departureTime?: string | null; departureAirport?: string | null } | null | undefined) =>
    !!l && !!(l.flightNo || l.departureTime || l.departureAirport)
  const useFinal = has(final)
  const L = useFinal ? final! : leg
  const S = useFinal ? F : src
  if (!has(L)) {
    return unread.length
      ? why('RAW_HAS_VALUE_PARSED_EMPTY', `원문 편명 ${unread.join(',')} ${side} 판정 실패`, src)
      : why('NOT_IN_RAW', `저장 항공 ${side} 비어 있음·원문 편명 없음`, src)
  }
  const g = (v: string | null | undefined, p: string): Got<string> => (v ? val(v, { ...S, path: `${side} ${p}` }) : why('NOT_IN_RAW', undefined, S))
  // 저장 날짜 '2026-06-05 (금)'·'2026.06.05' → 'YYYY-MM-DD' (요일 괄호만 뗌, 값 변경 없음)
  const dnorm = (d: string | null | undefined) => (d ? d.replace(/\s*\([^)]*\)\s*$/, '').replace(/^(\d{4})\.(\d{2})\.(\d{2})$/, '$1-$2-$3') : d)
  const at = (date0: string | null | undefined, time: string | null | undefined, p: string): Got<string> => {
    const date = dnorm(date0)
    return time ? val(date ? `${date} ${time}` : time, { ...S, path: `${side} ${p}` }) : date ? val(date, { ...S, path: `${side} ${p}` }) : why('NOT_IN_RAW', undefined, S)
  }
  // 구간 편명이 비었을 때 같은 구간 원문 줄(flightStructured.debug.selectedOutRaw/InRaw, 예 '출발 : … VN0409총 10시간')의 편명 (12-07 전수 AVP241260605VNB)
  const rawLineNo = String(legRawLine ?? '').match(/(?<![A-Za-z0-9])((?:[A-Z]{2}|[A-Z][0-9]|[0-9][A-Z])\d{3,4})(?![0-9])/)?.[1] ?? null
  const code = (name: string | null | undefined, c: string | null | undefined) => (c ? `${name ?? ''}(${c})` : name)
  const ap = (k: 'departure' | 'arrival') =>
    useFinal ? (final as StoredManualLeg)[`${k}Airport`] : code((leg as StoredFlightLeg)[`${k}Airport`], (leg as StoredFlightLeg)[`${k}AirportCode`])
  return val(
    {
      flightNo: L!.flightNo
        ? val(L!.flightNo, { ...S, path: `${side} flightNo` })
        : !useFinal && rawLineNo
          ? val(rawLineNo, { ...src, path: `${side} debug.selected${side === '가는편' ? 'Out' : 'In'}Raw` })
          : unread.length
          ? why('RAW_HAS_VALUE_PARSED_EMPTY', `원문 편명 ${unread.join(',')} ${side} 판정 실패`, src)
          : why('NOT_IN_RAW', '저장 원문에 편명 없음(시각·공항만)', S),
      airline: (useFinal && final?.airline) ? val(final.airline, F) : airline ? val(airline, { raw: 'db:rawMeta.flightStructured.airlineName' }) : why('NOT_IN_RAW', undefined, S),
      depAirport: g(ap('departure'), '출발공항'),
      arrAirport: g(ap('arrival'), '도착공항'),
      depAt: at(L!.departureDate, L!.departureTime, '출발'),
      arrAt: at(L!.arrivalDate, L!.arrivalTime, '도착'),
    },
    { ...S, path: side },
  )
}

/** 저장 flightStructured(+관리자 final) → 규격 항공. 원문 편명 토큰 중 결과에 없는 것은 빈 쪽 구간의 '못 읽음'으로 본다. */
export function storedFlightsToSpec(
  fs: StoredFlightStructured,
  manual: StoredFlightManualCorrection,
  rawTexts: Array<string | null | undefined>,
  fallbackAirline: string | null,
): Parse2Flights {
  const src: RawRef = { raw: 'db:rawMeta.flightStructured' }
  const tokens = storedFlightTokens(rawTexts)
  const outNo = manual?.outbound?.final?.flightNo ?? fs?.outbound?.flightNo ?? null
  const backNo = manual?.inbound?.final?.flightNo ?? fs?.inbound?.flightNo ?? null
  const unread = tokens.filter((t) => t !== outNo && t !== backNo)
  const airline = fs?.airlineName ?? fallbackAirline
  return {
    out: legOf(fs?.outbound, manual?.outbound?.final, airline, src, outNo ? [] : unread, '가는편', fs?.debug?.selectedOutRaw),
    back: legOf(fs?.inbound, manual?.inbound?.final, airline, src, backNo ? [] : unread, '오는편', fs?.debug?.selectedInRaw),
  }
}

/** 가는편 출발일~오는편 출발일 간격이 기간과 맞는지(기존 parser_check 항공 span 검사와 같은 기준: N-2..N) */
export function flightSpanConsistent(f: Parse2Flights, days: number | null): boolean | null {
  if (!days || !hasValue(f.out) || !hasValue(f.back)) return null
  const d1 = hasValue(f.out.value.depAt) ? f.out.value.depAt.value.slice(0, 10) : null
  const d2 = hasValue(f.back.value.arrAt) ? f.back.value.arrAt.value.slice(0, 10) : hasValue(f.back.value.depAt) ? f.back.value.depAt.value.slice(0, 10) : null
  if (!d1 || !d2 || !/^\d{4}-\d{2}-\d{2}$/.test(d1) || !/^\d{4}-\d{2}-\d{2}$/.test(d2)) return null
  const span = Math.round((Date.parse(d2) - Date.parse(d1)) / 86400000)
  return span >= days - 2 && span <= days
}
