'use client'

import { useMemo } from 'react'
import {
  HUB_MOBILE_SMALL_CARD_CELL_WIDTH_CLASS,
  HUB_MOBILE_SMALL_CARD_ROW_CLASS,
} from '@/lib/hub-main-menu-card-layout'
import {
  HUB_FEATURED_MOBILE_CARD_IMAGE_SIZES,
  HUB_MOBILE_SMALL_CARD_IMAGE_SIZES,
} from '@/lib/product-card-image-sizes'
import { splitHeroPlusSmall } from '@/lib/hub-gallery-rotation'
import { isOwnCountryProduct } from '@/lib/overseas-country-text-evidence'
import HubProductCardScrollRow from '@/components/products/HubProductCardScrollRow'
import EsimProductListNativeCard from '@/app/components/travel/EsimProductListNativeCard'
import { ProductResultCard, type ResultItem } from '@/components/products/ProductResultsList'

type Props = {
  items: ResultItem[]
  formatWon: (n: number | null) => string
  seasonalPickIds?: ReadonlySet<string> | null
  rotationSeed: number
  scopeKey: string
  interleaveEsim?: boolean
  /** 나라 페이지: 대표(큰) 카드는 이 나라 자기 상품 중에서 고른다 */
  heroPreferCountryKeys?: readonly string[]
}

/** 모바일 — 큰 카드 1(상단) + 작은 카드 2장 노출 가로 스크롤 */
export default function ProductHubGalleryGrid({
  items,
  formatWon,
  seasonalPickIds,
  rotationSeed,
  scopeKey,
  interleaveEsim = false,
  heroPreferCountryKeys,
}: Props) {
  const { featured } = useMemo(() => {
    const preferIds =
      heroPreferCountryKeys && heroPreferCountryKeys.length > 0
        ? new Set(items.filter((it) => isOwnCountryProduct(it, heroPreferCountryKeys)).map((it) => it.id))
        : null
    return splitHeroPlusSmall(items, rotationSeed, scopeKey, preferIds)
  }, [items, rotationSeed, scopeKey, heroPreferCountryKeys])

  const smallCards = featured ? items.filter((it) => it.id !== featured.id) : items

  if (!featured && items.length === 0) return null

  return (
    <div className="flex w-full min-w-0 flex-col gap-3 sm:gap-4">
      {featured ? (
        <div className="min-w-0">
          <ProductResultCard
            item={featured}
            formatWon={formatWon}
            seasonalPickBadge={Boolean(seasonalPickIds?.has(featured.id))}
            imageSizes={HUB_FEATURED_MOBILE_CARD_IMAGE_SIZES}
          />
        </div>
      ) : null}
      {smallCards.length > 0 ? (
        <HubProductCardScrollRow
          ariaLabel={`${scopeKey} 상품`}
          scrollClassName={HUB_MOBILE_SMALL_CARD_ROW_CLASS}
        >
          {interleaveEsim ? (
            <li key="esim-native-lead" className={HUB_MOBILE_SMALL_CARD_CELL_WIDTH_CLASS}>
              <EsimProductListNativeCard compact />
            </li>
          ) : null}
          {smallCards.map((item) => (
            <li key={item.id} className={HUB_MOBILE_SMALL_CARD_CELL_WIDTH_CLASS}>
              <ProductResultCard
                item={item}
                formatWon={formatWon}
                seasonalPickBadge={Boolean(seasonalPickIds?.has(item.id))}
                imageSizes={HUB_MOBILE_SMALL_CARD_IMAGE_SIZES}
              />
            </li>
          ))}
        </HubProductCardScrollRow>
      ) : null}
    </div>
  )
}
