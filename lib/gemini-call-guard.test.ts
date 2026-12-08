import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assertGeminiNotPaused,
  classifyGeminiPause,
  GEMINI_PAUSE_MS,
  geminiPauseRemainingMs,
  guardGeminiModel,
  guardGeminiRest,
  isGeminiGuardEnabled,
  noteGeminiFailure,
  resetGeminiGuardForTest,
} from '@/lib/gemini-call-guard'

beforeEach(() => {
  vi.stubEnv('GEMINI_CALL_GUARD', 'on')
  resetGeminiGuardForTest()
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('gemini-call-guard', () => {
  it('오류 글 분류: 결제/한도/그 밖', () => {
    expect(classifyGeminiPause('[402 Payment Required] Your prepayment credits are depleted')).toBe('payment')
    expect(classifyGeminiPause('[429 Too Many Requests] quota exceeded')).toBe('quota')
    expect(classifyGeminiPause('RESOURCE_EXHAUSTED')).toBe('quota')
    expect(classifyGeminiPause('fetch failed')).toBeNull()
    expect(classifyGeminiPause('Request timed out')).toBeNull()
  })
  it('vitest 에서는 on 일 때만, off 면 항상 꺼짐', () => {
    expect(isGeminiGuardEnabled({ VITEST: '1' } as NodeJS.ProcessEnv)).toBe(false)
    expect(isGeminiGuardEnabled({ GEMINI_CALL_GUARD: 'off' } as NodeJS.ProcessEnv)).toBe(false)
    expect(isGeminiGuardEnabled({} as NodeJS.ProcessEnv)).toBe(true)
  })
  it('결제 오류는 30분, 한도 오류는 3분 멈추고 지나면 풀린다', () => {
    noteGeminiFailure('402 payment required', 1000)
    expect(geminiPauseRemainingMs(1000)).toBe(GEMINI_PAUSE_MS.payment)
    expect(() => assertGeminiNotPaused(1000 + 60_000)).toThrow(/402|payment/i)
    expect(() => assertGeminiNotPaused(1000 + GEMINI_PAUSE_MS.payment + 1)).not.toThrow()
    resetGeminiGuardForTest()
    noteGeminiFailure('429 quota', 5000)
    expect(geminiPauseRemainingMs(5000)).toBe(GEMINI_PAUSE_MS.quota)
  })
  it('멈춤 오류 글에 기존 호출부 멈춤 판정(429|quota|payment)이 걸린다', () => {
    noteGeminiFailure('402 payment required')
    try {
      assertGeminiNotPaused()
      throw new Error('should throw')
    } catch (e) {
      expect(String((e as Error).message)).toMatch(/429|quota|billing|resource[_ ]?exhausted|rate.?limit|payment|exceeded/i)
    }
  })
  it('guardGeminiModel: 같은 인자·같은 반환으로 통과, 한 번만 감김, 호출 한 줄 로그(키·URL 없음)', async () => {
    const generateContent = vi.fn(async (req: unknown, opts?: unknown) => ({ req, opts }))
    const model = { generateContent }
    const g1 = guardGeminiModel(model, 'gemini-x')
    const g2 = guardGeminiModel(g1, 'gemini-x')
    expect(g2).toBe(g1)
    const r = await g1.generateContent('한 줄 프롬프트 입니다', { timeout: 5 })
    expect(r).toEqual({ req: '한 줄 프롬프트 입니다', opts: { timeout: 5 } })
    expect(generateContent).toHaveBeenCalledTimes(1)
    const line = JSON.stringify((console.log as unknown as { mock: { calls: unknown[][] } }).mock.calls.at(-1))
    expect(line).toContain('[gemini-call]')
    expect(line).toContain('gemini-x')
    expect(line).not.toMatch(/key=|AIza/)
  })
  it('guardGeminiModel: 402 가 나면 같은 호출을 다시 하지 않고 던진다(요청 0)', async () => {
    const generateContent = vi.fn(async () => {
      throw new Error('[402 Payment Required] Your prepayment credits are depleted. https://x?key=SECRET123')
    })
    const g = guardGeminiModel({ generateContent }, 'gemini-x')
    await expect(g.generateContent('a')).rejects.toThrow(/402/)
    await expect(g.generateContent('b')).rejects.toThrow(/gemini-guard/)
    await expect(g.generateContent('c')).rejects.toThrow(/gemini-guard/)
    expect(generateContent).toHaveBeenCalledTimes(1)
    expect(JSON.stringify((console.log as unknown as { mock: { calls: unknown[][] } }).mock.calls)).not.toContain('SECRET123')
  })
  it('guardGeminiModel: 요청 객체(contents) 프롬프트 앞 24자만 로그', async () => {
    const g = guardGeminiModel({ generateContent: vi.fn(async () => ({})) }, 'm')
    await g.generateContent({ contents: [{ role: 'user', parts: [{ text: 'A'.repeat(200) }] }] })
    const line = JSON.stringify((console.log as unknown as { mock: { calls: unknown[][] } }).mock.calls.at(-1))
    expect(line).toContain('A'.repeat(24))
    expect(line).not.toContain('A'.repeat(25))
  })
  it('꺼져 있으면 감싸도 그대로 통과(로그·멈춤 없음)', async () => {
    vi.stubEnv('GEMINI_CALL_GUARD', 'off')
    noteGeminiFailure('402 payment')
    const generateContent = vi.fn(async () => 'ok')
    const g = guardGeminiModel({ generateContent }, 'm')
    await expect(g.generateContent('a')).resolves.toBe('ok')
    expect(console.log).not.toHaveBeenCalled()
  })
  it('guardGeminiRest: 429 응답이면 멈추고 다음 호출은 fetch 없이 던진다', async () => {
    const call = vi.fn(async () => ({ ok: false, status: 429 }))
    await guardGeminiRest({ model: 'm', head: 'h', chars: 1 }, call)
    await expect(guardGeminiRest({ model: 'm', head: 'h', chars: 1 }, call)).rejects.toThrow(/gemini-guard/)
    expect(call).toHaveBeenCalledTimes(1)
  })
})
