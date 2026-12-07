/**
 * parse2 하나투어 — DB 저장분(Product·ProductDeparture·ItineraryDay·rawMeta.structuredSignals) → 공통 규격(Parse2Product).
 *
 * 저장 원문(공급사 API 원문 JSON 은 저장 안 됨 — rawMeta 키는 structuredSignals·pricePromotion·prePhoto·healSnapshots 뿐):
 * - 출발일 가격 원문 줄: structuredSignals.priceTableRawText — 등록 시 gw API 달력 행을 그대로 옮긴 글
 *   (lib/register-facts-to-paste-text.ts:69-95 '출발일 가격' 앞 24행: 날짜 성인 아동 유아 상태 잔여 최소 항공).
 * - 출발일 DB: ProductDeparture(이후 sweep 이 chdAmt·infAmt 로 갱신, lib/hanatour-api-departures.ts:293-318).
 *   upsert 가 아동가를 못 받으면 성인가로 채움(lib/upsert-product-departures-hanatour.ts:302-306) → 원문 줄 없는 날짜의 아동=성인은 AMBIGUOUS_IN_RAW.
 *   2030 성인 전용 상품은 아동·유아 슬롯을 비움(lib/upsert-product-departures-hanatour.ts:297, lib/product-adult-only-2030.ts:33) → NOT_TARGET_OTHER.
 * - 항공: structuredSignals.flightStructured(gw getPkgProdInfo.pkgAirSeqList → lib/register-facts/hanatour-register-fact-flights.ts:59),
 *   관리자 보정 flightManualCorrection.final 이 있으면 그 값. 원문 대조 토큰: routeRaw('AK1624 인천 국제공항 → …')·일정 문장.
 * - 상품코드 3번째 글자 X = 현지투어(lib/register-facts/product-kind.ts:55-71) — 항공 구간 없음이 정상 → LOCAL_DEPARTURE.
 * - 상품코드 7~12번째 = 이 상품(행사)의 출발일 YYMMDD. 항공 구간은 그 출발일 것 하나만 저장된다.
 * 가격 추정·보정·다른 칸 대입 없음.
 */
import { withGeo } from '@/lib/parse2/common/geo'
import { hanjintourStatusCode } from '@/lib/parse2/hanjintour/parse'
import { isProductAdultOnly2030 } from '@/lib/product-adult-only-2030'
import {
  pos,
  storedDayCount,
  storedDaysToSpec,
  storedFlightsToSpec,
  storedTarget,
  type StoredFlightManualCorrection,
  type StoredFlightStructured,
  type StoredItineraryDay,
  type StoredScheduleDay,
} from '@/lib/parse2/common/stored'
import { hasValue, val, why, type Got, type Parse2Departure, type Parse2Flights, type Parse2Product, type RawRef } from '@/lib/parse2/common/spec'

export type HanatourStoredDep = {
  date: string
  adult: number | null
  childBed: number | null
  childNoBed?: number | null
  infant: number | null
  status: string | null
  seats?: string | null
  minPax?: number | null
  carrier?: string | null
}

export type HanatourStoredRow = {
  code: string
  title: string
  duration: string | null
  airline: string | null
  countryKey?: string | null
  travelScope?: string | null
  originUrl?: string | null
  sch: StoredScheduleDay[] | null
  idays?: StoredItineraryDay[] | null
  deps: HanatourStoredDep[] | null
  ss?: {
    airlineName?: string | null
    routeRaw?: string | null
    flightRaw?: string | null
    priceTableRawText?: string | null
    flightStructured?: StoredFlightStructured
    flightManualCorrection?: StoredFlightManualCorrection
  } | null
}

export type HanatourPriceTextRow = { date: string; adult: number | null; child: number | null; infant: number | null; status: string | null; seats: number | null; minPax: number | null; carrier: string | null }

const won = (s: string | undefined): number | null => (s == null ? null : Number(s.replace(/,/g, '')))

/** priceTableRawText '출발일 가격' 줄 → 행 (lib/register-facts-to-paste-text.ts:79-95 의 역). 값이 빠진 칸은 null. */
export function parseHanatourPriceRowsText(text: string | null | undefined): HanatourPriceTextRow[] {
  const out: HanatourPriceTextRow[] = []
  for (const line of String(text ?? '').split('\n')) {
    const m = line.match(/^(\d{4}-\d{2}-\d{2})\s/)
    if (!m) continue
    out.push({
      date: m[1]!,
      adult: won(line.match(/성인\s([\d,]+)원/)?.[1]),
      child: won(line.match(/아동\s([\d,]+)원/)?.[1]),
      infant: won(line.match(/유아\s([\d,]+)원/)?.[1]),
      status: line.match(/상태\s(\S+)/)?.[1] ?? null,
      seats: won(line.match(/잔여\s(\d+)석/)?.[1]),
      minPax: won(line.match(/최소\s(\d+)명/)?.[1]),
      carrier: line.match(/항공\s(.+)$/)?.[1]?.trim() ?? null,
    })
  }
  return out
}

