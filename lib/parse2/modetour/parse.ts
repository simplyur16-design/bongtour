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
import { hanjintourStatusCode } from '@/lib/parse2/hanjintour/parse'
import {
  pos,
  storedDayCount,
  storedDaysToSpec,
  storedFlightsToSpec,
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

export function parseModetourStoredToSpec(row: ModetourStoredRow & { localDepartureTag?: unknown }, todayIso: string): Parse2Product & { extra: ModetourParseExtra } {
  const ss = row.ss ?? {}
  const departures = departuresToSpec(row)
  const future = departures.filter((d) => d.date >= todayIso && hasValue(d.adult))
  const sch = row.sch ?? []
  const days = storedDaysToSpec(sch, row.idays, row.countryKey)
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
