import { Suspense } from 'react'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import Header from './components/Header'
import { HomeHubCardDebugServerPanel } from './components/home/HomeHubCardDebugServerPanel'
import { getCachedHomeHubTravelCardCover } from '@/lib/home-page-data-cached'
import { getHomeHubCardHybridResolutionDetail } from '@/lib/home-hub-card-hybrid-core'
import { getHomeHubActiveFile } from '@/lib/home-hub-resolve-images'
import SeasonCurationHero from './components/home/SeasonCurationHero'
import SeasonProductGrid from './components/home/SeasonProductGrid'
import EsimCoralStrip from './components/EsimCoralStrip'
import HomeEsimProductSection from './components/home/HomeEsimProductSection'
import HomeTrustSection from './components/home/HomeTrustSection'
import PersonaCuratedDestinations from './components/home/PersonaCuratedDestinations'
import AirHotelProductGrid from './components/home/AirHotelProductGrid'
import ServiceInfoCards from './components/home/ServiceInfoCards'
import CustomerReviewsSection from './components/home/CustomerReviewsSection'
import HomeWorkCasesSection from './components/home/HomeWorkCasesSection'
import HomeOceanWarmShell from './components/home/ocean-warm/HomeOceanWarmShell'
import HomeWhyBongtourSection from './components/home/ocean-warm/HomeWhyBongtourSection'
import SiteJsonLd from '@/app/components/seo/SiteJsonLd'
import HomeDocumentH1 from '@/app/components/seo/HomeDocumentH1'
import { buildHomePageMetadata } from '@/lib/home-page-metadata'
import { ogImagesForMetadata } from '@/lib/og-images-db'
import { getSeasonalDefaultOgImagePath } from '@/lib/og-image-seasonal'
import { SITE_NAME } from '@/lib/site-metadata'
import { isHomeOceanWarmEnabled } from '@/lib/home-ocean-warm-flag'

/**
 * build 시 shouldSkipDbAtBuild → 빈 시즌/상품 셸이 Full Route Cache에 박히면
 * 배포 후 수 분간 리스트·히어로가 비어 보인다 (business empty-poison 동일).
 * REGRESSION-FREEZE[home-ssg-empty-poison]: connection() — manifest
 */
export const revalidate = 300

export async function generateMetadata(): Promise<Metadata> {
  let images: Awaited<ReturnType<typeof ogImagesForMetadata>> = [
    { url: getSeasonalDefaultOgImagePath(), width: 1200, height: 630, alt: SITE_NAME },
  ]
  try {
    images = await ogImagesForMetadata('default', SITE_NAME)
  } catch (e) {
    console.error('[home-page] generateMetadata og image failed', e)
  }
  // REGRESSION-FREEZE[home-seo-travel-index]: 홈 메타 SSOT — manifest
  return buildHomePageMetadata(images)
}

async function loadOverseasDebug() {
  let overseasCover: Awaited<ReturnType<typeof getCachedHomeHubTravelCardCover>> = null
  let overseasDetail: ReturnType<typeof getHomeHubCardHybridResolutionDetail> =
    getHomeHubCardHybridResolutionDetail('overseas', {
      activeSnapshot: null,
      productPoolOverseasUrl: null,
      productPoolDomesticUrl: null,
    })

  if (process.env.NODE_ENV !== 'production') {
    try {
      overseasCover = await getCachedHomeHubTravelCardCover('overseas')
    } catch (e) {
      console.error('[Home] overseas hub cover', e)
    }

    const hubActive = getHomeHubActiveFile()
    const hubSnap = hubActive ? { images: hubActive.images, imageSourceModes: hubActive.imageSourceModes } : null
    try {
      overseasDetail = getHomeHubCardHybridResolutionDetail('overseas', {
        activeSnapshot: hubSnap,
        productPoolOverseasUrl: overseasCover?.imageSrc ?? null,
        productPoolDomesticUrl: null,
      })
    } catch (e) {
      console.error('[Home] overseas hub detail', e)
    }
  }

  return { overseasCover, overseasDetail }
}

