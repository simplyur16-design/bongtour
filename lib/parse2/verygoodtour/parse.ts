/**
 * parse2 참좋은여행 — DB 저장분(Product·ProductDeparture·rawMeta) → 공통 규격(Parse2Product).
 *
 * 원문: rawMeta.structuredSignals.flightStructured.rawFlightLines[1] 이 PackageDetail HTML 본문 전체 텍스트
 *   (lib/verygoodtour-register-api-detail.ts:15 stripHtmlToText 와 같은 방식). 항공·상품가격 표·일차 본문을 여기서 읽는다.
 * - 항공: lib/parse2/verygoodtour/flights-text.ts (요약 블록 시각·공항 + 일정 본문 편명, 일차 날짜로 방향).
 *   기존 lib/verygoodtour-register-api-detail.ts:63·86·120 이 [A-Z]{2} 편명만·'HH:MM 편명' 순서만 읽어 놓친 7C·5J·'[TW663] 22:40' 형태를 읽는다.
 * - 가격: 출발일 성인·아동은 DB ProductDeparture(HXR 달력 원문 정수). 유아는 HXR 에 없고 상세 '상품가격' 표에만 있다
 *   → 본문이 저장된 출발일(요약 블록 가는편 날짜)만 원문 값, 나머지는 RAW_NOT_STORED(출발일별 상세 미저장).
 *   아동가는 upsert 가 비면 성인가로 채운다(lib/upsert-product-departures-verygoodtour.ts:321) — 상세 표가 있는 출발일은 표 값,
 *   그 밖에 저장 아동가=성인가면 원문인지 대체값인지 몰라 AMBIGUOUS_IN_RAW(APP1982-2612037C35: 표 아동 1,399,000 vs 저장 999,000=성인).
 * - 일차 본문: 저장 Product.schedule 설명은 자가힐 합성문인 경우가 많아(register-pre-photo-self-heal.ts:1986) 원문 본문의 'N일차' 구간을 쓴다.
 * 가격 추정·보정 없음.
 */
import { withGeo } from '@/lib/parse2/common/geo'
import { findDictCityInName, placeCountryOf } from '@/lib/parse2/common/places'
import { departureStatusCode, representativePrice } from '@/lib/parse2/common/departures'
import { isHealComposed, rawDayCountHints } from '@/lib/parse2/common/validate'
import {
  hasValue,
  val,
  why,
  type Got,
  type Parse2Day,
  type Parse2Departure,
  type Parse2Flights,
  type Parse2Leg,
  type Parse2Product,
  type RawRef,
} from '@/lib/parse2/common/spec'
import { verygoodDaySections, verygoodFreeDay, verygoodStay } from '@/lib/parse2/verygoodtour/content'
import { parseVerygoodFlightsFromText, verygoodDayHeads, type VgSummaryLeg } from '@/lib/parse2/verygoodtour/flights-text'
import { parseVerygoodTierPricesFromText, type VerygoodTierPrices } from '@/lib/verygoodtour-tier-prices-text'

export type VerygoodStoredRow = {
  code: string
  title: string
  duration: string | null
  airline: string | null
  countryKey?: string | null
  travelScope?: string | null
  sch: Array<{
    day: number
    title?: string | null
    description?: string | null
    routeText?: string | null
    hotelText?: string | null
    breakfastText?: string | null
    lunchText?: string | null
    dinnerText?: string | null
    supplierOriginal?: {
      items?: Array<{ name?: string | null }> | null
      hotelText?: string | null
      breakfastText?: string | null
      lunchText?: string | null
      dinnerText?: string | null
    } | null
  }> | null
  deps: Array<{
    date: string
    adult: number | null
    childBed: number | null
    childNoBed?: number | null
    infant: number | null
    status: string | null
    carrier?: string | null
  }> | null
  ss?: {
    airlineName?: string | null
    flightStructured?: { rawFlightLines?: string[] | null } | null
  } | null
}

const PAGE: RawRef = { raw: 'db:rawMeta.flightStructured.rawFlightLines' }
const at = (p: string): RawRef => ({ ...PAGE, path: p })

export function verygoodPageText(row: VerygoodStoredRow): string {
  return (row.ss?.flightStructured?.rawFlightLines ?? []).filter(Boolean).join('\n')
}

