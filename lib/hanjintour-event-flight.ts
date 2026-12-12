/**
 * 한진 행사 상세(event-detail) 원문 → 출발 회차 항공 칸(편명·공항·시각). 원문 글자 그대로, 날짜가 원문에 없는 시각은 비움(짓지 않음).
 * hanjin-event-flight-1212: 사장님 12/12 22:17 「진행해」 — 02:00 수집에서 상품마다 행사 상세 1번 더 받아 항공 시각을 등록 본문에 싣는다.
 * 가는 편 출발 = deptDt 날짜 + dpfcDprtTof 시각, 오는 편 도착 = rthcDt 날짜 + rthcDestArvl 시각(현지 시각 그대로).
 */
import { extractHanjintourContent } from '@/lib/parse2/hanjintour/content'
import { hasValue } from '@/lib/parse2/common/spec'

export type HanjintourEventFlight = {
  evtNo: string
  carrierName: string | null
  outboundFlightNo: string | null
  outboundDepartureAirport: string | null
  outboundArrivalAirport: string | null
  /** 'YYYY-MM-DD HH:MM' (현지) */
  outboundDepartureAt: string | null
  inboundFlightNo: string | null
  inboundDepartureAirport: string | null
  inboundArrivalAirport: string | null
  /** 'YYYY-MM-DD HH:MM' (현지) */
  inboundArrivalAt: string | null
}

const at = (date: string | null, time: string | null) => (date && time ? date + ' ' + time : null)

export function hanjintourEventDetailFlight(body: unknown, evtNo: string): HanjintourEventFlight | null {
  const content = extractHanjintourContent({ eventDetail: body })
  if (!hasValue(content.flight)) return null
  const { out, in: back } = content.flight.value
  const f: HanjintourEventFlight = {
    evtNo,
    carrierName: out.airline ?? back.airline ?? null,
    outboundFlightNo: out.flightNo,
    outboundDepartureAirport: out.depAirport,
    outboundArrivalAirport: out.arrAirport,
    outboundDepartureAt: at(out.depDate, out.depTime),
    inboundFlightNo: back.flightNo,
    inboundDepartureAirport: back.depAirport,
    inboundArrivalAirport: back.arrAirport,
    inboundArrivalAt: at(back.arrDate, back.arrTime),
  }
  return f
}

export function asHanjintourEventFlight(v: unknown): HanjintourEventFlight | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.evtNo !== 'string' || !o.evtNo) return null
  const s = (k: string) => (typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string).trim() : null)
  return {
    evtNo: o.evtNo,
    carrierName: s('carrierName'),
    outboundFlightNo: s('outboundFlightNo'),
    outboundDepartureAirport: s('outboundDepartureAirport'),
    outboundArrivalAirport: s('outboundArrivalAirport'),
    outboundDepartureAt: s('outboundDepartureAt'),
    inboundFlightNo: s('inboundFlightNo'),
    inboundDepartureAirport: s('inboundDepartureAirport'),
    inboundArrivalAirport: s('inboundArrivalAirport'),
    inboundArrivalAt: s('inboundArrivalAt'),
  }
}
