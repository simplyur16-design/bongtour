import { describe, expect, it } from 'vitest'
import { COVER_IMAGE_LIST_NEXT_QUALITY } from '@/lib/cover-image-quality'
import {
  HUB_FEATURED_MOBILE_CARD_IMAGE_SIZES,
  HUB_MOBILE_SMALL_CARD_IMAGE_SIZES,
  HUB_PC_FOUR_COL_CARD_IMAGE_SIZES,
  PRODUCT_LIST_DEFAULT_CARD_IMAGE_SIZES,
  resolveProductCardImageSizes,
} from '@/lib/product-card-image-sizes'

describe('product-card-image-sizes', () => {
  it('does not change list Next Image quality', () => {
    expect(COVER_IMAGE_LIST_NEXT_QUALITY).toBe(80)
  })

  it('default and hub sizes do not request full 100vw', () => {
    expect(PRODUCT_LIST_DEFAULT_CARD_IMAGE_SIZES.includes('100vw)')).toBe(false)
    expect(PRODUCT_LIST_DEFAULT_CARD_IMAGE_SIZES).toContain('calc(100vw - 2rem)')
    expect(HUB_FEATURED_MOBILE_CARD_IMAGE_SIZES).toContain('calc(100vw - 2rem)')
    expect(HUB_FEATURED_MOBILE_CARD_IMAGE_SIZES.includes('100vw)')).toBe(false)
    expect(HUB_MOBILE_SMALL_CARD_IMAGE_SIZES).toContain('/ 2)')
    expect(HUB_MOBILE_SMALL_CARD_IMAGE_SIZES.includes('100vw)')).toBe(false)
    expect(HUB_PC_FOUR_COL_CARD_IMAGE_SIZES).toContain('/ 4)')
  })

  it('explicit imageSizes wins; compact/hubSquareSmall/hero fallbacks stay distinct', () => {
    expect(resolveProductCardImageSizes({ imageSizes: '120px' })).toBe('120px')
    expect(resolveProductCardImageSizes({ compact: true })).toContain('42vw')
    expect(resolveProductCardImageSizes({ hubSquareSmall: true })).toContain('240px')
    expect(resolveProductCardImageSizes({ hero: true })).toContain('50vw')
    expect(resolveProductCardImageSizes({})).toBe(PRODUCT_LIST_DEFAULT_CARD_IMAGE_SIZES)
  })
})
