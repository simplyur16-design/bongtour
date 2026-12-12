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
  buildOverseasListEntries, attachPoolPhotosToEntries,
  type OverseasListEntry,
  type OverseasListProductRow,
} from '@/lib/overseas-country-city-nights-list'
import { imageDHashMany } from '@/lib/image-dhash-server'
import { storedPhotosOfProduct, STORED_PHOTO_PREFIX } from '@/lib/overseas-list-photos'



/** 캐시 없이 한 번 계산(목록 서버·전체 검사·외부 사진 채우기 작업이 같은 항목을 쓴다) */
export async function loadOverseasListEntriesFresh(): Promise<OverseasListEntry[]> {
  return loadUncached()
}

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
        // 대표사진 후보(저장된 대표·일차 사진과 장소 메타) — 카드 도시와 맞는 사진 고르기(12/12 20:57)
        bgImageUrl: true,
        bgImageSourceUrl: true,
        bgImageSource: true,
        bgImageSourceType: true,
        bgImagePhotographer: true,
        schedule: true,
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
      photos: storedPhotosOfProduct(r),
    }))
    const entries = buildOverseasListEntries(list)
    // 사진 순서 ① 저장 사진 라이브러리 — 상품 사진에 맞는 게 없는 항목만(Gemini 생성 사진 제외, 원본 주소 있는 것만)
    const poolRows = await prisma.photoPool.findMany({
      where: { filePath: { startsWith: STORED_PHOTO_PREFIX }, sourceUrl: { not: null }, NOT: { source: { in: ['Gemini', 'gemini'] } } },
      select: { filePath: true, sourceUrl: true, cityName: true },
      take: 20000,
    })
    attachPoolPhotosToEntries(entries, poolRows.map((p) => ({ url: p.filePath, meta: p.cityName ?? null, source: p.sourceUrl })))
    // 카드 도시와 맞는 사진만 내용 지문(dHash) — 주소가 달라도 같은 사진이면 목록 카드 중복으로 본다
    const hashes = await imageDHashMany(entries.flatMap((e) => (e.photos ?? []).map((ph) => ph.url)))
    for (const e of entries) if (e.photos) e.photos = e.photos.map((ph) => ({ ...ph, hash: hashes.get(ph.url) ?? null }))
    return entries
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
