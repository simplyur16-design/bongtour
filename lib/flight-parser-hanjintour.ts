/**
 * 한진관광 일정 설명·행사 JSON 에 있는 항공 구간.
 * 공개 API 일정 descList 원문 예:
 *   ▣ [12:10] 대한항공 KE925편 탑승하여 암스테르담 (AMS) 향발 (약 14시간 20분 소요)
 *   ▣ [18:30] 암스테르담 (AMS) 도착
 */
export type FlightLeg = {
  flightNo?: string | null
  departureDate?: string | null
  departureTime?: string | null
  arrivalDate?: string | null
  arrivalTime?: string | null
  departureAirport?: string | null
  arrivalAirport?: string | null
  departureAirportCode?: string | null
  arrivalAirportCode?: string | null
  durationText?: string | null
}

export type FlightStructured = {
  outbound?: FlightLeg | null
  inbound?: FlightLeg | null
  airlineName?: string | null
}


const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

const KR_AIRPORT: Record<string, { name: string; code: string }> = {
  인천공항: { name: '인천공항', code: 'ICN' },
  인천국제공항: { name: '인천공항', code: 'ICN' },
  인천: { name: '인천', code: 'ICN' },
  김포공항: { name: '김포공항', code: 'GMP' },
  김포: { name: '김포', code: 'GMP' },
  청주공항: { name: '청주공항', code: 'CJJ' },
  청주: { name: '청주', code: 'CJJ' },
  김해공항: { name: '김해공항', code: 'PUS' },
  부산공항: { name: '김해공항', code: 'PUS' },
  부산: { name: '부산', code: 'PUS' },
  대구공항: { name: '대구공항', code: 'TAE' },
  대구: { name: '대구', code: 'TAE' },
  제주공항: { name: '제주공항', code: 'CJU' },
  제주: { name: '제주', code: 'CJU' },
}

function parsePlace(raw: string): { name: string | null; code: string | null } {
  const t = raw.replace(/^\s*▣\s*/, '').replace(/\s+/g, ' ').trim()
  const m = t.match(/^(.+?)\s*\(([A-Z]{3})\)\s*$/)
  if (m) return { name: m[1].trim() || null, code: m[2] }
  const compact = t.replace(/\s+/g, '')
  for (const [k, v] of Object.entries(KR_AIRPORT)) {
    if (compact.includes(k) || t.includes(k)) return { name: v.name, code: v.code }
  }
  const codeOnly = t.match(/\b([A-Z]{3})\b/)
  return { name: t.replace(/\s*\([A-Z]{3}\)\s*/g, '').trim() || null, code: codeOnly?.[1] ?? null }
}

function hm(v: string | null | undefined): string | null {
  const m = String(v ?? '').trim().match(/^(\d{1,2}):(\d{2})$/)
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null
}

/** "27.03.21 (일) 12:10" 또는 "2027-03-21 12:10" */
export function parseHanjintourDateTime(v: unknown): { date: string | null; time: string | null } {
  const s = str(v)
  const short = s.match(/^(\d{2})\.(\d{2})\.(\d{2})(?:\s*\([^)]*\))?(?:\s+(\d{2}):(\d{2}))?/)
  if (short) {
    return { date: `20${short[1]}-${short[2]}-${short[3]}`, time: short[4] ? `${short[4]}:${short[5]}` : null }
  }
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/)
  if (iso) return { date: iso[1], time: iso[2] ?? null }
  return { date: null, time: hm(s) }
}

type Board = { time: string; airline: string | null; flightNo: string; place: ReturnType<typeof parsePlace>; duration: string | null }
type Arrive = { time: string; place: ReturnType<typeof parsePlace> }

const BOARD_RE =
  /(?:▣\s*)?\[(\d{1,2}:\d{2})\]\s*([가-힣A-Za-z0-9.\s]+?)\s+([A-Z]{2,3}\s?\d{2,4})\s*편\s*탑승하여\s+(.+?)\s*향발(?:\s*[\(\[]\s*약\s*([^)\]]+)[)\]])?/g
const ARRIVE_RE = /(?:▣\s*)?\[(\d{1,2}:\d{2})\]\s*(?![가-힣A-Za-z0-9.\s]*편\s*탑승)(.+?)\s*도착/g

