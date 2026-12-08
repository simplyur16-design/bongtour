/**
 * gemini-ledger-1208: 같은 입력을 다시 부르지 않는다 — 키워드 채우기·일차 글·현지 비용 (제미나이는 가짜 응답, DB 없음)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import sampleB from '@/lib/__fixtures__/tone-1031-sample-B-d3.json'
import { createMemoryLedgerStore } from '@/lib/gemini-call-ledger'

const generateContent = vi.fn()
vi.mock('@/lib/gemini-client', () => ({
  getGenAI: () => ({ getGenerativeModel: () => ({ generateContent: (...a: unknown[]) => generateContent(...a) }) }),
  getModelName: () => 'fake-model',
  geminiTimeoutOpts: () => ({}),
}))

import { fillRegisterScheduleImageKeywordsWithGeminiIfNeeded } from '@/lib/register-schedule-image-keyword-gemini-fill'
import { generateRegisterDayTexts } from '@/lib/register-day-text-gemini'
import { defaultDayTextLedgerGate } from '@/lib/register-day-text-persist'
import { fillLocalCostForProduct, type CostProduct } from '@/lib/fit-local-cost-fill'

const b = sampleB.schedule[0]!
const SUMMARY_OK = b.summary
const deps = () => ({ store: createMemoryLedgerStore(), enabled: true })

describe('키워드 채우기(자유일정 추천일정) — 검사에 걸린 입력은 다시 부르지 않음', () => {
  const productTitle = '[청주출발] 오사카/교토/나라 3일 (1일자유)'
  const rows = () => [
    { day: 1, title: '오사카', routeText: '청주 - 간사이 공항 - 오사카', description: '', imageKeyword: 'Osaka', imageKeyword2: null },
    { day: 2, title: '오사카 추천 1일 자유일정', routeText: '오사카 - 오사카 추천 1일 자유일정', description: '', imageKeyword: '', imageKeyword2: null },
    { day: 3, title: '귀국', routeText: '간사이 공항 - 청주', description: '', imageKeyword: '', imageKeyword2: null },
  ]
  const respond = (summary: string) =>
    generateContent.mockResolvedValue({ response: { text: () => JSON.stringify({ schedule: [{ ...b, day: 2, summary }] }) } })
  beforeEach(() => {
    generateContent.mockReset()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
  })

  it('사후 검사에 걸린 응답(rejected): 같은 일정으로 다시 와도 Gemini 0회', async () => {
    respond(`${SUMMARY_OK} 도톤보리 유람선은 1,500엔이에요.`)
    const ledger = deps()
    const o = { supplierKey: 'modetour', productTitle, productDestination: '오사카', ledger }
    const first = await fillRegisterScheduleImageKeywordsWithGeminiIfNeeded(rows(), o)
    const calls1 = generateContent.mock.calls.length
    expect(calls1).toBeGreaterThanOrEqual(1)
    const again = await fillRegisterScheduleImageKeywordsWithGeminiIfNeeded(rows(), o)
    expect(generateContent.mock.calls.length).toBe(calls1)
    expect(again).toEqual(first)
  })

  it('통과한 응답(applied)은 건너뛰지 않는다(ttl 0): 저장 안 된 채 건너뛰어 키워드가 빠지는 일 없음', async () => {
    respond(SUMMARY_OK)
    const ledger = deps()
    const o = { supplierKey: 'modetour', productTitle, productDestination: '오사카', ledger }
    await fillRegisterScheduleImageKeywordsWithGeminiIfNeeded(rows(), o)
    const calls1 = generateContent.mock.calls.length
    const second = await fillRegisterScheduleImageKeywordsWithGeminiIfNeeded(rows(), o)
    expect(generateContent.mock.calls.length).toBeGreaterThan(calls1)
    expect(second[1]!.description).toBe(SUMMARY_OK)
  })

  it('결제 오류(402) 한 번이면 다른 상품 입력도 breaker 로 0회', async () => {
    generateContent.mockRejectedValue(new Error('[402 Payment Required] Your prepayment credits are depleted'))
    const ledger = deps()
    const o = { supplierKey: 'modetour', productTitle, productDestination: '오사카', ledger }
    await fillRegisterScheduleImageKeywordsWithGeminiIfNeeded(rows(), o)
    const n = generateContent.mock.calls.length
    expect(n).toBeGreaterThanOrEqual(1)
    const other = rows().map((r) => ({ ...r, routeText: `${r.routeText} 다른` }))
    await fillRegisterScheduleImageKeywordsWithGeminiIfNeeded(other, o)
    expect(generateContent.mock.calls.length).toBe(n)
  })
})

describe('일차 글 — 같은 프롬프트는 다시 부르지 않음', () => {
  const product = () => ({
    title: '오사카 3일',
    travelScope: 'overseas',
    isFreeTravel: false,
    countryLabel: '일본',
    cityLabel: '오사카',
    schedule: [{ day: 1, title: '오사카', routeText: '인천 - 오사카', description: '' }],
  })
  it('검사에 걸려 저장 못 한 입력(rejected)은 쿨다운 동안 skipped_ledger', async () => {
    const gen = vi.fn(async () => '{}')
    const gate = defaultDayTextLedgerGate(deps())
    const a = await generateRegisterDayTexts(product(), gen, { gate })
    expect(a.status).toBe('generated')
    const callsA = gen.mock.calls.length
    expect(callsA).toBeGreaterThanOrEqual(1)
    const b2 = await generateRegisterDayTexts(product(), gen, { gate })
    expect(b2.status).toBe('skipped_ledger')
    expect(gen.mock.calls.length).toBe(callsA)
  })
  it('강제(forceDay)·gate 없음이면 그대로 부른다', async () => {
    const gen = vi.fn(async () => '{}')
    const gate = defaultDayTextLedgerGate(deps())
    await generateRegisterDayTexts(product(), gen, { gate })
    const n = gen.mock.calls.length
    await generateRegisterDayTexts(product(), gen, { gate, forceDay: () => true })
    expect(gen.mock.calls.length).toBeGreaterThan(n)
    const n2 = gen.mock.calls.length
    await generateRegisterDayTexts(product(), gen)
    expect(gen.mock.calls.length).toBeGreaterThan(n2)
  })
  it('429 로 멈춘 뒤에는 다른 상품 프롬프트도 부르지 않는다(breaker)', async () => {
    const gen = vi.fn(async () => {
      throw new Error('429 quota exceeded')
    })
    const gate = defaultDayTextLedgerGate(deps())
    const a = await generateRegisterDayTexts(product(), gen, { gate })
    expect(a.status).toBe('stopped')
    const other = { ...product(), title: '다낭 4일', schedule: [{ day: 1, title: '다낭', routeText: '인천 - 다낭', description: '' }] }
    const b2 = await generateRegisterDayTexts(other, gen, { gate })
    expect(b2.status).toBe('skipped_ledger')
    expect(gen).toHaveBeenCalledTimes(1)
  })
})

describe('현지 비용(그라운딩) — 이미 쓴 상품은 다시 부르지 않음', () => {
  const p: CostProduct = {
    productId: 'p1',
    title: '푸꾸옥 5일',
    country: '베트남',
    city: '푸꾸옥',
    days: [{ dayNumber: 1, title: '푸꾸옥', activities: [{ id: 'a1', title: '빈펄 사파리', category: 'sight', location: '푸꾸옥', description: null, estimatedCostKrw: null, estimatedCostNote: null }] }],
  }
  const db = { fitItineraryActivity: { update: vi.fn(async () => ({})) }, $transaction: vi.fn(async (x: unknown[]) => x) }
  it('쓰기까지 끝난 입력(applied)은 장부로 건너뛰고, forceLedger 면 다시 부른다', async () => {
    const gen = vi.fn(async () => ({ text: '[]', grounded: true }))
    const ledger = deps()
    const r1 = await fillLocalCostForProduct(db as never, p, gen, { ledger })
    expect(r1.status).toBe('written')
    const r2 = await fillLocalCostForProduct(db as never, p, gen, { ledger })
    expect(r2.status).toBe('skipped_ledger')
    expect(gen).toHaveBeenCalledTimes(1)
    const r3 = await fillLocalCostForProduct(db as never, p, gen, { ledger, forceLedger: true })
    expect(r3.status).toBe('written')
    expect(gen).toHaveBeenCalledTimes(2)
  })
  it('dryRun 은 장부를 보지도 쓰지도 않는다', async () => {
    const gen = vi.fn(async () => ({ text: '[]', grounded: true }))
    const ledger = deps()
    await fillLocalCostForProduct(db as never, p, gen, { ledger, dryRun: true })
    await fillLocalCostForProduct(db as never, p, gen, { ledger, dryRun: true })
    expect(gen).toHaveBeenCalledTimes(2)
    const real = await fillLocalCostForProduct(db as never, p, gen, { ledger })
    expect(real.status).toBe('written')
  })
  it('429 오류는 breaker: 다른 상품도 호출 0', async () => {
    const gen = vi.fn(async () => {
      throw new Error('429 quota exceeded')
    })
    const ledger = deps()
    const r1 = await fillLocalCostForProduct(db as never, p, gen, { ledger })
    expect(r1.status).toBe('stopped')
    const r2 = await fillLocalCostForProduct(db as never, { ...p, productId: 'p2', title: '다낭' }, gen, { ledger })
    expect(r2.status).toBe('skipped_ledger')
    expect(gen).toHaveBeenCalledTimes(1)
  })
})
