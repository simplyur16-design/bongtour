/** gemini-ledger-1208: 상품명 제안 — 결제·한도 오류는 재시도 0, 같은 입력은 다시 부르지 않음 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryLedgerStore } from '@/lib/gemini-call-ledger'

const generateContent = vi.fn()
vi.mock('@/lib/gemini-client', () => ({
  getGenAI: () => ({ getGenerativeModel: () => ({ generateContent: (...a: unknown[]) => generateContent(...a) }) }),
  getModelName: () => 'fake-model',
  geminiTimeoutOpts: () => ({}),
}))

import { generateBongtourProductTitle, resetBongtourProductTitleCacheForTest } from '@/lib/bongtour-product-title-generator'

const input = (dest = '푸꾸옥') => ({
  brandKey: 'lottetour',
  supplierDisplayLabel: '롯데관광',
  originalProductTitle: `[KE][NO옵션][ALL STAY POOL VILLA]${dest} 5일▶[멜리아 빈펄 ${dest}(풀빌라)]`,
  pastedBodyText: '',
  duration: '3박 5일',
  destination: dest,
  scheduleDayTitles: [dest],
})
const deps = () => ({ store: createMemoryLedgerStore(), enabled: true })

beforeEach(() => {
  generateContent.mockReset()
  resetBongtourProductTitleCacheForTest()
  vi.stubEnv('GEMINI_API_KEY', 'test-not-a-real-key')
  vi.stubEnv('BONGTOUR_PRODUCT_TITLE_LLM_ENABLED', '1')
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

describe('상품명 제안 Gemini 호출', () => {
  it('402 오류: 재시도 없이 1회만 부르고(전엔 2회), 마케팅 조합 제목으로 간다', async () => {
    generateContent.mockRejectedValue(new Error('[402 Payment Required] Your prepayment credits are depleted'))
    const r = await generateBongtourProductTitle(input(), deps())
    expect(generateContent).toHaveBeenCalledTimes(1)
    expect(r.source).toBe('marketing_compose')
  })
  it('402 뒤에는 다른 상품 입력도 0회(breaker)', async () => {
    generateContent.mockRejectedValue(new Error('[402 Payment Required] credits depleted'))
    const d = deps()
    await generateBongtourProductTitle(input('푸꾸옥'), d)
    await generateBongtourProductTitle(input('다낭'), d)
    await generateBongtourProductTitle(input('세부'), d)
    expect(generateContent).toHaveBeenCalledTimes(1)
  })
  it('그 밖의 오류는 기존대로 재시도 1회(총 2회), 같은 입력은 쿨다운 동안 0회', async () => {
    generateContent.mockRejectedValue(new Error('fetch failed'))
    const d = deps()
    await generateBongtourProductTitle(input(), d)
    expect(generateContent).toHaveBeenCalledTimes(2)
    await generateBongtourProductTitle(input(), d)
    expect(generateContent).toHaveBeenCalledTimes(2)
  })
  it('같은 입력이 두 번 오면 성공 결과는 캐시로 돌려주고 호출 1회', async () => {
    generateContent.mockResolvedValue({ response: { text: () => JSON.stringify({ title: '푸꾸옥 5일 멜리아 빈펄 풀빌라 완벽 휴양' }) } })
    const d = deps()
    const a = await generateBongtourProductTitle(input(), d)
    const calls = generateContent.mock.calls.length
    const b = await generateBongtourProductTitle(input(), d)
    expect(calls).toBe(1)
    expect(generateContent.mock.calls.length).toBe(calls)
    expect(b).toEqual(a)
  })
})