function collectBoards(text: string): Board[] {
  const out: Board[] = []
  const re = new RegExp(BOARD_RE.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    out.push({
      time: hm(m[1]) ?? m[1],
      airline: m[2].replace(/\s+/g, ' ').trim() || null,
      flightNo: m[3].replace(/\s+/g, ''),
      place: parsePlace(m[4]),
      duration: m[5]?.trim() ? `약 ${m[5].trim()}` : null,
    })
  }
  return out
}

function collectArrives(text: string): Arrive[] {
  const out: Arrive[] = []
  const re = new RegExp(ARRIVE_RE.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    out.push({ time: hm(m[1]) ?? m[1], place: parsePlace(m[2]) })
  }
  return out
}

function isKrAirport(p: ReturnType<typeof parsePlace>): boolean {
  const code = (p.code ?? '').toUpperCase()
  if (['ICN', 'GMP', 'CJJ', 'PUS', 'TAE', 'CJU', 'MWX', 'YNY', 'KWJ', 'SEL'].includes(code)) return true
  const n = p.name ?? ''
  return /인천|김포|청주|부산|김해|대구|제주|무안|양양|광주/.test(n)
}

function pairLegs(text: string): { outbound: FlightLeg | null; inbound: FlightLeg | null; airlineName: string | null } {
  const boards = collectBoards(text)
  const arrives = collectArrives(text)
  if (boards.length === 0 && arrives.length === 0) return { outbound: null, inbound: null, airlineName: null }

  const make = (b: Board | undefined, a: Arrive | undefined, inbound: boolean): FlightLeg | null => {
    if (!b && !a) return null
    const toward = b?.place
    const arr = a?.place
    // 귀국 구간은 'X 향발'이 출발지인 경우가 많다(일정 원문이 왕복에 같은 틀을 씀). 도착이 한국 공항이면 향발을 출발로 본다.
    const swap = inbound && arr && isKrAirport(arr)
    const dep = swap ? toward : inbound ? toward : { name: '인천공항', code: 'ICN' }
    const arrival = swap ? arr : arr ?? toward
    const departure = inbound
      ? dep
      : boards.length
        ? { name: '인천공항', code: 'ICN' } // 출국 기본; 일정 trip 의 인천공항이 있으면 호출측에서 보강
        : { name: null, code: null }
    // 출국: 향발 = 도착지, 출발은 한국 허브(텍스트에 인천/김포가 있으면 그 값)
    let depPlace = departure
    let arrPlace = arrival
    if (!inbound && toward) {
      arrPlace = toward
      const krHit = [...text.matchAll(/인천공항|김포공항|청주공항|김해공항|대구공항|제주공항/g)].map((x) => x[0])
      if (krHit[0] && !/도착/.test(text.slice(Math.max(0, text.indexOf(krHit[0]) - 8), text.indexOf(krHit[0]) + 12))) {
        depPlace = parsePlace(krHit[0])
      } else {
        depPlace = { name: '인천공항', code: 'ICN' }
      }
    }
    if (inbound && !swap && toward && arr) {
      depPlace = toward
      arrPlace = arr
    }
    return {
      flightNo: b?.flightNo ?? null,
      departureTime: b?.time ?? null,
      arrivalTime: a?.time ?? null,
      departureAirport: depPlace?.name ?? null,
      departureAirportCode: depPlace?.code ?? null,
      arrivalAirport: arrPlace?.name ?? null,
      arrivalAirportCode: arrPlace?.code ?? null,
      durationText: b?.duration ?? null,
    }
  }

  const outbound = make(boards[0], arrives[0], false)
  const inbound =
    boards.length > 1 || arrives.length > 1 ? make(boards[boards.length - 1], arrives[arrives.length - 1], true) : boards.length === 1 && arrives.length <= 1 ? null : make(undefined, arrives[arrives.length - 1], true)
  const airlineName = boards.find((b) => b.airline)?.airline ?? null
  return { outbound, inbound, airlineName }
}

