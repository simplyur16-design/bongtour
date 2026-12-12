import { OVERSEAS_HUB_CATALOG_CLIENT_VERSION } from '@/lib/overseas-hub-catalog-version'
import { safeRevalidatePath, safeRevalidateTag } from '@/lib/safe-next-cache-revalidate'
import { markMegaMenuCountsChanged } from '@/lib/mega-menu-counts-invalidate'

export { OVERSEAS_HUB_CATALOG_CLIENT_VERSION }

/**
 * 자유여행 listing + browse 노출 캐시 무효화.
 * REGRESSION-FREEZE[product-listing-cache-revalidate]: /travel/overseas 포함 — manifest
 * REGRESSION-FREEZE[product-detail-payload-cron-revalidate-safe]: 워커·스크립트는 safeRevalidate — manifest
 * 호출처: 공급사 등록 API 7개, 어드민 PATCH/POST(listingKind·travelScope·registrationStatus 변경 시).
 */
export function revalidateProductListingCaches() {
  safeRevalidateTag('air-hotel-listing', 'product-listing-cache')
  safeRevalidateTag('air-hotel-season', 'product-listing-cache')
  safeRevalidateTag('products-browse', 'product-listing-cache')
  // 메가메뉴 링크 수는 자기 태그 — 등록마다 다시 세지 않고 10분 간격으로 묶어 무효화(lib/mega-menu-counts-invalidate.ts)
  markMegaMenuCountsChanged()
  safeRevalidatePath('/', 'product-listing-cache')
  safeRevalidatePath('/travel/overseas', 'product-listing-cache')
  safeRevalidatePath('/travel/air-hotel', 'product-listing-cache')
  // REGRESSION-FREEZE[seo-sitemap-db-public-only]: 공개 목록이 바뀌면 SSR 상품 목록·사이트맵도 무효화 — manifest
  safeRevalidatePath('/products', 'product-listing-cache')
  safeRevalidatePath('/sitemap.xml', 'product-listing-cache')
  safeRevalidatePath('/sitemap-images.xml', 'product-listing-cache')
}
