'use client'

import type { ProductPlaceEvidence } from '@/lib/public-title-place-evidence'
import ProductHeroCarousel from '@/app/components/detail/ProductHeroCarousel'
import FitItineraryHeroInfoPanel, {
  type FitItineraryHeroInfoPanelProps,
} from '@/app/components/detail/FitItineraryHeroInfoPanel'
import HeroStickyInfoAside from '@/app/components/detail/HeroStickyInfoAside'
import { ProductHeroTitleLines } from '@/app/components/detail/product-detail-visual'
import { resolvePublicDetailHeroTitles } from '@/lib/bongtour-product-display-title-ssot'
import {
  applyLocalDeparturePrefixToHeroTitles,
  } from '@/lib/local-departure-display-prefix'
import type { LocalDepartureTag } from '@/lib/product-listing-kind'

type CarouselProps = {
  heroUrl: string | null
  daySlides: Parameters<typeof ProductHeroCarousel>[0]['daySlides']
  productTitle: string
  heroImageSourceType?: string | null
  heroImagePhotographer?: string | null
  heroImageAuthorProfileUrl?: string | null
  heroImageIsGenerated?: boolean | null
  heroImageSeoKeywordOverlay?: string | null
  primaryDestination?: string | null
  destination?: string | null
  /** 상품 국가 근거 — 짧은 제목 place 대조용 (viewProduct.publicPlaceEvidence) */
  placeEvidence?: ProductPlaceEvidence | null
}

type Props = CarouselProps & {
  /** 지방출발 표시 머리말 태그 — `resolveDetailLocalDepartureTags(product)` */
  localDepartureTags?: readonly LocalDepartureTag[] | null
  infoPanel: FitItineraryHeroInfoPanelProps
  supplierLabel?: string | null
  airtelRegionLine?: string | null
  onScrollToExampleItinerary?: () => void
}