function scheduleText(body: unknown): string {
  if (typeof body === 'string') return body
  if (!body || typeof body !== 'object') return ''
  const o = body as Record<string, unknown>
  const lists = [o.descList, o.descriptions, o.eventScheduleDayList]
  const chunks: string[] = []
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const row of list) {
      if (!row || typeof row !== 'object') continue
      const r = row as Record<string, unknown>
      for (const k of ['amplDescCntn', 'description', 'descriptions', 'text']) {
        const v = r[k]
        if (typeof v === 'string') chunks.push(v)
        if (Array.isArray(v)) for (const x of v) if (typeof x === 'string') chunks.push(x)
      }
    }
  }
  return chunks.join('\n')
}

const stripHtml = (s: string) =>
  s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')

function hasData(f: FlightStructured | null | undefined): boolean {
  const legs = [f?.outbound, f?.inbound]
  return legs.some((leg) => !!(leg && (leg.departureAirport || leg.arrivalAirport || leg.flightNo || (leg.departureTime && leg.departureDate))))
}

function applyEventTimes(flight: FlightStructured, event: unknown): FlightStructured {
  if (!event || typeof event !== 'object') return flight
  const r = event as Record<string, unknown>
  const dep = parseHanjintourDateTime(r.deptDt)
  const ret = parseHanjintourDateTime(r.rthcDt)
  const airline = str(r.dpfcArlnNm) || str(r.rthcArlnNm) || flight.airlineName
  const outbound = flight.outbound ? { ...flight.outbound } : (dep.time || dep.date ? ({} as FlightLeg) : null)
  const inbound = flight.inbound ? { ...flight.inbound } : (ret.time || ret.date ? ({} as FlightLeg) : null)
  if (outbound) {
    if (!outbound.departureDate && dep.date) outbound.departureDate = dep.date
    if (!outbound.departureTime && dep.time) outbound.departureTime = dep.time
    if (!outbound.flightNo && str(r.dpfcArlnCd) && /^\d+$/.test(str(r.depFlgtNo))) outbound.flightNo = `${str(r.dpfcArlnCd)}${str(r.depFlgtNo)}`
  }
  if (inbound) {
    if (!inbound.arrivalDate && ret.date) inbound.arrivalDate = ret.date
    if (!inbound.arrivalTime && ret.time) inbound.arrivalTime = ret.time
    if (!inbound.departureTime && !inbound.flightNo && ret.time && !flight.inbound) inbound.arrivalTime = ret.time
  }
  const next: FlightStructured = { airlineName: airline || flight.airlineName, outbound, inbound }
  return hasData(next) ? next : flight
}

/** 일정 JSON 또는 설명 문자열에서 출국·귀국 구간을 읽는다. */
export function parseHanjintourFlightsFromSchedule(body: unknown, event: unknown = null): FlightStructured | null {
  const text = stripHtml(typeof body === 'string' ? body : scheduleText(body))
  const paired = pairLegs(text)
  let flight: FlightStructured = { airlineName: paired.airlineName, outbound: paired.outbound, inbound: paired.inbound }
  flight = applyEventTimes(flight, event)
  return hasData(flight) ? flight : null
}

export function parseFlightSectionHanjintour(section: string, fullBodyForSecondary?: string | null): FlightStructured {
  const text = [section, fullBodyForSecondary ?? ''].filter(Boolean).join('\n')
  return parseHanjintourFlightsFromSchedule(text) ?? { airlineName: null, outbound: null, inbound: null }
}

/** 저장된 일정 일차 description 배열에서도 같은 원문 틀을 찾는다. */
export function parseHanjintourFlightsFromDays(days: Array<{ description?: unknown; descriptions?: unknown; title?: unknown; routeText?: unknown }>): FlightStructured | null {
  const text = days
    .map((d) => {
      const parts: string[] = []
      if (typeof d.description === 'string') parts.push(d.description)
      if (Array.isArray(d.descriptions)) parts.push(...d.descriptions.filter((x): x is string => typeof x === 'string'))
      if (typeof d.title === 'string') parts.push(d.title)
      if (typeof d.routeText === 'string') parts.push(d.routeText)
      return parts.join('\n')
    })
    .join('\n')
  return parseHanjintourFlightsFromSchedule(text)
}
