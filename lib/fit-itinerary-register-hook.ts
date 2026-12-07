import { isAirHotelFitItineraryProduct } from '@/lib/air-hotel-product-ssot'
import { generateFitItineraryForProduct } from '@/lib/fit-itinerary-generate-for-product'
import { persistRegisterAirtelFitAfterConfirm } from '@/lib/register-airtel-fit-enrich'

/** confirm 저장 직후 fire-and-forget — preview JSON 있으면 persist만, 없으면 Gemini 생성 */
export function fireFitItineraryGenerationAfterRegister(
  productId: string,
  productType: string | null | undefined,
  registerFitItineraryGeminiJson?: string | null,
  listingKind?: string | null,
): void {
  if (!isAirHotelFitItineraryProduct({ productType, listingKind })) return
  void (async () => {
    if (registerFitItineraryGeminiJson?.trim()) {
      await persistRegisterAirtelFitAfterConfirm(
        productId,
        registerFitItineraryGeminiJson,
        productType,
        listingKind,
      )
      return
    }
    const result = await generateFitItineraryForProduct(productId)
    if (!result.success && result.reason !== 'already_exists') {
      console.error(`[fit-itinerary-hook] failed for ${productId}:`, result.reason, result.error)
    }
  })().catch((err) => {
    console.error(`[fit-itinerary-hook] failed for ${productId}:`, err)
  })
}

/**
 * 대량 적재 경로(한진 등록대기 적재)용 — 같은 훅을 쓰되 Gemini 호출을 줄 세운다.
 * 사장님 2026-12-07 22:2x 규칙: 동시 1·호출 사이 5초 이상·상품당 1회(재시도 없음)·429/결제·한도 오류 나면 이후 호출 전부 중단.
 * REGRESSION-FREEZE[hanjin-fit-hook-1207]: 한진 등록 경로도 에어텔이면 추천일정 생성 훅을 건다(줄 세움·중단 장치 포함) — manifest
 */
const FIT_HOOK_MIN_GAP_MS = 5000
const FIT_HOOK_STOP_RE = /429|quota|billing|resource[_ ]?exhausted|rate.?limit|payment|limit/i
let fitHookChain: Promise<void> = Promise.resolve()
let fitHookStopped = false

export function fireFitItineraryGenerationAfterRegisterSerial(
  productId: string,
  productType: string | null | undefined,
  listingKind?: string | null,
  opts: { gapMs?: number } = {},
): void {
  if (!isAirHotelFitItineraryProduct({ productType, listingKind })) return
  const gap = Math.max(FIT_HOOK_MIN_GAP_MS, opts.gapMs ?? FIT_HOOK_MIN_GAP_MS)
  fitHookChain = fitHookChain
    .then(async () => {
      if (fitHookStopped) return
      const result = await generateFitItineraryForProduct(productId)
      if (!result.success && result.reason !== 'already_exists') {
        console.error(`[fit-itinerary-hook] failed for ${productId}:`, result.reason, result.error)
        if (FIT_HOOK_STOP_RE.test(`${result.reason ?? ''} ${result.error instanceof Error ? result.error.message : String(result.error ?? '')}`)) {
          fitHookStopped = true
        }
      }
      await new Promise((r) => setTimeout(r, gap))
    })
    .catch((err) => {
      console.error(`[fit-itinerary-hook] failed for ${productId}:`, err)
      if (FIT_HOOK_STOP_RE.test(String(err))) fitHookStopped = true
    })
}

/** 테스트용 */
export function __resetFitHookSerialForTest(): void {
  fitHookChain = Promise.resolve()
  fitHookStopped = false
}
