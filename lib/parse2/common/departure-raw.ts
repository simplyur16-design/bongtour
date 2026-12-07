/**
 * parse2 출발공항 — 저장 원문 전체(항공 구간·출발일 카드·집결 안내·제목·일차 원문)에서 한국 출발 공항을 찾는다.
 * 사장님 2026-12-07 22:17 「원문에 출발지가 없는 여행도 있냐?」: 일정 글만 보지 않고 저장된 칸 전부를 본다. 공급사 요청·DB 쓰기 없음(순수 함수).
 *
 * 근거 순서(앞이 우선):
 *  1) 항공 구간 칸(routeRaw·flightRaw·departureSegmentText·가는편 출발공항 칸): 첫 구간 '편명 출발지 → 도착지'의 출발지
 *  2) 집결·출발 안내 칸(meeting*·출발일 카드)과 상품 제목 'OO출발', 일차1·2 원문 문장: 한국 공항 + 미팅·집결·출국·출발·탑승
 *  3) 기본 규칙(kind 'default-rule'): 위에서 한국 공항·지방출발 표기가 어디에도 없고 항공편 단서(편명·항공사·구간)가 있으면 인천(메인).
 *     기존 등록 규칙이 '지방 출발 표기가 없으면 인천·태그 없음'이라 저장값은 변하지 않는다. 직접 근거와 구분해 세어 보고한다.
 * 템플릿 문장 '인천에서 출발해 X에 도착합니다'는 우리가 만든 설명이라 근거로 쓰지 않는다.
 * REGRESSION-FREEZE[departure-raw-cells-1207]: 저장 원문 전체에서 출발공항 추출 — manifest
 */
export type RawCell = { cell: string; text: string }
export type DepartureRawHit = { airport: string; kind: 'raw' | 'default-rule'; cell: string; excerpt: string }

const KR = '인천|김포|부산|김해|대구|청주|제주|무안|양양|광주'
const AIRPORTS: Array<[RegExp, string]> = [
  [/(?:인천|\bICN\b)/i, 'incheon'],
  [/(?:김포|\bGMP\b)/i, 'gimpo'],
  [/(?:부산|김해|\bPUS\b)/i, 'busan'],
  [/(?:대구|\bTAE\b)/i, 'daegu'],
  [/(?:청주|\bCJJ\b)/i, 'cheongju'],
  [/(?:제주|\bCJU\b)/i, 'jeju'],
  [/(?:무안|\bMWX\b)/i, 'muan'],
  [/(?:양양|\bYNY\b)/i, 'yangyang'],
  [/(?:광주|\bKWJ\b)/i, 'gwangju'],
]
export const airportOfKoreanText = (s: string): string | null => {
  let best: { i: number; a: string } | null = null
  for (const [re, a] of AIRPORTS) {
    const m = re.exec(s)
    if (m && (best === null || m.index < best.i)) best = { i: m.index, a }
  }
  return best?.a ?? null
}

const FLIGHT_NO = /(?<![A-Za-z0-9])(?:[A-Z]{2}|[A-Z][0-9]|[0-9][A-Z])\s?\d{2,4}(?![0-9])/
const ARROW = /\s*(?:→|->|=>|▶|~)\s*/
const FLIGHT_CELL = /route|flightraw|departuresegment|outboundflight|flightstructured|flightmanual|flightadmin|legdep/i
const DIRECTIVE = /(?:미팅|집결|모이|만나|카운터|출국\s*수속|수속|출발|탑승|체크인|출국)/

const excerpt = (s: string, i: number, n = 60) => s.slice(Math.max(0, i - 15), i + n).replace(/\s+/g, ' ').trim()

/** 1) 항공 구간 문자열 '편명 출발지 → 도착지 / 편명 출발지 → 도착지' 의 첫 구간 출발지 */
function fromRouteText(cell: string, text: string): DepartureRawHit | null {
  const first = text.split(/\s\/\s|\n|;|\|/)[0] ?? ''
  const parts = first.split(ARROW)
  if (parts.length < 2) return null
  const dep = parts[0]!.replace(FLIGHT_NO, ' ').replace(/\s+/g, ' ').trim()
  const a = airportOfKoreanText(dep)
  return a ? { airport: a, kind: 'raw', cell, excerpt: first.slice(0, 80) } : null
}

/** 2) 문장 속 '한국 공항 … 미팅·집결·출발' */
function fromSentences(cell: string, text: string): DepartureRawHit | null {
  const t = text.replace(/_@@_/g, ' ')
  // 'OO출발' (상품 제목·부제)
  const title = new RegExp(`(${KR})\\s*(?:국제)?\\s*공?항?\\s*출발(?!\\s*해)`).exec(t)
  if (title && !/에서\s*출발해/.test(t.slice(Math.max(0, title.index - 1), title.index + 12))) {
    const a = airportOfKoreanText(title[1]!)
    if (a) return { airport: a, kind: 'raw', cell, excerpt: excerpt(t, title.index) }
  }
  const re = new RegExp(`(${KR})\\s*(?:국제)?\\s*공항[^.\\n]{0,28}`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(t))) {
    const seg = m[0]
    if (!DIRECTIVE.test(seg)) continue
    if (/도착|입국|해산/.test(seg) && !/(출발|미팅|집결|카운터|출국)/.test(seg.replace(/도착|입국|해산/g, ''))) continue
    const a = airportOfKoreanText(m[1]!)
    if (a) return { airport: a, kind: 'raw', cell, excerpt: excerpt(t, m.index) }
  }
  return null
}

