/**
 * parse2 참좋은여행 내용 칸 — 저장된 상세 페이지 본문 전체 텍스트(rawMeta.structuredSignals.flightStructured.rawFlightLines[1])만 읽는다.
 * 공급사·DB 요청 없음, 공급사 사진 주소는 읽지도 저장하지도 않는다. 칸 목록·옛 코드 file:line 은 docs/parse2-verygoodtour-field-list-1207.md.
 *
 * 본문 구조(stripHtmlToText 로 공백이 한 칸으로 합쳐진 텍스트, lib/verygoodtour-register-api-detail.ts:15):
 *  - 일차:  `N일차 YYYY년 MM월 DD일 (요) {경로 A-B-C} [지도보기] 내용 전체 열기 {본문} … 호텔 {이름} 식사 조식 X 중식 Y 석식 Z`
 *  - 포함·불포함: `포함사항 불포함사항 1. … 2. … 1. … 2. … 상품평점` (번호가 다시 1 로 돌아오는 곳부터 불포함)
 *  - 선택관광: `선택관광리스트 번호 선택 관광명 내용 비용 시간 … 1 {이름} {설명} 80유로 약 1시간 30분 …` / `■ 선택관광이 없습니다.`
 *  - 쇼핑:   `쇼핑횟수 총 N회 쇼핑안내리스트 구분 쇼핑항목 쇼핑장소 소요시간 현지/귀국 후 환불여부 1 … 약 40분 환불 가능 …`
 *  - 1인실:  가격 표 `* 객실 1인 1실 사용 시 : 350,000 원`
 * 텍스트는 셀 경계(탭)가 사라져 있어 선택관광 이름과 설명을 글만으로 나눌 수 없다 → 저장 optionalToursStructured 의 이름(셀 경계가 있던 raw)을 닻으로 쓴다.
 */
import { isSingleRoomSurchargeLine, type Parse2Content, type Parse2ContentDay, type Parse2OptionalTour, type Parse2SingleRoom } from '../common/content'
import { deriveStayFromCities, RECOMMENDED_MARK_RE, TRANSIT_RE, type Parse2FreeDay, type Parse2Stay } from '../common/free-day'
import { placeCountryOf } from '../common/places'
import { type Got, type RawRef, val, why } from '../common/spec'
import { HOTEL_UNDECIDED_NOTICE_RE } from '../common/stored'
import { readCurrencyFromPriceText } from '../ybtour/content'
import { readOptionalTourPriceFromPriceField } from '@/lib/parse2/common/option-price-text'

const PAGE: RawRef = { raw: 'db:rawMeta.flightStructured.rawFlightLines' }
const at = (p: string): RawRef => ({ ...PAGE, path: p })
const nz = (s: unknown): string => (typeof s === 'string' ? s.trim() : '')

export const decodeEntities = (s: string): string =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/* ───────────── 일차 구간 ───────────── */

export type VgDaySection = {
  day: number
  route: string | null
  body: string
  hotelRaw: string | null
  breakfast: string | null
  lunch: string | null
  dinner: string | null
}