/** 자유여행 상세 — 패키지와 동일 풀폭 히어로 + 좌측 제목 + 우측 정보 카드(데스크톱) / 모바일 스택 */
export default function FitItineraryHeroSection({
  heroUrl,
  daySlides,
  productTitle,
  heroImageSourceType,
  heroImagePhotographer,
  heroImageAuthorProfileUrl,
  heroImageIsGenerated,
  heroImageSeoKeywordOverlay,
  primaryDestination,
  destination,
  placeEvidence,
  localDepartureTags,
  infoPanel,
  supplierLabel,
  airtelRegionLine,
  onScrollToExampleItinerary,
}: Props) {
  // REGRESSION-FREEZE[public-detail-hero-short-listing]: 히어로 short · 옆 원 상품명 — manifest
  // REGRESSION-FREEZE[local-departure-display-prefix]: 지방출발 머리말(태그 SSOT, 제목 추론 금지) — manifest
  const heroTitles = applyLocalDeparturePrefixToHeroTitles(resolvePublicDetailHeroTitles({
    title: productTitle,
    duration: infoPanel.duration || infoPanel.durationLabel,
    primaryDestination: primaryDestination ?? null,
    destination: destination ?? null,
    placeEvidence: placeEvidence ?? null,
  }), localDepartureTags)
  const panelProps: FitItineraryHeroInfoPanelProps = {
    ...infoPanel,
    title: heroTitles.listingTitle,
  }
  return (
    <section className="relative w-full overflow-hidden" aria-label="상품 소개">
      <div className="relative w-full h-[min(46vh,380px)] min-h-[220px] sm:h-[min(52vh,440px)] sm:min-h-[300px] lg:h-[70vh] lg:min-h-[520px] lg:max-h-[720px]">
        <div
          className="absolute inset-0 z-[1]"
          style={{ filter: 'brightness(1.06) contrast(1.12) saturate(1.20)' }}
        >
          <ProductHeroCarousel
            heroUrl={heroUrl}
            daySlides={daySlides}
            productTitle={heroTitles.heroTitle}
            heroImageSourceType={heroImageSourceType ?? null}
            heroImagePhotographer={heroImagePhotographer ?? null}
            heroImageAuthorProfileUrl={heroImageAuthorProfileUrl ?? null}
            heroImageIsGenerated={heroImageIsGenerated ?? null}
            heroImageSeoKeywordOverlay={heroImageSeoKeywordOverlay ?? null}
            primaryDestination={primaryDestination ?? null}
            destination={destination ?? null}
            fillParent
            className="absolute inset-0 h-full w-full rounded-none border-0 shadow-none"
          />
        </div>

        <div
          className="pointer-events-none absolute inset-0 z-[10] bg-gradient-to-r from-black/45 via-black/15 to-black/30"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute inset-0 z-[10]"
          style={{
            background:
              'linear-gradient(to top, rgba(31,27,45,0.55) 0%, rgba(31,27,45,0.20) 40%, transparent 70%)',
          }}
          aria-hidden
        />

        {heroImageSeoKeywordOverlay ? (
          <div className="absolute left-3 top-3 z-[35] lg:left-4">
            <span className="inline-flex items-center gap-1 rounded-md border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
              {heroImageSeoKeywordOverlay}
            </span>
          </div>
        ) : null}

        <div className="absolute inset-x-0 bottom-0 z-[25] pointer-events-none">
          <div className="mx-auto w-full max-w-7xl px-6 pb-14 pr-6 text-white lg:px-8 lg:pb-20 lg:pr-48">
            <div className="max-w-4xl pointer-events-auto">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-bt-brand-gold-strong px-3 py-1 text-xs font-bold text-bt-text-navy shadow-md md:text-sm">
                  예시일정
                </span>
                {supplierLabel ? (
                  <span className="inline-flex items-center rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm md:text-sm">
                    {supplierLabel}
                  </span>
                ) : null}
                {airtelRegionLine ? (
                  <span
                    className="text-sm font-semibold text-white md:text-base"
                    style={{ textShadow: '0 2px 12px rgba(31,27,45,0.6)' }}
                  >
                    {airtelRegionLine}
                  </span>
                ) : null}
              </div>

              <ProductHeroTitleLines
                title={heroTitles.heroTitle}
                className="max-w-xl text-2xl font-bold leading-[1.35] tracking-[0.02em] sm:text-3xl lg:text-4xl lg:leading-[1.35]"
                style={{ textShadow: '0 2px 12px rgba(31,27,45,0.6)' }}
              />
              {heroTitles.heroSubtitle ? (
                <p
                  className="mt-2 max-w-xl text-sm font-medium text-white/90 sm:text-base"
                  style={{ textShadow: '0 2px 10px rgba(31,27,45,0.55)' }}
                >
                  {heroTitles.heroSubtitle}
                </p>
              ) : null}

              {onScrollToExampleItinerary ? (
                <button
                  type="button"
                  onClick={onScrollToExampleItinerary}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-bt-brand-gold-strong px-5 py-2.5 text-[15px] font-bold tracking-wide text-white shadow-md transition hover:bg-[#c89619] md:gap-2 md:px-6 md:py-3 md:text-[18px]"
                >
                  예시일정보기
                  <span aria-hidden className="text-[0.9em] leading-none">
                    →
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* REGRESSION-FREEZE[public-detail-hero-info-card-inset]: max-h=히어로 기준 — 100vh 중앙배치로 위·아래 잘림 금지 — manifest */}
        {/* REGRESSION-FREEZE[public-detail-hero-sticky-fit-title]: 스크롤 금지·제목 line-clamp — manifest */}
        <HeroStickyInfoAside fitKey={panelProps.title}>
          <FitItineraryHeroInfoPanel {...panelProps} showTitle fitTitleInSticky />
        </HeroStickyInfoAside>
      </div>

      <div className="relative z-[30] mx-4 -mt-14 rounded-2xl bg-white p-5 shadow-lg sm:-mt-12 sm:p-6 lg:hidden">
        <FitItineraryHeroInfoPanel {...panelProps} showTitle />
      </div>
    </section>
  )
}