/** 본문이 저장된 출발일(요약 블록 가는편 출발일)의 상세 표 금액 vs 저장 출발일 금액 */
export function verygoodPageVsStored(row: VerygoodStoredRow): {
  pageDate: string | null
  tiers: VerygoodTierPrices | null
  stored: { adult: number | null; child: number | null; infant: number | null } | null
  adultMismatch: boolean
} {
  const text = verygoodPageText(row)
  const tf = parseVerygoodFlightsFromText(text)
  const pageDate = tf.summary?.out.depDate ?? null
  const tiers = parseVerygoodTierPricesFromText(text)
  const d = pageDate ? (row.deps ?? []).find((x) => x.date === pageDate) : undefined
  const stored = d ? { adult: d.adult, child: d.childBed, infant: d.infant } : null
  return { pageDate, tiers, stored, adultMismatch: !!(stored && tiers?.adult != null && stored.adult != null && stored.adult !== tiers.adult) }
}

function departuresToSpec(row: VerygoodStoredRow, pageDate: string | null, tiers: VerygoodTierPrices | null): Parse2Departure[] {
  return (row.deps ?? []).map((d) => {
    const D: RawRef = { raw: 'db:ProductDeparture', path: d.date }
    const onPage = !!pageDate && d.date === pageDate && !!tiers
    const pos = (n: number | null | undefined) => typeof n === 'number' && Number.isInteger(n) && n > 0
    const child: Got<number> = onPage && tiers!.child != null
      ? val(tiers!.child, at(`상품가격 아동 ${d.date}`))
      : pos(d.childBed) && d.childBed === d.adult
        ? why('AMBIGUOUS_IN_RAW', '저장 아동가=성인가 — 원문 값인지 upsert 성인가 대체(lib/upsert-product-departures-verygoodtour.ts:321)인지 구분 불가, 이 출발일 상세 미저장', D)
        : pos(d.childBed)
          ? val(d.childBed as number, { ...D, path: `${d.date} childBedPrice` })
          : why('RAW_NOT_STORED', '출발일별 상세 미저장', D)
    const infant: Got<number> = onPage
      ? tiers!.infant != null
        ? val(tiers!.infant, at(`상품가격 유아 ${d.date}`))
        : why('NOT_IN_RAW', '상세 상품가격 표에 유아 없음', at(`상품가격 ${d.date}`))
      : pos(d.infant)
        ? val(d.infant as number, { ...D, path: `${d.date} infantPrice` })
        : why('RAW_NOT_STORED', '유아가는 출발일별 상세 상품가격 표에만 있음 — 이 출발일 상세 미저장(수집 수정: lib/verygoodtour-procode-detail-meta.ts)', D)
    return {
      date: d.date,
      status: d.status ? val({ code: departureStatusCode(d.status), raw: d.status }, D) : why('NOT_IN_RAW', undefined, D),
      adult: pos(d.adult) ? val(d.adult as number, D) : why('NOT_IN_RAW', undefined, D),
      child,
      infant,
    }
  })
}

function legToSpec(sum: VgSummaryLeg | undefined, no: string | null, airline: string | null, unread: string[], side: string): Got<Parse2Leg> {
  if (!sum && !no) {
    return unread.length
      ? why('RAW_HAS_VALUE_PARSED_EMPTY', `원문 편명 ${unread.join(',')} ${side} 판정 실패`, PAGE)
      : why('NOT_IN_RAW', `원문에 ${side} 요약·편명 없음`, PAGE)
  }
  const g = (v: string | null | undefined, p: string): Got<string> => (v ? val(v, at(p)) : why('NOT_IN_RAW', undefined, PAGE))
  return val(
    {
      flightNo: no
        ? val(no, at(`${side} 편명`))
        : unread.length
          ? why('RAW_HAS_VALUE_PARSED_EMPTY', `원문 편명 ${unread.join(',')} ${side} 판정 실패`, PAGE)
          : why('NOT_IN_RAW', '원문 본문에 편명 없음(시각·공항만)', PAGE),
      airline: airline ? val(airline, { raw: 'db:rawMeta.airlineName' }) : why('NOT_IN_RAW', undefined, PAGE),
      depAirport: g(sum?.depAirport, `요약 ${side} 출발공항`),
      arrAirport: g(sum?.arrAirport, `요약 ${side} 도착공항`),
      depAt: sum ? val(`${sum.depDate} ${sum.depTime}`, at(`요약 ${side} 출발`)) : why('NOT_IN_RAW', undefined, PAGE),
      arrAt: sum ? val(`${sum.arrDate} ${sum.arrTime}`, at(`요약 ${side} 도착`)) : why('NOT_IN_RAW', undefined, PAGE),
    },
    at(side),
  )
}

