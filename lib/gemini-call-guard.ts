/**
 * Gemini 호출 공통 보호막 — 모든 호출 지점이 거치는 gemini-client(getGenAI)와 REST 두 곳(이미지 생성·필수안내 보강)에 건다
 * (사장님 2026-12-08 「Gemini 소비가 크다」, 브랜치 fix/gemini-cache-1208).
 *
 *  1) 호출 한 줄 로그 `[gemini-call]` — 어느 지점이 하루 몇 번 부르는지 로그만으로 센다(키·URL·응답 글 없음. 프롬프트는 앞 24자만).
 *  2) 결제(402·선결제 소진)·한도(429·quota) 오류가 나면 이 프로세스 안의 모든 호출을 잠시 멈춘다
 *     (결제 30분 / 한도 3분). 멈춘 동안은 Gemini 에 요청을 보내지 않고 바로 오류를 던진다 — 메시지에 '429'·'payment' 를 넣어
 *     기존 호출부의 멈춤 판정(DAY_TEXT_STOP_RE 등)이 그대로 동작한다.
 *  3) 응답은 저장하지 않는다(재사용은 호출 지점별 장부 gemini-call-ledger 가 맡는다).
 *
 * 끄기: 환경변수 GEMINI_CALL_GUARD=off. 단위 테스트(vitest)는 GEMINI_CALL_GUARD=on 일 때만 동작.
 * 저장소·DB 쓰기 없음(프로세스 메모리).
 */

export const GEMINI_PAUSE_MS = { payment: 30 * 60_000, quota: 3 * 60_000 } as const
export type GeminiPauseKind = keyof typeof GEMINI_PAUSE_MS

const PAYMENT_RE = /\b402\b|payment required|prepayment|credits? (are )?depleted|billing/i
const QUOTA_RE = /\b429\b|quota|rate.?limit|resource.?exhausted|too many requests/i

export function classifyGeminiPause(message: string): GeminiPauseKind | null {
  if (PAYMENT_RE.test(message)) return 'payment'
  if (QUOTA_RE.test(message)) return 'quota'
  return null
}

export function isGeminiGuardEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = String(env.GEMINI_CALL_GUARD ?? '').trim().toLowerCase()
  if (v === 'off' || v === '0' || v === 'false') return false
  if (env.VITEST && v !== 'on') return false
  return true
}

let pausedUntil = 0
let pausedKind: GeminiPauseKind | null = null

/** 테스트용 */
export function resetGeminiGuardForTest(): void {
  pausedUntil = 0
  pausedKind = null
}

export function geminiPauseRemainingMs(now: number = Date.now()): number {
  return Math.max(0, pausedUntil - now)
}

/** 오류 글을 보고 필요하면 멈춤을 건다. 멈춤 종류를 돌려준다(해당 없으면 null) */
export function noteGeminiFailure(message: string, now: number = Date.now()): GeminiPauseKind | null {
  const kind = classifyGeminiPause(message)
  if (!kind) return null
  const until = now + GEMINI_PAUSE_MS[kind]
  if (until > pausedUntil) {
    pausedUntil = until
    pausedKind = kind
    console.warn(`[gemini-guard] pause kind=${kind} minutes=${Math.round(GEMINI_PAUSE_MS[kind] / 60_000)}`)
  }
  return kind
}

/** 호출 직전 확인 — 멈춤 중이면 던진다 */
export function assertGeminiNotPaused(now: number = Date.now()): void {
  if (!isGeminiGuardEnabled()) return
  const left = geminiPauseRemainingMs(now)
  if (left <= 0) return
  const why = pausedKind === 'payment' ? '402 payment required (credits depleted)' : '429 rate limit / quota exceeded'
  throw new Error(`[gemini-guard] paused ${Math.ceil(left / 1000)}s — ${why}`)
}

function headOf(prompt: unknown): string {
  let s = ''
  if (typeof prompt === 'string') s = prompt
  else if (prompt && typeof prompt === 'object') {
    const c = (prompt as { contents?: Array<{ parts?: Array<{ text?: unknown }> }> }).contents
    const t = c?.[0]?.parts?.find((p) => typeof p?.text === 'string')?.text
    if (typeof t === 'string') s = t
  }
  return s.replace(/\s+/g, ' ').trim().slice(0, 24)
}

function charsOf(prompt: unknown): number {
  if (typeof prompt === 'string') return prompt.length
  try {
    return JSON.stringify(prompt)?.length ?? 0
  } catch {
    return 0
  }
}

export function logGeminiCall(info: { model: string; ok: boolean; ms: number; chars: number; head: string; err?: string }): void {
  console.log(
    '[gemini-call]',
    JSON.stringify({ m: info.model, ok: info.ok, ms: info.ms, in: info.chars, head: info.head, ...(info.err ? { err: info.err.slice(0, 60) } : {}) }),
  )
}

type GenerateFn = (...args: any[]) => Promise<unknown>

/** SDK model 의 generateContent 를 감싼다(같은 인자·같은 반환·같은 오류). 한 번만 감긴다 */
export function guardGeminiModel<T extends { generateContent: GenerateFn }>(model: T, modelName: string): T {
  const m = model as T & { __geminiGuarded?: boolean }
  if (m.__geminiGuarded) return model
  const orig = model.generateContent.bind(model) as GenerateFn
  ;(model as { generateContent: GenerateFn }).generateContent = async (...args: unknown[]) => {
    if (!isGeminiGuardEnabled()) return orig(...args)
    assertGeminiNotPaused()
    const t0 = Date.now()
    const head = headOf(args[0])
    const chars = charsOf(args[0])
    try {
      const r = await orig(...args)
      logGeminiCall({ model: modelName, ok: true, ms: Date.now() - t0, chars, head })
      return r
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e ?? '')
      noteGeminiFailure(msg)
      logGeminiCall({ model: modelName, ok: false, ms: Date.now() - t0, chars, head, err: msg.replace(/key=[^&\s]+/gi, 'key=[redacted]') })
      throw e
    }
  }
  m.__geminiGuarded = true
  return model
}

/** REST 호출 지점용: 호출 전 확인 → 호출 → 결과 기록. 키·URL 은 넘기지 않는다 */
export async function guardGeminiRest<T extends { ok: boolean; status: number }>(
  info: { model: string; head: string; chars: number },
  call: () => Promise<T>,
  errorText?: (r: T) => Promise<string>,
): Promise<T> {
  if (!isGeminiGuardEnabled()) return call()
  assertGeminiNotPaused()
  const t0 = Date.now()
  try {
    const r = await call()
    let err: string | undefined
    if (!r.ok) {
      err = `${r.status}${errorText ? ` ${await errorText(r).catch(() => '')}` : ''}`
      noteGeminiFailure(err)
    }
    logGeminiCall({ model: info.model, ok: r.ok, ms: Date.now() - t0, chars: info.chars, head: info.head, err })
    return r
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e ?? '')
    noteGeminiFailure(msg)
    logGeminiCall({ model: info.model, ok: false, ms: Date.now() - t0, chars: info.chars, head: info.head, err: msg })
    throw e
  }
}
