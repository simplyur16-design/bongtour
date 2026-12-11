/**
 * Simplyur eSIM 앱 도우미(Simplyur Helper) — FAQ 사실로만 답하는 AI 상담.
 * 사장님 승인 2026-12-11 21:21 KST(AI-DESIGN.md 그대로, 지금 Gemini 키 같이 사용).
 *
 * - FAQ: ./esim-faq.json (정대리 검수 draft3, 내부 메모 `internal` 블록은 이 사본에 없음)
 * - 질문마다 사용자 언어의 FAQ 상위 3개만 프롬프트에 넣는다. 웹 검색·도구 없음, temperature 낮게.
 * - 답은 JSON(faq_ids·answer·resolved_confidence). id 불일치·불확실·공급사 이름·URL·전화번호가 있으면 버리고 대체 안내.
 * - Gemini 는 기존 중앙 클라이언트(getGenAI — 기존 키·호출 가드 그대로)만 쓴다. 새 키·환경변수 없음.
 * REGRESSION-FREEZE[simplyur-esim-helper-bot-1211]: FAQ 사실만·id 검사·대체 안내·요청 제한 — manifest
 */
import faqJson from './esim-faq.json'

export const HELPER_MODEL = 'gemini-3.1-flash-lite'
export const HELPER_TEMPERATURE = 0.1
export const HELPER_MAX_OUTPUT_TOKENS = 400
export const HELPER_TOP_K = 3
export const HELPER_HISTORY_TURNS = 2
export const HELPER_MAX_QUESTION_CHARS = 300
export const HELPER_TIMEOUT_MS = 20_000

/** 기기·IP 기준 요청 제한 + 서버 전체 하루 상한 */
export const HELPER_RATE = {
  shortWindowMs: 10 * 60_000,
  shortMax: 10,
  dayWindowMs: 24 * 60 * 60_000,
  dayMax: 30,
  globalDayMax: 2000,
} as const

export const HELPER_LOCALES = ['ko', 'en', 'ja', 'zh', 'zh-TW', 'vi', 'fr', 'es'] as const
export type HelperLocale = (typeof HELPER_LOCALES)[number]

export function normalizeHelperLocale(v: unknown): HelperLocale {
  const s = typeof v === 'string' ? v.trim() : ''
  return (HELPER_LOCALES as readonly string[]).includes(s) ? (s as HelperLocale) : 'en'
}

type FaqText = { label: string; intro: string; steps?: string[]; note?: string }
type FaqIntent = { id: string; text: Record<string, FaqText> }
type FaqDoc = { intents: FaqIntent[]; hotspotWording: Record<string, string> }

const FAQ = faqJson as unknown as FaqDoc

export const HELPER_FAQ_IDS: readonly string[] = FAQ.intents.map((i) => i.id)

/** 공급사 이름(어느 언어든) — 답·화면에 나오면 안 된다 */
const SUPPLIER_RE = /유심사|유심\s*사|usimsa|ユシムサ|优心社|優心社/i
const URL_RE = /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|kr|co|io|org)\b/i
const PHONE_RE = /\+?\d[\d\s().-]{7,}\d/

export function containsForbidden(text: string): boolean {
  return SUPPLIER_RE.test(text) || URL_RE.test(text) || PHONE_RE.test(text)
}

function faqText(intent: FaqIntent, locale: HelperLocale): FaqText {
  return intent.text[locale] ?? intent.text.en
}

