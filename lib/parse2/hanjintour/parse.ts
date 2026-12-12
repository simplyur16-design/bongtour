/**
 * parse2 한진관광 — 수집 원문(API JSON) 또는 DB 저장분 → 공통 규격(Parse2Product).
 *
 * 규칙 본문 위치: 원문 JSON 해석·항공 문장 틀·국내 판정은 기존 파일의 함수를 그대로 부른다
 * (lib/hanjintour-parse.ts · lib/flight-parser-hanjintour.ts · lib/hanjintour-category.ts — freeze 가드
 *  hanjintour-supplier-collect · ingest-domestic-skip-category-1122 가 그 파일을 지킨다).
 * 여기서는 그 결과를 규격으로 옮기며 빈칸 대신 사유를 남기고, 원문 대조(편명 토큰)로 '원문에 있는데 못 읽음'을 fail 로 잡는다.
 * 가격은 원문 정수만(hanjintourRawPrice), 추정·보정 없음.
 */
import {
  parseHanjintourCalendar,
  parseHanjintourEventList,
  parseHanjintourSchedule,
  type HanjintourDeparture,
} from '@/lib/hanjintour-parse'
import {
  mergeHanjintourFlights,
  parseHanjintourFlightsFromDays,
  parseHanjintourFlightsFromEventDetail,
  parseHanjintourFlightsFromSchedule,
  type FlightLeg,
  type FlightStructured,
} from '@/lib/flight-parser-hanjintour'
import { isHanjintourDomesticListing } from '@/lib/hanjintour-category'
import { departureStatusCode } from '@/lib/parse2/common/departures'
import { deriveDayStay, detectFreeDay } from '@/lib/parse2/common/free-day'
import { isHealComposed, rawDayCountHints, rawFlightNoTokens } from '@/lib/parse2/common/validate'
import { extractDayPlaces, isKoreaOrigin, routeTextToItems, type PlaceItem } from '@/lib/parse2/common/places'
import { withGeo } from '@/lib/parse2/common/geo'
export { isHealComposed } from '@/lib/parse2/common/validate'
import { parseHanjintourFlightsFromDayTexts, type TextFlights, type TextLeg } from '@/lib/parse2/hanjintour/flights-text'
import {
  hasValue,
  val,
  why,
  type Got,
  type Parse2Day,
  type Parse2Departure,
  type Parse2DepartureStatus,
  type Parse2Flights,
  type Parse2Leg,
  type Parse2Product,
  type RawRef,
} from '@/lib/parse2/common/spec'

/** 한진 출발일 상태 원문 → 공통 상태 */
export function hanjintourStatusCode(raw: string | null | undefined): Parse2DepartureStatus {
  return departureStatusCode(raw)
}
type PriceSrc = { child: 'raw' | 'not_collected'; infant: 'raw' | 'not_collected' }

function departureToSpec(d: HanjintourDeparture, src: RawRef, priceSrc: PriceSrc): Parse2Departure {
  const money = (n: number | null | undefined, which: 'adult' | 'child' | 'infant'): Got<number> => {
    if (typeof n === 'number' && Number.isInteger(n) && n > 0) return val(n, src)
    if (which !== 'adult' && priceSrc[which] === 'not_collected')
      return why('RAW_NOT_STORED', '아동·유아 요금은 첫 출발일 행사 목록만 조회(scripts/hanjintour-ingest-pending.ts:146-153)', src)
    return why('NOT_IN_RAW', undefined, src)
  }
  return {
    date: d.date,
    status: d.status ? val({ code: hanjintourStatusCode(d.status), raw: d.status }, src) : why('NOT_IN_RAW', undefined, src),
    adult: money(d.adultPrice, 'adult'),
    child: money(d.childPrice, 'child'),
    infant: money(d.infantPrice, 'infant'),
    eventCode: d.evtNo,
    airline: d.airline
      ? val(d.airline, src)
      : priceSrc.child === 'raw'
        ? why('NOT_IN_RAW', '행사 목록(event) 응답에 항공사(dpfcArlnNm) 없음', src)
        : why('RAW_NOT_STORED', '행사 목록(event)은 누른 출발일만 조회(scripts/hanjintour-ingest-pending.ts:146-153)', src),
  }
}

