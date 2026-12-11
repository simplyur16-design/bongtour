import { prisma } from '@/lib/prisma'
import { shouldSkipDbAtBuild } from '@/lib/build-time-db'
import { parseCounselingNotes } from '@/lib/parsed-product-types'
import { LUXURY_FALLBACK_IMAGE_URL } from '@/lib/image-fallback'
import { getScheduleFromProduct } from '@/lib/schedule-from-product'
import { getFinalCoverImageUrl } from '@/lib/final-image-selection'
import { jsonWithLeakGuard } from '@/lib/public-response-guard'
import { isOnOrAfterPublicBookableMinDate } from '@/lib/public-bookable-date'
import { publicProductWhereClause } from '@/lib/product-sales-policy'

/** Next 15 GET Route Handler 기본 비캐시 대응 — 메인 위젯 DB 조회 완화 */
export const revalidate = 60

/**
 * REGRESSION-FREEZE[public-no-external-photo-1211]: 공개 추천 위젯은 외부 사진 API 를 부르지 않는다(사장님 2026-12-11 15:00
 * "페이지 열 때는 안 부르게"). 저장 사진이 없으면 기본 이미지(LUXURY_FALLBACK_IMAGE_URL) — manifest
 */

/**
 * GET /api/featured
 * 메인 페이지용 대표 상품 1건: 상품명, 첫 출발일, 첫 가격, 상담 안내, 커버 이미지 URL
 */
export async function GET() {
  try {
    if (shouldSkipDbAtBuild()) {
      return jsonWithLeakGuard(
        {
          title: null,
          departureDate: null,
          priceKrw: null,
          counselingPoints: null,
          coverImageUrl: LUXURY_FALLBACK_IMAGE_URL,
        },
        'api.featured.build-skip',
      )
    }
    const product = await prisma.product.findFirst({
      where: {
        registrationStatus: 'registered',
        travelScope: 'overseas',
        AND: [publicProductWhereClause()],
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        title: true,
        schedule: true,
        bgImageUrl: true,
        counselingNotes: true,
        prices: { orderBy: { date: 'asc' }, take: 1 },
      },
    })

    if (!product) {
      return jsonWithLeakGuard(
        {
          title: null,
          departureDate: null,
          priceKrw: null,
          counselingPoints: null,
          coverImageUrl: LUXURY_FALLBACK_IMAGE_URL,
        },
        'api.featured.empty',
      )
    }

    const scheduleRows = getScheduleFromProduct({ schedule: product.schedule })
    const coverImageUrl: string = getFinalCoverImageUrl({ bgImageUrl: product.bgImageUrl, scheduleDays: scheduleRows }) || LUXURY_FALLBACK_IMAGE_URL

    const firstPrice = product.prices.find((p) => isOnOrAfterPublicBookableMinDate(p.date)) ?? null
    const priceAdult = firstPrice ? (firstPrice as { adult?: number }).adult ?? 0 : 0

    const counselingNotes = parseCounselingNotes(product.counselingNotes)
    const counselingPoints = counselingNotes?.counseling_points ?? []

    const payload = {
      productId: product.id,
      title: product.title,
      departureDate: firstPrice
        ? new Date(firstPrice.date).toISOString().slice(0, 10)
        : null,
      priceKrw: firstPrice && priceAdult > 0 ? priceAdult : null,
      counselingPoints: counselingPoints.map((p) => ({
        title: p.title,
        content: p.content,
        script: p.script,
      })),
      coverImageUrl,
    }
    return jsonWithLeakGuard(payload, 'api.featured')
  } catch (e) {
    console.error('[GET /api/featured] Prisma 또는 후처리 실패 — 빈 페이로드로 응답 (UI 유지)', e)
    if (shouldSkipDbAtBuild()) {
      return jsonWithLeakGuard(
        {
          title: null,
          departureDate: null,
          priceKrw: null,
          counselingPoints: null,
          coverImageUrl: LUXURY_FALLBACK_IMAGE_URL,
        },
        'api.featured.build-skip',
      )
    }
    const fallback = {
      title: null,
      departureDate: null,
      priceKrw: null,
      counselingPoints: null,
      coverImageUrl: LUXURY_FALLBACK_IMAGE_URL,
    }
    return jsonWithLeakGuard(fallback, 'api.featured.fallback')
  }
}
