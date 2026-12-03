/**
 * missing_flights 자동수정: 기존 공급사 수집 경로로 원문만 다시 읽어 항공 구간을 파싱한다.
 * 로그인·예약 없음. 한진은 공개 JSON API, 하나는 기존 pkg 상세 API.
 */
import type { FlightStructured } from '@/lib/register-gate-v2-heal'
import {
  mergeHanjintourFlights,
  parseHanjintourFlightsFromEventDetail,
  parseHanjintourFlightsFromSchedule,
} from '@/lib/flight-parser-hanjintour'
import { createHanjintourClient } from '@/lib/hanjintour-http'
import {
  fetchHanjintourCalendar,
  fetchHanjintourEventDetail,
  fetchHanjintourSchedule,
  hanjintourSearchWindow,
} from '@/lib/hanjintour-api'
import { parseHanjintourCalendar } from '@/lib/hanjintour-parse'
import { normalizeSupplierOrigin } from '@/lib/normalize-supplier-origin'

function hasData(flight: FlightStructured | null | undefined): flight is FlightStructured {
  const legs = [flight?.outbound, flight?.inbound]
  return legs.some((leg) => !!(leg && (leg.departureAirport || leg.arrivalAirport || leg.flightNo || (leg.departureTime && leg.departureDate))))
}

export async function refetchHanjintourFlights(gdsNo: string): Promise<{ flight: FlightStructured; sourceUrl: string; evtNo: string | null } | null> {
  const code = gdsNo.trim()
  if (!code) return null
  const client = createHanjintourClient()
  const win = hanjintourSearchWindow(new Date())
  const cal = await fetchHanjintourCalendar(client, { gdsNo: code, ...win })
  const departures = parseHanjintourCalendar(cal)
  const today = new Date().toISOString().slice(0, 10)
  const first = departures.find((d) => d.date >= today) ?? departures[0]
  if (!first?.evtNo) return null
  const schedule = await fetchHanjintourSchedule(client, first.evtNo)
  const detail = await fetchHanjintourEventDetail(client, first.evtNo)
  const fromDetail = parseHanjintourFlightsFromEventDetail(detail)
  const fromSchedule = parseHanjintourFlightsFromSchedule(schedule)
  const flight = mergeHanjintourFlights(fromDetail, fromSchedule)
  if (!hasData(flight)) return null
  return {
    flight,
    sourceUrl: `https://www.hanjintravel.com/api/v1/dp/display/event-detail?evtNo=${encodeURIComponent(first.evtNo)}`,
    evtNo: first.evtNo,
  }
}

export async function refetchHanatourFlights(originUrlOrCode: string): Promise<{ flight: FlightStructured; sourceUrl: string } | null> {
  const { fetchHanatourPkgProdInfo, parseHanatourPkgCdFromUrl } = await import('@/lib/hanatour-api-departures')
  const { buildHanatourFlightStructuredFromProdInfo } = await import('@/lib/hanatour-register-api-detail')
  const pkgCd = parseHanatourPkgCdFromUrl(originUrlOrCode) || originUrlOrCode.trim()
  if (!pkgCd) return null
  const info = await fetchHanatourPkgProdInfo(pkgCd)
  const flight = buildHanatourFlightStructuredFromProdInfo(info as never) as FlightStructured | null
  if (!hasData(flight)) return null
  const sourceUrl = originUrlOrCode.startsWith('http')
    ? originUrlOrCode
    : `https://www.hanatour.com/trp/pkg/CHPC0PKG0200M200?pkgCd=${encodeURIComponent(pkgCd)}`
  return { flight, sourceUrl }
}

export async function refetchSupplierFlightStructured(p: {
  originSource?: string | null
  originCode?: string | null
  originUrl?: string | null
}): Promise<{ flight: FlightStructured; sourceUrl: string } | null> {
  const supplier = normalizeSupplierOrigin(String(p.originSource ?? ''))
  const url = String(p.originUrl ?? '').trim()
  const code = String(p.originCode ?? '').trim()
  if (supplier === 'hanjintour' && code) {
    const got = await refetchHanjintourFlights(code)
    return got ? { flight: got.flight, sourceUrl: got.sourceUrl } : null
  }
  if (supplier === 'hanatour' && (url || code)) {
    return refetchHanatourFlights(url || code)
  }
  if (url.includes('hanatour.com')) return refetchHanatourFlights(url)
  if (url.includes('hanjintravel.com') && code) return refetchHanjintourFlights(code)
  return null
}
