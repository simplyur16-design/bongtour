import type { ProductDetailPageLoadRow } from '@/lib/product-detail-page-include'
import {
  buildProductPublicDetailRenderModel,
  type FitMasterWithDays,
  type ProductDetailViewRow,
} from '@/lib/product-public-detail/build-render-model'
import { getOrBuildProductPublicDetailModel } from '@/lib/product-public-detail/get-or-build-model'
import { renderProductDetailFromModel } from '@/lib/product-public-detail/render-from-model'
import { loadSimilarItineraryDetailShelf, type SimilarItineraryDetailShelf } from '@/lib/similar-itinerary-detail-shelf'
import { recordDetailStageSample } from '@/lib/product-detail-stage-timing'

export type { ProductDetailViewRow, FitMasterWithDays }
export { buildProductPublicDetailRenderModel }

export async function ProductDetailView({
  travelProduct,
  fitMaster,
  isMobile,
}: {
  travelProduct: ProductDetailPageLoadRow
  fitMaster: FitMasterWithDays | null
  isMobile: boolean
}) {
  const t0 = Date.now()
  const { model, source } = await getOrBuildProductPublicDetailModel(travelProduct, fitMaster)
  const modelMs = Date.now() - t0
  const view = model.viewProduct
  /**
   * REGRESSION-FREEZE[detail-speed-stream-1208]: 공개(등록) 상세는 비슷한 일정 묶음을 기다리지 않고 본문을 먼저 보낸다(undefined → 화면이 따로 받음).
   * 관리자 미리보기(미등록)만 예전처럼 여기서 같이 만든다 — manifest
   */
  let similarItineraryShelf: SimilarItineraryDetailShelf | null | undefined = undefined
  let shelfMs = 0
  if (travelProduct.registrationStatus !== 'registered') {
    const ts = Date.now()
    similarItineraryShelf = null
    try {
      similarItineraryShelf = await loadSimilarItineraryDetailShelf({
        id: String(view.id),
        slug: view.slug ?? null,
        listingKind: view.listingKind ?? null,
        productType: view.productType ?? null,
      })
    } catch (err) {
      console.error('[similar-itinerary-detail] load failed', String(view.id), err instanceof Error ? err.message : '')
    }
    shelfMs = Date.now() - ts
  }
  recordDetailStageSample({ kind: 'view', key: String(view.id), ms: { model: modelMs, shelf: shelfMs }, note: String(source) })
  return renderProductDetailFromModel(model, travelProduct, isMobile, similarItineraryShelf)
}
