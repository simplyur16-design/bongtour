import Link from 'next/link'
import Header from '@/app/components/Header'
import TravelProductDetail from '@/app/components/travel/TravelProductDetail'
import PrivateTravelProductDetail from '@/app/components/travel/PrivateTravelProductDetail'
import MobileProductDetail from '@/app/components/travel/MobileProductDetail'
import VerygoodTravelProductDetail from '@/app/components/travel/verygood/VerygoodTravelProductDetail'
import VerygoodMobileProductDetail from '@/app/components/travel/verygood/VerygoodMobileProductDetail'
import YbtourTravelProductDetail from '@/app/components/travel/ybtour/YbtourTravelProductDetail'
import YbtourMobileProductDetail from '@/app/components/travel/ybtour/YbtourMobileProductDetail'
import ProductJsonLd from '@/app/components/seo/ProductJsonLd'
import ProductDetailCopyGuard from '@/app/components/travel/ProductDetailCopyGuard'
import { ItineraryViewLazy } from '@/components/itinerary/ItineraryViewLazy'
import { formatDepartureConditionForProduct } from '@/lib/minimum-departure-extract'
import { buildProductMetaChips } from '@/lib/product-meta-chips'
import { isAirHotelDetailVariant } from '@/lib/air-hotel-product-ssot'
import { publicProductPath } from '@/lib/product-public-path'
import { formatPublicDestinationDisplayLabel } from '@/lib/bongtour-product-display-title-ssot'
import { applyLocalDepartureDisplayPrefix, resolveDetailLocalDepartureTags } from '@/lib/local-departure-display-prefix'
import type { SimilarItineraryDetailShelf } from '@/lib/similar-itinerary-detail-shelf'
import type {
  ProductPublicDetailAirHotelRenderModel,
  ProductPublicDetailRenderModel,
} from '@/lib/product-public-detail/types'
import { mergeViewProductWithYbtourSlice } from '@/lib/product-public-detail/ybtour-payload-slim'
import type { ProductDetailViewRow } from '@/lib/product-public-detail/build-render-model'
import { resolvePublicTripDurationLabel } from '@/lib/derive-trip-nights-days'

/**
 * REGRESSION-FREEZE[trip-duration-hashtag-leak]: 상세 히어로·귀국일 박일 — 렌더 시점 도출(캐시 payload·DB 미기록).
 * 빈 duration은 제목 머리 구간 일수, 해시태그 부분 일정 누수는 머리 구간으로.
 */
function withPublicTripDuration<T extends { duration?: string | null; title?: string | null }>(p: T): T {
  const label = resolvePublicTripDurationLabel({ duration: p.duration, title: p.title })
  if (label === (p.duration ?? null) || (label == null && !String(p.duration ?? '').trim())) return p
  return { ...p, duration: label }
}

function resolveSeoProductPath(
  seo: { productPath?: string },
  product: { id: string | number; slug?: string | null },
): string {
  const fromSeo = seo.productPath?.trim()
  if (fromSeo) return fromSeo
  return publicProductPath({ id: String(product.id), slug: product.slug ?? null })
}

