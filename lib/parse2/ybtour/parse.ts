/**
 * parse2 노랑풍선 — DB 저장분(Product·ProductDeparture·ItineraryDay·rawMeta.structuredSignals) → 공통 규격(Parse2Product).
 *
 * 저장 원문(공급사 API 원문 JSON 은 저장 안 됨, CIP1107 대만 gate 녹화 fixture 만 예외):
 * - 출발일: ProductDeparture. 행사코드(evCd)는 localPriceText 'ybtour:by-goods(+price) evCd=…'·'ybtour:evCd=…'(lib/ybtour-api-departures.ts:350·551·649), 빈 값 행은 행사코드 없음.
 *   by-goods 행만 있으면 아동·유아 null(lib/ybtour-api-departures.ts:343), /price 행사 요금이 붙은 행만 chdPrice·infPrice(:628-646).
 *   upsert: 아동 들어온 값 0·미전달이면 성인가로 채움(lib/upsert-product-departures-ybtour.ts:56·58),
 *   확정 저장 시 달력-only 행에 아동=성인·유아=다른 출발행 유아 폴백(lib/upsert-product-departures-ybtour.ts:82-96·63).
 *   → 저장 아동=성인은 AMBIGUOUS_IN_RAW, /price 가 안 붙은 행의 유아는 AMBIGUOUS_IN_RAW(폴백값 구분 불가).
 * - 항공: structuredSignals.flightStructured(대표 행사 1건), 관리자 final 우선. 원문 대조 토큰: routeRaw·일정 문장.
 * - 대상: 공통 국내 판정 + 유형(menu=fit → 에어텔, lib/register-facts/product-kind.ts:84).
 * 가격 추정·보정·다른 칸 대입 없음.
 */
import { withGeo } from '@/lib/parse2/common/geo'
import { parseYbtourDepartureYmdFromEvCd } from '@/lib/ybtour-api-departures'
import { isKoreaOrigin, placeCountryOf } from '@/lib/parse2/common/places'
import { PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'
import { dedupeYbtourScheduleRoutePlaces } from '@/lib/ybtour-register-api-schedule'
import { hanjintourStatusCode } from '@/lib/parse2/hanjintour/parse'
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

export type YbtourStoredDep = {
  date: string
  adult: number | null
  childBed: number | null
  childNoBed?: number | null
  infant: number | null
  local?: string | null
  status: string | null
  seats?: string | null
  carrier?: string | null
}

export type YbtourStoredRow = {
  code: string
  title: string
  duration: string | null
  airline: string | null
  countryKey?: string | null
  travelScope?: string | null
  originUrl?: string | null
  sch: StoredScheduleDay[] | null
  idays?: StoredItineraryDay[] | null
  deps: YbtourStoredDep[] | null
  ss?: {
    airlineName?: string | null
    routeRaw?: string | null
    flightRaw?: string | null
    flightStructured?: StoredFlightStructured
    flightManualCorrection?: StoredFlightManualCorrection
  } | null
}

/** localPriceText 'ybtour:by-goods+price evCd=ATP5048-261126LJ00' → evCd·요금 상세 붙음 여부 */
export function ybtourDepSource(local: string | null | undefined): { evCd: string | null; priced: boolean } {
  const s = String(local ?? '')
  return { evCd: s.match(/evCd=([A-Za-z0-9-]+)/)?.[1] ?? null, priced: /\+price|^ybtour:evCd=/.test(s) }
}

/** evCd 'ATP5048-261109ZE00' → 2026-11-09 — 기존 SSOT 재사용(lib/ybtour-api-departures.ts:191) */
export const ybtourEvCdDate = parseYbtourDepartureYmdFromEvCd

function departuresToSpec(row: YbtourStoredRow): Parse2Departure[] {
  return (row.deps ?? []).map((d) => {
    const { evCd, priced } = ybtourDepSource(d.local)
    const D: RawRef = { raw: 'db:ProductDeparture', path: evCd ? `${d.date} ${evCd}` : d.date }
    const child: Got<number> = !pos(d.childBed)
      ? why('RAW_NOT_STORED', priced ? '행사 요금에 아동 없음·저장 없음' : 'by-goods 행만 저장(아동은 /price 행사 요금에만, lib/ybtour-api-departures.ts:343)', D)
      : d.childBed === d.adult
        ? why('AMBIGUOUS_IN_RAW', '저장 아동가=성인가 — 원문 값인지 upsert 성인가 대체(lib/upsert-product-departures-ybtour.ts:56·58·92)인지 구분 불가', D)
        : priced
          ? val(d.childBed, { ...D, path: `${D.path} childBedPrice` })
          : why('AMBIGUOUS_IN_RAW', '행사 요금(/price) 없이 저장된 아동가 — 원문 출처 불명', D)
    const infant: Got<number> = !pos(d.infant)
      ? why('RAW_NOT_STORED', priced ? '행사 요금에 유아 없음(0은 미전달)·저장 없음' : 'by-goods 행만 저장(유아는 /price 행사 요금에만)', D)
      : priced
        ? val(d.infant, { ...D, path: `${D.path} infantPrice` })
        : why('AMBIGUOUS_IN_RAW', '행사 요금 없는 행의 유아가 — 다른 출발행 유아 폴백(lib/upsert-product-departures-ybtour.ts:63·94)과 구분 불가', D)
    return {
      date: d.date,
      status: d.status ? val({ code: hanjintourStatusCode(d.status), raw: d.status }, D) : why('NOT_IN_RAW', undefined, D),
      adult: pos(d.adult) ? val(d.adult, D) : why('NOT_IN_RAW', undefined, D),
      child,
      infant,
      ...(evCd ? { eventCode: evCd } : {}),
    }
  })
}

/**
 * 저장 일정 items(공급사 TM 제목 그대로)에서 방문지만 남긴다 — 옛 등록 코드의 방문지 판정을 그대로 쓴다
 * (lib/ybtour-register-api-schedule.ts dedupeYbtourScheduleRoutePlaces: TM 제목 → 장소 후보 → 노이즈 제외(식사·체크인·공항·안내 문구 등)·중복 제거).
 * 도시 줄(name 없음)은 그대로 둔다. 방문지가 아닌 줄(예: '호텔 조식 후 체크아웃', '▶중식: …')은 장소로 만들지 않는다.
 */
/** 방문지가 아닌 이동·시설 줄: 항공 구간('A 출발 / B 향발'), 공항, 선착장, 쇼핑센터 — 이미지 키워드·장소로 쓰지 않는다 */
const YBTOUR_TRANSIT_LABEL_RE = /향발|공항|선착장|쇼핑\s*센터|^인천$|^(?:부산|대구|청주|김해|김포|제주)(?:\s*출발)?$|메뉴|무제한|제공$|제작되었으며|^[ㄱ-ㅎ]|"[^"]*$|\([^)]*$|진행$|하루\s*자유|일차\s*자유|전일\s*자유/u
const COUNTRY_LABELS = new Set(Object.values(PLACE_DICT_COUNTRIES))