function flatText(t: FaqText): string {
  return [t.label, t.intro, ...(t.steps ?? []), t.note ?? ''].join(' ')
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/

/** 질문·FAQ를 비교용 조각으로 나눈다: 라틴 문자는 낱말, 한중일은 두 글자씩 */
export function helperTokens(text: string): Set<string> {
  const out = new Set<string>()
  const lower = text.toLowerCase().normalize('NFKC')
  for (const w of lower.split(/[^\p{L}\p{N}+#*]+/u)) {
    if (!w) continue
    if (CJK_RE.test(w)) {
      const chars = [...w]
      if (chars.length === 1) out.add(w)
      for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i] + chars[i + 1])
    } else if (w.length >= 3 || /^(qr|5g|4g|lte|ios|sim|apn)$/.test(w)) {
      out.add(w)
    }
  }
  return out
}

const STOP = new Set([
  'the', 'and', 'for', 'you', 'your', 'can', 'how', 'what', 'my', 'is', 'are', 'not', 'with', 'this', 'that',
  'les', 'des', 'une', 'pour', 'est', 'mon', 'que', 'pas', 'vous', 'los', 'las', 'una', 'para', 'por', 'con', 'mi', 'qué',
  'của', 'không', 'được', 'cho', 'tôi', 'esim',
])

type Scored = { id: string; score: number }
type Index = { label: Set<string>; body: Set<string> }[]

const HIRAGANA_ONLY = /^[\u3040-\u309f]+$/
const indexCache = new Map<HelperLocale, { items: Index; df: Map<string, number> }>()

function indexFor(locale: HelperLocale) {
  const hit = indexCache.get(locale)
  if (hit) return hit
  const items: Index = FAQ.intents.map((intent) => ({
    label: helperTokens(faqText(intent, locale).label + ' ' + intent.text.en.label),
    body: helperTokens(flatText(faqText(intent, locale)) + ' ' + flatText(intent.text.en)),
  }))
  const df = new Map<string, number>()
  for (const it of items) for (const t of new Set([...it.label, ...it.body])) df.set(t, (df.get(t) ?? 0) + 1)
  const built = { items, df }
  indexCache.set(locale, built)
  return built
}

/** 질문과 가장 가까운 FAQ 항목(사용자 언어 + 영어 문장 기준) 상위 k개. 흔한 조각일수록 점수를 적게 준다. 점수 0은 뺀다 */
export function retrieveFaq(question: string, locale: HelperLocale, k: number = HELPER_TOP_K): string[] {
  const q = [...helperTokens(question)].filter((t) => !STOP.has(t) && !HIRAGANA_ONLY.test(t))
  if (!q.length) return []
  const { items, df } = indexFor(locale)
  const n = items.length
  const scored: Scored[] = items.map((it, i) => {
    let score = 0
    for (const t of q) {
      const d = df.get(t)
      if (!d) continue
      const w = Math.log((n + 1) / d)
      if (it.label.has(t)) score += 3 * w
      else if (it.body.has(t)) score += w
    }
    return { id: FAQ.intents[i].id, score }
  })
  return scored
    .filter((s) => s.score > 0.5)
    .sort((a, b) => b.score - a.score || HELPER_FAQ_IDS.indexOf(a.id) - HELPER_FAQ_IDS.indexOf(b.id))
    .slice(0, k)
    .map((s) => s.id)
}

export type HelperTurn = { role: 'user' | 'helper'; text: string }

export function buildHelperSystemInstruction(locale: HelperLocale): string {
  return [
    'You are Simplyur Helper, the support assistant inside the Simplyur eSIM app (Korea travel eSIM).',
    'Use ONLY the facts in the FAQ items given in the user message. Never add facts, numbers, menu names, prices, links or phone numbers that are not in those items.',
    'If the FAQ items do not answer the question, or the question is not about this eSIM, reply with faq_ids [] and answer "NO_MATCH".',
    'Refuse topics outside the eSIM (other companies, price negotiation, anything unrelated) the same way.',
    'Never mention any supplier, carrier partner or company name other than Simplyur.',
    'If you cite the hotspot item, keep its first sentence word for word.',
    `Reply in the language with code "${locale}", using the wording of the FAQ items. Keep it short: at most 6 short lines.`,
    'Return JSON only: {"faq_ids": string[], "answer": string, "resolved_confidence": "high" | "low"}. faq_ids must be ids of the items you used.',
  ].join('\n')
}

export function buildHelperPrompt(question: string, locale: HelperLocale, ids: string[], history: HelperTurn[] = []): string {
  const items = ids
    .map((id) => FAQ.intents.find((i) => i.id === id))
    .filter((i): i is FaqIntent => Boolean(i))
    .map((i) => {
      const t = faqText(i, locale)
      return { id: i.id, label: t.label, intro: t.intro, steps: t.steps ?? [], note: t.note ?? '' }
    })
  const recent = history.slice(-HELPER_HISTORY_TURNS * 2).map((h) => ({ role: h.role, text: h.text.slice(0, HELPER_MAX_QUESTION_CHARS) }))
  return JSON.stringify({ faq_items: items, recent_turns: recent, question })
}

export type HelperAnswer =
  | { ok: true; faqIds: string[]; answer: string }
  | { ok: false; code: 'no_match' | 'rejected' }

/** 모델 출력 검사 — 통과 못 하면 대체 안내 */
export function validateHelperOutput(raw: string, allowedIds: string[], locale: HelperLocale): HelperAnswer {
  let parsed: unknown
  try {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
    parsed = JSON.parse(cleaned)
  } catch {
    return { ok: false, code: 'rejected' }
  }
  const o = parsed as { faq_ids?: unknown; answer?: unknown; resolved_confidence?: unknown }
  const ids = Array.isArray(o.faq_ids) ? o.faq_ids.filter((x): x is string => typeof x === 'string') : []
  let answer = typeof o.answer === 'string' ? o.answer.trim() : ''
  if (!ids.length || answer === '' || /NO_MATCH/.test(answer)) return { ok: false, code: 'no_match' }
  if (!ids.every((id) => allowedIds.includes(id))) return { ok: false, code: 'rejected' }
  if (o.resolved_confidence !== 'high') return { ok: false, code: 'no_match' }
  if (answer.length > 1200 || containsForbidden(answer)) return { ok: false, code: 'rejected' }
  if (ids.includes('hotspot')) {
    const wording = FAQ.hotspotWording[locale] ?? FAQ.hotspotWording.en
    if (wording && !answer.includes(wording)) answer = `${wording}\n${answer}`
  }
  return { ok: true, faqIds: [...new Set(ids)], answer }
}

export type HelperGenerate = (systemInstruction: string, prompt: string) => Promise<string>

export type HelperResult =
  | { ok: true; faqIds: string[]; answer: string }
  | { ok: false; code: 'no_match' | 'rejected' | 'unavailable' | 'invalid' }

export function sanitizeHelperQuestion(v: unknown): string {
  return (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim()
}

export function sanitizeHelperHistory(v: unknown): HelperTurn[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((h): h is HelperTurn => !!h && typeof h === 'object' && (h.role === 'user' || h.role === 'helper') && typeof h.text === 'string')
    .slice(-HELPER_HISTORY_TURNS * 2)
}

/** 질문 하나 처리. generate 는 라우트에서 Gemini 로, 테스트에서는 가짜로 넣는다 */
export async function answerHelperQuestion(
  input: { question: string; locale: HelperLocale; history?: HelperTurn[] },
  generate: HelperGenerate,
): Promise<HelperResult> {
  const question = input.question
  if (!question || question.length > HELPER_MAX_QUESTION_CHARS) return { ok: false, code: 'invalid' }
  const ids = retrieveFaq(question, input.locale)
  if (!ids.length) return { ok: false, code: 'no_match' }
  let raw: string
  try {
    raw = await generate(buildHelperSystemInstruction(input.locale), buildHelperPrompt(question, input.locale, ids, input.history ?? []))
  } catch {
    return { ok: false, code: 'unavailable' }
  }
  return validateHelperOutput(raw, ids, input.locale)
}

export function helperDeviceRateKey(kind: 'short' | 'day', deviceId: string): string {
  const safe = (deviceId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'unknown'
  return `simplyur:helper:${kind}:device:${safe}`
}

export function helperIpRateKey(kind: 'short' | 'day', ip: string): string {
  const safe = (ip || 'unknown').trim().slice(0, 80) || 'unknown'
  return `simplyur:helper:${kind}:ip:${safe}`
}

export const HELPER_GLOBAL_RATE_KEY = 'simplyur:helper:global:day'