const HEAD_RE = /(\d{1,2})일차\s*\d{4}년\s*\d{1,2}월\s*\d{1,2}일\s*\([^)]\)\s*/g
const DINNER = String.raw`((?:[^\s()]|\([^)]*\)|\([^\s)]*)+(?:\s*(?:또는|\+|\/)\s*(?:[^\s()]|\([^)]*\)|\([^\s)]*)+)*)`
const MEAL_TAIL_RE = new RegExp(String.raw`식사\s*조식\s+(.+?)\s+중식\s+(.+?)\s+석식\s+${DINNER}`)
/** '호텔' 뒤가 호텔 이름이 아닌 경우(이름 안의 'OR 동급' 이음말·그날 일정 줄의 '호텔 투숙 및 휴식') */
const HOTEL_NOT_NAME_RE = /^(?:OR\b|or\b|또는|\/|및|동급|급|\(|투숙|이동|휴식|체크인|내\s|조식|에서)/u

/** 식사 앞 '호텔' 표지 뒤의 이름 — 뒤에서부터 찾아, 이음말·일정 줄이 아닌 첫 '호텔 ' 뒤를 이름으로 */
export function pickHotelName(pre: string): string | null {
  const idxs = [...pre.matchAll(/(?:^|\s)호텔\s+(?=\S)/gu)]
  for (let i = idxs.length - 1; i >= 0; i--) {
    const m = idxs[i]!
    const after = pre.slice((m.index ?? 0) + m[0].length)
    if (HOTEL_NOT_NAME_RE.test(after)) continue
    const name = after.trim()
    return name || null
  }
  return null
}

export function verygoodDaySections(textRaw: string): VgDaySection[] {
  const text = decodeEntities(textRaw).replace(/\s+/g, ' ')
  const heads = [...text.matchAll(HEAD_RE)]
  const out: VgDaySection[] = []
  heads.forEach((h, i) => {
    const day = Number(h[1])
    if (out.some((x) => x.day === day)) return
    const start = (h.index ?? 0) + h[0].length
    const end = i + 1 < heads.length ? (heads[i + 1]!.index ?? text.length) : text.length
    let seg = text.slice(start, end)
    const m = MEAL_TAIL_RE.exec(seg)
    let pre = seg
    let breakfast: string | null = null
    let lunch: string | null = null
    let dinner: string | null = null
    if (m) {
      breakfast = m[1]!.trim()
      lunch = m[2]!.trim()
      dinner = m[3]!.trim()
      pre = seg.slice(0, m.index)
      seg = seg.slice(0, m.index + m[0].length) // 마지막 일차가 페이지 끝(약관·후기)까지 번지지 않게 식사 줄에서 끊는다
    } else if (i + 1 >= heads.length) seg = seg.slice(0, 3000)
    const r = /^(.*?)\s*(?:지도보기\s*)?내용\s*전체\s*열기\s*(.*)$/u.exec(pre)
    const route = r ? r[1]!.replace(/\s*지도보기$/u, '').trim() || null : null
    const bodyAll = r ? r[2]! : pre
    out.push({ day, route, body: bodyAll.trim(), hotelRaw: m ? pickHotelName(pre) : null, breakfast, lunch, dinner })
  })
  return out
}

/* ───────────── 자유일정·머무는 도시 ───────────── */

/**
 * 참좋은 자유일정 판정 — 공통 FREE_TIME_RE 는 '자유여행 서류 전달 안내'·'자유시간 식중독 예방 안내'·'자유의 상징'·'자유롭게' 같은 안내 카드/관용구와
 * '석식 후 체크인 및 자유시간'·'인솔자 동행 없이 개별 자유시간'(관광 중 잠깐) 에 걸려 자유일이 아닌 날을 자유일로 만든다(저장 원문 5개 샘플에서 확인).
 * 그래서 참좋은은 '그날의 일정이 자유'를 말하는 문구만 읽는다: 전일·종일 자유 / 조식 후 자유일정(시간) / 호텔 내 자유시간 / 자유일정 → 전일,
 * 반나절·오전·오후·저녁 자유(일정·시간) → 일부. 환승·이동일의 일부 자유는 자유일에서 뺀다(common/free-day.ts 와 같은 규칙).
 */
export const VG_FULL_FREE_RE = /(?:전일|종일|온종일|하루)\s*자유|조식\s*후\s*(?:호텔\s*내\s*)?자유\s*(?:일정|시간)|호텔\s*내\s*자유\s*시간|자유\s*일정/u
export const VG_PARTIAL_FREE_RE = /(?:반나절|오전|오후|저녁)\s*(?:은\s*|에\s*)?자유\s*(?:일정|시간)?|자유\s*(?:일정|시간)\s*\(?\s*(?:오전|오후)/u

export function verygoodFreeDay(s: Pick<VgDaySection, 'route' | 'body'>): Parse2FreeDay {
  const body = s.body
  const snip = (re: RegExp) => {
    const m = re.exec(body)
    return m ? body.slice(Math.max(0, (m.index ?? 0) - 10), (m.index ?? 0) + 70) : null
  }
  const partial = VG_PARTIAL_FREE_RE.test(body)
  const full = VG_FULL_FREE_RE.test(body)
  if (partial || full) {
    const scope: 'full' | 'partial' = partial && !/조식\s*후\s*(?:호텔\s*내\s*)?자유\s*(?:일정|시간)|(?:전일|종일|하루)\s*자유/u.test(body) ? 'partial' : 'full'
    const evidence = snip(scope === 'partial' ? VG_PARTIAL_FREE_RE : VG_FULL_FREE_RE)
    if (scope === 'partial' && TRANSIT_RE.test(`${s.route ?? ''} ${body}`)) return { isFree: false, scope: null, basis: 'body', evidence, excludedTransit: true }
    return { isFree: true, scope, basis: 'body', evidence }
  }
  if (RECOMMENDED_MARK_RE.test(body)) return { isFree: true, scope: 'full', basis: 'recommended_mark', evidence: snip(RECOMMENDED_MARK_RE) }
  return { isFree: false, scope: null, basis: null, evidence: null }
}

export function verygoodStay(s: Pick<VgDaySection, 'route' | 'hotelRaw'>, isLastDay: boolean): Parse2Stay {
  // 참좋은 경로는 '나트랑-인천'(공백 없는 하이픈) — 공통 함수는 ' - ' 구분이라 맞춰 넘긴다
  const S0: RawRef = at('일차 호텔 줄')
  // 기내박(밤 비행)인 날은 경로 끝 도시가 도착지여도 그날 밤은 비행기 안이라 머무는 도시가 없다
  if (!isLastDay && /기내\s*박/u.test(String(s.hotelRaw ?? ''))) return { city: why('NOT_IN_RAW', '기내박 — 그날 머무는 도시 없음', S0), country: why('NOT_IN_RAW', '기내박', S0) }
  const toks = String(s.route ?? '').split('-').map((x) => x.trim()).filter(Boolean)
  const g = deriveStayFromCities(toks.join(' - '), s.hotelRaw, isLastDay)
  const S: RawRef = at('일차 경로')
  return {
    city: 'value' in g.city ? val(g.city.value, S) : g.city,
    country: g.country,
  }
}

/* ───────────── 포함·불포함 ───────────── */

/** '1. a 2. b 1. c 2. d' → [[a,b],[c,d]] — 번호가 순서대로 이어질 때만 항목 시작으로 본다('2인 1실' 같은 숫자는 안 끊김) */
export function splitNumberedGroups(block: string): string[][] {
  const re = /(?:^|\s)(\d{1,2})\.?\s+(?=[^\d\s])/gu
  const marks: { n: number; start: number; end: number }[] = []
  let last = 0
  for (const m of block.matchAll(re)) {
    const n = Number(m[1])
    if (n === last + 1 || n === 1) {
      marks.push({ n, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length })
      last = n
    }
  }
  const groups: string[][] = []
  marks.forEach((m, i) => {
    const item = block.slice(m.end, i + 1 < marks.length ? marks[i + 1]!.start : block.length).trim()
    if (m.n === 1) groups.push([])
    if (item) groups[groups.length - 1]!.push(item)
  })
  return groups
}

export function verygoodIncludedExcluded(textRaw: string): { included: string[]; excluded: string[]; found: boolean } {
  const text = decodeEntities(textRaw).replace(/\s+/g, ' ')
  const m = /포함사항\s*불포함사항\s*(.+?)\s*상품평점/u.exec(text)
  if (!m) return { included: [], excluded: [], found: false }
  const g = splitNumberedGroups(m[1]!)
  return { included: g[0] ?? [], excluded: g[1] ?? [], found: true }
}

const KRW_RE = /객실\s*1인\s*1실\s*사용\s*시\s*:?\s*(\d{1,3}(?:,\d{3})+|\d{4,})\s*원/u

function singleRoom(text: string, inc: string[], exc: string[]): Parse2SingleRoom {
  const m = KRW_RE.exec(text)
  const wrong = inc.filter(isSingleRoomSurchargeLine).length
  const inExcluded = exc.some(isSingleRoomSurchargeLine)
  if (m) return { surcharge: val({ amount: Number(m[1]!.replace(/,/g, '')), currency: 'KRW', raw: m[0] }, at('상품가격 표 1인 1실 사용 시')), inExcluded, includedWrongLines: wrong }
  const w = /.{0,25}1인실\s*사용[^.]{0,40}(?:추가|별도)[^.]{0,20}/u.exec(text)
  return {
    surcharge: w ? why('AMBIGUOUS_IN_RAW', `금액 없이 안내만: '${w[0].trim()}'`, PAGE) : why('NOT_IN_RAW', '원문에 1인실 사용 금액 없음', PAGE),
    inExcluded,
    includedWrongLines: wrong,
  }
}

/* ───────────── 선택관광·쇼핑 ───────────── */

export type StoredOptRow = { name?: string | null; raw?: string | null; adultPrice?: number | null; currency?: string | null; priceText?: string | null }

const COST_UNIT = String.raw`(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(유로|달러|엔|위안|바트|원|\$|USD|EUR|AUD|JPY|CNY|THB)`
/** 통화 기호가 금액 앞에 오는 비용 칸('$20/인'·'USD 30') — 12/12 저장 원문 49개 상품에서 이 모양을 못 읽어 금액이 빠졌다 */
const COST_UNIT_PREFIX = String.raw`(\$|USD|EUR|AUD|JPY|CNY|THB|€)\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)`
/** 비용 칸 바로 뒤에 소요시간('약 1시간 30분'·'1시간')이 오는 곳 — 설명 글 속의 숫자·시간과 구분한다 */
const COST_DUR_RE = new RegExp(String.raw`(?:${COST_UNIT}|${COST_UNIT_PREFIX})(?:\s*\/\s*(?:1\s*)?(?:인|명))?\s+(?:약\s*)?\d+\s*(?:분|시간)`, 'gu')
const DURATION_RE = /약\s*\d+\s*(?:분|시간)|\d+\s*(?:분|시간)/u

function optionalTours(text: string, stored: StoredOptRow[]): Parse2Content['optionalTours'] {
  const none = /선택관광이\s*없습니다/u.test(text)
  const sec = /선택관광리스트\s*번호\s*선택\s*관광명\s*내용\s*비용\s*시간\s*미참가시\s*대기일정\s*대기장소\s*동행여부\s*(.*?)\s*(?:쇼핑횟수|쇼핑안내리스트|고객상품평|$)/u.exec(text)
  if (!sec) {
    return { count: why<number>('NOT_IN_RAW', none ? '원문 「선택관광이 없습니다」' : '원문에 선택관광 목록도 「없습니다」 문구도 없음(안내문만)', PAGE), rows: [] }
  }
  const body = sec[1]!
  const marks: { n: number; start: number; end: number }[] = []
  let last = 0
  for (const m of body.matchAll(/(?:^|\s)(\d{1,2})\s+(?=\S)/gu)) {
    const n = Number(m[1])
    if (n === last + 1) {
      marks.push({ n, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length })
      last = n
    }
  }
  const rows: Parse2OptionalTour[] = marks.map((mk, i) => {
    const R = at(`선택관광 ${mk.n}번`)
    const row = body.slice(mk.end, i + 1 < marks.length ? marks[i + 1]!.start : body.length).trim()
    const cds = [...row.matchAll(COST_DUR_RE)]
    const cd = cds[cds.length - 1]
    const dur = cd ? null : DURATION_RE.exec(row)
    const head = cd ? row.slice(0, cd.index) : dur ? row.slice(0, dur.index) : row
    const c = cd ?? null
    const norm = (s: string) => s.replace(/\s+/g, '')
    const anchor = stored.map((s) => nz(s.name)).find((nm) => nm && norm(row).startsWith(norm(nm)))
    const name = anchor ?? head.slice(0, 40).trim()
    const cNum = c ? (c[1] ?? c[4])! : ''
    const cUnit = c ? (c[2] ?? c[3])! : ''
    const amount = c ? Number(cNum.replace(/,/g, '')) : null
    const currency = c ? readCurrencyFromPriceText(cUnit) ?? (cUnit === '원' ? 'KRW' : null) : null
    const costText = c ? `${cNum}${cUnit}` : ''
    const st = stored.find((s) => nz(s.name) === name)
    const mismatches: string[] = []
    if (st && currency && nz(st.currency) && nz(st.currency) !== currency) mismatches.push(`저장 통화 '${nz(st.currency)}' ≠ 원문 '${costText}'(${currency})`)
    if (st && amount != null && typeof st.adultPrice === 'number' && st.adultPrice !== amount) mismatches.push(`저장 금액 ${st.adultPrice} ≠ 원문 ${amount}`)
    // 페이지 글에서 비용을 못 읽었으면(소요시간이 '2~30분'·'강습 포함'·'(8인)' 등으로 비용 칸 뒤에 바로 안 붙음) 저장 행의 원문 칸(탭으로 나뉜 '번호·이름·내용·비용·시간')의 비용 칸을 글자 그대로 읽는다
    if (amount == null && st) {
      const cells = nz(st.raw).split('\t').map((x) => x.trim())
      const costCell = cells.length >= 5 ? cells[3]! : nz(st.priceText)
      const tp = readOptionalTourPriceFromPriceField(costCell)
      const bare = !tp && /^\d{1,3}(?:,\d{3})+$|^\d+$/.test(costCell) ? Number(costCell.replace(/,/g, '')) : null
      if (tp || bare) {
        const RS: RawRef = { raw: 'db:Product.optionalToursStructured', path: `row(name=${name}).raw 비용 칸` }
        return {
          name,
          adult: val(tp ? tp.amount : bare!, RS),
          child: why('NOT_IN_RAW', '원문 선택관광 표에 아동 금액 칸 없음(성인 비용 한 칸)', RS),
          currency: tp?.currency ? val(tp.currency, RS) : why('AMBIGUOUS_IN_RAW', `비용 칸 '${costCell}' 로는 통화를 정할 수 없음`, RS),
          priceText: costCell,
        }
      }
    }
    return {
      name,
      adult: amount != null ? val(amount, R) : why('NOT_IN_RAW', '비용 칸에 금액 없음', R),
      child: why('NOT_IN_RAW', '원문 선택관광 표에 아동 금액 칸 없음(성인 비용 한 칸)', R),
      currency: currency ? val(currency, R) : c ? why('AMBIGUOUS_IN_RAW', `통화 문구 '${cUnit}' 로는 통화를 정할 수 없음`, R) : why('NOT_IN_RAW', '비용 칸에 통화 없음', R),
      ...(anchor ? {} : { storedMismatch: '이름·설명 경계가 글만으로는 불분명해 앞 40자를 이름으로 둠(저장 이름 닻 없음)' }),
      ...(mismatches.length ? { storedMismatch: mismatches.join('; ') } : {}),
    }
  })
  return { count: rows.length ? val(rows.length, at('선택관광리스트')) : why('NOT_IN_RAW', '목록 머리만 있고 행 없음', PAGE), rows }
}

/** 저장 선택관광 행 중 선택관광이 아닌 것(쇼핑 안내 줄이 선택관광으로 저장된 옛 코드 버그: lib/verygoodtour-register-api-detail.ts 의 선택관광 표 파서가 쇼핑 문구도 행으로 읽음) */
export function storedOptionalJunk(stored: StoredOptRow[]): string[] {
  return stored.map((x) => nz(x.name) || nz(x.raw)).filter((n) => /^[▶▷■●]?\s*쇼핑\s*센터|쇼핑\s*\d*\s*회|쇼핑\s*안내/u.test(n))
}

const GENERIC_PLACE_RE = /^(?:샵|센터|면세점|매장|시내|현지|시내현지|쇼핑센터|휴게소)$/u

export function splitShoppingRow(prefix: string): { item: string; place: string | null } {
  const toks = prefix.split(/\s+/).filter(Boolean)
  if (toks.length < 2) return { item: prefix.trim(), place: null }
  let i = toks.length
  const isPlace = (t: string) => GENERIC_PLACE_RE.test(t) || !!placeCountryOf(t) || /^(?:오스트리아|헝가리|체코|크로아티아|일본|중국|태국|베트남|필리핀|한국|독일|프랑스|이탈리아|스위스|스페인)$/u.test(t)
  while (i > 1) {
    const t = toks[i - 1]!
    if (isPlace(t) || (t === '또는' && i - 2 >= 1 && isPlace(toks[i - 2]!))) i--
    else break
  }
  if (i === toks.length) i = toks.length - 1 // 닻 없음: 마지막 토큰 한 개를 장소로
  const placeToks = toks.slice(i)
  if (placeToks.length && placeToks.every((t) => GENERIC_PLACE_RE.test(t)) && i > 1) i-- // '라텍스 라텍스 샵' → 품목 '라텍스' 장소 '라텍스 샵'
  return { item: toks.slice(0, i).join(' '), place: toks.slice(i).join(' ') || null }
}

function shopping(text: string): Parse2Content['shopping'] {
  const m = /쇼핑횟수\s*총\s*(\d+)\s*회\s*쇼핑안내리스트\s*구분\s*쇼핑항목\s*쇼핑장소\s*소요시간\s*현지\/귀국\s*후\s*환불여부\s*(.*?)\s*(?:이\s*상품은|여행상품은|▶\s*쇼핑센터|고객상품평|\d\.\s*구입하신|$)/u.exec(text)
  if (!m) {
    const no = /쇼핑\s*(?:없음|없습니다)|노\s*쇼핑/u.test(text)
    return { count: why<number>('NOT_IN_RAW', no ? '원문 쇼핑 없음 문구' : '원문에 쇼핑횟수·쇼핑안내리스트 없음', PAGE), items: why('NOT_IN_RAW', '쇼핑 목록 없음', PAGE), places: why('NOT_IN_RAW', '쇼핑 목록 없음', PAGE) }
  }
  const count = Number(m[1])
  const rows = m[2]!
  const marks: { n: number; start: number; end: number }[] = []
  let last = 0
  for (const x of rows.matchAll(/(?:^|\s)(\d{1,2})\s+(?=\S)/gu)) {
    const n = Number(x[1])
    if (n === last + 1) {
      marks.push({ n, start: x.index ?? 0, end: (x.index ?? 0) + x[0].length })
      last = n
    }
  }
  const items: string[] = []
  const places: string[] = []
  const prefixes: string[] = []
  marks.forEach((mk, i) => {
    const row = rows.slice(mk.end, i + 1 < marks.length ? marks[i + 1]!.start : rows.length).trim()
    const d = DURATION_RE.exec(row)
    if (d) prefixes.push(row.slice(0, d.index).trim())
  })
  // 모든 행이 같은 장소로 끝나면('이도백하 또는 연길') 그 공통 끝말이 장소다 — 행마다 품목/장소 경계를 글로만 짐작하지 않는다
  const sufTok = prefixes.map((x) => x.split(/\s+/))
  let common = 0
  if (sufTok.length >= 2) {
    while (sufTok.every((t) => t.length - common > 1) && sufTok.every((t) => t[t.length - 1 - common] === sufTok[0]![sufTok[0]!.length - 1 - common])) common++
  }
  for (const pre of prefixes) {
    if (common > 0) {
      const t = pre.split(/\s+/)
      items.push(t.slice(0, t.length - common).join(' '))
      places.push(t.slice(t.length - common).join(' '))
      continue
    }
    const sp = splitShoppingRow(pre)
    if (sp.item) items.push(sp.item)
    if (sp.place) places.push(sp.place)
  }
  const S = at('쇼핑안내리스트')
  return {
    count: val(count, at('쇼핑횟수')),
    items: items.length ? val(items, S) : why('RAW_HAS_VALUE_PARSED_EMPTY', `쇼핑 ${count}회인데 행을 못 읽음`, S),
    places: places.length ? val([...new Set(places)], S) : why('NOT_IN_RAW', '행에 장소 없음', S),
  }
}

/* ───────────── 안내 칸(미팅·최소 인원·인솔자·예약·아동·유의·핵심) ───────────── */

const clipText = (t: string, n: number): string => {
  const x = t.split(/\s*선택관광\s*안내\s*쇼핑\s*안내/u)[0]!.replace(/\s+/g, ' ').trim()
  return x.length <= n ? x : x.slice(0, n).replace(/\s+\S*$/u, '').trim()
}

const DAY_MEET_RE = /미팅\s*시간\s*:\s*(.+?)\s+미팅\s*장소\s*:\s*(.+?)(?=\s+"|\s+미팅\s*피\s*켓|\s+담\s*당|\s+인\s*솔\s*자|\s+연락처|\s+현지\s*피켓|$)/u
const HDR_MEET_RE = /미팅\s*장소\s+(.+?)\s+미팅\s*장소\s*보기/u
const MIN_DEP_RE = /최소\s*출발\s*인원(?:은|이)?\s*(\d+)\s*명(?:\s*이상)?(?:\s*~\s*(\d+)\s*명\s*이하)?/u
const NO_LEADER_RE = /[^.]{0,30}인솔자(?:는|가)?\s*동반하지\s*않습니다/u
const LEADER_RE = /인솔자\s*전\s*일정\s*(?:\([^)]{0,30}\)\s*)?동행|가이드\s*동행\s*\(\*[^)]{1,20}\)/u

/**
 * 상품 핵심 포인트 'POINT 1 … POINT N' 블록(12/12 DB 저장 페이지 글 165개 중 92개 — '추천 포인트' 머리는 3개뿐이라 나머지가 빠졌다).
 * POINT 1 부터 번호가 이어지는 머리만 따라가고, 마지막 POINT 뒤 안내(※·참고 사항·항 공·N일차·&hearts;·POINT 아닌 ■) 앞까지 글자 그대로 둔다(끝 표시가 없으면 마지막 POINT 뒤 600자).
 */
export function verygoodPointBlock(textRaw: string): string | null {
  const t = textRaw.replace(/\s+/g, ' ')
  const heads: number[] = []
  for (const m of t.matchAll(/(?:상품\s*CHECK\s*)?POINT\s*(\d+)/gu)) {
    const n = Number(m[1])
    const at0 = m.index ?? 0
    if (n === heads.length + 1 && (heads.length === 0 || at0 - heads[heads.length - 1]! < 1500)) heads.push(at0)
    else if (heads.length > 0 && n <= heads.length) break
  }
  if (heads.length === 0) return null
  const last = heads[heads.length - 1]!
  const tail = t.slice(last + 6)
  const end = /\s(?:※|참고\s*사항|항\s*공\s|\d+\s*일차\s|&hearts;|♥)|\s■(?!\s*POINT)/u.exec(tail)
  const stop = end ? last + 6 + end.index : Math.min(t.length, last + 600)
  return t.slice(heads[0]!, stop).trim() || null
}

export function verygoodNotices(text: string, ss: Record<string, unknown>): Parse2Content['notices'] {
  const hit = (re: RegExp): RegExpExecArray | null => re.exec(text)
  const N = (d: string): Got<string> => why<string>('NOT_IN_RAW', d, PAGE)
  const day = hit(DAY_MEET_RE)
  const hdr = hit(HDR_MEET_RE)
  const dayPlace = day?.[2]?.trim()
  const meetParts = [day ? `${dayPlace} (${day[1]!.trim()})` : null, hdr && !(dayPlace ?? '').includes(hdr[1]!.trim()) ? `여정 표기: ${hdr[1]!.trim().replace(/"/g, '')}` : null].filter((x): x is string => !!x)
  const meeting: Got<string> = meetParts.length
    ? val(meetParts.join(' · '), at('일차 미팅시간·미팅장소 / 여행여정 미팅장소'))
    : /공항\s*미팅\s*(?:은\s*)?없/u.test(text)
      ? N('자유여행: 원문에 「공항 미팅 없습니다」(미팅 안내 자체가 없음)')
      : /미팅\s*(?:장소|시간)/u.test(text)
        ? why<string>('RAW_HAS_VALUE_PARSED_EMPTY', '미팅 문구가 있는데 시간·장소 형식을 못 읽음', PAGE)
        : N('원문에 미팅 안내 없음')
  const mi = hit(MIN_DEP_RE)
  const minimumDeparture: Got<string> = mi
    ? val(`최소 ${mi[1]}명${mi[2] ? ` (최대 ${mi[2]}명)` : ''}`, at('예약 시 주의사항·최소 출발 인원'))
    : N('원문 「최소 출발인원」 문구에 인원 숫자 없음(미달 시 처리 안내뿐)')
  const no = hit(NO_LEADER_RE)
  const yes = hit(LEADER_RE)
  const guideLeader: Got<string> = no ? val(no[0].trim(), at('상품 안내(인솔자 동반 여부)')) : yes ? val(yes[0].trim(), at('상품 안내(인솔자·가이드 동행)')) : N('원문에 인솔자 동반 여부 문구 없음')
  const rsv = hit(/예약\s*시\s*주의\s*사항\s*(.{0,420})/u)
  const age = hit(/■\s*아동요금\s*기준\s*(.{0,260})/u)
  const opt = hit(/\[선택관광\]\s*(.+?)(?=\s*가이드\s*및\s*인솔자가|\s*쇼핑\s*안내|$)/u)
  const shop = hit(/▶\s*쇼핑센터[^▶]*?(?=\s+(?:고객상품평|이\s*상품은|여행상품은|1\.\s*구입하신)|$)/u)
  const hl = hit(/추천\s*포인트\s*(.+?)(?=\s*(?:&radic;|√)?\s*Check\s*\d|$)/u)
  const pointBlock = verygoodPointBlock(text)
  const must = (text.match(/\[필독\]/g) ?? []).length
  const ssOpt = typeof ss.optionalTourDisplayNoticeFinal === 'string' && ss.optionalTourDisplayNoticeFinal.trim() ? ss.optionalTourDisplayNoticeFinal.trim() : null
  return {
    mustKnow: must > 0 ? val(must, at('[필독] 안내')) : why<number>('NOT_IN_RAW', '원문에 [필독] 안내 없음', PAGE),
    highlight: hl
      ? val(clipText(hl[1]!.replace(/&radic;|√/g, ''), 220), at('추천 포인트'))
      : pointBlock
        ? val(pointBlock, at('POINT 1~N'))
        : N('원문에 추천 포인트·POINT 칸 없음'),
    meeting,
    optionalNotice: opt ? val(clipText(opt[1]!, 260), at('선택관광 안내')) : ssOpt ? val(ssOpt, { raw: 'db:rawMeta.structuredSignals.optionalTourDisplayNoticeFinal' }) : N('선택관광 안내 없음'),
    shoppingNotice: shop ? val(clipText(shop[0], 260), at('▶쇼핑센터 안내')) : N('원문에 쇼핑센터 안내 줄 없음'),
    hotelSummary: N('원문에 호텔 요약 칸 없음(호텔은 일차마다)'),
    minimumDeparture,
    guideLeader,
    reservationNotice: rsv ? val(`예약 시 주의사항 ${clipText(rsv[1]!, 300)}`, at('예약 시 주의사항')) : N('원문에 예약 시 주의사항 칸 없음'),
    childAgeBasis: age ? val(clipText(`아동요금 기준 ${age[1]!}`, 200), at('■ 아동요금 기준')) : N('원문에 아동요금 나이 기준 칸 없음'),
  }
}

/* ───────────── 호출 ───────────── */

export type VerygoodContentInput = {
  /** 저장 페이지 본문(rawFlightLines 를 이은 것) */
  text: string
  /** 저장 optionalToursStructured(이름 닻·저장값 비교용) */
  optstruct?: StoredOptRow[] | null
  /** 저장 rawMeta.structuredSignals 의 안내 문구 */
  ss?: Record<string, unknown> | null
}

const grade = (name: string): string | null => /\[(\d(?:\.\d)?)\s*성\]|(\d(?:\.\d)?)\s*성급?/u.exec(name)?.slice(1).find(Boolean) ?? null

function contentDays(sections: VgDaySection[]): Parse2ContentDay[] {
  return sections.map((s, i) => {
    const S = at(`${s.day}일차 호텔·식사`)
    const meal = (v: string | null, label: string): Got<string> => (v ? val(v, S) : why('NOT_IN_RAW', `이 일차에 ${label} 칸 없음`, S))
    const name = s.hotelRaw
    const undecided = !!name && HOTEL_UNDECIDED_NOTICE_RE.test(name)
    const noName = (d: string) => why<string>('NOT_IN_RAW', d, S)
    const isLast = i === sections.length - 1
    return {
      day: s.day,
      breakfast: meal(s.breakfast, '조식'),
      lunch: meal(s.lunch, '중식'),
      dinner: meal(s.dinner, '석식'),
      hotelName: !name ? noName('호텔 줄 없음') : undecided ? noName(`호텔 미확정 안내문('${name.slice(0, 30)}…') — 호텔명 아님`) : val(name.replace(/\s*\[\d성\]\s*$/u, '').trim() || name, S),
      hotelGrade: !name || undecided ? noName('호텔명 없음') : grade(name) ? val(`${grade(name)}성`, S) : noName(isLast ? '마지막 날(호텔 없음)' : '호텔명에 성급 표기 없음'),
      hotelAddress: noName('원문 일차 호텔 줄에 주소 칸 없음'),
    }
  })
}

export type VerygoodContentResult = Parse2Content & { storedOptionalJunk: string[]; sections: VgDaySection[]; free: Parse2FreeDay[]; stays: Parse2Stay[] }

export function parseVerygoodContentFromText(inp: VerygoodContentInput): VerygoodContentResult {
  const text = decodeEntities(inp.text).replace(/\s+/g, ' ')
  const sections = verygoodDaySections(inp.text)
  const ie = verygoodIncludedExcluded(inp.text)
  const ss = inp.ss ?? {}
  const textGot = (v: unknown, S: RawRef, none: string): Got<string> => (nz(v) ? val(nz(v), S) : why('NOT_IN_RAW', none, S))
  const mk = (a: string[], what: string): Got<string[]> => (a.length ? val(a, at(what)) : why('NOT_IN_RAW', `원문에 ${what} 없음`, PAGE))
  const N = verygoodNotices(text, ss)
  return {
    days: contentDays(sections),
    included: mk(ie.included, '포함사항'),
    excluded: mk(ie.excluded, '불포함사항'),
    singleRoom: singleRoom(text, ie.included, ie.excluded),
    optionalTours: optionalTours(text, inp.optstruct ?? []),
    shopping: shopping(text),
    notices: N,
    storedOptionalJunk: storedOptionalJunk(inp.optstruct ?? []),
    sections,
    free: sections.map((s) => verygoodFreeDay(s)),
    stays: sections.map((s, i) => verygoodStay(s, i === sections.length - 1)),
  }
}