export function renderProductDetailFromModel(
  model: ProductPublicDetailRenderModel,
  travelProduct: Pick<ProductDetailViewRow, 'id' | 'registrationStatus'>,
  isMobile: boolean,
  /** undefined 면 화면이 본문 뒤에 따로 받아 그린다(detail-speed-stream-1208) */
  similarItineraryShelf: SimilarItineraryDetailShelf | null | undefined = undefined,
) {
  const isAdminDraftPreview = travelProduct.registrationStatus !== 'registered'

  if (isAirHotelDetailVariant(model.variant)) {
    const airModel0 = model as ProductPublicDetailAirHotelRenderModel
    const product = withPublicTripDuration(airModel0.viewProduct)
    const airModel: ProductPublicDetailAirHotelRenderModel = {
      ...airModel0,
      travelProductScalars: {
        ...airModel0.travelProductScalars,
        duration:
          resolvePublicTripDurationLabel({
            duration: airModel0.travelProductScalars.duration,
            title: airModel0.viewProduct.title,
          }) ?? airModel0.travelProductScalars.duration,
      },
    }
    const airtelDefaultDate = airModel.priceInfo.departureDateFrom
    const airtelDefaultFacts = product.departureKeyFactsByDate?.[airtelDefaultDate] ?? null
    // REGRESSION-FREEZE[public-card-no-kr-departure-place]: airtel travelCities scrub — manifest
    const airtelTravelCitiesLine = formatPublicDestinationDisplayLabel(
      product.primaryDestination,
      product.destination,
    )
    const airtelMeetingDefault = (() => {
      const merged = [product.meetingInfoRaw, product.meetingPlaceRaw]
        .filter((x): x is string => Boolean(x?.trim()))
        .join(' · ')
      if (merged.trim()) return merged.trim()
      const fb = product.meetingFallbackText?.trim()
      if (fb) return fb
      return '미팅장소는 상담 시 확인하여 안내드리겠습니다.'
    })()

    const { seo } = airModel
    return (
      <>
        {airModel.registrationStatus === 'registered' ? (
          <ProductJsonLd
            productId={travelProduct.id}
            productPath={resolveSeoProductPath(seo, product)}
            name={applyLocalDepartureDisplayPrefix(product.title ?? '', resolveDetailLocalDepartureTags(product))}
            description={seo.productDescription}
            imageUrl={seo.coverUrl}
            offers={seo.offers}
            breadcrumbItems={seo.breadcrumbItems}
            itinerary={seo.itinerary}
          />
        ) : null}
        <ProductDetailCopyGuard>
          {isAdminDraftPreview ? (
            <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm font-medium text-amber-950">
              관리자 미리보기 · 등록 확정 전 상품입니다. 일반 사용자에게는 표시되지 않습니다.
              <Link href="/admin/pending" className="ml-2 underline">
                등록대기
              </Link>
            </div>
          ) : null}
          <Header />
          <ItineraryViewLazy
            // REGRESSION-FREEZE[fit-public-schedule-fallback]: Fit 마스터 없으면 schedule 표시 — manifest
            mode="example"
            master={airModel.masterArg}
            travelCoreInfo={{
              productAirline: product.airline ?? null,
              travelCitiesLine: airtelTravelCitiesLine,
              meetingDefault: airtelMeetingDefault,
              productMetaChips: buildProductMetaChips(product, { departureFactsOverride: airtelDefaultFacts }),
              flightExposurePolicy: product.flightExposurePolicy ?? null,
              departureKeyFactsByDate: product.departureKeyFactsByDate,
              departureKeyFactsByDepartureId: product.departureKeyFactsByDepartureId,
              departureConditionLine: formatDepartureConditionForProduct(product),
              duration: product.duration,
              originSource: product.originSource,
              applyFlightManualCorrectionOverlay: product.applyFlightManualCorrectionOverlay,
              flightManualCorrection: product.flightManualCorrection ?? null,
            }}
            product={{
              id: String(product.id),
              title: product.title,
              productType: airModel.travelProductScalars.productType,
              originSource: airModel.travelProductScalars.originSource,
              originCode: airModel.travelProductScalars.originCode,
              bgImageUrl: airModel.travelProductScalars.bgImageUrl,
              bgImagePhotographer: airModel.travelProductScalars.bgImagePhotographer,
              bgImageSourceUrl: airModel.travelProductScalars.bgImageSourceUrl ?? null,
              primaryDestination: product.primaryDestination ?? null,
              schedule: product.schedule ?? null,
              bgImageSource: product.bgImageSource ?? null,
              bgImageIsGenerated: product.bgImageIsGenerated ?? null,
              bgImagePlaceName: airModel.travelProductScalars.bgImagePlaceName,
              bgImageRehostSearchLabel: airModel.travelProductScalars.bgImageRehostSearchLabel,
              heroImageSeoKeywordOverlay: airModel.heroImageSeoKeywordOverlay,
              flightStructured: product.flightStructured ?? null,
              minimumDepartureCount: product.minimumDepartureCount ?? null,
              minimumDepartureText: product.minimumDepartureText ?? null,
              hotelSummaryText: product.hotelSummaryText ?? null,
              hotelNames: product.hotelNames ?? null,
              includedText: product.includedText ?? null,
              excludedText: product.excludedText ?? null,
              optionalToursStructured: product.optionalToursStructured ?? null,
              optionalToursPasteRaw: product.optionalToursPasteRaw ?? null,
              optionalTourSummaryRaw:
                product.optionalToursPasteRaw?.trim() ||
                product.optionalTourDisplayNoticeFinal?.trim() ||
                product.optionalTourNoticeRaw?.trim() ||
                null,
              shoppingCount: product.shoppingCount ?? null,
              shoppingItems: product.shoppingItems ?? null,
              shoppingCautionNoticeRaw: product.shoppingNoticeRaw ?? null,
              airtelHotelInfoJson: airModel.travelProductScalars.airtelHotelInfoJson,
              flightAdminJson: airModel.adminFlightRaw,
              duration: airModel.travelProductScalars.duration,
              reservationNoticeRaw: product.reservationNoticeRaw ?? null,
              mustKnowItems: product.mustKnowItems ?? null,
              travelScope: airModel.travelProductScalars.travelScope,
              listingKind: airModel.travelProductScalars.listingKind,
              airportTransferType: airModel.travelProductScalars.airportTransferType,
            }}
            prices={airModel.priceRowsForPublic}
            priceInfo={airModel.priceInfo}
          />
        </ProductDetailCopyGuard>
      </>
    )
  }

  if (model.variant !== 'package') {
    throw new Error(`[renderProductDetailFromModel] unsupported variant: ${model.variant}`)
  }
  const { ybtourDetailProduct, showEsimCrossSell, seo } = model
  const viewProduct = {
    ...withPublicTripDuration(model.viewProduct),
    similarItineraryShelf,
  }
  const ybtourProduct = mergeViewProductWithYbtourSlice(viewProduct, ybtourDetailProduct)

  const packageDetailMobile = <MobileProductDetail product={viewProduct} showEsimCrossSell={showEsimCrossSell} />
  const packageDetailDesktop = model.isPrivateOrSemi ? (
    <PrivateTravelProductDetail product={viewProduct} showEsimCrossSell={showEsimCrossSell} />
  ) : (
    <TravelProductDetail product={viewProduct} showEsimCrossSell={showEsimCrossSell} />
  )

  const detailMobile = model.isPackageItineraryBody
    ? packageDetailMobile
    : model.publicConsumptionModuleKey === 'verygoodtour' ? (
        <VerygoodMobileProductDetail product={viewProduct} showEsimCrossSell={showEsimCrossSell} />
      ) : model.publicConsumptionModuleKey === 'ybtour' ? (
        <YbtourMobileProductDetail product={ybtourProduct} showEsimCrossSell={showEsimCrossSell} />
      ) : (
        packageDetailMobile
      )

  const detailDesktop = model.isPackageItineraryBody
    ? packageDetailDesktop
    : model.publicConsumptionModuleKey === 'verygoodtour' ? (
        <VerygoodTravelProductDetail product={viewProduct} showEsimCrossSell={showEsimCrossSell} />
      ) : model.publicConsumptionModuleKey === 'ybtour' ? (
        <YbtourTravelProductDetail product={ybtourProduct} showEsimCrossSell={showEsimCrossSell} />
      ) : (
        packageDetailDesktop
      )

  return (
    <>
      {model.registrationStatus === 'registered' ? (
        <ProductJsonLd
          productId={travelProduct.id}
          productPath={resolveSeoProductPath(seo, viewProduct)}
          name={applyLocalDepartureDisplayPrefix(viewProduct.title ?? '', resolveDetailLocalDepartureTags(viewProduct))}
          description={seo.productDescription}
          imageUrl={seo.coverUrl}
          offers={seo.offers}
          breadcrumbItems={seo.breadcrumbItems}
          itinerary={seo.itinerary}
        />
      ) : null}
      <ProductDetailCopyGuard>
        {isAdminDraftPreview ? (
          <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm font-medium text-amber-950">
            관리자 미리보기 · 등록 확정 전 상품입니다. 일반 사용자에게는 표시되지 않습니다.
            <Link href="/admin/pending" className="ml-2 underline">
              등록대기
            </Link>
          </div>
        ) : null}
        {isMobile ? (
          <>
            <Header />
            {detailMobile}
          </>
        ) : (
          detailDesktop
        )}
      </ProductDetailCopyGuard>
    </>
  )
}
