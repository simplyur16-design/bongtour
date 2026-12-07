/**
 * parse2 모두투어 — DB 저장분(Product·ProductDeparture·ItineraryDay·rawMeta.structuredSignals) → 공통 규격(Parse2Product).
 *
 * 저장 원문(공급사 API 원문 JSON 은 저장 안 됨, priceTableRawText·Html 도 빈 값):
 * - 출발일·성인가: ProductDeparture — GetOtherDepartureDates 행 minPrice(lib/modetour-departures.ts:1299-1313,
 *   lib/register-facts/modetour.ts:133-150, 아동·유아 null). localPriceText 'modetour:pId=…|ccy=…'(lib/modetour-departures.ts:386-391).
 * - 아동·유아: 날짜별 원문 없음. 상세 1출발의 KidN·Toddler(lib/register-facts/modetour.ts:92-127)를 모든 날짜에 붙이고(:402-403),
 *   본문 표 차액·비율로 날짜별 연동 계산(lib/register-modetour-price.ts:689-770, lib/modetour-register-flow.ts:215-238),
 *   그래도 없으면 upsert 가 아동=성인(lib/upsert-product-departures-modetour.ts:287-290), 유아 0 은 미전달(:36-46).
 *   → 저장 아동·유아는 '본문 표(productPriceTable) 그 출발과 성인가가 같은 날짜'만 원문 값, 나머지는 AMBIGUOUS_IN_RAW.
 * - 항공: structuredSignals.flightStructured(관리자 final 우선), 원문 대조 토큰: routeRaw·flightRaw·일정 문장.
 * 가격 추정·보정·다른 칸 대입 없음.
 */
