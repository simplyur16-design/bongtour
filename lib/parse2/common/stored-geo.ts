/**
 * parse2 상품 단위 지역 출력 — 저장 일정(Product.schedule·ItineraryDay)만으로 만드는 공통 진입점.
 * 교원·롯데처럼 저장분 전용 parse2 함수가 아직 없는 공급사와, 공급사 확인표 검증(저장 원문 + 공급사 요청 0)에서 쓴다.
 * 공급사 요청·DB 쓰기 없음. 나라·목적지·listingKind·출발공항 규칙은 lib/parse2/common/geo.ts 한 곳.
 */
import { deriveParse2Geo, type Parse2Geo, type Parse2GeoInput } from '@/lib/parse2/common/geo'
import { storedDaysToSpec, type StoredItineraryDay, type StoredScheduleDay } from '@/lib/parse2/common/stored'
import { storedTarget } from '@/lib/parse2/common/stored'
import type { Parse2Product } from '@/lib/parse2/common/spec'
import type { RawCell } from '@/lib/parse2/common/departure-raw'

export type StoredGeoRow = {
  /** 등록 확인 때의 출발공항 판정 인자(수동 태그·항공 facts·명시 신호) — 없으면 제목·일정만 */
  departureResolverArgs?: Parse2GeoInput['departureResolverArgs']
  code: string
  title: string
  airline?: string | null
  countryKey?: string | null
  travelScope?: string | null
  originSource: string
  originUrl?: string | null
  sch: StoredScheduleDay[] | null
  idays?: StoredItineraryDay[] | null
  /** 출발일별 가는편 출발공항 문자열(저장 출발일 행) — 없으면 빈 배열 */
  departureAirports?: Array<string | null | undefined>
  /** 일정 JSON 에 도시 줄이 없고 ItineraryDay.city 만 있는 공급사(노랑풍선)는 true */
  cityFromItineraryDay?: boolean
  /** 저장 항공 구조(rawMeta.structuredSignals) — 가는편 출발공항만 읽는다 */
  /** 저장 원문 칸(출발공항 근거) */
  rawCells?: ReadonlyArray<RawCell>
  ss?: { flightStructured?: { outbound?: { departureAirport?: string | null } | null } | null; flightManualCorrection?: { outbound?: { final?: { departureAirport?: string | null } | null; auto?: { departureAirport?: string | null } | null } | null } | null } | null
}

export function parseStoredGeoOnly(row: StoredGeoRow): { days: Parse2Product['days']; geo: Parse2Geo } {
  const days = storedDaysToSpec(row.sch, row.idays, row.countryKey, { productTitle: row.title, cityFromItineraryDay: row.cityFromItineraryDay })
  const target = storedTarget({
    title: row.title,
    countryKey: row.countryKey,
    travelScope: row.travelScope,
    originSource: row.originSource,
    code: row.code,
    originUrl: row.originUrl,
    sch: row.sch,
  })
  const flights: Parse2Product['flights'] = {}
  const geo = deriveParse2Geo({
    title: row.title,
    airline: row.airline ?? null,
    target,
    days,
    flights,
    departureResolverArgs: row.departureResolverArgs ?? null,
    rawCells: row.rawCells ?? null,
    scheduleDays: (row.sch ?? []).map((d) => ({ day: d.day, title: d.title, routeText: d.routeText, description: d.description, hotelText: d.hotelText ?? null })),
    departureAirports: [
      ...(row.departureAirports ?? []),
      row.ss?.flightManualCorrection?.outbound?.final?.departureAirport ?? row.ss?.flightManualCorrection?.outbound?.auto?.departureAirport ?? row.ss?.flightStructured?.outbound?.departureAirport ?? null,
    ],
  })
  return { days, geo }
}