export function ybtourPlaceItems(sch: StoredScheduleDay[] | null | undefined): StoredScheduleDay[] | null {
  if (!sch) return null
  return sch.map((d) => {
    const so = d.supplierOriginal
    if (!so?.items) return d
    const items: NonNullable<typeof so.items> = []
    for (const it of so.items) {
      const name = String(it?.name ?? '').trim()
      if (!name) {
        items.push(it)
        continue
      }
      for (const label of dedupeYbtourScheduleRoutePlaces([name])) {
        if (YBTOUR_TRANSIT_LABEL_RE.test(label) || COUNTRY_LABELS.has(label)) continue
        // 'A 이동' 줄은 방문지가 아니라 도시 이동 줄 — 도시 줄로 둔다
        const mv = label.match(/^(.{2,12}?)\s*(?:으로|로)?\s*이동$/u)
        if (mv && placeCountryOf(mv[1]!)) items.push({ name: null, text: mv[1]!, label: null })
        else items.push({ ...it, name: label })
      }
    }
    // 방문지는 items 에서만 만든다 — items 가 비어도 routeText(상품 제목 조각이 섞일 수 있음)로 되돌아가지 않는다
    return { ...d, routeText: null, supplierOriginal: { ...so, items } }
  })
}

export type YbtourParseExtra = { codeDate: string | null; flightDateMatchesCode: boolean | null; depRows: number; pricedRows: number; itineraryDayRows: number }