import { withGeo } from '@/lib/parse2/common/geo'
import { hanjintourStatusCode } from '@/lib/parse2/hanjintour/parse'
import { PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'
import { isKoreaOrigin, placeCountryLabel, placeCountryOf } from '@/lib/parse2/common/places'
import { detectFreeDay, type Parse2Stay } from '@/lib/parse2/common/free-day'
import {
  pos,
  storedDayCount,
  storedDaysToSpec,
  storedFlightsToSpec,
  storedImageKeyword,
  storedKind,
  storedTarget,
  type StoredFlightManualCorrection,
  type StoredFlightStructured,
  type StoredItineraryDay,
  type StoredScheduleDay,
} from '@/lib/parse2/common/stored'
import { hasValue, val, why, type Got, type Parse2Departure, type Parse2Flights, type Parse2Product, type RawRef } from '@/lib/parse2/common/spec'

export type ModetourStoredDep = {
  date: string
  adult: number | null
  childBed: number | null
  childNoBed?: number | null
  infant: number | null
  local?: string | null
  status: string | null
}

export type ModetourPriceTable = {
  adultPrice?: number | null
  childExtraBedPrice?: number | null
  childNoBedPrice?: number | null
  infantPrice?: number | null
} | null

export type ModetourStoredRow = {
  code: string
  title: string
  duration: string | null
  airline: string | null
  countryKey?: string | null
  travelScope?: string | null
  originUrl?: string | null
  sch: StoredScheduleDay[] | null
  idays?: StoredItineraryDay[] | null
  deps: ModetourStoredDep[] | null
  ss?: {
    airlineName?: string | null
    routeRaw?: string | null
    flightRaw?: string | null
    productPriceTable?: ModetourPriceTable
    flightStructured?: StoredFlightStructured
    flightManualCorrection?: StoredFlightManualCorrection
  } | null
  /** 원문 묶음(raw.ts)에서만: 일차별 숙박 후보(listHotelPlace)의 도시·나라 원문 */
  stayHotels?: Record<number, Array<{ city: string | null; country: string | null }>> | null
}

/** localPriceText 'modetour:pId=107953833|ccy=USD' → pId·통화 (lib/modetour-departures.ts:334-338·386-391) */
export function modetourDepSource(local: string | null | undefined): { pId: string | null; ccy: string | null } {
  const s = String(local ?? '')
  return { pId: s.match(/modetour:pId=(\d+)/)?.[1] ?? null, ccy: s.match(/ccy=([A-Za-z]{3})/)?.[1]?.toUpperCase() ?? null }
}

function departuresToSpec(row: ModetourStoredRow): Parse2Departure[] {
  const t = row.ss?.productPriceTable ?? null
  const tAdult = pos(t?.adultPrice) ? t!.adultPrice! : null
  return (row.deps ?? []).map((d) => {
    const { pId, ccy } = modetourDepSource(d.local)
    const D: RawRef = { raw: 'db:ProductDeparture', path: pId ? `${d.date} pId=${pId}` : d.date }
    const T: RawRef = { raw: 'db:rawMeta.structuredSignals.productPriceTable', path: d.date }
    const tableDate = tAdult != null && d.adult === tAdult
    const foreign = ccy != null && ccy !== 'KRW'
    const adult: Got<number> = !pos(d.adult)
      ? why('NOT_IN_RAW', undefined, D)
      : foreign
        ? why('FOREIGN_CURRENCY', `행 통화 ${ccy}`, D)
        : val(d.adult, D)
    const child: Got<number> = !pos(d.childBed)
      ? why('RAW_NOT_STORED', '아동가 저장 없음', D)
      : d.childBed === d.adult && !(tableDate && t?.childExtraBedPrice === d.childBed)
        ? why('AMBIGUOUS_IN_RAW', '저장 아동가=성인가 — 원문 값인지 upsert 성인가 대체(lib/upsert-product-departures-modetour.ts:288)인지 구분 불가', D)
        : tableDate && t?.childExtraBedPrice === d.childBed
          ? val(d.childBed, { ...T, path: `${d.date} childExtraBedPrice` })
          : why('AMBIGUOUS_IN_RAW', '상세 1출발 아동가를 날짜별 성인가에 차액·비율 연동한 계산값(lib/register-modetour-price.ts:719-756) — 날짜별 원문 아님', D)
    const infant: Got<number> = !pos(d.infant)
      ? why('RAW_NOT_STORED', '유아가 저장 없음(0 은 미전달, lib/upsert-product-departures-modetour.ts:40)', D)
      : tableDate && t?.infantPrice === d.infant
        ? val(d.infant, { ...T, path: `${d.date} infantPrice` })
        : why('AMBIGUOUS_IN_RAW', '상세 1출발 유아가를 전 날짜에 복사(lib/register-facts/modetour.ts:403, lib/register-modetour-price.ts:709) — 이 날짜 원문 아님', D)
    return {
      date: d.date,
      status: d.status ? val({ code: hanjintourStatusCode(d.status), raw: d.status }, D) : why('NOT_IN_RAW', '달력 행 상태 저장 없음', D),
      adult,
      child,
      infant,
      ...(pId ? { eventCode: pId } : {}),
    }
  })
}

export type ModetourParseExtra = { depRows: number; tableDateRows: number; itineraryDayRows: number; localDepartureTag?: unknown }

/**
 * 모두투어 일정 방문지 줄에서 방문지가 아닌 것(안내 문구·출발/도착 공항·테마 문구·미팅 안내·가이드 칸)을 뺀다.
 * 모두투어 일정 표는 방문지 칸과 안내 문구 칸이 섞여 저장된다(lib/modetour-itinerary-collector.ts:1-84, lib/register-schedule-*).
 * 'X로 이동 [약 N시간 소요]' 줄은 방문지가 아니라 그날 도시 이동 줄 — 도시 줄(text)로 둔다.
 */
export const MODETOUR_NOT_PLACE_RE = /한눈에\s*보기|^가이드$|미팅\s*정보|시즌$|공항|터미널|^인천$|^(?:부산|대구|청주|김해|김포|제주)(?:\s*출발)?$|^[※*■▶◆●]|자유\s*시간|자유\s*일정|^[ㄱ-ㅎ]|제공$|불포함|포함$|\[약\s*\d/u
// 홍콩·마카오·싱가포르는 나라 이름이자 도시 이름 — 방문지(도시) 줄로 남긴다
const CITY_STATES = new Set(['홍콩', '마카오', '싱가포르'])
const COUNTRY_LABELS = new Set(Object.values(PLACE_DICT_COUNTRIES).filter((c) => !CITY_STATES.has(c)))
const MOVE_RE = /^(.{2,12}?)(?:으로|로)\s*이동(?:\s*\[[^\]]*\])?\s*$/u

export function modetourPlaceItems(sch: StoredScheduleDay[] | null | undefined): StoredScheduleDay[] | null {
  if (!sch) return null
  return sch.map((d) => {
    const so = d.supplierOriginal
    if (!so?.items) return d
    const items: NonNullable<typeof so.items> = []
    for (const it of so.items) {
      const name = String(it?.name ?? '').trim()
      const text = String(it?.text ?? '').trim()
      if (!name) {
        const mv = text.match(MOVE_RE)
        if (mv && placeCountryOf(mv[1]!.trim())) items.push({ name: null, text: mv[1]!.trim(), label: null })
        // 그 밖의 안내 문구(자유시간·조인행사·※ 안내)는 방문지도 도시도 아니다 — 자유일 판정에만 쓴다(아래 free)
        continue
      }
      if (MODETOUR_NOT_PLACE_RE.test(name) || COUNTRY_LABELS.has(name)) continue
      items.push(it)
    }
    // 방문지는 items 에서만 만든다(routeText 에 안내 문구·상품 제목 조각이 섞여 있음)
    return { ...d, routeText: null, supplierOriginal: { ...so, items } }
  })
}

/** 원문 나라 이름('체코공화국') → 장소 사전 나라 이름('체코'). 사전에 없으면 원문 그대로 */
export function modetourCountryLabel(raw: string | null | undefined): string | null {
  const n = String(raw ?? '').replace(/\s+/g, '')
  if (!n) return null
  const hit = Object.values(PLACE_DICT_COUNTRIES)
    .filter((l) => n.startsWith(l.replace(/\s+/g, '')))
    .sort((a, b) => b.length - a.length)[0]
  return hit ?? String(raw).trim()
}

/**
 * 장소·이동 줄로 그날 도시를 못 정한 날(출발일·전일 자유일·에어텔)의 머무는 도시 — 원문 사실에서만:
 * ① 그날 숙박 후보(listHotelPlace) 도시가 하나 → 그 도시. 후보 도시가 여럿이고 나라가 하나면 나라만(도시는 AMBIGUOUS_IN_RAW, 도시국가는 도시=나라)
 * ② 일차 머리 도시(placeHeader) 중 한국 출발지가 아닌 사전 도시가 하나 → 그 도시. 마지막 날 머리가 한국 출발지뿐이면 귀국 도시(한국)
 * ③ 첫날은 가는편 도착 공항의 도시('상해-푸동' → 상해)
 */
export function modetourStayFallback(p: {
  day: number
  isLast: boolean
  hotels?: Array<{ city: string | null; country: string | null }> | null
  header: string[]
  outArrival?: string | null
}): Parse2Stay | null {
  const H: RawRef = { raw: 'raw:modetour schedule', path: `day${p.day}.listHotelPlace` }
  const hotels = (p.hotels ?? []).filter((h) => !(h.city && isKoreaOrigin(h.city)))
  const cities = [...new Set(hotels.map((h) => (h.city ?? '').trim()).filter(Boolean))]
  const countries = [...new Set(hotels.map((h) => (h.city && placeCountryOf(h.city) ? placeCountryLabel(placeCountryOf(h.city)!) : modetourCountryLabel(h.country))).filter((x): x is string => !!x))]
  if (cities.length === 1) {
    const ck = placeCountryOf(cities[0]!)
    return { city: val(cities[0]!, H), country: ck ? val(placeCountryLabel(ck), { raw: 'dict:place-dict', path: cities[0]! }) : countries.length === 1 ? val(countries[0]!, H) : why('NOT_IN_RAW', '숙박 후보 도시의 나라 없음', H) }
  }
  if (cities.length > 1 && countries.length === 1) {
    if (CITY_STATES.has(countries[0]!)) return { city: val(countries[0]!, H), country: val(countries[0]!, H) }
    return { city: why('AMBIGUOUS_IN_RAW', `숙박 후보 도시가 여럿(${cities.join('/')}) — 출발 전 확정`, H), country: val(countries[0]!, H) }
  }
  if (cities.length > 1) return { city: why('AMBIGUOUS_IN_RAW', `숙박 후보 도시가 여럿(${cities.join('/')})`, H), country: why('AMBIGUOUS_IN_RAW', `숙박 후보 나라가 여럿(${countries.join('/')})`, H) }
  const R: RawRef = { raw: 'raw:modetour schedule', path: `day${p.day}.placeHeader` }
  const abroad = p.header.filter((x) => !isKoreaOrigin(x) && (placeCountryOf(x) || CITY_STATES.has(x)))
  if (abroad.length === 1) {
    const c = abroad[0]!
    return { city: val(c, R), country: val(placeCountryLabel(placeCountryOf(c) ?? c), { raw: 'dict:place-dict', path: c }) }
  }
  if (p.isLast && abroad.length === 0) {
    const home = p.header.find((x) => isKoreaOrigin(x))
    if (home) return { city: val(home, R), country: val(placeCountryLabel('korea'), { raw: 'dict:place-dict', path: home }) }
  }
  if (p.day === 1 && p.outArrival) {
    const c = p.outArrival.split(/\s*-\s*/)[0]!.trim()
    if (c && placeCountryOf(c) && !isKoreaOrigin(c)) return { city: val(c, { raw: 'db:rawMeta.flightStructured', path: '가는편 도착공항' }), country: val(placeCountryLabel(placeCountryOf(c)!), { raw: 'dict:place-dict', path: c }) }
  }
  return null
}

function parseModetourStoredBase(row: ModetourStoredRow & { localDepartureTag?: unknown }, todayIso: string): Parse2Product & { extra: ModetourParseExtra } {
  const ss = row.ss ?? {}
  const departures = departuresToSpec(row)
  const future = departures.filter((d) => d.date >= todayIso && hasValue(d.adult))
  const sch = row.sch ?? []
  const maxDayNo = Math.max(0, ...sch.map((x) => x.day))
  const days = storedDaysToSpec(modetourPlaceItems(sch) ?? [], row.idays, row.countryKey, { productTitle: row.title }).map((d) => {
    const orig = sch.find((x) => x.day === d.day)
    // 자유일: 일정 줄의 안내 문구('전일 자유일정', '자유시간')까지 본다 — 방문지 줄에서는 뺐지만 원문 사실이다
    const texts = (orig?.supplierOriginal?.items ?? []).map((i) => String(i?.text ?? '')).filter(Boolean)
    const free = detectFreeDay({ title: orig?.title, route: orig?.routeText, body: [orig?.description, ...texts].join('\n'), spots: d.places.map((p) => (hasValue(p.name) ? p.name.value : '')) })
    // 그날 머무는 도시: ① 'X로 이동' 줄(그날 이동한 도시) ② 방문지 줄에서 도시 이름 그 자체인 마지막 장소(공급사가 'A - B' 로 도시를 순서대로 적음, 명소→도시 사전 오매칭 방지)
    // ③ 마지막 날 귀국일은 일정에 적힌 출발지(인천 등) ④ 그 밖에는 기존 규칙(장소의 도시) — 모두투어 저장 일정에는 도시 칸이 없다(ItineraryDay.city 전부 null)
    const items = orig?.supplierOriginal?.items ?? []
    const moveCity = [...items].reverse().map((i) => String(i?.text ?? '').trim().match(MOVE_RE)?.[1]?.trim()).find((c) => !!c && !!placeCountryOf(c)) ?? null
    const cityNamed = [...d.places].reverse().find((p) => hasValue(p.name) && hasValue(p.city) && p.city.value === p.name.value)
    const origin = items.map((i) => String(i?.name ?? '').trim()).find((n) => n && isKoreaOrigin(n)) ?? null
    let stay = d.stay
    if (moveCity) stay = { city: val(moveCity, { raw: 'db:Product.schedule', path: `day${d.day}.supplierOriginal.items(이동 줄)` }), country: val(placeCountryLabel(placeCountryOf(moveCity)!), { raw: 'dict:place-dict', path: moveCity }) }
    else if (cityNamed && hasValue(cityNamed.name)) {
      const ct = placeCountryOf(cityNamed.name.value)
      stay = { city: val(cityNamed.name.value, cityNamed.name.src), country: ct ? val(placeCountryLabel(ct), { raw: 'dict:place-dict', path: cityNamed.name.value }) : (d.stay?.country ?? why('NOT_IN_RAW', '장소 사전에 나라 없음')) }
    } else if (d.places.length === 0 && origin && d.day === maxDayNo) stay = { city: val(origin, { raw: 'db:Product.schedule', path: `day${d.day}.supplierOriginal.items` }), country: val(placeCountryLabel('korea'), { raw: 'dict:place-dict', path: origin }) }
    // ⑤ 그래도 도시가 없으면 원문 숙박 후보·일차 머리 도시·첫날 도착 공항(modetourStayFallback)
    if (!stay || !hasValue(stay.city)) {
      const header = String(orig?.routeText ?? orig?.title ?? '').split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean)
      const fb = modetourStayFallback({ day: d.day, isLast: d.day === maxDayNo, hotels: row.stayHotels?.[d.day] ?? null, header, outArrival: ss.flightStructured?.outbound?.arrivalAirport ?? null })
      if (fb) stay = stay && hasValue(stay.country) && !hasValue(fb.country) ? { ...fb, country: stay.country } : fb
    }
    return { ...d, free, stay }
  })
  const { dayCount, nightCount } = storedDayCount(row.duration, row.title, days.length)
  const fs = ss.flightStructured ?? null
  const hasLeg = !!(fs && ((fs.outbound && (fs.outbound.flightNo || fs.outbound.departureTime)) || (fs.inbound && (fs.inbound.flightNo || fs.inbound.departureTime))))
  const rawTexts = [ss.routeRaw, ss.flightRaw, ...(fs?.rawFlightLines ?? []), ...sch.map((d) => d.description), ...(row.idays ?? []).map((d) => d.summary)]
  let flightsPart: Pick<Parse2Product, 'flights' | 'flightsReason' | 'flightsDetail'>
  if (hasLeg || ss.flightManualCorrection?.outbound?.final || ss.flightManualCorrection?.inbound?.final) {
    const f: Parse2Flights = storedFlightsToSpec(fs, ss.flightManualCorrection ?? null, rawTexts, ss.airlineName ?? row.airline)
    const outDate = hasValue(f.out) && hasValue(f.out.value.depAt) ? f.out.value.depAt.value.slice(0, 10) : null
    flightsPart = { flights: { [outDate ?? '*']: f } }
  } else {
    flightsPart = { flights: {}, flightsReason: 'RAW_NOT_STORED', flightsDetail: 'flightStructured 없음 → 재수집 목록' }
  }
  const t = ss.productPriceTable ?? null
  return {
    supplier: 'modetour',
    supplierCode: row.code,
    raws: ['db:ProductDeparture', 'db:Product.schedule', ...(t ? ['db:rawMeta.structuredSignals.productPriceTable'] : []), ...(fs ? ['db:rawMeta.structuredSignals.flightStructured'] : [])],
    target: storedTarget({
      title: row.title,
      countryKey: row.countryKey,
      travelScope: row.travelScope,
      originSource: 'modetour',
      code: row.code,
      originUrl: row.originUrl,
      sch,
      kind: storedKind('modetour', row.code, row.originUrl, row.title),
    }),
    departures,
    ...(future.length
      ? {}
      : departures.length
        ? { departuresReason: 'NO_FUTURE_DEPARTURE' as const, departuresDetail: `저장 출발일 ${departures.length}행 모두 ${todayIso} 이전 → 정기 수집 대상` }
        : { departuresReason: 'RAW_NOT_STORED' as const, departuresDetail: '저장 출발일 0행 → 정기 수집 대상' }),
    dayCount,
    nightCount,
    days,
    ...flightsPart,
    extra: {
      depRows: departures.length,
      tableDateRows: (row.deps ?? []).filter((d) => pos(t?.adultPrice) && d.adult === t!.adultPrice).length,
      itineraryDayRows: (row.idays ?? []).length,
      ...(row.localDepartureTag !== undefined ? { localDepartureTag: row.localDepartureTag } : {}),
    },
  }
}

/** 공급사 칸 + 상품 단위 지역 출력(해외 여부·나라·목적지·listingKind·출발공항, lib/parse2/common/geo.ts) */
export function parseModetourStoredToSpec(row: ModetourStoredRow & { localDepartureTag?: unknown }, todayIso: string): Parse2Product & { extra: ModetourParseExtra } {
  const p = parseModetourStoredBase(row, todayIso)
  return withGeo(p, {
    title: row.title,
    airline: row.airline ?? null,
    scheduleDays: (row.sch ?? []).map((d) => ({ day: d.day, title: d.title, routeText: d.routeText, description: d.description, hotelText: d.hotelText ?? null })),
    departureAirports: [],
  })
}