function legToSpec(leg: FlightLeg | null | undefined, airline: string | null | undefined, src: RawRef, tokens: string[], side: 'out' | 'back'): Got<Parse2Leg> {
  if (!leg) {
    if (tokens.length > (side === 'out' ? 0 : 1)) return why('RAW_HAS_VALUE_PARSED_EMPTY', `원문 편명 ${tokens.join(',')}`, src)
    return why('RAW_NOT_STORED', '행사 상세(event-detail) 원문 없음', src)
  }
  const g = (v: string | null | undefined): Got<string> => (v ? val(v, src) : why('NOT_IN_RAW', undefined, src))
  const at = (date: string | null | undefined, time: string | null | undefined): Got<string> =>
    time ? val(date ? `${date} ${time}` : time, src) : date ? val(date, src) : why('NOT_IN_RAW', undefined, src)
  let flightNo: Got<string> = g(leg.flightNo)
  if (!leg.flightNo && tokens.length) flightNo = why('RAW_HAS_VALUE_PARSED_EMPTY', `원문 편명 ${tokens.join(',')}`, src)
  return val(
    {
      flightNo,
      airline: g(airline),
      depAirport: g(leg.departureAirportCode ? `${leg.departureAirport ?? ''}(${leg.departureAirportCode})`.replace(/^\(/, '(') : leg.departureAirport),
      arrAirport: g(leg.arrivalAirportCode ? `${leg.arrivalAirport ?? ''}(${leg.arrivalAirportCode})`.replace(/^\(/, '(') : leg.arrivalAirport),
      depAt: at(leg.departureDate, leg.departureTime),
      arrAt: at(leg.arrivalDate, leg.arrivalTime),
      duration: g(leg.durationText),
    },
    src,
  )
}

export function hanjintourFlightsToSpec(f: FlightStructured | null, src: RawRef, rawText: string): Parse2Flights {
  const tokens = rawFlightNoTokens(rawText)
  const parsedNos = [f?.outbound?.flightNo, f?.inbound?.flightNo].filter(Boolean) as string[]
  const unread = tokens.filter((t) => !parsedNos.includes(t))
  return {
    out: legToSpec(f?.outbound, f?.airlineName, src, f?.outbound ? unread : tokens, 'out'),
    back: legToSpec(f?.inbound, f?.airlineName, src, f?.inbound ? unread.filter((t) => t !== f?.outbound?.flightNo) : tokens.filter((t) => t !== f?.outbound?.flightNo), 'back'),
  }
}

export type DayIn = {
  day: number
  title?: string | null
  description?: string | null
  descriptions?: string[] | null
  cities?: string[] | null
  spots?: string[] | null
  hotels?: string[] | null
  meals?: { breakfast?: string | null; lunch?: string | null; dinner?: string | null } | null
  countries?: (string | null)[] | null
  /** 저장 도시·방문지 나열('A - B - C'). 2026-11-22 이후 한진 등록분은 이것만 저장돼 있다 */
  routeText?: string | null
  /** 저장 방문지 줄(이름만) */
  items?: Array<{ name?: string | null; text?: string | null; label?: string | null }> | null
}

/** 한진 저장분 일차 장소 — 나라 칸(tripList.nationKorNm)이 저장돼 있지 않으니 도시 줄·방문지·routeText 를 읽고 나라는 장소 사전에서 정한다 */
function storedDayPlaces(d: DayIn, prevCity: string | null, src: RawRef, productTitle?: string | null): { places: Parse2Day['places']; lastCity: string | null } {
  const cities = (d.cities ?? []).filter(Boolean)
  const spots = (d.spots ?? []).filter(Boolean)
  let items: PlaceItem[]
  if (cities.length || spots.length) {
    items = [...(cities.length ? [{ name: null, text: cities.join(' - ') }] : []), ...spots.map((name) => ({ name, text: null as string | null }))]
  } else items = routeTextToItems(d.routeText, productTitle)
  const ext = extractDayPlaces({ day: d.day, items, routeText: d.routeText, prevCity, countryKey: why<string>('NOT_IN_RAW', '한진 저장분은 tripList 나라 칸 없음 — 장소 사전으로 정함', src), S: src })
  return { places: ext.places, lastCity: ext.lastCity }
}

export function dayToSpec(d: DayIn, src: RawRef, prevCity: string | null = null, productTitle: string | null = null): Parse2Day {
  const body = [d.description, ...(d.descriptions ?? [])].filter((x): x is string => !!x && !!x.trim()).join('\n')
  const cities = (d.cities ?? []).filter(Boolean)
  const spots = (d.spots ?? []).filter(Boolean)
  const country = (i: number): Got<string> => {
    const c = d.countries?.[i]
    return c ? val(c, src) : why(d.countries ? 'NOT_IN_RAW' : 'RAW_NOT_STORED', d.countries ? undefined : '일정 tripList 나라 칸 미저장', src)
  }
  // 나라 칸이 없는 저장분(d.countries 없음)은 장소 사전 경로, 수집 원문(tripList 나라 있음)은 기존 경로
  const stored = d.countries == null && (cities.length > 0 || spots.length > 0 || !!String(d.routeText ?? '').trim())
  const sp = stored ? storedDayPlaces(d, prevCity, src, productTitle) : null
  const places = sp
    ? sp.places
    : [
        ...spots.map((s) => ({ country: country(0), city: cities[0] ? val(cities[0], src) : why<string>('NOT_IN_RAW', undefined, src), name: val(s, src) })),
        ...(spots.length ? [] : cities.map((c, i) => ({ country: country(i), city: val(c, src), name: why<string>('NOT_IN_RAW', '관광지 없음(도시만)', src) }))),
      ]
  const meals = d.meals
  const hotel = (d.hotels ?? []).filter(Boolean)
  return {
    day: d.day,
    title: d.title ? val(d.title, src) : cities.length || spots.length ? val([...cities, ...spots].join(' · '), src) : why('NOT_IN_RAW', undefined, src),
    body: !body ? why('NOT_IN_RAW', undefined, src) : isHealComposed(body) ? why('RAW_NOT_STORED', '저장값이 자가힐 합성문(register-pre-photo-self-heal.ts:1986·register-schedule-day-summary-finalize.ts:425) — 공급사 원문 아님', src) : val(body, src),
    meals: meals && (meals.breakfast || meals.lunch || meals.dinner)
      ? val({ breakfast: meals.breakfast ?? null, lunch: meals.lunch ?? null, dinner: meals.dinner ?? null }, src)
      : why('NOT_IN_RAW', undefined, src),
    hotel: hotel.length ? val(hotel.join(' / '), src) : why('NOT_IN_RAW', undefined, src),
    places,
    free: detectFreeDay({ title: d.title, route: [...cities, ...spots].join(' - '), body, spots }),
    stay: deriveDayStay(places),
    ...(places.length ? {} : { placesReason: d.cities == null && d.spots == null ? ('RAW_NOT_STORED' as const) : ('NOT_IN_RAW' as const) }),
  }
}

export function dayCountFrom(days: DayIn[], title: string, listingDays: number | null, src: RawRef): Got<number> {
  if (listingDays && listingDays > 0) {
    if (days.length && days.length !== listingDays) return why('AMBIGUOUS_IN_RAW', `목록 ${listingDays}일 vs 일정 ${days.length}일`, src)
    return val(listingDays, src)
  }
  if (!days.length) return why('NOT_IN_RAW', '일정 없음', src)
  const hints = rawDayCountHints(title)
  if (hints.length && !hints.includes(days.length)) return why('AMBIGUOUS_IN_RAW', `제목 ${hints.join('/')}일 vs 일정 ${days.length}일`, src)
  return val(days.length, src)
}

// ---------------------------------------------------------------- 수집 원문(API JSON) → 규격

export type HanjintourApiRaw = {
  gdsNo: string
  title: string
  categoryPaths?: string[][]
  listing?: { nights: number | null; days: number | null } | null
  calendar?: unknown
  /** 출발일별 행사 목록 원문 (date → body) */
  eventLists?: Record<string, unknown>
  schedule?: unknown
  /** 행사 상세 원문 (evtNo → body) */
  eventDetails?: Record<string, unknown>
}

export function parseHanjintourApiToSpec(raw: HanjintourApiRaw, todayIso: string): Parse2Product {
  const src = (r: string, path?: string): RawRef => ({ raw: r, ...(path ? { path } : {}) })
  const domestic = isHanjintourDomesticListing(raw.title, raw.categoryPaths ?? [])
  const cal = parseHanjintourCalendar(raw.calendar)
  const ev = new Map<string, HanjintourDeparture>()
  for (const [date, body] of Object.entries(raw.eventLists ?? {})) for (const r of parseHanjintourEventList(body, date)) ev.set(r.evtNo, r)
  const merged = cal.map((d) => {
    const e = ev.get(d.evtNo)
    return e ? { ...d, childPrice: e.childPrice ?? null, infantPrice: e.infantPrice ?? null, airline: e.airline ?? null, departAt: e.departAt, returnAt: e.returnAt } : d
  })
  const departures = merged.map((d) =>
    departureToSpec(d, src('api:calendar', d.evtNo), { child: ev.has(d.evtNo) ? 'raw' : 'not_collected', infant: ev.has(d.evtNo) ? 'raw' : 'not_collected' }),
  )
  const sch = parseHanjintourSchedule(raw.schedule).days
  const days = sch.map((d) => dayToSpec({ ...d, title: null }, src('api:schedule', `day${d.day}`)))
  const flights: Record<string, Parse2Flights> = {}
  const schText = typeof raw.schedule === 'object' ? JSON.stringify(raw.schedule) : String(raw.schedule ?? '')
  for (const [evtNo, body] of Object.entries(raw.eventDetails ?? {})) {
    const dep = merged.find((d) => d.evtNo === evtNo)
    const f = mergeHanjintourFlights(parseHanjintourFlightsFromEventDetail(body), parseHanjintourFlightsFromSchedule(raw.schedule))
    flights[dep?.date ?? evtNo] = hanjintourFlightsToSpec(f, src('api:event-detail', evtNo), `${JSON.stringify(body)}\n${schText}`)
  }
  const future = departures.filter((d) => d.date >= todayIso && hasValue(d.adult))
  const product: Parse2Product = {
    supplier: 'hanjintour',
    supplierCode: raw.gdsNo,
    raws: ['api:calendar', 'api:event', 'api:schedule', 'api:event-detail'].filter((k) =>
      k === 'api:calendar' ? !!raw.calendar : k === 'api:event' ? !!raw.eventLists : k === 'api:schedule' ? !!raw.schedule : !!raw.eventDetails,
    ),
    target: domestic ? why('NOT_TARGET_DOMESTIC', '국내 목적지(lib/hanjintour-category.ts)') : val('package', src('api:list')),
    departures,
    ...(future.length ? {} : { departuresReason: departures.length ? 'NO_FUTURE_DEPARTURE' as const : 'NOT_IN_RAW' as const }),
    dayCount: dayCountFrom(sch, raw.title, raw.listing?.days ?? null, src('api:schedule')),
    nightCount: raw.listing?.nights ? val(raw.listing.nights, src('api:list', 'trPrdLodgNody')) : why('RAW_NOT_STORED', '목록 trPrdLodgNody 없음'),
    days,
    flights,
    ...(Object.keys(flights).length ? {} : { flightsReason: 'RAW_NOT_STORED' as const, flightsDetail: '행사 상세(event-detail) 원문 없음' }),
  }
  return withGeo(product, {
    title: raw.title,
    scheduleDays: sch.map((d) => ({ day: d.day, routeText: [...(d.cities ?? []), ...(d.spots ?? [])].join(' - ') || null, description: (d.descriptions ?? []).filter(Boolean).join('\n') || null })),
    departureAirports: [],
  })
}

// ---------------------------------------------------------------- DB 저장분 → 규격

export type HanjintourStoredRow = {
  code: string
  title: string
  duration: string | null
  airline: string | null
  sch: Array<{
    day: number
    title?: string | null
    routeText?: string | null
    description?: string | null
    cities?: string[] | null
    spots?: string[] | null
    hotels?: string[] | null
    meals?: { breakfast?: string | null; lunch?: string | null; dinner?: string | null } | null
    items?: Array<{ name?: string | null; text?: string | null; label?: string | null }> | null
  }> | null
  deps: Array<{ date: string; adult: number | null; child: number | null; infant: number | null; status: string | null; evtNo: string | null; carrier: string | null }> | null
  idays: Array<{ day: number; summary: string | null; city: string | null; poi: string | null; hotel: string | null }> | null
  /** 재수집한 행사 상세 원문 (evtNo → body). 있으면 저장 일정 문장보다 우선 */
  eventDetails?: Record<string, unknown>
}

export function parseHanjintourStoredToSpec(row: HanjintourStoredRow, todayIso: string): Parse2Product {
  const S = (path: string): RawRef => ({ raw: 'db:Product.schedule', path })
  const D = (path: string): RawRef => ({ raw: 'db:ProductDeparture', path })
  const domestic = isHanjintourDomesticListing(row.title, [])
  const deps: HanjintourDeparture[] = (row.deps ?? []).map((d) => ({
    evtNo: d.evtNo ?? '',
    date: d.date,
    rawDate: d.date.replace(/-/g, ''),
    status: d.status,
    adultPrice: d.adult,
    childPrice: d.child,
    infantPrice: d.infant,
    airline: d.carrier,
  }))
  const departures = deps.map((d) => departureToSpec(d, D(d.date), { child: d.childPrice != null ? 'raw' : 'not_collected', infant: d.infantPrice != null ? 'raw' : 'not_collected' }))
  const sch = (row.sch ?? []).slice().sort((a, b) => a.day - b.day)
  // 이동 줄(도시 줄)이 없는 날은 전날 마지막 도시를 이어받는다(places.ts extractDayPlaces 규칙)
  let prevCity: string | null = null
  const days = sch.map((d) => {
    const day = dayToSpec({ ...d, title: d.title ?? null }, S(`day${d.day}`), prevCity, row.title)
    const last = [...day.places].reverse().map((p) => (hasValue(p.city) ? p.city.value : null)).find((c) => c && !isKoreaOrigin(c))
    if (last) prevCity = last
    return day
  })
  // 항공: 재수집 행사 상세 우선, 없으면 저장 일정 설명 + ItineraryDay 요약 문장
  const schText = [...sch.map((d) => [d.description, d.title, d.routeText].filter(Boolean).join('\n')), ...(row.idays ?? []).map((d) => d.summary ?? '')].join('\n')
  const fromText = parseHanjintourFlightsFromDays([
    ...sch.map((d) => ({ description: d.description, title: d.title, routeText: d.routeText })),
    ...(row.idays ?? []).map((d) => ({ description: d.summary })),
  ])
  const flights: Record<string, Parse2Flights> = {}
  const details = Object.entries(row.eventDetails ?? {})
  for (const [evtNo, body] of details) {
    const dep = deps.find((d) => d.evtNo === evtNo)
    const f = mergeHanjintourFlights(parseHanjintourFlightsFromEventDetail(body), fromText)
    flights[dep?.date ?? evtNo] = hanjintourFlightsToSpec(f, { raw: 'api:event-detail', path: evtNo }, `${JSON.stringify(body)}\n${schText}`)
  }
  if (!details.length) {
    const dayTexts = sch.map((d) => ({
      day: d.day,
      text: [d.description, ...(row.idays ?? []).filter((x) => x.day === d.day).map((x) => x.summary)].filter(Boolean).join('\n'),
    }))
    const tf = parseHanjintourFlightsFromDayTexts(dayTexts, sch.length)
    const tokens = rawFlightNoTokens(dayTexts.map((d) => d.text.split('\n').filter((l) => !tf.notes.includes(l.trim())).join('\n')).join('\n'))
    if (tf.out || tf.back || tokens.length) flights['*'] = textFlightsToSpec(tf, fromText, row.airline, tokens, S('description'))
  }
  const future = departures.filter((d) => d.date >= todayIso && hasValue(d.adult))
  const product: Parse2Product = {
    supplier: 'hanjintour',
    supplierCode: row.code,
    raws: ['db:Product.schedule', 'db:ProductDeparture', 'db:ItineraryDay', ...(details.length ? ['api:event-detail'] : [])],
    target: domestic ? why('NOT_TARGET_DOMESTIC', '국내 목적지(lib/hanjintour-category.ts)') : val('package', { raw: 'db:Product.title' }),
    departures,
    ...(future.length ? {} : { departuresReason: departures.length ? 'NO_FUTURE_DEPARTURE' as const : 'RAW_NOT_STORED' as const }),
    dayCount: dayCountFrom(sch, row.title, null, S('length')),
    nightCount: (() => {
      // nights-from-hanjin-list-1212: 등록 때 목록 trPrdLodgNody 를 Product.duration 「N박 M일」로 저장 → 글자 그대로
      const m = /^(\d+)박\s*(\d+)일$/.exec((row.duration ?? '').trim())
      return m ? val(Number(m[1]), { raw: 'db:Product.duration', path: 'duration' }) : why('RAW_NOT_STORED', '목록 trPrdLodgNody 미저장 — Product.duration 에 「N박 M일」 없음(02:00 재수집 대상)')
    })(),
    days,
    flights,
    ...(Object.keys(flights).length
      ? {}
      : { flightsReason: 'RAW_NOT_STORED' as const, flightsDetail: '저장 일정에 편명 문장 없음·행사 상세 원문 미저장 → event-detail 재수집' }),
  }
  return withGeo(product, {
    title: row.title,
    airline: row.airline,
    scheduleDays: sch.map((d) => ({ day: d.day, title: d.title, routeText: d.routeText, description: d.description, hotelText: (d.hotels ?? []).join(' / ') || null })),
    departureAirports: [],
  })
}

function textLegToSpec(leg: TextLeg, legacy: FlightLeg | null | undefined, airline: string | null, src: RawRef): Got<Parse2Leg> {
  const same = legacy && legacy.flightNo === leg.flightNo ? legacy : null
  const g = (v: string | null | undefined, srcOverride?: RawRef): Got<string> => (v ? val(v, srcOverride ?? src) : why('NOT_IN_RAW', undefined, src))
  return val(
    {
      flightNo: val(leg.flightNo, { ...src, path: `day${leg.day}` }),
      airline: leg.airline ? g(leg.airline) : airline ? g(airline, { raw: 'db:Product.airline' }) : why('NOT_IN_RAW', undefined, src),
      depAirport: g(leg.from ?? same?.departureAirport),
      arrAirport: g(leg.to ?? same?.arrivalAirport),
      depAt: g(leg.time ?? same?.departureTime),
      arrAt: g(same?.arrivalTime),
    },
    { ...src, path: `day${leg.day}` },
  )
}

function textFlightsToSpec(tf: TextFlights, legacy: FlightStructured | null, airline: string | null, tokens: string[], src: RawRef): Parse2Flights {
  const used = new Set([tf.out?.flightNo, tf.back?.flightNo, ...tf.connecting.map((c) => c.flightNo)].filter(Boolean) as string[])
  const unread = tokens.filter((t) => !used.has(t))
  const missing = (side: string): Got<Parse2Leg> =>
    unread.length
      ? why('RAW_HAS_VALUE_PARSED_EMPTY', `원문 편명 ${unread.join(',')} 방향 판정 실패`, src)
      : why('RAW_NOT_STORED', `저장 일정에 ${side} 문장 없음${tf.connecting.length ? `(현지 연결편 ${tf.connecting.map((c) => c.flightNo).join(',')}만)` : ''}${tf.notes.length ? '·안내 문장만' : ''} → event-detail 재수집`, src)
  return {
    out: tf.out ? textLegToSpec(tf.out, legacy?.outbound?.flightNo === tf.out.flightNo ? legacy.outbound : legacy?.inbound, airline, src) : missing('가는편'),
    back: tf.back ? textLegToSpec(tf.back, legacy?.inbound?.flightNo === tf.back.flightNo ? legacy.inbound : legacy?.outbound, airline, src) : missing('오는편'),
  }
}

