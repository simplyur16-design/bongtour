/**
 * 박 수(tripNights)·일 수(tripDays) — 저장 원문에서만 뽑는다. 사장님 2026-12-12 12:45 「박수를 모르는 4일이 나오는자체가 웃기는일이지?」.
 * 순서(앞에서 정해지면 끝):
 *  1) 제목 머리(# 앞)·원제목 머리·여행기간(duration) 의 「N박 M일」 글자
 *  1-2) 공급사 저장 원문(NCloud)의 박·일 칸(한진 trPrdLodgNody·trPrdNody)
 *  2) 일정 일차의 숙박 호텔 칸(일정 JSON hotelText → 없으면 ItineraryDay.hotelText): 호텔이 적힌 일차 수 = 박 수.
 *     일 수(제목·기간의 「M일」, 없으면 일차 수)와 맞을 때만(M-2 ≤ 박 ≤ M-1, 1일차부터 이어서 호텔)
 *  3) 출발일 행 항공 시각(현지 시각 그대로 저장): 가는편 도착일 → 오는편 출발일 날짜 차이 = 박 수, 가는편 출발일 → 오는편 도착일 = 일 수.
 *     일 수를 이미 알면 같을 때만, 출발일 행 여러 개면 가장 많이 나온 값
 *  호텔·항공이 서로 다르면 쓰지 않고 conflict 로 남긴다. 「M일」만 있다고 M-1 로 짓지 않는다(박 수 지어내기 0).
 * REGRESSION-FREEZE[trip-nights-from-source-1212]: 원문 글자·호텔 일차·항공 날짜만, 짐작 0 — manifest
 */
import { titleHeadBeforeHashtag } from '@/lib/derive-trip-nights-days'

export type TripNightsSourceInput = {
  title?: string | null
  originalTitle?: string | null
  duration?: string | null
  /** 일정 JSON 일차별 호텔(없으면 빈 배열) */
  scheduleHotels?: Array<{ day: number; hotel: string | null }>
  itineraryHotels?: Array<{ day: number; hotel: string | null }>
  /** 공급사 저장 원문(NCloud)의 박·일 칸 — 한진 event-detail trPrdLodgNody·trPrdNody 등. 글자 그대로의 숫자만 */
  rawPeriod?: { nights: number; days: number; source: string } | null
  /** 출발일 행 항공 시각(ISO, 현지 시각) */
  flights?: Array<{ outboundDepartureAt?: string | Date | null; outboundArrivalAt?: string | Date | null; inboundDepartureAt?: string | Date | null; inboundArrivalAt?: string | Date | null }>
}

export type TripNightsBasis = 'title' | 'originalTitle' | 'duration' | 'ncloudRaw' | 'scheduleHotels' | 'itineraryHotels' | 'flights' | 'overnightFlightMarker'
export type TripNightsSourceResult =
  | { ok: true; nights: number; days: number; basis: TripNightsBasis; evidence: string }
  | { ok: false; reason: 'NOT_IN_RAW' | 'CONFLICT'; days: number | null; checked: string[]; detail?: string }

const NB = /(?<!\d)(\d{1,2})\s*박\s*(\d{1,2})\s*일/
const DAYS_ONLY = /(?<!\d)(\d{1,2})\s*일(?!\s*(?:자유|차|째|관광|투어|숙박|패스|권|체험|일정))(?!\d)/

const NO_HOTEL = /^(?:-+|없음|기내(?:\s*숙박|박)?|귀국|자택|도착|해산|n\/?a|null)$/i