/** 상품코드 7~12번째 YYMMDD → 출발일 (예: AYP295270103AKM → 2027-01-03) */
export function hanatourCodeDepartureDate(code: string): string | null {
  const m = String(code).match(/^[A-Z]{3}[A-Z0-9]{3}(\d{2})(\d{2})(\d{2})/)
  if (!m) return null
  const mm = Number(m[2])
  const dd = Number(m[3])
  return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 ? `20${m[1]}-${m[2]}-${m[3]}` : null
}

export const isHanatourLocalTourCode = (code: string): boolean => /^[A-Z]{2}X/.test(String(code).toUpperCase())

export type HanatourPriceCompare = { textRows: number; adultMismatch: number; childMismatch: number; infantMismatch: number; childEqInfantInDb: number }

function departuresToSpec(row: HanatourStoredRow, textRows: HanatourPriceTextRow[], adultOnly: boolean): { deps: Parse2Departure[]; cmp: HanatourPriceCompare } {
  const T: RawRef = { raw: 'db:rawMeta.structuredSignals.priceTableRawText' }
  const byDate = new Map(textRows.map((r) => [r.date, r]))
  const cmp: HanatourPriceCompare = { textRows: textRows.length, adultMismatch: 0, childMismatch: 0, infantMismatch: 0, childEqInfantInDb: 0 }
  const deps = (row.deps ?? []).map((d) => {
    const D: RawRef = { raw: 'db:ProductDeparture', path: d.date }
    const t = byDate.get(d.date)
    if (t && !adultOnly) {
      if (t.adult != null && d.adult != null && t.adult !== d.adult) cmp.adultMismatch++
      if (t.child != null && t.child > 0 && d.childBed !== t.child) cmp.childMismatch++
      if (t.infant != null && t.infant > 0 && d.infant !== t.infant) cmp.infantMismatch++
    }
    if (pos(d.childBed) && d.childBed === d.infant && d.childBed !== d.adult) cmp.childEqInfantInDb++
    // 성인: DB(최근 sweep) 값. 원문 줄과 다르면 수집 시각 차이 — 값은 DB, 원문 줄은 비교표에만.
    const adult: Got<number> = pos(d.adult) ? val(d.adult, D) : t && pos(t.adult) ? val(t.adult, { ...T, path: `${d.date} 성인` }) : why('NOT_IN_RAW', undefined, D)
    let child: Got<number>
    let infant: Got<number>
    if (t) {
      // 원문 줄이 있는 날짜: 원문 값(2030 성인 전용 상품도 공급사 원문 값은 그대로 — 공개 화면에서 비우는 것은 표시 정책). 0원은 판매 안 함 표기.
      child = pos(t.child) ? val(t.child, { ...T, path: `${d.date} 아동` }) : why('NOT_IN_RAW', t.child === 0 ? '원문 아동 0원' : '원문 줄에 아동 없음', { ...T, path: d.date })
      infant = pos(t.infant) ? val(t.infant, { ...T, path: `${d.date} 유아` }) : why('NOT_IN_RAW', t.infant === 0 ? '원문 유아 0원' : '원문 줄에 유아 없음', { ...T, path: d.date })
    } else if (adultOnly) {
      child = why('NOT_TARGET_OTHER', '2030 성인 전용 상품 — 아동 슬롯 저장 안 함(lib/upsert-product-departures-hanatour.ts:297, lib/product-adult-only-2030.ts:33), 이 날짜 원문 줄 없음', D)
      infant = why('NOT_TARGET_OTHER', '2030 성인 전용 상품 — 유아 슬롯 저장 안 함(lib/upsert-product-departures-hanatour.ts:297), 이 날짜 원문 줄 없음', D)
    } else {
      child = !pos(d.childBed)
        ? why('RAW_NOT_STORED', '이 출발일 원문 줄 없음(원문 줄은 앞 24행만, register-facts-to-paste-text.ts:80)', D)
        : d.childBed === d.adult
          ? why('AMBIGUOUS_IN_RAW', '저장 아동가=성인가 — 원문 값인지 upsert 성인가 대체(lib/upsert-product-departures-hanatour.ts:303-304)인지 구분 불가', D)
          : d.childBed === d.infant
            ? why('AMBIGUOUS_IN_RAW', '저장 아동가=유아가 — 원문 줄이 있는 날짜에서 같은 모양이 원문(아동=성인)과 다름이 확인됨, 이 날짜 원문 없음', D)
            : val(d.childBed, { ...D, path: `${d.date} childBedPrice` })
      infant = pos(d.infant) ? val(d.infant, { ...D, path: `${d.date} infantPrice` }) : why('RAW_NOT_STORED', '이 출발일 원문 줄 없음·저장 유아가 없음(0은 미전달 처리, upsert-product-departures-hanatour.ts:308)', D)
    }
    const status = d.status ?? t?.status ?? null
    return {
      date: d.date,
      status: status ? val({ code: hanjintourStatusCode(status), raw: status }, d.status ? D : T) : why('NOT_IN_RAW', undefined, D),
      adult,
      child,
      infant,
    }
  })
  return { deps, cmp }
}