/** 메인 PC 트리 — 모바일 UA는 middleware rewrite → `app/m/page.tsx` */
export default async function Home() {
  // REGRESSION-FREEZE[home-ssg-empty-poison]: request-time render — manifest
  await connection()
  // REGRESSION-FREEZE[home-cold-skip-hub-cover-pool]: prod skips product_pool cover scan — manifest
  // REGRESSION-FREEZE[home-single-device-ssr]: desktop tree only; mobile at /m — manifest
  const { overseasCover, overseasDetail } = await loadOverseasDebug()
  const oceanWarm = isHomeOceanWarmEnabled()

  if (oceanWarm) {
    return (
      <HomeOceanWarmShell>
        <SiteJsonLd />
        {/* REGRESSION-FREEZE[home-main-nav-chips-on-narrow]: 좁은 폭에서도 MAIN_NAV 5칩 — manifest */}
        <Header />
        <main className="flex-1">
          <section className="ow-live-shell" aria-label="Bong투어 메인 소개 및 서비스 허브">
            <HomeDocumentH1 />
            {/* REGRESSION-FREEZE[home-season-grid-no-itinerary-join]: hero도 Suspense — TTFB 블로킹 완화 — manifest */}
            <Suspense fallback={<div className="min-h-[14rem]" aria-hidden />}>
              <SeasonCurationHero sectionId="season-curation-main" />
            </Suspense>
            <Suspense fallback={<div className="min-h-[10rem]" aria-hidden />}>
              <PersonaCuratedDestinations oceanWarm />
            </Suspense>
            <Suspense fallback={<div className="min-h-[12rem]" aria-hidden />}>
              <SeasonProductGrid oceanWarm />
            </Suspense>
            <HomeWhyBongtourSection />
            <EsimCoralStrip />
            <HomeEsimProductSection />
            <AirHotelProductGrid oceanWarm />
            <ServiceInfoCards oceanWarm />
            <HomeTrustSection />
            <HomeWorkCasesSection oceanWarm />
            <Suspense fallback={<div className="min-h-[10rem]" aria-hidden />}>
              <CustomerReviewsSection oceanWarm />
            </Suspense>
            {process.env.NODE_ENV !== 'production' ? (
              <div className="relative border-t border-bt-border-soft/80 pt-3 md:pt-4">
                <HomeHubCardDebugServerPanel overseasPick={overseasCover} overseasDetail={overseasDetail} />
              </div>
            ) : null}
          </section>
        </main>
      </HomeOceanWarmShell>
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-bt-page">
      <SiteJsonLd />
      {/* REGRESSION-FREEZE[home-main-nav-chips-on-narrow]: 좁은 폭에서도 MAIN_NAV 5칩 — manifest */}
      <Header />
      <main className="flex-1">
        <section
          className="relative overflow-x-hidden bg-gradient-to-b from-white via-bt-bg-lavender-soft to-bt-bg-lavender/80"
          aria-label="Bong투어 메인 소개 및 서비스 허브"
        >
          <div
            className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(ellipse_90%_60%_at_15%_-10%,rgba(143,122,200,0.11),transparent_50%)]"
            aria-hidden
          />
          <div
            className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(ellipse_70%_50%_at_90%_10%,rgba(167,139,200,0.09),transparent_45%)]"
            aria-hidden
          />
          <div
            className="pointer-events-none absolute inset-0 z-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.55)_0%,transparent_50%)]"
            aria-hidden
          />
          <HomeDocumentH1 />
          <SeasonCurationHero sectionId="season-curation-main" />
          <EsimCoralStrip />
          <Suspense fallback={<div className="min-h-[12rem]" aria-hidden />}>
            <SeasonProductGrid />
          </Suspense>
          <HomeEsimProductSection />
          <div className="relative border-t border-bt-border-soft/80 bg-gradient-to-b from-bt-bg-lavender-soft/70 to-transparent pt-3 md:pt-4">
            <HomeHubCardDebugServerPanel overseasPick={overseasCover} overseasDetail={overseasDetail} />
          </div>
        </section>
        <Suspense fallback={<div className="min-h-[10rem]" aria-hidden />}>
          <PersonaCuratedDestinations />
        </Suspense>
        <AirHotelProductGrid />
        <ServiceInfoCards />
        <HomeTrustSection />
        <HomeWorkCasesSection />
        <Suspense fallback={<div className="min-h-[10rem]" aria-hidden />}>
          <CustomerReviewsSection />
        </Suspense>
      </main>
    </div>
  )
}
