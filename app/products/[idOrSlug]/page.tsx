import { resolvePublicProductDisplayFullTitle } from '@/lib/supplier-product-title-display'
import { resolveGeoConsistentDestinationFields, scheduleDayTextsForPlaceEvidence } from '@/lib/public-region-place-label'
import type { Metadata } from 'next'
import { Suspense } from 'react'
import { headers } from 'next/headers'
import { connection } from 'next/server'
import { notFound } from 'next/navigation'
import { getScheduleFromProduct } from '@/lib/schedule-from-product'
import { getFinalCoverImageUrl } from '@/lib/final-image-selection'
import { tryCaptionFromPublicImageUrl } from '@/lib/image-asset-public-caption'
import {
  buildProductPublicSeoDocumentTitle,
  buildProductPublicSeoSocialTitle,
} from '@/lib/product-public-seo-title'
import { applyLocalDepartureDisplayPrefix, resolveDisplayLocalDepartureTags } from '@/lib/local-departure-display-prefix'
import {
  absoluteUrl,
  buildPublicProductDescription,
  DEFAULT_OG_IMAGE_PATH,
  toAbsoluteImageUrl,
} from '@/lib/site-metadata'
import { publicProductPath } from '@/lib/product-public-path'
import { loadProductForMetadataCached } from '@/lib/product-detail-page-cache'
import { resolveProductPageAccess } from '@/lib/resolve-product-page-access'
import { isOverseasTrainingListingKind } from '@/lib/resolve-product-by-path-segment'
import { trainingProgramPublicPath } from '@/lib/overseas-training-program-query'
import { runWithQueryLogScope } from '@/lib/prisma-query-log'
import { ProductDetailPageContent } from '@/app/products/[idOrSlug]/product-detail-page-content'
import ProductDetailPageSkeleton from '@/components/products/ProductDetailPageSkeleton'
import ProductDetailTransitionShell from '@/components/products/ProductDetailTransitionShell'

// `headers()` UA 분기로 라우트가 dynamic — `revalidate` ISR은 적용되지 않음.
// 상품 데이터는 `loadProductDetailRowCached` unstable_cache(v2, 3600s)가 담당.
// 근본 병목·로드맵: docs/ops/product-detail-navigation-root-cause.md

type Props = {
  params: Promise<{ idOrSlug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { idOrSlug } = await params
  return runWithQueryLogScope(`/products/${idOrSlug} [metadata]`, async () => {
    return generateMetadataInner(idOrSlug)
  })
}

async function generateMetadataInner(idOrSlug: string): Promise<Metadata> {
  const { resolved, allowAdminDraft } = await resolveProductPageAccess(idOrSlug)
  if (allowAdminDraft) await connection()
  if (resolved.kind === 'redirect') {
    return { title: '상품' }
  }
  // REGRESSION-FREEZE[seo-training-products-301]: 국외연수는 301 대상 — 혹시 렌더돼도 canonical 은 정식 주소
  if (resolved.kind === 'render' && isOverseasTrainingListingKind(resolved.listingKind)) {
    return {
      title: '국외연수 프로그램',
      alternates: { canonical: trainingProgramPublicPath({ id: resolved.productId, slug: resolved.slug }) },
    }
  }
  if (resolved.kind === 'not_found') {
    return { title: '상품' }
  }

  const p = await loadProductForMetadataCached(resolved.productId)
  if (!p) {
    return { title: '상품' }
  }

  const scheduleRows = getScheduleFromProduct(p)
  const coverUrl = getFinalCoverImageUrl({ bgImageUrl: p.bgImageUrl, scheduleDays: scheduleRows })
  const ogImage = toAbsoluteImageUrl(coverUrl) ?? absoluteUrl(DEFAULT_OG_IMAGE_PATH)
  // REGRESSION-FREEZE[local-departure-display-prefix]: 지방출발 머리말(태그 SSOT, 제목 추론 금지) — manifest
  // REGRESSION-FREEZE[public-title-meta-display-clean]: 탭·og·twitter 제목 = 상세 원명 줄과 같은 표시 정리 — manifest
  const displayTitle = applyLocalDepartureDisplayPrefix(
    resolvePublicProductDisplayFullTitle(p.title),
    resolveDisplayLocalDepartureTags(p),
  )
  // REGRESSION-FREEZE[public-place-label-geo-consistent]: 목적지 나라가 상품 국가와 모순이면 메타도 교정 — manifest
  const geoDest = resolveGeoConsistentDestinationFields(
    { primaryDestination: p.primaryDestination, destination: p.destination },
    {
      title: p.title,
      country: p.country ?? null,
      countryKey: p.countryKey ?? null,
      countryTagKeys: (p.countryTags ?? []).map((t) => t.countryKey),
      cityKey: p.cityKey ?? null,
    },
    { scheduleDayTexts: scheduleDayTextsForPlaceEvidence(scheduleRows as unknown as Record<string, unknown>[]) },
  )
  const desc = buildPublicProductDescription({
    title: displayTitle,
    primaryDestination: geoDest.primaryDestination,
    destination: geoDest.destination,
  })
  const path = publicProductPath(p)
  const seoTitleInput = {
    displayTitle,
    originalTitle: p.originalTitle ? resolvePublicProductDisplayFullTitle(p.originalTitle) : p.originalTitle,
    primaryDestination: geoDest.primaryDestination,
    destination: geoDest.destination,
    duration: p.duration,
  }
  const documentTitle = buildProductPublicSeoDocumentTitle(seoTitleInput)
  const socialTitle = buildProductPublicSeoSocialTitle(seoTitleInput)
  const scheduleImageCaption = scheduleRows.find((d) => d.imageDisplayName?.trim())?.imageDisplayName?.trim()
  const captionFromImageAsset = await tryCaptionFromPublicImageUrl(coverUrl)
  const ogCaption = scheduleImageCaption || captionFromImageAsset
  const ogImageAlt = ogCaption ? `${displayTitle} — ${ogCaption}` : displayTitle
  const isDraft = p.registrationStatus !== 'registered'
  return {
    title: { absolute: isDraft ? `${documentTitle} (관리자 미리보기)` : documentTitle },
    description: desc,
    alternates: { canonical: path },
    ...(isDraft ? { robots: { index: false, follow: false } } : {}),
    openGraph: {
      title: socialTitle,
      description: desc,
      url: path,
      type: 'website',
      images: [{ url: ogImage, alt: ogImageAlt }],
    },
    twitter: {
      card: 'summary_large_image',
      title: socialTitle,
      description: desc,
      images: [ogImage],
    },
  }
}

/**
 * Public product detail. slug 우선 URL; cuid 접근 시 slug가 있으면 permanent redirect.
 * Draft rows render only when `requireAdmin()` succeeds.
 */
export default async function ProductDetailPage({ params }: Props) {
  const { idOrSlug } = await params
  if (typeof idOrSlug !== 'string' || !idOrSlug.trim()) {
    notFound()
  }

  const userAgent = (await headers()).get('user-agent')

  return (
    <ProductDetailTransitionShell idOrSlug={idOrSlug} userAgent={userAgent}>
      {/* null fallback = 본문 통째로 사라졌다 생김(깜빡임). 스켈레톤으로 높이 유지 */}
      <Suspense fallback={<ProductDetailPageSkeleton />}>
        <ProductDetailPageContent idOrSlug={idOrSlug} />
      </Suspense>
    </ProductDetailTransitionShell>
  )
}