export type HanatourParseExtra = { price: HanatourPriceCompare; codeDate: string | null; flightDateMatchesCode: boolean | null; local: boolean; adultOnly2030: boolean }

function parseHanatourStoredBase(row: HanatourStoredRow, todayIso: string): Parse2Product & { extra: HanatourParseExtra } {
  const ss = row.ss ?? {}
  const textRows = parseHanatourPriceRowsText(ss.priceTableRawText)
  const adultOnly = isProductAdultOnly2030({ title: row.title })
  const { deps: departures, cmp } = departuresToSpec(row, textRows, adultOnly)
  const future = departures.filter((d) => d.date >= todayIso && hasValue(d.adult))
  const sch = row.sch ?? []
  const days = storedDaysToSpec(sch, row.idays, row.countryKey, { titleVsItems: true, productTitle: row.title })
  const { dayCount, nightCount } = storedDayCount(row.duration, row.title, days.length)
  const local = isHanatourLocalTourCode(row.code)
  const codeDate = hanatourCodeDepartureDate(row.code)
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
  } else if (local) {
    flightsPart = { flights: {}, flightsReason: 'LOCAL_DEPARTURE', flightsDetail: '상품코드 3번째 X = 현지투어(lib/register-facts/product-kind.ts:55) — 항공 구간 없음' }
  } else {
    flightsPart = { flights: {}, flightsReason: 'RAW_NOT_STORED', flightsDetail: 'flightStructured 없음(gw pkgAirSeqList 원문 미저장) → 재수집' }
  }
  const target = storedTarget({
    title: row.title,
    countryKey: row.countryKey,
    travelScope: row.travelScope,
    originSource: 'hanatour',
    code: row.code,
    originUrl: row.originUrl,
    sch,
  })
  return {
    supplier: 'hanatour',
    supplierCode: row.code,
    raws: ['db:ProductDeparture', 'db:Product.schedule', ...(textRows.length ? ['db:rawMeta.structuredSignals.priceTableRawText'] : []), ...(fs ? ['db:rawMeta.structuredSignals.flightStructured'] : [])],
    target,
    departures,
    ...(future.length
      ? {}
      : departures.length
        ? { departuresReason: 'NO_FUTURE_DEPARTURE' as const, departuresDetail: `저장 출발일 ${departures.length}개 모두 ${todayIso} 이전 → 재수집` }
        : { departuresReason: 'RAW_NOT_STORED' as const, departuresDetail: '저장 출발일 0행 → 재수집' }),
    dayCount,
    nightCount,
    days,
    ...flightsPart,
    extra: { price: cmp, codeDate, flightDateMatchesCode, local, adultOnly2030: adultOnly },
  }
}

/** 공급사 칸 + 상품 단위 지역 출력(해외 여부·나라·목적지·listingKind·출발공항, lib/parse2/common/geo.ts) */
export function parseHanatourStoredToSpec(row: HanatourStoredRow, todayIso: string): Parse2Product & { extra: HanatourParseExtra } {
  const p = parseHanatourStoredBase(row, todayIso)
  return withGeo(p, {
    title: row.title,
    airline: row.airline ?? null,
    scheduleDays: (row.sch ?? []).map((d) => ({ day: d.day, title: d.title, routeText: d.routeText, description: d.description, hotelText: d.hotelText ?? null })),
    departureAirports: [],
  })
}
