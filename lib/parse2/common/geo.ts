/**
 * parse2 상품 단위 지역 출력 — 해외 여부·나라(복수)·목적지·listingKind·출발공항.
 * 값은 일정 원문에서 읽은 장소(Parse2Day.places)와 기존 등록 코드의 판정 함수에서만 나온다. 원문으로 정할 수 없으면 추측하지 않고 사유를 낸다.
 * 사장님 2026-12-07 21:07 「새 파서 7곳 모두 등록에 연결」·19:49 「출발공항」 지시.
 *
 * 규칙 출처(새 규칙 없음):
 *  - listingKind: lib/register-kind-from-itinerary.ts inferProductKindFromOriginalItinerary(패키지 vs 자유여행은 원문 일자별 일정 유무) →
 *    lib/register-admin-travel-category.ts travelScopeAndListingKindFromAdminRegister (package→'travel', air_hotel_free→'air_hotel_free'). 7곳 등록 코드가 쓰는 같은 두 함수.
 *  - 출발공항: lib/register-product-departure-airport-save.ts resolveRegisterProductDepartureAirportFields (lib/overseas-regional-departure.ts 가 읽는 localDepartureTag·departureAirportLabel 을 만드는 그 함수).
 *    항공·제목·본문에 표기가 없으면 일차1 도시 줄의 한국 출발지(인천·김포·부산…)를 근거로 쓴다.
 *  - 나라: 장소 사전(place-dict)이 정한 나라만. 상품 DB 나라 칸(db:Product.countryKey)을 옮겨 적은 값·한국 출발지·나라가 아닌 묶음 이름('미국 동부' 등)은 세지 않는다.
 */