function hasHotel(h: string | null | undefined): boolean {
  const t = String(h ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return false
  if (NO_HOTEL.test(t)) return false
  // 기내 박·숙박 없음·귀국·해산 표시는 숙박 아님(글자 그대로의 표시만)
  if (/기내|숙박\s*없음|귀국|해산|공항\s*도착/.test(t)) return false
  return true
}

function nbIn(text: string | null | undefined): { nights: number; days: number; m: string } | null {
  const m = String(text ?? '').match(NB)
  if (!m) return null
  const nights = Number(m[1])
  const days = Number(m[2])
  if (!(days >= 1 && nights >= 0 && nights < days && days <= 40)) return null
  return { nights, days, m: m[0] }
}

function daysOnly(text: string | null | undefined): number | null {
  const m = String(text ?? '').match(DAYS_ONLY)
  const d = m ? Number(m[1]) : NaN
  return d >= 1 && d <= 40 ? d : null
}

function hotelNights(rows: Array<{ day: number; hotel: string | null }>, knownDays: number | null): { nights: number; days: number; ev: string } | null {
  const r = [...rows].filter((x) => Number.isFinite(x.day) && x.day >= 1).sort((a, b) => a.day - b.day)
  if (r.length < 1) return null
  const days = knownDays ?? r.length
  const flags = r.map((x) => hasHotel(x.hotel))
  // 마지막 날(귀국일)은 밤이 없다 — 일차 칸에 앞날 호텔 글이 그대로 이어 적힌 경우 마지막 날은 세지 않는다
  if (r.length >= 2 && r.length === days && flags[flags.length - 1]) flags[flags.length - 1] = false
  const h = flags.filter(Boolean).length
  // 1일차부터 이어서 호텔이 적혀 있어야 함(중간이 빈 칸이면 원문 누락일 수 있어 쓰지 않는다)
  const firstGap = flags.indexOf(false)
  const contiguous = firstGap < 0 ? h === flags.length : flags.slice(firstGap).every((f) => !f)
  // 첫날 밤 비행(1일차 호텔 없음) 모양도 허용: 1일차만 비고 그 뒤 이어서
  const contiguousFrom2 = !flags[0] && flags.slice(1).indexOf(false) >= 0 ? flags.slice(1 + flags.slice(1).indexOf(false)).every((f) => !f) : !flags[0] && flags.slice(1).every(Boolean)
  if (!(contiguous || contiguousFrom2)) return null
  // 0박1일은 제목·기간이 1일일 때만(일정 행이 1개뿐인 것만으로 정하지 않는다 — JWP1139)
  if (days === 1 && h === 0) return knownDays === 1 ? { nights: 0, days: 1, ev: '1일차 호텔 없음' } : null
  if (h < 1 || h > days - 1 || h < days - 2) return null
  if (r.length !== days && knownDays != null && Math.abs(r.length - days) > 0) return null
  return { nights: h, days, ev: `호텔 적힌 일차 ${h}/${r.length}` }
}

const ymd = (v: string | Date | null | undefined): number | null => {
  if (!v) return null
  const s = v instanceof Date ? v.toISOString() : String(v)
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 : null
}

function flightNights(fl: NonNullable<TripNightsSourceInput['flights']>, knownDays: number | null): { nights: number; days: number; ev: string } | null {
  const c = new Map<string, number>()
  for (const f of fl) {
    const oa = ymd(f.outboundArrivalAt), idp = ymd(f.inboundDepartureAt), od = ymd(f.outboundDepartureAt), ia = ymd(f.inboundArrivalAt)
    if (oa == null || idp == null) continue
    const n = idp - oa
    // 출발일·귀국 도착일이 없으면 제목·기간 일수로만(그것도 없으면 쓰지 않음)
    const d = od != null && ia != null ? ia - od + 1 : knownDays
    if (d == null) continue
    if (!(d >= 1 && n >= 0 && n <= d - 1 && n >= d - 2 && d <= 40)) continue
    // 제목·기간의 일수와 항공 일수가 다르면 제목 일수를 두고 박 수가 그 안에 들 때만
    const dd = knownDays != null && d !== knownDays ? knownDays : d
    if (!(n <= dd - 1 && n >= dd - 2)) continue
    const k = `${n}|${dd}`
    c.set(k, (c.get(k) ?? 0) + 1)
  }
  const best = [...c.entries()].sort((a, b) => b[1] - a[1])[0]
  if (!best) return null
  const [n, d] = best[0].split('|').map(Number) as [number, number]
  return { nights: n, days: d, ev: `출발일 행 ${best[1]}개 가는편 도착일→오는편 출발일 ${n}일` }
}

export function extractTripNightsFromSource(inp: TripNightsSourceInput): TripNightsSourceResult {
  const checked: string[] = []
  const tHead = titleHeadBeforeHashtag(inp.title)
  const oHead = titleHeadBeforeHashtag(inp.originalTitle)
  for (const [basis, text] of [['title', tHead], ['originalTitle', oHead], ['duration', inp.duration]] as const) {
    checked.push(basis)
    const r = nbIn(text)
    if (r) return { ok: true, nights: r.nights, days: r.days, basis, evidence: r.m }
  }
  checked.push('ncloudRaw')
  const rp = inp.rawPeriod
  if (rp && Number.isInteger(rp.nights) && Number.isInteger(rp.days) && rp.days >= 1 && rp.nights >= 0 && rp.nights < rp.days && rp.days <= 40) {
    return { ok: true, nights: rp.nights, days: rp.days, basis: 'ncloudRaw', evidence: rp.source }
  }
  const knownDays = daysOnly(inp.duration) ?? daysOnly(tHead) ?? daysOnly(oHead)
  checked.push('scheduleHotels')
  const sh = inp.scheduleHotels?.length ? hotelNights(inp.scheduleHotels, knownDays) : null
  checked.push('itineraryHotels')
  const ih = !sh && inp.itineraryHotels?.length ? hotelNights(inp.itineraryHotels, knownDays) : null
  checked.push('flights')
  const fh = inp.flights?.length ? flightNights(inp.flights, knownDays ?? sh?.days ?? ih?.days ?? null) : null
  const h = sh ?? ih
  // 사장님 12/12 13:15 — 순서: 명시 박·기간 → 항공 출·귀국 날짜(호텔과 다르면 항공) → 일차 숙박 줄 → 명시된 기내 박 표시 + 일수
  if (fh) return { ok: true, nights: fh.nights, days: fh.days, basis: 'flights', evidence: fh.ev + (h && h.nights !== fh.nights ? ' (호텔 줄 ' + h.nights + '박과 다름 → 항공 기준)' : '') }
  if (h) return { ok: true, nights: h.nights, days: h.days, basis: sh ? 'scheduleHotels' : 'itineraryHotels', evidence: h.ev }
  checked.push('overnightFlightMarker')
  // 일차 숙박 칸 중 글이 있는 쪽(일정 JSON → ItineraryDay), 같은 일차는 첫 행만
  const pick = [inp.scheduleHotels ?? [], inp.itineraryHotels ?? []].find((rs) => rs.some((x) => String(x.hotel ?? '').trim())) ?? []
  const byDay = new Map<number, string>()
  for (const x of pick) if (Number.isFinite(x.day) && !byDay.has(x.day)) byDay.set(x.day, String(x.hotel ?? '').trim())
  if (knownDays != null && knownDays >= 2 && byDay.size >= knownDays) {
    const FLIGHT_NIGHT = /기내\s*(?:숙박|박)|기내\s*1박|야간\s*비행|밤\s*비행/
    let inFlight = 0
    let ok = true
    for (let d = 1; d < knownDays; d += 1) {
      const t = byDay.get(d) ?? ''
      if (FLIGHT_NIGHT.test(t)) inFlight += 1
      else if (!t || /숙박\s*없음|귀국/.test(t)) ok = false
    }
    const last = byDay.get(knownDays) ?? ''
    const lastNone = !last || /숙박\s*없음|귀국|도착/.test(last)
    // 기내 박 표시가 원문에 명시돼 있고, 나머지 밤은 모두 숙박 줄이 있을 때만
    if (ok && inFlight >= 1 && lastNone) {
      const n = knownDays - 1 - inFlight
      if (n >= 0) return { ok: true, nights: n, days: knownDays, basis: 'overnightFlightMarker', evidence: '일수 ' + knownDays + ' − 귀국일 1 − 기내 박 표시 ' + inFlight + '(일차 숙박 칸)' }
    }
  }
  return { ok: false, reason: 'NOT_IN_RAW', days: knownDays, checked }
}

export function tripNightsLabel(nights: number, days: number): string {
  return `${nights}박 ${days}일`
}