function flightsToSpec(text: string, airline: string | null): Pick<Parse2Product, 'flights' | 'flightsReason' | 'flightsDetail'> {
  if (!text.trim()) return { flights: {}, flightsReason: 'RAW_NOT_STORED', flightsDetail: '상세 본문 원문 미저장' }
  const tf = parseVerygoodFlightsFromText(text)
  if (tf.ship) return { flights: {}, flightsReason: 'SHIP_TRANSPORT', flightsDetail: '배편(국제여객터미널) — 편명 없음' }
  const used = new Set([tf.outNo, tf.backNo].filter(Boolean) as string[])
  // 방향을 못 정한 토큰 중 현지 연결편(가는·오는 날이 아닌 일차)은 남는 게 정상 — 가는·오는 편명이 빈 쪽에만 미독 토큰으로 본다
  const unread = tf.tokens.filter((t) => !used.has(t))
  const f: Parse2Flights = {
    out: legToSpec(tf.summary?.out, tf.outNo, airline, tf.outNo ? [] : unread, '가는편'),
    back: legToSpec(tf.summary?.back, tf.backNo, airline, tf.backNo ? [] : unread, '오는편'),
  }
  return { flights: { '*': f } }
}

function dayBodies(text: string): Map<number, string> {
  const heads = verygoodDayHeads(text)
  const out = new Map<number, string>()
  heads.forEach((h, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].idx : Math.min(text.length, h.idx + 3000)
    const body = text.slice(h.idx, end).replace(/\s+/g, ' ').trim()
    if (!out.has(h.day) && body) out.set(h.day, body)
  })
  return out
}

function daysToSpec(row: VerygoodStoredRow, text: string): Parse2Day[] {
  const bodies = dayBodies(text)
  const secs = new Map(verygoodDaySections(text).map((x) => [x.day, x]))
  const lastDay = Math.max(0, ...secs.keys())
  const country = row.countryKey ? val(row.countryKey, { raw: 'db:Product.countryKey' }) : why<string>('NOT_IN_RAW')
  return (row.sch ?? [])
    .slice()
    .sort((a, b) => a.day - b.day)
    .map((d) => {
      const S: RawRef = { raw: 'db:Product.schedule', path: `day${d.day}` }
      const so = d.supplierOriginal ?? null
      const names = (so?.items ?? []).map((x) => (x?.name ?? '').trim()).filter(Boolean)
      const route = names.length ? [] : String(d.routeText ?? '').split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean)
      const placeSrc: RawRef = names.length ? { ...S, path: `day${d.day} supplierOriginal.items` } : { ...S, path: `day${d.day} routeText` }
      // 2026-12-07: 이름이 사전 도시이거나 사전 도시를 품은 이름이면 그 도시·나라를 붙인다(나라 칸은 상품 DB 나라가 아니라 사전 값). 못 찾은 이름은 기존대로 도시 사유.
      const places = [...names, ...route].map((n0) => {
        const n = n0.replace(/&gt;|&lt;|&amp;/g, ' ').replace(/^[>\s]+/, '').trim() || n0
        const city = findDictCityInName(n)
        const ck = city ? placeCountryOf(city) : null
        return {
          country: ck ? val(ck, { raw: 'dict:place-dict', path: city! }) : country,
          city: city ? val(city, placeSrc) : why<string>('AMBIGUOUS_IN_RAW', '원문 경로에 도시·관광지 구분 없음', placeSrc),
          name: val(n, placeSrc),
        }
      })
      const pageBody = bodies.get(d.day)
      const desc = (d.description ?? '').trim()
      const body: Got<string> = pageBody
        ? val(pageBody, at(`${d.day}일차`))
        : !desc
          ? why('NOT_IN_RAW', undefined, S)
          : isHealComposed(desc)
            ? why('RAW_NOT_STORED', '저장값이 자가힐 합성문(register-pre-photo-self-heal.ts:1986) — 공급사 원문 아님', S)
            : val(desc, S)
      const b = so?.breakfastText ?? d.breakfastText ?? null
      const l = so?.lunchText ?? d.lunchText ?? null
      const dn = so?.dinnerText ?? d.dinnerText ?? null
      const hotel = (so?.hotelText ?? d.hotelText ?? '').trim()
      return {
        day: d.day,
        title: d.title ? val(d.title, S) : why('NOT_IN_RAW', undefined, S),
        body,
        meals: b || l || dn ? val({ breakfast: b, lunch: l, dinner: dn }, S) : why('NOT_IN_RAW', undefined, S),
        hotel: hotel ? val(hotel, S) : why('NOT_IN_RAW', undefined, S),
        places,
        // 자유일·머무는 도시는 저장 페이지 본문의 일차 구간에서(파서는 표시만, 추천일정 작성은 이후 단계)
        ...(secs.get(d.day) ? { free: verygoodFreeDay(secs.get(d.day)!), stay: verygoodStay(secs.get(d.day)!, d.day === lastDay) } : {}),
        ...(places.length ? {} : { placesReason: so == null && !d.routeText ? ('RAW_NOT_STORED' as const) : ('NOT_IN_RAW' as const) }),
      }
    })
}

