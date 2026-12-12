/**
 * parse2 공통 — 선택관광(현지옵션) 금액을 원문 글에서 읽는다(사장님 12/12 12:03 "파셔에서 현지 옵션관광 가격 못가져오고있는데?").
 * 저장 금액 칸(adultPrice·priceAdult)이 비었는데 요금 문구·설명 글에 금액이 숫자 바로 옆 통화와 함께 적혀 있을 때만 쓴다.
 * - 요금 칸(priceText): 통화가 붙은 첫 금액('130유로'·'$30'·'USD 50'·'60 EUR'·'1,000엔'·'50,000원')
 * - 설명 글(raw·description): '요금·비용·금액·가격·1인·성인·N분·N시간' 표시 뒤 20자 안의 통화 붙은 금액만('1인요금 60 EUR'·'성인/아동 USD50'). '팁' 금액·원화는 읽지 않는다.
 * 금액은 글자 그대로의 숫자만(환산·추정·LLM 없음). 통화는 글에 적힌 것만 코드로 바꾸고 '$'·'달러'만 있으면 정하지 않는다(null).
 */
export type OptionalTourPriceFromText = {
  amount: number
  /** 글에 적힌 통화(코드). '$'·'달러'만 있으면 null */
  currency: string | null
  /** 글에서 읽은 그대로의 금액 문구(예: '130유로', '1인요금 60 EUR') */
  text: string
  /** 요금 칸에 통화 붙은 금액이 여러 개면 적힌 순서 그대로 전부(예: '5분/$20, $30, $80' → 20·30·80). 하나면 없음 */
  amounts?: Array<{ amount: number; currency: string | null; text: string }>
}

const CUR = '(?:AUD\\s*\\$|NZD\\s*\\$|CAD\\s*\\$|HKD\\s*\\$|SGD\\s*\\$|USD|EUR|JPY|CNY|RMB|AUD|NZD|CAD|GBP|CHF|THB|VND|PHP|SGD|HKD|TWD|IDR|MYR|KRW|US\\$|\\$|€|¥|£|유로|달러|불|엔|위안|바트|페소|원)'
const NUM = '(\\d[\\d,]*(?:\\.\\d+)?)'
const AMOUNT_RE = new RegExp('(' + CUR + ')\\s*' + NUM + '|' + NUM + '\\s*(' + CUR + ')(?![가-힣A-Za-z])', 'iu')
const LABEL_RE = /(요금|비용|금액|가격|1\s*인|성인|\d+\s*(?:시간|분))/gu
const TIP_RE = /팁/u
const CHANGE_RE = new RegExp('기존\\s*(' + CUR + '\\s*\\d[\\d,]*(?:\\.\\d+)?|\\d[\\d,]*(?:\\.\\d+)?\\s*' + CUR + ')\\s*(?:->|→|=>|에서)\\s*변경\\s*(' + CUR + '\\s*\\d[\\d,]*(?:\\.\\d+)?|\\d[\\d,]*(?:\\.\\d+)?\\s*' + CUR + ')', 'iu')

function currencyCode(sym: string): string | null {
  const s = sym.trim().toUpperCase().replace(/^([A-Z]{3})\s*\$$/, '$1')
  if (s === 'RMB' || s === '위안') return 'CNY'
  if (s === 'US$') return 'USD'
  if (/^[A-Z]{3}$/.test(s)) return s
  if (s === '€' || s === '유로') return 'EUR'
  if (s === '¥' || s === '엔') return 'JPY'
  if (s === '£') return 'GBP'
  if (s === '바트') return 'THB'
  if (s === '원') return 'KRW'
  return null // '$'·'달러'·'불'·'페소' — 어느 나라 돈인지 글만으로 정할 수 없다
}

