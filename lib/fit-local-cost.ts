/**
 * 추천일정 활동 금액 — 현지 통화 실제 금액을 기존 메모 칸(estimatedCostNote)에 담는다(스키마 변경 0).
 * 사장님 2026-12-08 00:16 「현지 통화 금액은 기존 메모 칸에 넣어」, 00:05 「원화로 말고 실제그 나라돈으로」「환율계산하지말고」, 00:06 「출처 넣지말라고요」.
 *
 * 메모 칸 형식: `JPY 1500` 또는 기존 메모가 있으면 `JPY 1500 | 기존 메모` (기존 글은 지우지 않고 ` | ` 뒤에 그대로 둔다).
 *  - 통화코드: ISO 4217 대문자 3자리, KRW 금지(원화 추정치 금지). 금액: 양수, 소수 2자리까지, 쉼표 없음.
 *  - 원화 칸(estimatedCostKrw)은 비운다. 화면은 이 메모 칸 앞머리만 읽어 ¥1,500·€12 처럼 보여 준다.
 *  - 기존 메모 글(` | ` 뒤 또는 형식이 아닌 메모)은 DB 에만 남기고 화면에는 그리지 않는다(옛 Gemini 추정 문구 「약 …엔 기준」이 섞여 있음).
 * REGRESSION-FREEZE[fit-local-cost-note-1208]: 메모 칸 현지 통화 형식·원화 표시 0 — manifest
 */

export const LOCAL_COST_NOTE_RE = /^([A-Z]{3}) (\d{1,9}(?:\.\d{1,2})?)(?: \| ([\s\S]*))?$/

export type LocalCost = { currency: string; amount: number }

export function isValidLocalCost(c: { currency?: unknown; amount?: unknown } | null | undefined): c is LocalCost {
  if (!c) return false
  const cur = String(c.currency ?? '')
  const amt = Number(c.amount)
  return /^[A-Z]{3}$/.test(cur) && cur !== 'KRW' && Number.isFinite(amt) && amt > 0 && amt < 1e9 && Math.round(amt * 100) === amt * 100
}

/** 메모 칸 → 현지 통화 금액 + 남은 기존 메모. 형식이 아니면 amount 없음(rest = 메모 전체) */
export function parseLocalCostNote(note: string | null | undefined): { cost: LocalCost | null; rest: string } {
  const s = String(note ?? '').trim()
  const m = LOCAL_COST_NOTE_RE.exec(s)
  if (!m) return { cost: null, rest: s }
  const cost = { currency: m[1], amount: Number(m[2]) }
  if (!isValidLocalCost(cost)) return { cost: null, rest: s }
  return { cost, rest: String(m[3] ?? '').trim() }
}

/** 확인한 금액을 메모 칸에 넣는다. 기존 메모 글은 ` | ` 뒤에 그대로 남긴다(잃지 않음). 금액이 없으면 기존 메모 그대로 */
export function composeLocalCostNote(cost: LocalCost | null, previousNote: string | null | undefined): string | null {
  const { rest } = parseLocalCostNote(previousNote)
  const use = cost && isValidLocalCost(cost) ? cost : null
  if (!use) return String(previousNote ?? '').trim() || null
  const head = `${use.currency} ${use.amount}`
  return rest ? `${head} | ${rest}` : head
}

const PREFIX_SYMBOL: Record<string, string> = {
  JPY: '¥', EUR: '€', USD: '$', GBP: '£', THB: '฿', PHP: '₱', INR: '₹', TWD: 'NT$', HKD: 'HK$', SGD: 'S$', AUD: 'A$', CAD: 'C$', NZD: 'NZ$', CNY: 'CN¥', TRY: '₺', ILS: '₪', MOP: 'MOP$',
}
const SUFFIX_SYMBOL: Record<string, string> = { VND: '₫' }

/** 화면 표시 — ¥1,500 · €12 · 150,000₫ · 1,200 CZK. 환율 계산 없음 */
export function formatLocalCost(c: LocalCost): string {
  const n = c.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (PREFIX_SYMBOL[c.currency]) return `${PREFIX_SYMBOL[c.currency]}${n}`
  if (SUFFIX_SYMBOL[c.currency]) return `${n}${SUFFIX_SYMBOL[c.currency]}`
  return `${n} ${c.currency}`
}

/** 활동 금액 표시 문구(메모 칸 앞머리만). 원화 칸은 읽지 않는다 */
export function localCostLabelFromNote(note: string | null | undefined): string | null {
  const { cost } = parseLocalCostNote(note)
  return cost ? formatLocalCost(cost) : null
}

/**
 * 공통 검사용 — 메모 칸 금액 형식 문제. 형식 앞머리처럼 보이는데(대문자 3자리+공백+숫자) 규칙을 어기면 문제.
 * 앞머리가 없는 메모(확인 못 해 빈칸)는 문제 아님.
 */
export function checkLocalCostNote(note: string | null | undefined): string[] {
  const s = String(note ?? '').trim()
  if (!/^[A-Z]{3}\s+[\d,.]/.test(s)) return []
  const { cost } = parseLocalCostNote(s)
  if (!cost) return [/^KRW/.test(s) ? 'krw_currency' : 'bad_format']
  return []
}
