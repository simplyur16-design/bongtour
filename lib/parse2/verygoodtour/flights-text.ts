/**
 * parse2 참좋은 — 상세 페이지 원문(본문 텍스트)에서 항공 읽기.
 * 1) 요약 블록 '한국출발 YYYY.MM.DD (요일) HH:MM {공항} 출발 YYYY.MM.DD (요일) HH:MM {공항} 도착 한국도착 …' → 가는·오는 시각·공항.
 * 2) 편명: 기존 lib/flight-parser-verygoodtour.ts 가 읽는 '항공 구간' 블록에 편명이 없는 상품이 많다(2026-12-06 대기 59건 중 28).
 *    실제 원문은 일정 본문에 있다 — '[제주항공 7C2401편] 인천 - 비엔티엔', '[TW105 대구국제공항 출발]', 'ZE351 11:00 대구국제공항 출발',
 *    '[KE005/21:00] 인천 공항 출발', '출발편 BX9631 부산 09:05'. 편명 앞뒤 80자 안에 요약 블록의 출발 공항 이름 + '출발'이 있는 것을 고른다.
 * 3) 배편 상품(부산항 국제여객터미널 등)은 편명이 없고 SHIP_TRANSPORT.
 */
export type VgSummaryLeg = { depDate: string; depTime: string; depAirport: string; arrDate: string; arrTime: string; arrAirport: string }
export type VgSummary = { out: VgSummaryLeg; back: VgSummaryLeg }

const D = String.raw`(\d{4})\.(\d{2})\.(\d{2})\s*\([^)]*\)\s*(\d{1,2}:\d{2})`
const LEG_RE = new RegExp(String.raw`${D}\s*(.+?)\s*출발\s*${D}\s*(.+?)\s*도착`)

function leg(m: RegExpMatchArray): VgSummaryLeg {
  return {
    depDate: `${m[1]}-${m[2]}-${m[3]}`,
    depTime: m[4].padStart(5, '0'),
    depAirport: m[5].trim(),
    arrDate: `${m[6]}-${m[7]}-${m[8]}`,
    arrTime: m[9].padStart(5, '0'),
    arrAirport: m[10].trim(),
  }
}

export function parseVerygoodSummaryFlights(text: string): VgSummary | null {
  const i = text.indexOf('한국출발')
  const j = text.indexOf('한국도착', i + 1)
  if (i < 0 || j < 0) return null
  const a = text.slice(i + 4, j).match(LEG_RE)
  const b = text.slice(j + 4, j + 400).match(LEG_RE)
  if (!a || !b) return null
  return { out: leg(a), back: leg(b) }
}

const TOKEN_RE = /(?<![A-Za-z0-9])((?:[A-Z]{2}|[A-Z][0-9]|[0-9][A-Z]))\s?(\d{2,4})(?![0-9])/g
/** 편명이 아닌 것: 시각(AM/PM 11), 금액(US30$), 기종(A380·B777), 상품코드 조각 */
function isFlightToken(text: string, idx: number, code: string, num: string): boolean {
  if (/^(AM|PM)$/.test(code)) return false
  if (code === 'US' && /^\d{2,3}\s*\$/.test(text.slice(idx + code.length).trimStart())) return false
  if (/^(A3|B7|A2|B3)$/.test(code) && /에어버스|보잉|기종|A3\d\d|B7\d\d/.test(text.slice(Math.max(0, idx - 12), idx + 8))) return false
  const before = text.slice(Math.max(0, idx - 3), idx)
  if (/[A-Z]{1,3}$/.test(before) || /-$/.test(before)) return false // 상품코드 AGP9523-… 조각
  if (num.length < 2) return false
  return true
}

export type VgToken = { no: string; idx: number; ctx: string }
export function verygoodFlightTokens(text: string): VgToken[] {
  const out: VgToken[] = []
  for (const m of text.matchAll(TOKEN_RE)) {
    const idx = m.index ?? 0
    if (!isFlightToken(text, idx, m[1], m[2])) continue
    out.push({ no: `${m[1]}${m[2]}`, idx, ctx: text.slice(Math.max(0, idx - 80), idx + 80) })
  }
  return out
}

const SHIP_RE = /국제여객터미널|여객선|페리|쾌속선|스타라인|미래고속|팬스타|뉴카멜리아|니나호|오션플라워/

/** 공항 이름 첫 낱말(‘나트랑 깜라인 국제공항’ → ‘나트랑’, ‘반다르 세리 베가완’ → ‘반다르’) */
const head = (s: string) => s.replace(/국제공항|공항/g, ' ').trim().split(/\s+/)[0] ?? ''

/**
 * 편명이 어느 쪽 출발편인지: 편명 뒤 60자 안에 먼저 나오는 요약 블록 출발 도시(가는편 출발지·오는편 출발지)로 정하고,
 * 뒤에 없으면 앞 80자 안에서 편명에 가장 가까운 도시로 정한다. 둘 다 없으면 현지 연결편 등으로 보고 고르지 않는다.
 */
