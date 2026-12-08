import { buildBongtourProductTitlePrompt, type BongtourProductTitleLlmInput } from '@/lib/bongtour-product-title-llm-prompt'
import {
  composeMarketingProductTitle,
  shouldPreferMarketingComposeOverLlm,
} from '@/lib/bongtour-product-title-marketing-compose'
import {
  sanitizeBongtourProductTitle,
  validateBongtourProductTitle,
  type BongtourProductTitleValidationResult,
} from '@/lib/bongtour-product-title-tone-ssot'
import { getGenAI, getModelName, geminiTimeoutOpts } from '@/lib/gemini-client'
import { parseLlmJsonObject } from '@/lib/llm-json-extract'
import { isSupplierListingTitleUnacceptable } from '@/lib/supplier-listing-title-unacceptable'
import { classifyGeminiError, describeLedgerSkip, ledgerCheck, ledgerKey, ledgerRecord, type LedgerCtx, type LedgerDeps } from '@/lib/gemini-call-ledger'

function envFlag(name: string, defaultTrue: boolean): boolean {
  const v = (process.env[name] ?? '').trim().toLowerCase()
  if (!v) return defaultTrue
  if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false
  return true
}

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

function envFloat(name: string, fallback: number): number {
  const n = Number(process.env[name])
  return Number.isFinite(n) ? n : fallback
}

function titleModelName(): string {
  const m = (process.env.BONGTOUR_PRODUCT_TITLE_LLM_MODEL ?? '').trim()
  return m || getModelName()
}

function hasGeminiKey(): boolean {
  return Boolean((process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '').trim())
}

type GenerateResult = {
  title: string | null
  originalTitle: string
  validation: BongtourProductTitleValidationResult
  source:
    | 'llm'
    | 'llm_retry'
    | 'marketing_compose'
    | 'fallback_disabled'
    | 'fallback_no_key'
    | 'fallback_error'
    | 'fallback_invalid'
}

/** 프롬프트·검사 규칙(buildBongtourProductTitlePrompt·validate)을 바꾸면 올린다(gemini-ledger-1208) */
export const PRODUCT_TITLE_LEDGER_VERSION = 'v1'
const TITLE_RESULT_CACHE_TTL_MS = 6 * 3_600_000
const TITLE_RESULT_CACHE_MAX = 300
/** 같은 입력으로 이미 만든 제안명은 같은 프로세스 안에서 다시 부르지 않는다(미리보기를 같은 상품으로 반복 호출). 저장소·DB 없음 */
const titleResultCache = new Map<string, { at: number; value: GenerateResult }>()

export function resetBongtourProductTitleCacheForTest(): void {
  titleResultCache.clear()
}

function tryMarketingComposeTitle(input: BongtourProductTitleLlmInput): GenerateResult | null {
  const originalTitle = (input.originalProductTitle || '').trim() || '미입력'
  const composed = composeMarketingProductTitle({
    originalProductTitle: originalTitle,
    destination: input.destination,
    duration: input.duration,
  })
  const validation = validateBongtourProductTitle(composed)
  if (!validation.ok) return null
  console.info('[bongtour-product-title]', { ok: true, source: 'marketing_compose', charLength: validation.charLength })
  return {
    title: composed,
    originalTitle,
    validation,
    source: 'marketing_compose',
  }
}

async function callGeminiTitleOnce(
  input: BongtourProductTitleLlmInput,
  temperature: number
): Promise<string | null> {
  const { systemPrompt, userPrompt } = buildBongtourProductTitlePrompt(input)
  const genAI = getGenAI()
  const model = genAI.getGenerativeModel({ model: titleModelName() })
  const timeoutMs = envInt('BONGTOUR_PRODUCT_TITLE_LLM_TIMEOUT_MS', 30_000)
  const combined = `${systemPrompt}\n\n---\n\n${userPrompt}`
  const res = await model.generateContent(
    {
      contents: [{ role: 'user', parts: [{ text: combined }] }],
      generationConfig: {
        temperature,
        maxOutputTokens: 256,
        ...( { responseMimeType: 'application/json' } as { responseMimeType?: string }),
      },
    },
    geminiTimeoutOpts(Math.min(timeoutMs, 120_000))
  )
  const text = res.response.text()
  const o = parseLlmJsonObject<{ title?: unknown }>(text, { logLabel: 'bongtour-product-title' })
  const t = typeof o.title === 'string' ? o.title.trim() : ''
  return t ? t : null
}

/**
 * 미리보기 단계에서 봉투어 톤 상품명 1줄 생성. 실패해도 예외를 밖으로 던지지 않는다.
 */
