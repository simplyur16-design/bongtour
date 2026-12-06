/**
 * parse2 한진 — 일정 설명 문장에서 일차별로 항공 구간을 읽는다(행사 상세 원문이 없을 때의 보조 원문).
 * 기존 문장틀(lib/flight-parser-hanjintour.ts BOARD_RE·BOARD_RE_PYEONEURO)이 못 읽던 실제 원문 형태(2026-12-06 대기 43건 저장분):
 *   '대한항공 KE908편 탑승 후 런던 출발' · '▣ KE 928편으로 [22:00] 밀라노 출발 - 인천 향발' · '부다페스트 국제공항 출발 / 인천 향발 (KE964편, …)'
 *   '[15:55] 독일항공 LH718편의 인천 향발 항공 탑승' · '대한항공 KE902편으로 파리에서 출발 [20:35]'
 * 방향: 출발지가 한국 공항이면 가는편, 도착지가 한국이면 오는편, 출발지 없이 1일차면 가는편, 도착지 없이 마지막 2일 안이면 오는편,
 * 둘 다 외국이면 현지 연결편(가는·오는편 아님). '※…변경될 수' 같은 안내 문장의 편명은 값이 아니라 안내로 따로 둔다.
 */
export type TextLeg = {
  day: number
  flightNo: string
  airline: string | null
  time: string | null
  from: string | null
  to: string | null
  line: string
}

export type TextFlights = { out: TextLeg | null; back: TextLeg | null; connecting: TextLeg[]; notes: string[]; unread: string[] }

const KR_PLACE_RE = /인천|김포|청주|김해|부산|대구|제주|무안|양양|광주|서울/
const NO_RE = /(?<![A-Za-z0-9])((?:[A-Z]{2}|[A-Z][0-9]|[0-9][A-Z]))\s?(\d{2,4})\s*편/
const NOTE_RE = /^\s*※|변경될\s*수|변경\s*될\s*수|예정\s*편|변동/

function clean(s: string | undefined | null): string | null {
  const t = String(s ?? '')
    .replace(/_@@_|▣/g, ' ')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(에서|으로|로)$/, '')
    .trim()
  return t || null
}

export function parseHanjintourFlightLine(line: string, day: number): TextLeg | null {
  const m = line.match(NO_RE)
  if (!m) return null
  const flightNo = `${m[1]}${m[2]}`
  const before = line.slice(0, m.index)
  const air = before.match(/([가-힣A-Za-z]*항공|에어[가-힣A-Za-z]*|[가-힣]+에어)\s*$/)
  const time = line.match(/\[(\d{1,2}):(\d{2})\]/)
  const rest = line.replace(/\[(\d{1,2}):(\d{2})\]/g, ' ')
  // 출발지: 'X 출발' 의 X (편명 뒤 또는 문장 앞), 도착지: 'Y 향발' 또는 '탑승하여 Y으로 출발'
  let to: string | null = null
  let from: string | null = null
  const hyang = rest.match(/([^,/\-–]+?)\s*향발/)
  if (hyang) to = clean(hyang[1].replace(/.*(?:탑승하여|편의|편으로|편)\s*/, ''))
  const boardTo = rest.match(/탑승하여\s+(.+?)\s*(?:으로|로)?\s*출발/)
  if (!to && boardTo) to = clean(boardTo[1])
  const dep = rest.match(/(?:편으로|탑승 후|편,?)\s*(.+?)\s*(?:에서\s*)?출발/) ?? rest.match(/^(.+?)\s*출발/)
  if (dep && !boardTo) from = clean(dep[1].replace(/.*(?:편으로|탑승 후)\s*/, '').replace(NO_RE, ''))
  if (from && /편|탑승/.test(from)) from = null
  return {
    day,
    flightNo,
    airline: air ? air[1] : null,
    time: time ? `${time[1].padStart(2, '0')}:${time[2]}` : null,
    from,
    to,
    line: line.replace(/_@@_/g, '').trim(),
  }
}

export function parseHanjintourFlightsFromDayTexts(days: Array<{ day: number; text: string }>, dayCount: number): TextFlights {
  const res: TextFlights = { out: null, back: null, connecting: [], notes: [], unread: [] }
  const seen = new Set<string>()
  for (const d of days) {
    for (const raw of d.text.split(/\n/)) {
      if (!NO_RE.test(raw)) continue
      const key = raw.replace(/_@@_|\s+/g, '')
      if (seen.has(key)) continue
      seen.add(key)
      if (NOTE_RE.test(raw)) {
        res.notes.push(raw.trim())
        continue
      }
      const leg = parseHanjintourFlightLine(raw, d.day)
      if (!leg) continue
      const fromKr = !!leg.from && KR_PLACE_RE.test(leg.from)
      const toKr = !!leg.to && KR_PLACE_RE.test(leg.to)
      let side: 'out' | 'back' | 'conn'
      if (fromKr && !toKr) side = 'out'
      else if (toKr && !fromKr) side = 'back'
      else if (!leg.from && !toKr && d.day === 1) side = 'out'
      else if (!leg.to && !fromKr && d.day >= dayCount - 1) side = 'back'
      else if (!leg.from && !leg.to) side = d.day === 1 ? 'out' : d.day >= dayCount - 1 ? 'back' : 'conn'
      else side = 'conn'
      if (side === 'out' && !res.out) res.out = leg
      else if (side === 'back' && !res.back) res.back = leg
      else if (side === 'conn') res.connecting.push(leg)
      else res.unread.push(leg.flightNo)
    }
  }
  return res
}
