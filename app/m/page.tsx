import { Suspense } from 'react'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import Header from '@/app/components/Header'
import HomeMobileHub from '@/app/components/home/HomeMobileHub'
import EsimCoralStrip from '@/app/components/EsimCoralStrip'
import HomeEsimProductSection from '@/app/components/home/HomeEsimProductSection'
import HomeTrustSection from '@/app/components/home/HomeTrustSection'
import CustomerReviewsSection from '@/app/components/home/CustomerReviewsSection'
import HomeWorkCasesSection from '@/app/components/home/HomeWorkCasesSection'
import MobileDestinationSearch from '@/app/components/home/MobileDestinationSearch'
import HomeOceanWarmShell from '@/app/components/home/ocean-warm/HomeOceanWarmShell'
import SiteJsonLd from '@/app/components/seo/SiteJsonLd'
import HomeDocumentH1 from '@/app/components/seo/HomeDocumentH1'
import { buildHomePageMetadata } from '@/lib/home-page-metadata'
import { ogImagesForMetadata } from '@/lib/og-images-db'
import { getSeasonalDefaultOgImagePath } from '@/lib/og-image-seasonal'
import { SITE_NAME } from '@/lib/site-metadata'
import { SITE_CONTENT_CLASS } from '@/lib/site-content-layout'
import { isHomeOceanWarmEnabled } from '@/lib/home-ocean-warm-flag'

/**
 * 모바일 홈 — URL은 middleware rewrite로 `/` 유지.
 * REGRESSION-FREEZE[home-ssg-empty-poison]: connection() — PC 홈과 동일 empty-poison 방지 — manifest
 */
export const revalidate = 300

export async function generateMetadata(): Promise<Metadata> {
  let images: Awaited<ReturnType<typeof ogImagesForMetadata>> = [
    { url: getSeasonalDefaultOgImagePath(), width: 1200, height: 630, alt: SITE_NAME },
  ]
  try {
    images = await ogImagesForMetadata('default', SITE_NAME)
  } catch (e) {
    console.error('[home-mobile] generateMetadata og image failed', e)
  }
  // REGRESSION-FREEZE[home-seo-travel-index]: 모바일 홈도 색인 — URL은 / — manifest
  return buildHomePageMetadata(images)
}

// REGRESSION-FREEZE[home-single-device-ssr]: mobile tree at /m — manifest
export default async function HomeMobile() {
  // REGRESSION-FREEZE[home-ssg-empty-poison]: request-time render — manifest
  await connection()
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
            <div className={SITE_CONTENT_CLASS}>
              <MobileDestinationSearch />
            </div>
            <EsimCoralStrip />
            <Suspense fallback={<div className="min-h-[24rem]" aria-hidden />}>
              <HomeMobileHub />
            </Suspense>
            <HomeEsimProductSection />
            <HomeTrustSection />
            <HomeWorkCasesSection oceanWarm />
            <Suspense fallback={<div className="min-h-[10rem]" aria-hidden />}>
              <CustomerReviewsSection oceanWarm />
            </Suspense>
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
          <HomeDocumentH1 />
          <div className={SITE_CONTENT_CLASS}>
            <MobileDestinationSearch />
          </div>
          <EsimCoralStrip />
          <Suspense fallback={<div className="min-h-[24rem]" aria-hidden />}>
            <HomeMobileHub />
          </Suspense>
          <HomeEsimProductSection />
          <HomeTrustSection />
          <HomeWorkCasesSection />
          <Suspense fallback={<div className="min-h-[10rem]" aria-hidden />}>
            <CustomerReviewsSection />
          </Suspense>
        </section>
      </main>
    </div>
  )
}