export function deriveDepartureFromRawCells(
  cells: ReadonlyArray<RawCell>,
  ctx: { title?: string | null; scheduleDays?: ReadonlyArray<{ day?: unknown; title?: unknown; routeText?: unknown; description?: unknown }> | null; airline?: string | null },
): DepartureRawHit | null {
  const all: RawCell[] = []
  for (const c of cells) if (c && typeof c.text === 'string' && c.text.trim()) all.push({ cell: c.cell, text: c.text })
  if (ctx.title) all.push({ cell: 'Product.title', text: ctx.title })
  // 1) 항공 구간 칸
  for (const c of all.filter((x) => FLIGHT_CELL.test(x.cell))) {
    const h = fromRouteText(c.cell, c.text)
    if (h) return h
  }
  // 가는편 출발공항 칸(문자열이 공항 이름·코드뿐)
  for (const c of all.filter((x) => /legdep|outbound.*(depart|airport)|departureairport/i.test(x.cell))) {
    const a = airportOfKoreanText(c.text.trim())
    if (a && c.text.trim().length <= 24) return { airport: a, kind: 'raw', cell: c.cell, excerpt: c.text.trim() }
  }
  // 2) 집결·출발 안내 칸, 제목, 일차1·2 원문
  const dayCells: RawCell[] = (ctx.scheduleDays ?? [])
    .filter((d) => Number(d.day) === 1 || Number(d.day) === 2)
    .flatMap((d) => [
      { cell: `Product.schedule[day${Number(d.day)}].description`, text: String(d.description ?? '') },
      { cell: `Product.schedule[day${Number(d.day)}].title`, text: String(d.title ?? '') },
      { cell: `Product.schedule[day${Number(d.day)}].routeText`, text: String(d.routeText ?? '') },
    ])
  const ordered = [...all.filter((x) => !FLIGHT_CELL.test(x.cell)), ...dayCells]
  for (const c of ordered) {
    const h = fromSentences(c.cell, c.text)
    if (h) return h
  }
  // 3) 기본 규칙: 한국 공항·지방출발 표기가 어디에도 없을 때(위 1·2가 못 찾음) 항공편 단서가 있으면 인천(메인)
  const flightClue = [...all, ...dayCells].find((c) => FLIGHT_NO.test(c.text) && /편|항공|출발|→|공항/.test(c.text))
  const airlineClue = ctx.airline && ctx.airline.trim() ? { cell: 'Product.airline', text: ctx.airline.trim() } : null
  const clue = flightClue ? { cell: flightClue.cell, text: flightClue.text.match(FLIGHT_NO)?.[0] ?? flightClue.text.slice(0, 40) } : airlineClue
  if (clue) return { airport: 'incheon', kind: 'default-rule', cell: clue.cell, excerpt: clue.text.slice(0, 60) }
  return null
}

const SS_STRING_KEYS = ['routeRaw', 'flightRaw', 'outboundFlightNo', 'departureSegmentText', 'departureDateTimeRaw', 'meetingInfoRaw', 'meetingPlaceRaw', 'meetingFallbackText', 'meetingNoticeRaw']

/** rawMeta.structuredSignals 에서 출발공항 근거가 될 칸만 문자열로 펼친다 */
export function rawCellsFromStructuredSignals(ss: unknown): RawCell[] {
  if (!ss || typeof ss !== 'object') return []
  const o = ss as Record<string, unknown>
  const out: RawCell[] = []
  for (const k of SS_STRING_KEYS) if (typeof o[k] === 'string' && (o[k] as string).trim()) out.push({ cell: `rawMeta.structuredSignals.${k}`, text: o[k] as string })
  const fs = o.flightStructured as { outbound?: Record<string, unknown> | null } | null | undefined
  const ob = fs?.outbound
  if (ob) {
    for (const k of ['departureAirport', 'departureAirportCode']) if (typeof ob[k] === 'string' && (ob[k] as string).trim()) out.push({ cell: `rawMeta.structuredSignals.flightStructured.outbound.${k}`, text: ob[k] as string })
  }
  const mc = (o.flightManualCorrection as { outbound?: { final?: Record<string, unknown> | null; auto?: Record<string, unknown> | null } | null } | null | undefined)?.outbound
  for (const part of ['final', 'auto'] as const) {
    const v = mc?.[part]?.departureAirport
    if (typeof v === 'string' && v.trim()) out.push({ cell: `rawMeta.structuredSignals.flightManualCorrection.outbound.${part}.departureAirport`, text: v })
  }
  if (o.meetingOperatorFinal && typeof o.meetingOperatorFinal === 'object') out.push({ cell: 'rawMeta.structuredSignals.meetingOperatorFinal', text: JSON.stringify(o.meetingOperatorFinal) })
  return out
}

/** 등록 확인 때 공급사 파서 결과(parsed)·본문에서 같은 종류의 칸을 모은다(공급사마다 이름이 다른 문자열 칸 중 아는 이름만) */
export function rawCellsFromRegisterParsed(parsed: unknown): RawCell[] {
  if (!parsed || typeof parsed !== 'object') return []
  const o = parsed as Record<string, unknown>
  const out: RawCell[] = []
  for (const k of [...SS_STRING_KEYS, 'flightSummary', 'departureAirport', 'meetingPoint', 'boardingPlace', 'transportSegmentRaw', 'flightText']) {
    const v = o[k]
    if (typeof v === 'string' && v.trim()) out.push({ cell: `parsed.${k}`, text: v })
  }
  return out
}