export async function generateBongtourProductTitle(input: BongtourProductTitleLlmInput, ledgerDeps?: LedgerDeps): Promise<GenerateResult> {
  // REGRESSION-FREEZE[bongtour-product-title-r5]: LLM 실패·비활성 시에도 marketing_compose 폴백 — manifest
  const originalTitle = (input.originalProductTitle || '').trim() || '미입력'
  const emptyValidation = validateBongtourProductTitle('')

  if (isSupplierListingTitleUnacceptable(originalTitle, input.brandKey)) {
    console.info('[bongtour-product-title] skipped: unacceptable supplier listing title')
    return {
      title: null,
      originalTitle,
      validation: emptyValidation,
      source: 'fallback_invalid',
    }
  }

  if (!envFlag('BONGTOUR_PRODUCT_TITLE_LLM_ENABLED', true)) {
    console.info('[bongtour-product-title] LLM disabled — marketing_compose fallback')
    const composedDisabled = tryMarketingComposeTitle(input)
    if (composedDisabled) return composedDisabled
    return {
      title: null,
      originalTitle,
      validation: emptyValidation,
      source: 'fallback_disabled',
    }
  }
  if (!hasGeminiKey()) {
    console.warn('[bongtour-product-title] no Gemini key — marketing_compose fallback')
    const composedNoKey = tryMarketingComposeTitle(input)
    if (composedNoKey) return composedNoKey
    return {
      title: null,
      originalTitle,
      validation: emptyValidation,
      source: 'fallback_no_key',
    }
  }

  // 같은 입력(프롬프트)이면 장부·결과 캐시를 먼저 본다 — 최근에 검사에 걸렸거나 오류였던 입력, 결제·한도 멈춤 중이면 부르지 않고 마케팅 조합 제목으로 간다
  const { systemPrompt: sp0, userPrompt: up0 } = buildBongtourProductTitlePrompt(input)
  const lctx: LedgerCtx = { kind: 'product-title', model: titleModelName(), promptVersion: PRODUCT_TITLE_LEDGER_VERSION, input: `${sp0}\n---\n${up0}`, ttl: { applied: 0 } }
  const cacheKey = ledgerKey(lctx, 'applied')
  const hit = titleResultCache.get(cacheKey)
  if (hit && Date.now() - hit.at < TITLE_RESULT_CACHE_TTL_MS) return hit.value
  const skip = await ledgerCheck(lctx, ledgerDeps)
  if (skip.skip) {
    console.log(describeLedgerSkip('product-title', skip))
    const composedSkip = tryMarketingComposeTitle(input)
    if (composedSkip) return composedSkip
    return { title: null, originalTitle, validation: emptyValidation, source: 'fallback_error' }
  }

  const maxRetry = envInt('BONGTOUR_PRODUCT_TITLE_LLM_RETRY_MAX', 1)
  const t0 = envFloat('BONGTOUR_PRODUCT_TITLE_LLM_TEMPERATURE', 0.3)
  const t1 = Math.min(0.9, t0 + 0.12)

  // 얻은 제안명(마케팅 조합으로 대체된 경우 포함)은 같은 입력으로 다시 부르지 않도록 캐시에 둔다
  const remember = (value: GenerateResult): GenerateResult => {
    titleResultCache.set(cacheKey, { at: Date.now(), value })
    while (titleResultCache.size > TITLE_RESULT_CACHE_MAX) {
      const k0 = titleResultCache.keys().next().value
      if (k0 === undefined) break
      titleResultCache.delete(k0)
    }
    return value
  }
  let stopRetry = false
  let sawError = false
  const attempt = async (temp: number, label: 'llm' | 'llm_retry'): Promise<GenerateResult | null> => {
    try {
      const raw = await callGeminiTitleOnce(input, temp)
      if (!raw) return null
      const cleaned = sanitizeBongtourProductTitle(raw)
      const validation = validateBongtourProductTitle(cleaned)
      if (validation.ok) {
        if (shouldPreferMarketingComposeOverLlm(cleaned, originalTitle, input.duration)) {
          const composed = tryMarketingComposeTitle(input)
          if (composed) return remember(composed)
        }
        console.info('[bongtour-product-title]', { ok: true, source: label, charLength: validation.charLength })
        return remember({ title: cleaned, originalTitle, validation, source: label })
      }
      console.warn('[bongtour-product-title]', { ok: false, source: label, issues: validation.issues })
      return { title: null, originalTitle, validation, source: 'fallback_invalid' }
    } catch (e) {
      console.warn('[bongtour-product-title]', label, e instanceof Error ? e.message : e)
      sawError = true
      // 결제(402)·한도(429) 오류는 같은 요청을 한 번 더 보내도 같은 오류다 — 재시도하지 않고 모든 호출을 잠시 멈춘다
      if (classifyGeminiError(e) === 'breaker') {
        stopRetry = true
        await ledgerRecord(lctx, 'breaker', ledgerDeps)
      }
      return null
    }
  }

  const first = await attempt(t0, 'llm')
  if (first?.title) return first

  if (maxRetry >= 1 && !stopRetry) {
    const second = await attempt(t1, 'llm_retry')
    if (second?.title) return second
    // LLM이 검증 실패해도 marketing_compose로 이어감 (title:null early return 금지)
  }
  // 두 번 다 제안명을 못 얻었다: 오류면 짧게(failed), 검사에 걸렸으면 길게(rejected) 같은 입력을 막는다
  if (!stopRetry) await ledgerRecord(lctx, sawError ? 'failed' : 'rejected', ledgerDeps)

  const composed = tryMarketingComposeTitle(input)
  if (composed) return composed

  return {
    title: null,
    originalTitle,
    validation: first?.validation ?? emptyValidation,
    source: 'fallback_error',
  }
}
