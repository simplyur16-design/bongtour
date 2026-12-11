import { getClientIp } from '@/lib/admin-api-security'
import { geminiTimeoutOpts, getGenAI } from '@/lib/gemini-client'
import { jsonWithLeakGuard } from '@/lib/public-response-guard'
import { getRateLimitStore } from '@/lib/rate-limit-store'
import {
  HELPER_GLOBAL_RATE_KEY,
  HELPER_MAX_OUTPUT_TOKENS,
  HELPER_MODEL,
  HELPER_RATE,
  HELPER_TEMPERATURE,
  HELPER_TIMEOUT_MS,
  answerHelperQuestion,
  helperDeviceRateKey,
  helperIpRateKey,
  normalizeHelperLocale,
  sanitizeHelperHistory,
  sanitizeHelperQuestion,
} from '@/lib/simplyur/helper/helper-bot'

export const dynamic = 'force-dynamic'

const CTX = 'simplyur.helper'

function fail(code: string, status = 200) {
  return jsonWithLeakGuard({ ok: false, code, fallback: true }, CTX, { status })
}

/**
 * POST /api/simplyur/helper — Simplyur eSIM 앱 도우미(AI, FAQ 사실만)
 * body: { question, locale, deviceId, history? }
 * 실패·한도·불일치는 모두 { ok:false, fallback:true } → 앱이 '고객센터 연결링크'를 보여 준다.
 * REGRESSION-FREEZE[simplyur-esim-helper-bot-1211]: 기존 Gemini 클라이언트·요청 제한 — manifest
 */
export async function POST(req: Request) {
  let body: { question?: unknown; locale?: unknown; deviceId?: unknown; history?: unknown }
  try {
    body = (await req.json()) as typeof body
  } catch {
    return fail('invalid', 400)
  }
  const question = sanitizeHelperQuestion(body.question)
  const locale = normalizeHelperLocale(body.locale)
  const deviceId = typeof body.deviceId === 'string' ? body.deviceId : ''
  if (!question || question.length > 300) return fail('invalid', 400)

  const store = getRateLimitStore()
  const ip = getClientIp(req.headers)
  const buckets = await Promise.all([
    store.incr(helperDeviceRateKey('short', deviceId), HELPER_RATE.shortWindowMs),
    store.incr(helperIpRateKey('short', ip), HELPER_RATE.shortWindowMs),
    store.incr(helperDeviceRateKey('day', deviceId), HELPER_RATE.dayWindowMs),
    store.incr(helperIpRateKey('day', ip), HELPER_RATE.dayWindowMs),
  ])
  if (buckets[0].count > HELPER_RATE.shortMax || buckets[1].count > HELPER_RATE.shortMax) return fail('rate_limited', 429)
  if (buckets[2].count > HELPER_RATE.dayMax || buckets[3].count > HELPER_RATE.dayMax) return fail('rate_limited', 429)
  const global = await store.incr(HELPER_GLOBAL_RATE_KEY, HELPER_RATE.dayWindowMs)
  if (global.count > HELPER_RATE.globalDayMax) return fail('rate_limited', 429)

  const result = await answerHelperQuestion(
    { question, locale, history: sanitizeHelperHistory(body.history) },
    async (systemInstruction, prompt) => {
      const model = getGenAI().getGenerativeModel({
        model: HELPER_MODEL,
        systemInstruction,
        generationConfig: {
          temperature: HELPER_TEMPERATURE,
          maxOutputTokens: HELPER_MAX_OUTPUT_TOKENS,
          responseMimeType: 'application/json',
        },
      })
      const res = await model.generateContent(prompt, geminiTimeoutOpts(HELPER_TIMEOUT_MS))
      return res.response.text()
    },
  )
  if (!result.ok) return fail(result.code)
  return jsonWithLeakGuard({ ok: true, faqIds: result.faqIds, answer: result.answer }, CTX)
}
