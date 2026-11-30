/**
 * 목록 카드 Next Image `sizes` SSOT — 실제 칸 폭에 맞춤(100vw 과다 요청 방지).
 * quality·저장 마스터 폭은 `lib/cover-image-quality.ts` (변경하지 않음).
 */

/** `/products` 기본 그리드: 1열(<sm) / 2열(sm) / 3열(lg), 패딩 px-4/px-6 */
export const PRODUCT_LIST_DEFAULT_CARD_IMAGE_SIZES =
  '(max-width:639px) calc(100vw - 2rem), (max-width:1023px) calc((100vw - 3rem - 1rem) / 2), 360px'

/** 해외 허브 모바일 대표 1장 — 콘텐츠 폭 전체(패딩만 제외) */
export const HUB_FEATURED_MOBILE_CARD_IMAGE_SIZES =
  '(max-width:639px) calc(100vw - 2rem), (max-width:1023px) calc(100vw - 3rem), 360px'

/** 해외 허브 모바일 작은 카드 — `HUB_MOBILE_SMALL_CARD_CELL_WIDTH_CLASS` (한 화면 2장) */
export const HUB_MOBILE_SMALL_CARD_IMAGE_SIZES =
  '(max-width:639px) calc((100vw - 2rem - 0.75rem) / 2), (max-width:1023px) calc((100vw - 3rem - 0.75rem) / 2), 240px'

/** 해외 허브 PC 4열 스크롤 — `MAIN_MENU_PC_CARD_CELL_WIDTH_CLASS` */
export const HUB_PC_FOUR_COL_CARD_IMAGE_SIZES =
  '(min-width:1024px) calc((min(72rem, 100vw) - 6rem - 3rem) / 4), 240px'

export const PRODUCT_CARD_COMPACT_IMAGE_SIZES =
  '(max-width:768px) 42vw, (max-width:1024px) 25vw, 20vw'

export const PRODUCT_CARD_HUB_SQUARE_SMALL_IMAGE_SIZES = '(max-width:1280px) 22vw, 240px'

export const PRODUCT_CARD_HERO_IMAGE_SIZES =
  '(max-width:768px) calc(100vw - 2rem), (max-width:1024px) 50vw, 50vw'

export const PRODUCT_CARD_FEATURED_IMAGE_SIZES =
  '(max-width:768px) calc(100vw - 2rem), (max-width:1024px) 50vw, 40vw'

export function resolveProductCardImageSizes(opts: {
  imageSizes?: string
  hubSquareSmall?: boolean
  compact?: boolean
  hero?: boolean
  featured?: boolean
}): string {
  if (opts.imageSizes?.trim()) return opts.imageSizes.trim()
  if (opts.hubSquareSmall) return PRODUCT_CARD_HUB_SQUARE_SMALL_IMAGE_SIZES
  if (opts.compact) return PRODUCT_CARD_COMPACT_IMAGE_SIZES
  if (opts.hero) return PRODUCT_CARD_HERO_IMAGE_SIZES
  if (opts.featured) return PRODUCT_CARD_FEATURED_IMAGE_SIZES
  return PRODUCT_LIST_DEFAULT_CARD_IMAGE_SIZES
}
