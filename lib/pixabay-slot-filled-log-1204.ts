/**
 * 게이트 v2 Pixabay 칸 채움이 schedule에 반영됐는지 로그로 남긴다.
 * auto-photo-done.filled 는 process-images 경로만 세서 게이트 채움이 0으로 보이므로,
 * 칸 단위(kind: pixabay-slot-filled)와 상품 저장 단위(kind: pixabay-slots-persisted)를 분리한다.
 * 키·요청 URL은 넣지 않는다.
 */
export const PIXABAY_SLOT_FILLED_KIND = 'pixabay-slot-filled'
export const PIXABAY_SLOTS_PERSISTED_KIND = 'pixabay-slots-persisted'

export function pixabaySlotFilledLog(input: {
  productId: string
  day: number
  sourcePhotoId?: string | null
}): {
  kind: typeof PIXABAY_SLOT_FILLED_KIND
  productId: string
  day: number
  sourcePhotoId: string | null
  source: 'pixabay'
} {
  return {
    kind: PIXABAY_SLOT_FILLED_KIND,
    productId: input.productId,
    day: input.day,
    sourcePhotoId: input.sourcePhotoId ?? null,
    source: 'pixabay',
  }
}

export function pixabaySlotsPersistedLog(input: { productId: string; filled: number; wrote: boolean }): {
  kind: typeof PIXABAY_SLOTS_PERSISTED_KIND
  productId: string
  filled: number
  wrote: boolean
} {
  return {
    kind: PIXABAY_SLOTS_PERSISTED_KIND,
    productId: input.productId,
    filled: input.filled,
    wrote: input.wrote,
  }
}