function amountAt(s: string): { amount: number; currency: string | null; matched: string; index: number } | null {
  const m = AMOUNT_RE.exec(s)
  if (!m) return null
  const sym = m[1] ?? m[4] ?? ''
  const amount = Number((m[2] ?? m[3] ?? '').replace(/,/g, ''))
  if (!Number.isFinite(amount) || amount <= 0) return null
  return { amount, currency: currencyCode(sym), matched: m[0], index: m.index }
}

/** 요금 칸의 통화 붙은 금액 전부(적힌 순서, 글자 그대로) */
function allAmountsIn(s: string): Array<{ amount: number; currency: string | null; text: string }> {
  const out: Array<{ amount: number; currency: string | null; text: string }> = []
  const re = new RegExp(AMOUNT_RE.source, 'giu')
  for (const m of s.matchAll(re)) {
    const amount = Number((m[2] ?? m[3] ?? '').replace(/,/g, ''))
    if (!Number.isFinite(amount) || amount <= 0) continue
    out.push({ amount, currency: currencyCode(m[1] ?? m[4] ?? ''), text: m[0].trim().replace(/,+$/, '') })
  }
  return out
}

/** 요금 칸(priceText) — 통화가 붙은 첫 금액 */
export function readOptionalTourPriceFromPriceField(text: string | null | undefined): OptionalTourPriceFromText | null {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!s || TIP_RE.test(s)) return null
  const a = amountAt(s)
  if (a) {
    const all = allAmountsIn(s)
    return { amount: a.amount, currency: a.currency, text: a.matched.trim(), ...(all.length > 1 ? { amounts: all } : {}) }
  }
  // '9만원' — 만 단위 원화(글자 그대로의 단위만 곱한다)
  const man = /(\d[\d,]*)\s*만\s*원/u.exec(s)
  if (man) return { amount: Number(man[1]!.replace(/,/g, '')) * 10000, currency: 'KRW', text: man[0] }
  return null
}

/** 설명 글(raw·description) — 요금 표시 뒤 20자 안의 통화 붙은 금액만. '팁' 금액·원화는 읽지 않는다 */
export function readOptionalTourPriceFromDescription(text: string | null | undefined): OptionalTourPriceFromText | null {
  const s = String(text ?? '').replace(/\s+/g, ' ')
  // '기존 $75 -> 변경 $85로 요금 인상' — 바뀐 금액(뒤 금액)을 적힌 그대로 읽는다(앤텔로프 캐년 HWP135270104KEO, 봉실장 12/12 「원문에 적힌 현재 요금 $85」)
  const ch = CHANGE_RE.exec(s)
  if (ch) {
    const a = amountAt(ch[2]!)
    if (a && a.currency !== 'KRW') return { amount: a.amount, currency: a.currency, text: ch[0].trim() }
  }
  for (const lm of s.matchAll(LABEL_RE)) {
    const start = lm.index ?? 0
    if (TIP_RE.test(s.slice(Math.max(0, start - 40), start))) continue
    const win = s.slice(start, start + lm[0].length + 20)
    const a = amountAt(win)
    if (!a || a.currency === 'KRW') continue
    if (TIP_RE.test(win.slice(0, a.index))) continue
    return { amount: a.amount, currency: a.currency, text: win.slice(0, a.index + a.matched.length).trim() }
  }
  return null
}

/** 저장 선택관광 행에서 금액 원문 읽기: 요금 칸들 먼저, 없으면 설명 글들 */
export function readOptionalTourPriceFromRow(
  priceFields: Array<string | null | undefined>,
  descFields: Array<string | null | undefined>,
): (OptionalTourPriceFromText & { from: 'price' | 'desc'; field: number }) | null {
  for (let i = 0; i < priceFields.length; i += 1) {
    const r = readOptionalTourPriceFromPriceField(priceFields[i])
    if (r) return { ...r, from: 'price', field: i }
  }
  for (let i = 0; i < descFields.length; i += 1) {
    const r = readOptionalTourPriceFromDescription(descFields[i])
    if (r) return { ...r, from: 'desc', field: i }
  }
  return null
}