function parseYbtourStoredBase(row: YbtourStoredRow, todayIso: string): Parse2Product & { extra: YbtourParseExtra } {
  const ss = row.ss ?? {}
  const departures = departuresToSpec(row)
  const future = departures.filter((d) => d.date >= todayIso && hasValue(d.adult))
  const sch = row.sch ?? []
  const days = storedDaysToSpec(ybtourPlaceItems(sch) ?? [], row.idays, row.countryKey, { cityFromItineraryDay: true, productTitle: row.title }).map((d) => {
    // 도시를 못 정한 방문지의 나라: 상품 기본 나라(호주/뉴질랜드 묶음 등 여러 나라 상품에서 틀림) 대신, 그날 도시 줄이 모두 같은 나라(장소 사전)면 그 나라
    const dayCities = String((row.idays ?? []).find((x) => x.day === d.day)?.city ?? '').split(/\s+-\s+/u).map((x) => x.trim()).filter((x) => x && !isKoreaOrigin(x))
    const ctrs = [...new Set(dayCities.map((c) => placeCountryOf(c)).filter((c): c is string => !!c))]
    if (ctrs.length !== 1 || ctrs.length !== new Set(dayCities.map((c) => placeCountryOf(c) ?? '?')).size) return d
    const only = ctrs[0]!
    const places = d.places.map((p) =>
      hasValue(p.country) && p.country.src.raw === 'db:Product.countryKey' && p.country.value !== only ? { ...p, country: val(only, { raw: 'dict:place-dict', path: dayCities.join(' - ') }) } : p,
    )
    return { ...d, places, imageKeyword: storedImageKeyword(places, d.day, { raw: 'db:Product.schedule', path: `day${d.day}` }) }
  })
  const { dayCount, nightCount } = storedDayCount(row.duration, row.title, days.length)
  const urlEv = String(row.originUrl ?? '').match(/[?&]evCd=([A-Za-z0-9-]+)/)?.[1] ?? null
  const codeDate = ybtourEvCdDate(urlEv)
  const fs = ss.flightStructured ?? null
  const hasLeg = !!(fs && ((fs.outbound && (fs.outbound.flightNo || fs.outbound.departureTime)) || (fs.inbound && (fs.inbound.flightNo || fs.inbound.departureTime))))
  const rawTexts = [ss.routeRaw, ss.flightRaw, ...(fs?.rawFlightLines ?? []), ...sch.map((d) => d.description), ...(row.idays ?? []).map((d) => d.summary)]
  let flightsPart: Pick<Parse2Product, 'flights' | 'flightsReason' | 'flightsDetail'>
  let flightDateMatchesCode: boolean | null = null
  if (hasLeg || ss.flightManualCorrection?.outbound?.final || ss.flightManualCorrection?.inbound?.final) {
    const f: Parse2Flights = storedFlightsToSpec(fs, ss.flightManualCorrection ?? null, rawTexts, ss.airlineName ?? row.airline)
    const outDate = hasValue(f.out) && hasValue(f.out.value.depAt) ? f.out.value.depAt.value.slice(0, 10) : null
    if (outDate && codeDate) flightDateMatchesCode = outDate === codeDate
    flightsPart = { flights: { [outDate ?? codeDate ?? '*']: f } }
  } else {
    flightsPart = { flights: {}, flightsReason: 'RAW_NOT_STORED', flightsDetail: 'flightStructured 없음(행사 항공 원문 미저장) → 재수집' }
  }
  return {
    supplier: 'ybtour',
    supplierCode: row.code,
    raws: ['db:ProductDeparture', 'db:Product.schedule', ...(fs ? ['db:rawMeta.structuredSignals.flightStructured'] : [])],
    target: storedTarget({
      title: row.title,
      countryKey: row.countryKey,
      travelScope: row.travelScope,
      originSource: 'ybtour',
      code: row.code,
      originUrl: row.originUrl,
      sch,
      kind: storedKind('ybtour', row.code, row.originUrl, row.title),
    }),
    departures,
    ...(future.length
      ? {}
      : departures.length
        ? { departuresReason: 'NO_FUTURE_DEPARTURE' as const, departuresDetail: `저장 출발일 ${departures.length}행 모두 ${todayIso} 이전 → 재수집` }
        : { departuresReason: 'RAW_NOT_STORED' as const, departuresDetail: '저장 출발일 0행 → 재수집' }),
    dayCount,
    nightCount,
    days,
    ...flightsPart,
    extra: {
      codeDate,
      flightDateMatchesCode,
      depRows: departures.length,
      pricedRows: (row.deps ?? []).filter((d) => ybtourDepSource(d.local).priced).length,
      itineraryDayRows: (row.idays ?? []).length,
    },
  }
}

/** 공급사 칸 + 상품 단위 지역 출력(해외 여부·나라·목적지·listingKind·출발공항, lib/parse2/common/geo.ts) */
export function parseYbtourStoredToSpec(row: YbtourStoredRow, todayIso: string): Parse2Product & { extra: YbtourParseExtra } {
  const p = parseYbtourStoredBase(row, todayIso)
  return withGeo(p, {
    title: row.title,
    airline: row.airline ?? null,
    scheduleDays: (row.sch ?? []).map((d) => ({ day: d.day, title: d.title, routeText: d.routeText, description: d.description, hotelText: d.hotelText ?? null })),
    departureAirports: [],
  })
}
