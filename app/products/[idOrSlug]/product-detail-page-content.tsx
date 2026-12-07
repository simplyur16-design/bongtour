import { recordDetailStageSample } from '@/lib/product-detail-stage-timing'
import { headers } from 'next/headers'
import { connection } from 'next/server'
import { notFound, permanentRedirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { ProductDetailView } from '@/app/products/[idOrSlug]/product-detail-view'
import {
  loadProductDetailRowCached,
  consumeProductDetailUnstableCacheMiss,
} from '@/lib/product-detail-page-cache'
import { resolveProductPageAccess } from '@/lib/resolve-product-page-access'
import { isOverseasTrainingListingKind } from '@/lib/resolve-product-by-path-segment'
import { trainingProgramPublicPath } from '@/lib/overseas-training-program-query'
import { runWithQueryLogScope } from '@/lib/prisma-query-log'
import { isMobileUserAgent } from '@/lib/product-detail-viewport-from-ua'
import {
  consumeProductDetailPerf,
  isProductDetailPerfLogEnabled,
  patchProductDetailPerf,
  resetProductDetailPerf,
} from '@/lib/product-detail-perf'
import ProductDetailServerReadySignal from '@/components/products/ProductDetailServerReadySignal'
import { isAirHotelFitItineraryProduct, isAirHotelProduct } from '@/lib/air-hotel-product-ssot'
import { ProductAirlineFilterProvider } from '@/app/components/detail/product-airline-filter-context'
import { fetchAirlineFilterDataForProduct } from '@/lib/airline-variant-departures'

const FIT_ITINERARY_MASTER_DETAIL_INCLUDE = {
  days: {
    orderBy: { dayNumber: 'asc' as const },
    include: {
      activities: {
        orderBy: { order: 'asc' as const },
        include: { validation: true },
      },
    },
  },
} as const

function loadFitItineraryMasterForProduct(
  productId: string,
  productType: string | null | undefined,
  listingKind: string | null | undefined,
) {
  if (!isAirHotelFitItineraryProduct({ productType, listingKind })) return Promise.resolve(null)
  return prisma.fitItineraryMaster.findUnique({
    where: { productId },
    include: FIT_ITINERARY_MASTER_DETAIL_INCLUDE,
  })
}

/** Suspense 경계 안 — 스트리밍·`loading.tsx` fallback과 함께 전환 중 스켈레톤 표시 */
export async function ProductDetailPageContent({ idOrSlug }: { idOrSlug: string }) {
  return runWithQueryLogScope(`/products/${idOrSlug}`, () => productDetailPageInner(idOrSlug))
}

async function productDetailPageInner(idOrSlug: string) {
  const perfPage = isProductDetailPerfLogEnabled()
  if (perfPage) resetProductDetailPerf()
  const t0 = perfPage ? Date.now() : 0

  // REGRESSION-FREEZE[detail-speed-stream-1208]: 단계별 시간은 환경변수 없이 항상 표본으로 남긴다(숫자·상품 id만) — manifest
  const stageT0 = Date.now()
  const tResolved = perfPage ? Date.now() : 0
  const { resolved, allowAdminDraft } = await resolveProductPageAccess(idOrSlug)
  const resolveMs = perfPage ? Date.now() - tResolved : 0

  if (allowAdminDraft) await connection()

  // REGRESSION-FREEZE[seo-training-products-301]: middleware 조회 실패 시 폴백 — 국외연수는 정식 주소로
  if (!allowAdminDraft && resolved.kind !== 'not_found' && isOverseasTrainingListingKind(resolved.listingKind)) {
    permanentRedirect(
      trainingProgramPublicPath({
        id: resolved.kind === 'render' ? resolved.productId : resolved.slug,
        slug: resolved.slug,
      }),
    )
  }
  if (resolved.kind === 'redirect') {
    permanentRedirect(`/products/${resolved.slug}`)
  }
  if (resolved.kind === 'not_found') {
    notFound()
  }

  const productId = resolved.productId
  const stageResolveMs = Date.now() - stageT0
  // 항공사 필터 데이터(예약가능 회차 id → 항공사) — 상세 행 로드와 병렬. 실패·데이터 없음 → null(필터 UI 없음)
  const airlineFilterDataPromise = allowAdminDraft
    ? Promise.resolve(null)
    : fetchAirlineFilterDataForProduct(productId).catch(() => null)

  const stageProductT0 = Date.now()
  const tProduct = perfPage ? Date.now() : 0
  const { row: travelProduct, selectKind } = await loadProductDetailRowCached(productId, allowAdminDraft)
  const productMs = perfPage ? Date.now() - tProduct : 0
  const stageProductMs = Date.now() - stageProductT0

  if (perfPage) {
    patchProductDetailPerf({ selectKind })
  }

  if (!travelProduct) {
    notFound()
  }

  const listingKind = 'listingKind' in travelProduct ? travelProduct.listingKind : null
  const productType = resolved.productType ?? travelProduct.productType
  const isFitItinerary = isAirHotelFitItineraryProduct({ productType, listingKind })
  // slim DTO hit여도 에어텔은 fitMaster 필요 — payload miss 시 getOrBuild가 full row로 재빌드
  const stageFitT0 = Date.now()
  const fitMaster =
    selectKind === 'slim' && !isFitItinerary
      ? null
      : await loadFitItineraryMasterForProduct(productId, productType, listingKind)

  const stageFitMs = Date.now() - stageFitT0
  const userAgent = (await headers()).get('user-agent')
  const isMobile = isMobileUserAgent(userAgent)

  // 에어텔 상세는 별도 가격행(priceRowsForPublic)·달력 — 항공사 필터 미적용(패널도 없음)
  const airlineFilterData = isAirHotelProduct({ listingKind, productType: travelProduct.productType })
    ? null
    : await airlineFilterDataPromise
  const stageAirlineWaitMs = Date.now() - stageFitT0 - stageFitMs
  if (!allowAdminDraft) {
    recordDetailStageSample({
      kind: 'page',
      key: productId,
      ms: {
        resolve: stageResolveMs,
        product: stageProductMs,
        fit: stageFitMs,
        airlineWait: stageAirlineWaitMs,
        beforeView: Date.now() - stageT0,
      },
      note: String(selectKind),
    })
  }

  const tView = perfPage ? Date.now() : 0
  const view = (
    <>
      {/* REGRESSION-FREEZE[airline-variant-group]: 상세 항공사별 가격 · ?airline= → 메인 달력·가격 필터 — manifest */}
      {/* REGRESSION-FREEZE[a5-two-buttons-1030]: 항공사 영역은 여기(머리말 위) 렌더 금지 — 상세 본문 안 히어로 다음 */}
      <ProductAirlineFilterProvider data={airlineFilterData}>
        <ProductDetailView
          travelProduct={travelProduct}
          fitMaster={fitMaster}
          isMobile={isMobile}
        />
      </ProductAirlineFilterProvider>
      <ProductDetailServerReadySignal productId={productId} />
    </>
  )
  const viewMs = perfPage ? Date.now() - tView : 0

  if (perfPage) {
    patchProductDetailPerf({ viewMs })
    const cacheMiss = consumeProductDetailUnstableCacheMiss()
    const cacheLabel =
      allowAdminDraft ? 'draft-fresh' : cacheMiss === true ? 'miss' : cacheMiss === false ? 'hit' : 'unknown'
    const snap = consumeProductDetailPerf()
    console.log(
      `[product-detail-perf] slug=${idOrSlug} resolve=${resolveMs}ms product+fit=${productMs}ms view=${viewMs}ms total=${Date.now() - t0}ms cache=${cacheLabel} selectKind=${snap?.selectKind ?? selectKind} payload=${snap?.payloadSource ?? 'n/a'} parseMs=${snap?.parseMs ?? 'n/a'} payloadBytes=${snap?.payloadBytes ?? 0}`,
    )
  }

  return view
}