import { mainStayCity, mainStayDaysFromStored } from './main-stay-city'
import { decideCountryStay } from './country-stay'
import { applyItineraryKindToTravelScope, type ItineraryDayLike } from '@/lib/register-kind-from-itinerary'
import { travelScopeAndListingKindFromAdminRegister } from '@/lib/register-admin-travel-category'
import {
  buildRegisterExplicitDepartureSignals,
  buildRegisterFlightInferHaystack,
  resolveRegisterProductDepartureAirportFields,
  scheduleRowsToInferHaystack,
} from '@/lib/register-product-departure-airport-save'
import { findDictLabelInName, isKoreaOrigin, placeCountryOf } from '@/lib/parse2/common/places'
import { deriveDepartureFromRawCells, type RawCell } from '@/lib/parse2/common/departure-raw'
import { PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'
import { hasValue, val, why, type Got, type Parse2Flights, type Parse2Product, type RawRef } from '@/lib/parse2/common/spec'

export type Parse2GeoCountry = { key: string; label: string; days: number[] }
/** label: Product.departureAirportLabel 에 저장할 값(busan·cheongju·daegu·jeju·gimpo, 인천·태그 없는 공항은 null — 기존 등록 규칙) */
export type Parse2DepartureAirport = {
  airport: string
  localDepartureTag: string[]
  label: string | null
  basis: string
  /** raw: 저장 원문에서 직접 읽음 · default-rule: 한국 공항·지방출발 표기가 없어 기존 규칙(인천 메인)을 적용 */
  kind?: 'raw' | 'default-rule'
}
/** 일정 원문에서 읽은 도시(방문한 나라별). 등록 때 마스터 City 와 이름으로 맞춰 Product.cityKey·ProductCityTag 로 쓴다 */
export type Parse2GeoCity = { name: string; countryKey: string; days: number[] }
export type Parse2Geo = {
  overseas: Got<boolean>
  /** 일정 원문에 실제로 가는 나라(등장 일차 수 많은 순, 같으면 먼저 나온 순). 첫 항목이 대표 나라 */
  countries: Got<Parse2GeoCountry[]>
  /** 목적지 표기 — 나라 한글명을 '·'로 이은 것. 등록 연결 때 Product.primaryDestination 은 대표 나라 한글명(기존 등록 상품과 같은 형식) */
  destination: Got<string>
  primaryDestination: Got<string>
  /** 'travel' | 'air_hotel_free' (DB Product.listingKind 값) */
  listingKind: Got<'travel' | 'air_hotel_free'>
  departureAirport: Got<Parse2DepartureAirport>
  /** 일정 원문에서 읽은 도시(센 나라에 속한 것만, 처음 나온 순). 없으면 사유 */
  cities: Got<Parse2GeoCity[]>
  /** 일정 원문 기준 대표 도시(가장 많이 묵는 도시, 경유·여행 나라 밖 도시 제외) — 목록 카드·비교 묶음 도시(봉실장 12/12 18:24 규칙 1). 7곳 공통 */
  mainStayCity?: Got<{ label: string; cityKey: string; countryKey: string; nights: number }>
  /** 나라 판정(공용 decideCountryStay — fix-all 과 같은 함수): 홍콩·마카오·중국 분리, 묶음 이름·저장 나라 0박 → 가장 많이 묵는 나라. 판정 보류·같으면 값 없음 */
  countryStay?: Got<{ kind: 'hkMacauCountry' | 'countryMainStay'; countryKey: string; countryLabel: string; cityKey: string }>
  /** 나라로 세지 않은 값과 이유(진단용) */
  notCounted: Array<{ day: number; value: string; why: string }>
}

const LABEL_TO_KEY = new Map<string, string>(Object.entries(PLACE_DICT_COUNTRIES).map(([k, v]) => [v, k]))
/** 사전 나라 키이거나 사전 나라 한글명이면 키, 아니면 null(나라가 아닌 이름) */
export function toCountryKey(v: string | null | undefined): string | null {
  const s = String(v ?? '').trim()
  if (!s) return null
  if (PLACE_DICT_COUNTRIES[s]) return s
  return LABEL_TO_KEY.get(s) ?? null
}

/** 같은 이름의 도시가 여러 나라에 있어(시드니=호주·캐나다 노바스코샤, 산티아고=칠레·스페인…) 그 이름 하나만으로는 나라를 정할 수 없는 도시 */
const AMBIGUOUS_CITY_NAMES = new Set(['시드니', '산티아고', '포틀랜드', '빅토리아', '케임브리지', '알렉산드리아'])

/**
 * 동명 도시 이름이 그 나라 것이라고 같은 상품 원문(일차 제목·본문·장소 이름)이 직접 알려 주는 표지.
 * 있으면 '동명 도시 이름뿐'으로 보지 않는다(2026-12-07 KWOCE0016 시드니+피지: 시드니 일차에 블루마운틴·본다이비치가 있는데 호주가 빠졌다).
 */
const AMBIGUOUS_CITY_CONFIRM: Record<string, RegExp> = {
  시드니: /호주|australia|블루\s*마운틴|본다이|루나\s*파크|오페라\s*하우스|하버\s*브리지|달링\s*하버|시드니\s*동물원|더들리\s*페이지/i,
  산티아고: /칠레|chile|발파라이소|산타\s*루시아|비냐\s*델\s*마르/i,
}

/** 다른 나라로 가는 길에 갈아타는 허브 도시 — 이 도시 이름뿐인 나라는 다른 나라가 잡힌 상품에서 세지 않는다 */
const HUB_CITY_NAMES = new Set(['두바이', 'Dubai', '도하', '아부다비', '이스탄불'])

const HUB_NAME_RE = /공항|환승|경유|터미널|layover|transit/i

export type Parse2GeoInput = {
  title: string
  rawTitle?: string | null
  airline?: string | null
  target: Got<string>
  days: Parse2Product['days']
  flights: Parse2Product['flights']
  /** 일정 원문 일차(제목·routeText·설명) — listingKind·출발공항 근거. 없으면 listingKind 는 사유 */
  scheduleDays?: ReadonlyArray<ItineraryDayLike & { hotelText?: string | null }> | null
  /** 출발일별 가는편 출발공항 문자열(저장 출발일 행) */
  departureAirports?: ReadonlyArray<string | null | undefined> | null
  /**
   * 등록 확인(confirm) 때 입력(수동 지방출발 태그·항공 facts·원 제목 명시 신호·포함사항 본문)까지 같이 쓰는 출발공항 판정 인자.
   * 주면 resolveRegisterProductDepartureAirportFields 에 이 인자를 그대로 넘기고(항공 구간·출발일 출발공항만 명시 신호에 보탠다), 없으면 제목·일정만 쓴다.
   */
  departureResolverArgs?: Parameters<typeof resolveRegisterProductDepartureAirportFields>[0] | null
  /** 저장 원문 전체(항공 구간·출발일 카드·집결 안내 등 칸 이름+문자열) — 출발공항 근거 */
  rawCells?: ReadonlyArray<RawCell> | null
}

function legAirports(f: Record<string, Parse2Flights>): string[] {
  const out: string[] = []
  for (const x of Object.values(f)) {
    const o = x.out
    if (hasValue(o) && hasValue(o.value.depAirport)) out.push(o.value.depAirport.value)
  }
  return out
}

const ORIGIN_AIRPORT: Array<[RegExp, string]> = [
  [/^(?:인천|ICN)/i, 'incheon'],
  [/^(?:김포|GMP)/i, 'gimpo'],
  [/^(?:부산|김해|PUS)/i, 'busan'],
  [/^(?:대구|TAE)/i, 'daegu'],
  [/^(?:청주|CJJ)/i, 'cheongju'],
  [/^(?:제주|CJU)/i, 'jeju'],
  [/^(?:무안|MWX)/i, 'muan'],
  [/^(?:양양|YNY)/i, 'yangyang'],
  [/^(?:광주|KWJ)/i, 'gwangju'],
]

function deriveCountries(days: Parse2Product['days']): { list: Parse2GeoCountry[]; notCounted: Parse2Geo['notCounted'] } {
  const byKey = new Map<string, { first: number; days: Set<number>; solid: boolean; weak: Array<{ day: number; value: string }>; own: boolean; mid: boolean; nonHub: boolean }>()
  const dayNums = days.map((x) => x.day)
  const firstDay = Math.min(...dayNums)
  const lastDay = Math.max(...dayNums)
  const notCounted: Parse2Geo['notCounted'] = []
  let order = 0
  const transitOnly: Array<{ day: number; key: string; raw: string; label: string }> = []
  const evidenceText = days
    .map((d) => [hasValue(d.title) ? d.title.value : '', hasValue(d.body) ? d.body.value : '', ...d.places.map((q) => (hasValue(q.name) ? q.name.value : ''))].join(' '))
    .join('\n')
  const confirmedAmbiguous = (n: string) => !!AMBIGUOUS_CITY_CONFIRM[n]?.test(evidenceText)
  for (const d of days) {
    const dTitle = hasValue(d.title) ? d.title.value : ''
    const dBody = hasValue(d.body) ? d.body.value : ''
    // 환승·경유가 적힌 날, 제목이 '[시:분] …도착/출발'뿐인 날, 본문이 항공 줄(탑승·도착·출발·소요)뿐인 날은 이동일이다.
    const bodyLines = dBody.split(/\n+/).map((s) => s.trim()).filter(Boolean)
    const transitDay =
      /환승|경유/.test(dBody) ||
      /환승|경유/.test(dTitle) ||
      /^\[\d{1,2}:\d{2}\].*(?:도착|출발)/.test(dTitle) ||
      (bodyLines.length > 0 && bodyLines.every((l) => /탑승|도착|출발|소요|^\[\d{1,2}:\d{2}\]/.test(l)))
    for (const p of d.places) {
      if (!hasValue(p.country)) continue
      const raw = p.country.value
      const name = hasValue(p.name) ? p.name.value : ''
      const city = hasValue(p.city) ? p.city.value : ''
      if (p.country.src.raw === 'db:Product.countryKey') {
        notCounted.push({ day: d.day, value: raw, why: '상품 DB 나라 칸을 옮긴 값(일정 원문 근거 아님)' })
        continue
      }
      const key = toCountryKey(raw)
      if (!key) {
        notCounted.push({ day: d.day, value: raw, why: '나라가 아닌 이름(지역·묶음 표기)' })
        continue
      }
      if (key === 'korea' || isKoreaOrigin(city) || isKoreaOrigin(name)) continue
      if (HUB_NAME_RE.test(name)) {
        notCounted.push({ day: d.day, value: `${raw}(${name})`, why: '공항·환승·경유 표기는 방문이 아님' })
        continue
      }
      if (transitDay && d.places.length <= 1) {
        transitOnly.push({ day: d.day, key, raw, label: city || name })
        continue
      }
      const e = byKey.get(key) ?? { first: order++, days: new Set<number>(), solid: false, weak: [], own: false, mid: false, nonHub: false }
      e.days.add(d.day)
      // 전날 도시를 이어받아 붙은 나라(그날 도시 줄·장소 이름에서 나온 게 아님)는 같은 나라의 직접 근거가 있어야 센다.
      const inherited = hasValue(p.city) && /전날 도시 이어받음/.test(p.city.src.path ?? '')
      if (!inherited) e.own = true
      // 도시 이름만 있고(방문지 없음) 첫날·마지막날이거나 같은 날 다른 나라 장소가 함께 있으면 공항·경유 도시일 수 있어 근거로 약하다.
      const tokenOnly = !!city && (!name || name === city)
      const otherCountryToday = d.places.some((q) => {
        const k2 = hasValue(q.country) ? toCountryKey(q.country.value) : null
        return !!k2 && k2 !== key && k2 !== 'korea'
      })
      const weakToken = tokenOnly && (d.day === firstDay || d.day === lastDay || otherCountryToday)
      if (!weakToken) e.mid = true
      if (!HUB_CITY_NAMES.has(city)) e.nonHub = true
      // 허브 도시라도 첫날·마지막날이 아닌 날 하루 전체를 그 도시에서 보내면(그날 장소가 모두 그 도시) 환승이 아니라 방문이다 —
      // 이스탄불 시내 관광일이 있는 튀르키예+그리스 상품에서 튀르키예가 빠지지 않게 한다(2026-12-07 ③ 샘플 확인).
      else if (
        d.day !== firstDay &&
        d.day !== lastDay &&
        !transitDay &&
        d.places.some((q) => hasValue(q.name) && q.name.value === city) &&
        d.places.every((q) => !hasValue(q.city) || q.city.value === city || isKoreaOrigin(q.city.value))
      )
        e.nonHub = true
      const ambiguousName = AMBIGUOUS_CITY_NAMES.has(city) ? city : AMBIGUOUS_CITY_NAMES.has(name) ? name : ''
      if (ambiguousName && !confirmedAmbiguous(ambiguousName)) e.weak.push({ day: d.day, value: city || name })
      else e.solid = true
      byKey.set(key, e)
    }
  }
  // 이동일의 단독 장소: 그 나라의 다른 근거가 있으면 영향이 없고, 다른 나라가 이미 잡힌 상품에서 이동일뿐인 나라는 세지 않는다(경유지). 나라가 이것뿐이면 그 나라가 목적지다.
  for (const x of transitOnly) {
    if (!byKey.has(x.key) && byKey.size > 0) {
      notCounted.push({ day: x.day, value: `${x.raw}(${x.label})`, why: '환승·경유·항공 이동일의 단독 장소(다른 나라가 이미 잡힌 상품)' })
      continue
    }
    const e = byKey.get(x.key) ?? { first: order++, days: new Set<number>(), solid: true, weak: [], own: true, mid: true, nonHub: true }
    e.days.add(x.day)
    byKey.set(x.key, e)
  }
  if (byKey.size > 1) {
    for (const [k, e] of [...byKey.entries()]) {
      if (!e.own) {
        notCounted.push({ day: [...e.days][0]!, value: PLACE_DICT_COUNTRIES[k] ?? k, why: '전날 도시를 이어받아 붙은 값뿐(그날 도시·장소 이름 근거 없음)' })
        byKey.delete(k)
      } else if (!e.nonHub) {
        notCounted.push({ day: [...e.days][0]!, value: PLACE_DICT_COUNTRIES[k] ?? k, why: '허브 도시(두바이·도하·이스탄불…) 이름뿐이고 같은 나라의 다른 도시 근거가 없음' })
        byKey.delete(k)
      } else if (!e.mid) {
        notCounted.push({ day: [...e.days][0]!, value: PLACE_DICT_COUNTRIES[k] ?? k, why: '도시 이름만 있고 방문지 없음(첫날·마지막날이거나 같은 날 다른 나라 장소와 함께 — 공항·경유 도시일 수 있음)' })
        byKey.delete(k)
      }
    }
  }
  // 동명 도시 이름만으로 잡힌 나라는, 다른 나라가 함께 잡힌 상품에서는 세지 않는다(그 나라의 다른 장소 근거가 없으면 동명 도시를 잘못 읽었을 가능성이 크다).
  if (byKey.size > 1) {
    for (const [k, e] of [...byKey.entries()]) {
      if (e.solid) continue
      for (const w of e.weak) notCounted.push({ day: w.day, value: `${PLACE_DICT_COUNTRIES[k] ?? k}(${w.value})`, why: '동명 도시 이름뿐이고 같은 나라의 다른 장소 근거가 없음' })
      byKey.delete(k)
    }
  }
  const list = [...byKey.entries()]
    .sort((a, b) => b[1].days.size - a[1].days.size || a[1].first - b[1].first)
    .map(([key, e]) => ({ key, label: PLACE_DICT_COUNTRIES[key] ?? key, days: [...e.days].sort((x, y) => x - y) }))
  return { list, notCounted }
}

const LOCAL_LABELS = new Set(['busan', 'cheongju', 'daegu', 'jeju'])
const labelOf = (airport: string): string | null => (LOCAL_LABELS.has(airport) ? airport : null)

/** 출발공항 판정(등록 확인·재수집·자가힐링이 같은 함수를 쓴다) */
export function deriveParse2Departure(inp: Parse2GeoInput): Got<Parse2DepartureAirport> {
  const flightDep = legAirports(inp.flights)
  const sched = inp.scheduleDays ?? []
  const given = inp.departureResolverArgs ?? null
  const fields = resolveRegisterProductDepartureAirportFields(
    given
      ? {
          ...given,
          explicitSignals: given.explicitSignals
            ? {
                ...given.explicitSignals,
                departureAirports: [...(given.explicitSignals.departureAirports ?? []), ...flightDep, ...(inp.departureAirports ?? [])],
              }
            : given.explicitSignals,
        }
      : {
          manualLocalDepartureTags: [],
          inferHaystack: buildRegisterFlightInferHaystack({
            airline: inp.airline,
            scheduleText: scheduleRowsToInferHaystack(sched),
            flightSummary: [inp.title, ...flightDep].join('\n'),
          }),
          explicitSignals: buildRegisterExplicitDepartureSignals({
            originalTitle: inp.title,
            rawTitle: inp.rawTitle ?? null,
            departureAirports: [...flightDep, ...(inp.departureAirports ?? [])],
          }),
        },
  )
  const S: RawRef = { raw: 'rule:resolveRegisterProductDepartureAirportFields' }
  if (fields.departureAirportLabel || fields.localDepartureTag.length) {
    const airport = fields.departureAirportLabel ?? fields.localDepartureTag[0]!
    return val({ airport, localDepartureTag: [...fields.localDepartureTag], label: fields.departureAirportLabel ?? null, basis: '항공 구간·제목·일정 본문의 출발 표기' }, S)
  }
  // 가는편 출발공항(저장된 항공 구간)이 한국 공항이면 그 공항 — 기존 규칙은 인천을 '태그 없음(메인)'으로 두므로 라벨이 비어 여기서 읽는다
  const outDeps = Object.values(inp.flights).map((f) => (hasValue(f.out) && hasValue(f.out.value.depAirport) ? f.out.value.depAirport.value : '')).filter(Boolean)
  for (const dep of [...outDeps, ...(inp.departureAirports ?? []).map((x) => String(x ?? ''))]) {
    const hit = ORIGIN_AIRPORT.find(([re]) => re.test(dep.trim()))
    if (hit) {
      const airport = hit[1]
      const tag = (['busan', 'daegu', 'cheongju', 'jeju'] as string[]).includes(airport) ? [airport] : []
      return val({ airport, localDepartureTag: tag, label: labelOf(airport), basis: `가는편 출발공항 '${dep.trim()}'` }, { raw: 'db:rawMeta.flightStructured', path: '가는편 출발공항' })
    }
  }
  const rawStep = (kindWanted: 'raw' | 'default-rule') => {
    const h = deriveDepartureFromRawCells(inp.rawCells ?? [], { title: inp.title, scheduleDays: sched, airline: inp.airline })
    if (!h || h.kind !== kindWanted) return null
    const tag = (['busan', 'daegu', 'cheongju', 'jeju'] as string[]).includes(h.airport) ? [h.airport] : []
    return val(
      {
        airport: h.airport,
        localDepartureTag: tag,
        label: labelOf(h.airport),
        basis: h.kind === 'raw' ? `저장 원문 ${h.cell}: '${h.excerpt}'` : `기본 규칙(한국 공항·지방출발 표기 없음, 항공편 단서 ${h.cell}: '${h.excerpt}') — 인천 메인`,
        kind: h.kind,
      },
      { raw: `db:${h.cell}` },
    )
  }
  const rawHit = rawStep('raw')
  if (rawHit) return rawHit
  // 일차1 도시 줄의 한국 출발지(인천·김포·부산 …) — 일정 원문 근거
  const day1 = inp.days.find((d) => d.day === 1)
  const sd1 = sched.find((d) => Number(d.day) === 1)
  const firstTok = (s: string | null | undefined) => String(s ?? '').split(/\s+(?:-|→)\s+/u)[0]?.trim() ?? ''
  const origin = [
    ...(day1?.places.map((p) => (hasValue(p.city) ? p.city.value : '')) ?? []),
    firstTok(sd1?.routeText),
    firstTok(sd1?.title),
    // 1일차 첫 방문지가 '인천 국제공항 2터미널 피켓 앞 가이드'처럼 한국 공항 집결 표기인 경우
    ...(day1?.places.map((p) => (hasValue(p.name) ? (p.name.value.match(/^(인천|김포|부산|김해|대구|청주|제주)\s*국제?\s*공항/)?.[1] ?? '') : '')) ?? []),
  ].find((c) => c && isKoreaOrigin(c))
  if (origin) {
    const hit = ORIGIN_AIRPORT.find(([re]) => re.test(origin))
    if (hit) {
      const airport = hit[1]
      const tag = (['busan', 'daegu', 'cheongju', 'jeju'] as string[]).includes(airport) ? [airport] : []
      return val({ airport, localDepartureTag: tag, label: labelOf(airport), basis: `일차1 도시 줄 '${origin}'` }, { raw: 'db:Product.schedule', path: 'day1 도시 줄' })
    }
  }
  const def = rawStep('default-rule')
  if (def) return def
  return why('NOT_IN_RAW', '항공·제목·일정에 출발공항 표기 없음(기존 규칙: 출발지 정보가 없으면 인천·메인으로 둔다)')
}

/** 센 나라에 속한 도시(일정 원문 장소의 city 칸). 한국 출발지·공항·환승 표기는 제외 */
function deriveCities(days: Parse2Product['days'], counted: ReadonlySet<string>): Got<Parse2GeoCity[]> {
  const S: RawRef = { raw: 'db:Product.schedule', path: 'days[].places[].city' }
  const byKey = new Map<string, Parse2GeoCity>()
  for (const d of days) {
    for (const p of d.places) {
      if (!hasValue(p.country) || !hasValue(p.city)) continue
      if (p.country.src.raw === 'db:Product.countryKey') continue
      const ck = toCountryKey(p.country.value)
      if (!ck || !counted.has(ck)) continue
      const name = p.city.value.trim()
      if (!name || isKoreaOrigin(name) || HUB_NAME_RE.test(name)) continue
      const k = `${ck}|${name}`
      const e = byKey.get(k) ?? { name, countryKey: ck, days: [] }
      if (!e.days.includes(d.day)) e.days.push(d.day)
      byKey.set(k, e)
    }
  }
  const list = [...byKey.values()]
  return list.length ? val(list, S) : why('NOT_IN_RAW', '일정 원문에서 읽은 도시 없음', S)
}

export function deriveParse2Geo(inp: Parse2GeoInput): Parse2Geo {
  const { list, notCounted } = deriveCountries(inp.days)
  const domestic = !hasValue(inp.target) && inp.target.reason === 'NOT_TARGET_DOMESTIC'
  // 에어텔(항공+호텔 자유여행)은 일정 일차에 방문지가 없어 지명이 상품 제목에만 있다 — 그 경우만 제목에서 사전 도시(이시가키·니가타 등)를 읽는다.
  // 일정에서 나라를 읽은 상품·패키지 상품에는 적용하지 않는다(제목 키워드 판정을 다시 열지 않음).
  let titleCity: { name: string; countryKey: string } | null = null
  if (!domestic && !list.length) {
    const sdAir = (inp.scheduleDays ?? []).filter(Boolean)
    const isAirHotel = sdAir.length > 0 && travelScopeAndListingKindFromAdminRegister(applyItineraryKindToTravelScope('overseas', sdAir)).listingKind === 'air_hotel_free'
    if (isAirHotel) {
      const hit = findDictLabelInName(inp.title ?? '')
      const ck = hit ? placeCountryOf(hit) : null
      if (hit && ck && PLACE_DICT_COUNTRIES[ck] && !AMBIGUOUS_CITY_NAMES.has(hit)) {
        titleCity = { name: hit, countryKey: ck }
        list.push({ key: ck, label: PLACE_DICT_COUNTRIES[ck]!, days: [] })
      }
    }
  }
  const S: RawRef = titleCity ? { raw: 'db:Product.title', path: `title '${titleCity.name}'(에어텔: 일정에 방문지 없음)` } : { raw: 'db:Product.schedule', path: 'days[].places[].country' }
  let overseas: Got<boolean>
  if (domestic) overseas = val(false, { raw: 'rule:isDomestic' })
  else if (list.length) overseas = val(true, S)
  else overseas = why('NOT_IN_RAW', '일정 원문에서 읽은 나라 없음(장소 사전에 없는 도시뿐이거나 장소·도시 줄이 저장돼 있지 않음) — 추측하지 않음', S)
  const countries: Got<Parse2GeoCountry[]> = list.length
    ? val(list, S)
    : domestic
      ? why('NOT_TARGET_DOMESTIC', '국내 목적지')
      : why('NOT_IN_RAW', '일정 원문에서 읽은 나라 없음', S)
  const destination: Got<string> = list.length ? val(list.map((c) => c.label).join(' · '), S) : why(domestic ? 'NOT_TARGET_DOMESTIC' : 'NOT_IN_RAW', undefined, S)
  const primaryDestination: Got<string> = list.length ? val(list[0]!.label, S) : why(domestic ? 'NOT_TARGET_DOMESTIC' : 'NOT_IN_RAW', undefined, S)
  const cities: Got<Parse2GeoCity[]> = titleCity
    ? val([{ name: titleCity.name, countryKey: titleCity.countryKey, days: [] }], S)
    : deriveCities(inp.days, new Set(list.map((c) => c.key)))
  let listingKind: Got<'travel' | 'air_hotel_free'>
  const sd = (inp.scheduleDays ?? []).filter(Boolean)
  if (domestic) listingKind = why('NOT_TARGET_DOMESTIC', '국내 목적지')
  else if (!sd.length) listingKind = why('NOT_IN_RAW', '일정 일차 원문이 저장돼 있지 않음 — 패키지/자유여행을 정할 근거 없음')
  else {
    const k = travelScopeAndListingKindFromAdminRegister(applyItineraryKindToTravelScope('overseas', sd)).listingKind
    listingKind = val(k === 'air_hotel_free' ? 'air_hotel_free' : 'travel', { raw: 'rule:inferProductKindFromOriginalItinerary', path: `일차 ${sd.length}개` })
  }
  const ms = domestic ? null : mainStayCity(mainStayDaysFromStored(sd as unknown), { countryKey: list[0]?.key ?? null, title: inp.title })
  const mainStay: Got<{ label: string; cityKey: string; countryKey: string; nights: number }> = ms
    ? val({ label: ms.label, cityKey: ms.cityKey, countryKey: ms.countryKey, nights: ms.nights }, { raw: 'db:Product.schedule', path: 'days[].routeText·title 묵는 도시 ' + ms.perDay.map((c) => c ?? '-').join(',') })
    : why(domestic ? 'NOT_TARGET_DOMESTIC' : 'NOT_IN_RAW', '일정 원문 일차에 묵는 사전 도시 없음 — 추측하지 않음')
  const cs = domestic ? null : decideCountryStay({ countryKey: list[0]?.key ?? null, title: inp.title, schedule: sd as unknown, itineraryDays: [] })
  const countryStay: Got<{ kind: 'hkMacauCountry' | 'countryMainStay'; countryKey: string; countryLabel: string; cityKey: string }> =
    cs && cs.decided
      ? val({ kind: cs.kind, countryKey: cs.countryKey, countryLabel: cs.countryLabel, cityKey: cs.cityKey }, { raw: 'db:Product.schedule', path: cs.evidence })
      : why(domestic ? 'NOT_TARGET_DOMESTIC' : 'NOT_IN_RAW', cs ? '판정 보류(모르는 날이 뒤집을 수 있음) · ' + cs.evidence : '저장 나라 그대로(일정 원문과 어긋남 없음)')
  return { overseas, countries, destination, primaryDestination, listingKind, departureAirport: deriveParse2Departure(inp), cities, mainStayCity: mainStay, countryStay, notCounted }
}

/** 공급사 파서가 만든 상품에 지역 출력을 붙인다(다른 칸은 그대로) */
export function withGeo<T extends Parse2Product>(p: T, ctx: Omit<Parse2GeoInput, 'target' | 'days' | 'flights'>): T {
  return { ...p, geo: deriveParse2Geo({ ...ctx, target: p.target as Got<string>, days: p.days, flights: p.flights }) }
}

// ---------------------------------------------------------------- 확인표(공급사별 칸 판정)
export type Parse2GeoVerdict = Record<'overseas' | 'countries' | 'destination' | 'listingKind' | 'departureAirport', { status: 'ok' | 'reason' | 'fail'; code?: string; detail?: string }>
export function judgeParse2Geo(p: Parse2Product): Parse2GeoVerdict {
  const one = (g: Got<unknown> | undefined): Parse2GeoVerdict['overseas'] => {
    if (!g) return { status: 'fail', detail: '지역 출력 칸 자체가 없음' }
    if (hasValue(g)) return { status: 'ok' }
    return g.reason === 'RAW_HAS_VALUE_PARSED_EMPTY' ? { status: 'fail', code: g.reason, detail: g.detail } : { status: 'reason', code: g.reason, detail: g.detail }
  }
  const g = p.geo
  return {
    overseas: one(g?.overseas),
    countries: one(g?.countries),
    destination: one(g?.destination),
    listingKind: one(g?.listingKind),
    departureAirport: one(g?.departureAirport),
  }
}
