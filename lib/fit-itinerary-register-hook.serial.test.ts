import { beforeEach, describe, expect, it, vi } from 'vitest'

const gen = vi.fn()
vi.mock('@/lib/fit-itinerary-generate-for-product', () => ({ generateFitItineraryForProduct: (id: string) => gen(id) }))
vi.mock('@/lib/register-airtel-fit-enrich', () => ({ persistRegisterAirtelFitAfterConfirm: vi.fn() }))

import { __resetFitHookSerialForTest, fireFitItineraryGenerationAfterRegisterSerial } from '@/lib/fit-itinerary-register-hook'

const AIRTEL = { productType: 'air-hotel', listingKind: 'air_hotel_free' }

describe('한진 등록 경로 Fit 훅(줄 세움) — Gemini 실제 호출 없음(모의)', () => {
  beforeEach(() => {
    gen.mockReset()
    __resetFitHookSerialForTest()
    vi.useFakeTimers()
  })

  it('에어텔이 아니면 호출하지 않는다', async () => {
    fireFitItineraryGenerationAfterRegisterSerial('p1', 'travel', 'travel')
    await vi.advanceTimersByTimeAsync(20000)
    expect(gen).not.toHaveBeenCalled()
  })

  it('에어텔 상품은 동시 1·호출 사이 5초 이상으로 한 번씩만 호출한다', async () => {
    gen.mockResolvedValue({ success: true, masterId: 'm' })
    fireFitItineraryGenerationAfterRegisterSerial('a', AIRTEL.productType, AIRTEL.listingKind)
    fireFitItineraryGenerationAfterRegisterSerial('b', AIRTEL.productType, AIRTEL.listingKind)
    fireFitItineraryGenerationAfterRegisterSerial('c', AIRTEL.productType, AIRTEL.listingKind, { gapMs: 1 }) // 5초 미만 요청도 5초로 올림
    await vi.advanceTimersByTimeAsync(1)
    expect(gen.mock.calls.map((x) => x[0])).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(4990)
    expect(gen.mock.calls.map((x) => x[0])).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(20)
    expect(gen.mock.calls.map((x) => x[0])).toEqual(['a', 'b'])
    await vi.advanceTimersByTimeAsync(5100)
    expect(gen.mock.calls.map((x) => x[0])).toEqual(['a', 'b', 'c'])
  })

  it('429·결제·한도 오류가 나면 뒤 호출을 모두 멈춘다(재시도 없음)', async () => {
    gen.mockResolvedValueOnce({ success: false, reason: 'gemini_failed', error: '429 Too Many Requests' })
    fireFitItineraryGenerationAfterRegisterSerial('a', AIRTEL.productType, AIRTEL.listingKind)
    fireFitItineraryGenerationAfterRegisterSerial('b', AIRTEL.productType, AIRTEL.listingKind)
    await vi.advanceTimersByTimeAsync(30000)
    expect(gen.mock.calls.map((x) => x[0])).toEqual(['a'])
  })
})