function durationOf(s: string | null | undefined): { nights: number | null; days: number | null } {
  const m = String(s ?? '').match(/(\d{1,2})\s*박\s*(\d{1,2})\s*일/)
  return m ? { nights: Number(m[1]), days: Number(m[2]) } : { nights: null, days: null }
}

function parseVerygoodStoredBase(row: VerygoodStoredRow, todayIso: string): Parse2Product {
  const text = verygoodPageText(row)
  const { pageDate, tiers } = verygoodPageVsStored(row)
  const departures = departuresToSpec(row, pageDate, tiers)
  const future = departures.filter((d) => d.date >= todayIso && hasValue(d.adult))
  const days = daysToSpec(row, text)
  const dur = durationOf(row.duration)
  const DUR: RawRef = { raw: 'db:Product.duration' }
  let dayCount: Got<number>
  if (dur.days) dayCount = days.length && days.length !== dur.days ? why('AMBIGUOUS_IN_RAW', `기간 ${dur.days}일 vs 일정 ${days.length}일`, DUR) : val(dur.days, DUR)
  else if (!days.length) dayCount = why('NOT_IN_RAW', '일정 없음')
  else {
    const hints = rawDayCountHints(row.title)
    dayCount = hints.length && !hints.includes(days.length) ? why('AMBIGUOUS_IN_RAW', `제목 ${hints.join('/')}일 vs 일정 ${days.length}일`) : val(days.length, { raw: 'db:Product.schedule', path: 'length' })
  }
  const airline = row.ss?.airlineName ?? row.airline ?? null
  return {
    supplier: 'verygoodtour',
    supplierCode: row.code,
    raws: ['db:ProductDeparture', 'db:Product.schedule', ...(text ? ['db:rawMeta.flightStructured.rawFlightLines'] : [])],
    target: row.travelScope === 'domestic' ? why('NOT_TARGET_DOMESTIC', 'travelScope=domestic') : val('package', { raw: 'db:Product.travelScope' }),
    departures,
    ...(future.length
      ? {}
      : departures.length
        ? { departuresReason: 'NO_FUTURE_DEPARTURE' as const, departuresDetail: `저장 출발일 ${departures.length}개 모두 ${todayIso} 이전 → 재수집` }
        : { departuresReason: 'RAW_NOT_STORED' as const, departuresDetail: '저장 출발일 0행 → 재수집' }),
    priceFrom: representativePrice(departures, todayIso),
    dayCount,
    nightCount: dur.nights != null ? val(dur.nights, DUR) : why('NOT_IN_RAW', '기간 표기에 박 없음', DUR),
    days,
    ...flightsToSpec(text, airline),
  }
}

/** 공급사 칸 + 상품 단위 지역 출력(해외 여부·나라·목적지·listingKind·출발공항, lib/parse2/common/geo.ts) */
export function parseVerygoodStoredToSpec(row: VerygoodStoredRow, todayIso: string): Parse2Product {
  const p = parseVerygoodStoredBase(row, todayIso)
  return withGeo(p, {
    title: row.title,
    airline: row.airline ?? null,
    scheduleDays: (row.sch ?? []).map((d) => ({ day: d.day, title: d.title, routeText: d.routeText, description: d.description, hotelText: d.hotelText ?? null })),
    departureAirports: [],
  })
}
