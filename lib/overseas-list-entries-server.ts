/**
 * 해외여행 목록 「나라 → 도시 + N박M일」 항목 — 서버(DB 읽기만).
 * 목록 문서 ISR(300초)과 같은 주기로 한 번 계산해 캐시한다. 공급사·외부 요청 0, DB 쓰기 0.
 * 공개 해외 패키지 상품(목록과 같은 where)의 제목·목적지·박일·일정 일수 칸만 읽는다.
 */
import { unstable_cache } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { shouldSkipDbAtBuild } from '@/lib/build-time-db'
import { publicProductSsrIndexWhere } from '@/lib/public-product-ssr-index'
import {
  buildOverseasListEntries,
  type OverseasListEntry,
  type OverseasListProductRow,
} from '@/lib/overseas-country-city-nights-list'

async function loadUncached(): Promise<OverseasListEntry[]> {
  try {
    const rows = await prisma.product.findMany({
      where: publicProductSsrIndexWhere('overseas_package'),
      select: {
        id: true,
        slug: true,
        title: true,
        duration: true,
        tripNights: true,
        tripDays: true,
        listingKind: true,
        productType: true,
        originSource: true,
        primaryDestination: true,
        destination: true,
        cityKey: true,
        countryKey: true,
        // 비교 페이지와 같은 근거(일정 행 수 — 일수를 못 읽을 때만 쓴다)
        itineraryDays: { select: { day: true }, orderBy: { day: 'asc' }, take: 10 },
      },
      take: 3000,
    })
    const list: OverseasListProductRow[] = rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      duration: r.duration,
      tripNights: r.tripNights,
      tripDays: r.tripDays,
      listingKind: r.listingKind,
      productType: r.productType,
      originSource: r.originSource,
      primaryDestination: r.primaryDestination,
      destination: r.destination,
      cityKey: r.cityKey,
      countryKey: r.countryKey,
      scheduleDayCount: r.itineraryDays.length || null,
    }))
    return buildOverseasListEntries(list)
  } catch (e) {
    console.error('[overseas-list-entries] DB unavailable — falling back to the existing list', e)
    return []
  }
}

/** 빈 배열이면 화면은 기존 목록 그대로 */
export async function loadOverseasListEntries(): Promise<OverseasListEntry[]> {
  if (shouldSkipDbAtBuild()) return []
  return unstable_cache(loadUncached, ['overseas-list-entries-v3'], { revalidate: 300, tags: ['products-browse'] })()
}