export function tokenSide(text: string, idx: number, outCity: string, backCity: string): 'out' | 'back' | null {
  if (!outCity || !backCity || outCity === backCity) return null
  const post = text.slice(idx, idx + 60)
  const po = post.indexOf(outCity)
  const pb = post.indexOf(backCity)
  if (po >= 0 || pb >= 0) return pb < 0 || (po >= 0 && po < pb) ? 'out' : 'back'
  const pre = text.slice(Math.max(0, idx - 80), idx)
  const qo = pre.lastIndexOf(outCity)
  const qb = pre.lastIndexOf(backCity)
  if (qo < 0 && qb < 0) return null
  return qo > qb ? 'out' : 'back'
}

export type VgTextFlights = {
  summary: VgSummary | null
  outNo: string | null
  backNo: string | null
  tokens: string[]
  ship: boolean
}

const DAY_HEAD_RE = /(\d{1,2})일차\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/g
export type VgDayHead = { day: number; date: string; idx: number }
/** 일정 본문 일차 머리 'N일차 YYYY년 MM월 DD일' 위치 */
export function verygoodDayHeads(text: string): VgDayHead[] {
  const out: VgDayHead[] = []
  for (const m of text.matchAll(DAY_HEAD_RE))
    out.push({ day: Number(m[1]), date: `${m[2]}-${m[3].padStart(2, '0')}-${m[4].padStart(2, '0')}`, idx: m.index ?? 0 })
  return out
}

function prevYmd(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** 중국 고속열차(D1820·G123 등) — 앞뒤에 열차 문맥이면 편명 아님 (CPP9357 '14:13 D1881 계림출발 … 고속열차 이용') */
function isTrainToken(text: string, idx: number): boolean {
  return /열차|기차|고속철|역으로/.test(text.slice(Math.max(0, idx - 25), idx + 45))
}

/**
 * 편명 방향: 1) 편명이 들어 있는 일차의 날짜가 요약 블록 가는편 출발일이면 가는편, 오는편 출발일이면 오는편,
 * 둘 다 아니면 현지 연결편으로 보고 고르지 않는다(CPP9357 2일차 열차·현지 이동).
 *    자정 넘어 출발하는 편은 일차 날짜가 하루 어긋나므로 마지막 일차 → 오는편, 1일차 → 가는편.
 * 2) 일차 머리 앞(안내 문단)이거나 가는·오는 출발일이 같으면 tokenSide(공항 도시 거리)로 정한다.
 * 기존 lib/verygoodtour-register-api-detail.ts 는 첫 편명을 가는편으로 둬 CPP4007-2611268L6 오는편 DR5039 를 가는편으로 저장했다.
 */
export function verygoodTokenSideByDay(
  text: string,
  idx: number,
  summary: VgSummary,
  heads: VgDayHead[],
): 'out' | 'back' | null {
  // 0) 기존 규칙 이식(lib/verygoodtour-register-api-detail.ts enrichVerygoodFlightNosFromScheduleText): 편명 앞뒤에 요약 블록 출발 시각이 붙어 있으면 그 편
  const near = text.slice(Math.max(0, idx - 16), idx + 24)
  const tOut = near.includes(summary.out.depTime) || near.includes(summary.out.depTime.replace(/^0/, ''))
  const tBack = near.includes(summary.back.depTime) || near.includes(summary.back.depTime.replace(/^0/, ''))
  if (tOut !== tBack) return tOut ? 'out' : 'back'
  const h = heads.filter((x) => x.idx <= idx).pop()
  if (h && summary.out.depDate !== summary.back.depDate) {
    if (h.date === summary.out.depDate) return 'out'
    if (h.date === summary.back.depDate) return 'back'
    // 자정 넘어 출발(오는편 00:35 등)은 전날 일차에 '공항으로 이동 후 출국수속 [TW038]'로 적힌다(TPPT101 4일차 12/20 → 12/21 00:35 출발)
    if (summary.back.depTime < '06:00' && h.date === prevYmd(summary.back.depDate)) return 'back'
    if (summary.out.depTime < '06:00' && h.date === prevYmd(summary.out.depDate)) return 'out'
    const lastDay = Math.max(...heads.map((x) => x.day))
    if (h.day === lastDay) return 'back'
    if (h.day === 1) return 'out'
    return null
  }
  return tokenSide(text, idx, head(summary.out.depAirport), head(summary.back.depAirport))
}

export function parseVerygoodFlightsFromText(text: string): VgTextFlights {
  const summary = parseVerygoodSummaryFlights(text)
  const toks = verygoodFlightTokens(text).filter((t) => !isTrainToken(text, t.idx))
  const tokens = [...new Set(toks.map((t) => t.no))]
  const ship = !tokens.length && SHIP_RE.test(text)
  let outNo: string | null = null
  let backNo: string | null = null
  if (summary && toks.length) {
    const heads = verygoodDayHeads(text)
    const sides = toks.map((t) => ({ t, side: verygoodTokenSideByDay(text, t.idx, summary, heads) }))
    outNo = sides.find((x) => x.side === 'out')?.t.no ?? null
    const backs = sides.filter((x) => x.side === 'back' && x.t.no !== outNo)
    backNo = backs.length ? backs[backs.length - 1].t.no : null
  }
  return { summary, outNo, backNo, tokens, ship }
}
