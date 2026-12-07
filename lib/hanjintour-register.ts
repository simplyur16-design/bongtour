/**
 * 한진관광 수집 → 등록대기 upsert.
 * 진입은 출발일·원문 성인 요금 검사를 거친 뒤에만 쓴다. 지역·특수지역 선정 필터는 없다(2026-11-21 사장님 지시).
 * registrationStatus 는 pending 만 기록한다. 공개(registered)로 바꾸는 분기는 없다.
 * 가격은 파서가 남긴 양의 정수만 저장하고, 없는 아동·유아 요금을 성인가로 채우지 않는다.
 * REGRESSION-FREEZE[hanjintour-register-pending-only]: 등록대기 전용·원문 정수 가격 — manifest
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import type { ExistingProductRegionRow } from '@/lib/hanjintour-region-filter'
import {
  hanjintourShouldEnqueuePending,
  type HanjintourDeparture,
  type HanjintourScheduleDay,
} from '@/lib/hanjintour-parse'
import { HANJINTOUR_SUPPLIER_KEY } from '@/lib/hanjintour-supplier-key'
import {
  hanjintourItineraryDayInputs,
  hanjintourScheduleHasPhotoOrKeyword,
  hanjintourScheduleRow,
  mergeHanjintourScheduleKeepingExisting,
} from '@/lib/hanjintour-itinerary'
import { deleteStaleItineraryDaysWithoutHero, insertMissingItineraryDays, upsertItineraryDays, type ItineraryDayInput } from '@/lib/upsert-itinerary-days-hanatour'
import { ensureBrandIdForKey } from '@/lib/ensure-product-brand'
import { computeDepartureSlotKeyFromDate } from '@/lib/departure-slot-key'
import { recomputeProductDepartureCacheSafe } from '@/lib/product-departure-cache'
import { registerGeoTagSyncOpts, resolveMegaMenuGeoForRegister } from '@/lib/register-resolve-mega-menu-geo'
import { syncProductGeoTagsForRegister } from '@/lib/sync-product-geo-tags'
import type { ProductLocationKeyPrismaFields } from '@/lib/product-location-key-match'
import { detectDomesticKoreaProductWriteData } from '@/lib/register-ingest-reject-domestic-korea'
import { stripNonVisitGeoPhrases } from '@/lib/geo-country-evidence-sanitize'
import {
  classifyHanjintourCategory,
  isHanjintourDomesticListing,
  type HanjintourCategory,
} from '@/lib/hanjintour-category'

export const HANJINTOUR_PENDING_STATUS = 'pending' as const

export type HanjintourRegisterInput = {
  gdsNo: string
  title: string
  categoryPaths: string[][]
  departures: HanjintourDeparture[]
  days?: HanjintourScheduleDay[]
  existingRows: ExistingProductRegionRow[]
  todayIso?: string
  duration?: string | null
  originUrl?: string | null
}

export type HanjintourSkipReason =
  | 'missing_code'
  | 'not_selected'
  | 'no_departure'
  | 'bad_price'
  | 'already_public'
  | 'domestic'

export type HanjintourDepartureWrite = {
  date: string
  adultPrice: number
  childBedPrice: number | null
  infantPrice: number | null
  statusRaw: string | null
  evtNo: string
  airline: string | null
}

export type HanjintourPendingPlan = {
  ok: true
  originSource: typeof HANJINTOUR_SUPPLIER_KEY
  originCode: string
  title: string
  registrationStatus: typeof HANJINTOUR_PENDING_STATUS
  scheduleJson: string
  /** 원문 일정에서 만든 ItineraryDay 입력(일차별 원문 보존 계층). 일정이 없으면 빈 배열 */
  itineraryDays: ItineraryDayInput[]
  priceFrom: number
  airline: string | null
  duration: string | null
  originUrl: string | null
  departures: HanjintourDepartureWrite[]
  /** 원문 GNB 분류 경로 기준 분류(패키지·자유여행·테마여행·지방출발) */
  category: HanjintourCategory
  basis: string
}

export type HanjintourRegisterPlan = HanjintourPendingPlan | { ok: false; reason: HanjintourSkipReason; basis?: string }

function originalPositiveInt(n: number | null | undefined): number | null | 'bad' {
  if (n == null) return null
  if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0) return 'bad'
  return n
}

/** 일차 행: 원문 필드(cities·spots·hotels·meals·description)에 일차 title·routeText·호텔·식사 문구를 원문 이름만으로 더한다. */
function scheduleRows(days: HanjintourScheduleDay[] | undefined) {
  return (days ?? []).map((d) => hanjintourScheduleRow(d))
}

function scheduleJson(days: HanjintourScheduleDay[] | undefined): string {
  return JSON.stringify(scheduleRows(days))
}

/**
 * 수집 진입점. 오늘 이후 원문 성인 요금이 있는 출발일이 있을 때만 pending 계획을 만든다(지역 필터 없음).
 */
export function planHanjintourPendingEnqueue(input: HanjintourRegisterInput): HanjintourRegisterPlan {
  const originCode = String(input.gdsNo ?? '').trim()
  const title = String(input.title ?? '').trim()
  if (!originCode || !title) return { ok: false, reason: 'missing_code' }

  const basis = '목록 상품 전체 수집(지역 필터 없음)'
  // REGRESSION-FREEZE[ingest-domestic-skip-category-1122]: 국내 목적지는 등록대기에 넣지 않는다 — manifest
  if (isHanjintourDomesticListing(title, input.categoryPaths)) return { ok: false, reason: 'domestic', basis }

  const todayIso = input.todayIso ?? new Date().toISOString().slice(0, 10)
  if (!hanjintourShouldEnqueuePending({ departures: input.departures ?? [] }, todayIso)) {
    return { ok: false, reason: 'no_departure', basis }
  }

  const departures: HanjintourDepartureWrite[] = []
  for (const d of input.departures ?? []) {
    if (!d.date || d.date < todayIso) continue
    const adult = originalPositiveInt(d.adultPrice)
    if (adult === 'bad') return { ok: false, reason: 'bad_price', basis }
    if (adult == null) continue
    const child = originalPositiveInt(d.childPrice)
    const infant = originalPositiveInt(d.infantPrice)
    if (child === 'bad' || infant === 'bad') return { ok: false, reason: 'bad_price', basis }
    departures.push({
      date: d.date,
      adultPrice: adult,
      childBedPrice: child,
      infantPrice: infant,
      statusRaw: d.status,
      evtNo: d.evtNo,
      airline: d.airline ?? null,
    })
  }
  if (departures.length === 0) return { ok: false, reason: 'no_departure', basis }

  const priceFrom = Math.min(...departures.map((d) => d.adultPrice))
  return {
    ok: true,
    originSource: HANJINTOUR_SUPPLIER_KEY,
    originCode,
    title,
    registrationStatus: HANJINTOUR_PENDING_STATUS,
    scheduleJson: scheduleJson(input.days),
    itineraryDays: hanjintourItineraryDayInputs(scheduleRows(input.days)),
    priceFrom,
    airline: departures.find((d) => d.airline)?.airline ?? null,
    duration: input.duration ?? null,
    originUrl: input.originUrl?.trim() || null,
    departures,
    category: classifyHanjintourCategory(title, input.categoryPaths),
    basis,
  }
}

export type HanjintourTitleGeoSkipReason =
  | 'empty_title'
  | 'resolve_failed'
  | 'no_country'
  | 'title_lacks_country_or_city'

/** 제목 안에 지명이 독립 표기로 있는가(「남프랑스」「파리와」는 허용, 「인도네시아」 속 「인도」는 불허) */
export function hanjintourTitleHasPlaceName(title: string, name: string | null | undefined): boolean {
  const n = String(name ?? '').trim()
  if (n.length < 2) return false
  const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`${esc}(?=$|[^\\uac00-\\ud7a3]|일주|여행|와|과|의|및|에서|로|으로)`).test(title)
}

/**
 * 한진 제목만으로 geo를 판정한다(일정 문자열 제외). 판정된 나라·도시명이 제목에 그대로 없으면 태그하지 않는다.
 * 반환 reason 은 로그용(DB 스키마 변경 없음).
 */
export async function resolveHanjintourTitleGeo(
  prisma: PrismaClient | Prisma.TransactionClient,
  title: string,
): Promise<
  | { geo: ProductLocationKeyPrismaFields; syncOpts: ReturnType<typeof registerGeoTagSyncOpts>; reason: null }
  | { geo: null; syncOpts: null; reason: HanjintourTitleGeoSkipReason }
> {
  const raw = String(title ?? '').trim()
  if (!raw) return { geo: null, syncOpts: null, reason: 'empty_title' }
  const t = stripNonVisitGeoPhrases(raw).replace(/\s+/g, ' ').trim()
  // 판정용 제목에서만 비방문 표현(「#비즈니스」「썬라이즈」 등)을 지운다. 저장 제목은 그대로.
  const geoInput = {
    title: t,
    originSource: HANJINTOUR_SUPPLIER_KEY,
    destination: null,
    destinationRaw: null,
    primaryDestination: null,
    bodyText: null,
  }
  let resolved: Awaited<ReturnType<typeof resolveMegaMenuGeoForRegister>>
  try {
    resolved = await resolveMegaMenuGeoForRegister(prisma as never, geoInput)
  } catch {
    return { geo: null, syncOpts: null, reason: 'resolve_failed' }
  }
  const geo = resolved.geo
  if (!geo?.countryKey) return { geo: null, syncOpts: null, reason: 'no_country' }
  // 권역 대표(코카서스·북유럽-발트 등)는 제목에 권역명이 없어도, 판정된 나라가 전부 제목에 국가명으로 있으면 확실로 본다.
  const plan = resolved.multiPlan
  const allPlanCountriesNamed =
    plan.kind === 'multi' &&
    plan.countryKeys.length > 0 &&
    plan.countryKeys.every((k) => (plan.titleCountryKeys ?? []).includes(k))
  let countryCityNamed = false
  if (!allPlanCountriesNamed && !hanjintourTitleHasPlaceName(t, geo.country) && !hanjintourTitleHasPlaceName(t, geo.city)) {
    // 「파리 7일」처럼 나라명 없이 그 나라 마스터 도시명만 제목에 있는 경우
    try {
      const cities = await prisma.city.findMany({
        where: { countryKey: geo.countryKey, isActive: true },
        select: { koreanLabel: true },
      })
      countryCityNamed = cities.some((c) => hanjintourTitleHasPlaceName(t, c.koreanLabel))
    } catch {
      countryCityNamed = false
    }
  }
  if (
    !allPlanCountriesNamed &&
    !countryCityNamed &&
    !hanjintourTitleHasPlaceName(t, geo.country) &&
    !hanjintourTitleHasPlaceName(t, geo.city)
  ) {
    return { geo: null, syncOpts: null, reason: 'title_lacks_country_or_city' }
  }
  return { geo, syncOpts: registerGeoTagSyncOpts(geoInput, null, null), reason: null }
}

function departureDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`)
}

/** 02:00 정기 가격 창(lib/hanjintour-price-sweep.ts)이 쓰는 출발일별 성인가·상태 행(달력 원문 그대로) */
export type HanjintourDeparturePriceStatusRow = { evtNo: string; date: string; adultPrice: number; statusRaw: string | null }

/**
 * 공개 상품의 출발일별 성인가·상태만 쓴다(02:00 정기 가격 창 전용). 아래 등록 경로와 같은 출발 키(computeDepartureSlotKeyFromDate(날짜, null, evtNo))로 upsert.
 * 상품 칸·아동/유아가·항공사는 건드리지 않고, 출발 행을 지우지 않는다.
 */
export async function upsertHanjintourDeparturePriceStatus(
  prisma: Pick<PrismaClient, 'productDeparture'>,
  productId: string,
  rows: readonly HanjintourDeparturePriceStatusRow[],
): Promise<number> {
  let n = 0
  for (const row of rows) {
    const departureDateValue = departureDate(row.date)
    const departureSlotKey = computeDepartureSlotKeyFromDate(departureDateValue, null, row.evtNo)
    await prisma.productDeparture.upsert({
      where: { productId_departureSlotKey: { productId, departureSlotKey } },
      create: {
        productId,
        departureDate: departureDateValue,
        departureSlotKey,
        adultPrice: row.adultPrice,
        statusRaw: row.statusRaw,
        supplierDepartureCodeCandidate: row.evtNo,
      },
      update: { adultPrice: row.adultPrice, statusRaw: row.statusRaw, supplierDepartureCodeCandidate: row.evtNo },
    })
    n += 1
  }
  return n
}

/**
 * pending 계획만 쓴다. 이미 공개된 행은 가격·상태 모두 건드리지 않는다.
 */
export async function applyHanjintourPendingPlan(
  prisma: PrismaClient,
  plan: HanjintourRegisterPlan,
): Promise<{ ok: true; productId: string; registrationStatus: typeof HANJINTOUR_PENDING_STATUS } | { ok: false; reason: HanjintourSkipReason }> {
  if (!plan.ok) return plan
  if (plan.registrationStatus !== HANJINTOUR_PENDING_STATUS || plan.originSource !== HANJINTOUR_SUPPLIER_KEY) {
    return { ok: false, reason: 'not_selected' }
  }

  const existing = await prisma.product.findUnique({
    where: { originSource_originCode: { originSource: plan.originSource, originCode: plan.originCode } },
    select: { id: true, registrationStatus: true, schedule: true },
  })
  if (existing?.registrationStatus === 'registered') return { ok: false, reason: 'already_public' }

  const brandId = await ensureBrandIdForKey(prisma, HANJINTOUR_SUPPLIER_KEY)

  // 다른 7곳 등록 흐름과 같은 메가메뉴 geo SSOT(resolve → 저장 → syncProductGeoTagsForRegister).
  // 한진은 일정 문자열로 나라를 판정하지 않고, 제목에 나라·도시명이 그대로 있을 때만 태그한다.
  // 판정 실패·불확실은 적재를 막지 않는다(geo 없이 pending 저장, 사유는 로그).
  const titleGeo = await resolveHanjintourTitleGeo(prisma, plan.title)
  const geo = titleGeo.geo
  if (!geo) {
    console.info('[hanjintour-register] geo tag skipped', { originCode: plan.originCode, reason: titleGeo.reason })
  }

  // 이미 힐·사진 채움이 넣은 사진·키워드가 있는 대기 상품은 일정을 덮어쓰지 않고 빈 칸만 병합한다(사진·키워드·대표 사진 보존).
  // 대표 사진(bgImage*)은 이 쓰기 어디에도 없다.
  const keepExisting =
    existing != null && existing.schedule != null && hanjintourScheduleHasPhotoOrKeyword(existing.schedule)
      ? mergeHanjintourScheduleKeepingExisting(existing.schedule, JSON.parse(plan.scheduleJson) as Array<Record<string, unknown>>)
      : null

  const data = {
    originSource: plan.originSource,
    originCode: plan.originCode,
    title: plan.title,
    originalTitle: plan.title,
    registrationStatus: HANJINTOUR_PENDING_STATUS,
    schedule: keepExisting ? keepExisting.schedule : plan.scheduleJson,
    priceFrom: plan.priceFrom,
    priceCurrency: 'KRW',
    airline: plan.airline,
    duration: plan.duration,
    originUrl: plan.originUrl,
    productType: plan.category.kind,
    travelScope: plan.category.travelScope,
    themeTags: plan.category.themeTag,
    localDepartureTag: plan.category.localDepartureTag,
    ...(brandId ? { brandId } : {}),
    ...(geo ?? {}),
  }

  // REGRESSION-FREEZE[domestic-korea-ingest-block-1201]: 국내 상품 저장 금지(일정 구간·제목·국가) — manifest
  if (detectDomesticKoreaProductWriteData(data as Record<string, unknown>).domestic) {
    console.info('[hanjintour-register] domestic save blocked', { originCode: plan.originCode })
    return { ok: false, reason: 'domestic' }
  }

  const product = existing
    ? await prisma.product.update({ where: { id: existing.id }, data, select: { id: true } })
    : await prisma.product.create({ data, select: { id: true } })

  if (geo) {
    try {
      // pending 상품만 여기 온다(registered는 위에서 already_public). 상태·가격·제목은 바꾸지 않는다.
      await syncProductGeoTagsForRegister(
        prisma,
        product.id,
        geo,
        titleGeo.syncOpts,
      )
    } catch (e) {
      console.warn('[hanjintour-register] geo tag sync skipped', { productId: product.id, error: String(e) })
    }
  }

  for (const row of plan.departures) {
    const departureDateValue = departureDate(row.date)
    const departureSlotKey = computeDepartureSlotKeyFromDate(departureDateValue, null, row.evtNo)
    const create: Prisma.ProductDepartureUncheckedCreateInput = {
      productId: product.id,
      departureDate: departureDateValue,
      departureSlotKey,
      adultPrice: row.adultPrice,
      childBedPrice: row.childBedPrice,
      infantPrice: row.infantPrice,
      statusRaw: row.statusRaw,
      supplierDepartureCodeCandidate: row.evtNo,
      carrierName: row.airline,
    }
    const update: Prisma.ProductDepartureUncheckedUpdateInput = {
      adultPrice: row.adultPrice,
      statusRaw: row.statusRaw,
      supplierDepartureCodeCandidate: row.evtNo,
      carrierName: row.airline,
      ...(row.childBedPrice != null ? { childBedPrice: row.childBedPrice } : {}),
      ...(row.infantPrice != null ? { infantPrice: row.infantPrice } : {}),
    }
    await prisma.productDeparture.upsert({
      where: { productId_departureSlotKey: { productId: product.id, departureSlotKey } },
      create,
      update,
    })
  }

  // 원문 일정표(ItineraryDay): 게이트 no_itinerary_days 의 근거. 일정이 없으면 건드리지 않는다.
  // 일반: 같은 수집 한 번 안에서 삭제 후 재적재.
  // 사진·키워드 보존 병합 상품: 기존 행은 삭제하지 않는다. 0행이면 생성, 있으면 빠진 일차만 추가(heroImageBundle 보존).
  // 실패해도 pending 적재는 막지 않는다.
  const itineraryDays = keepExisting ? hanjintourItineraryDayInputs(keepExisting.rows) : plan.itineraryDays
  if (itineraryDays.length > 0) {
    try {
      if (keepExisting) {
        const have = await prisma.itineraryDay.count({ where: { productId: product.id } })
        if (have === 0) await upsertItineraryDays(prisma, product.id, itineraryDays)
        else {
          await insertMissingItineraryDays(prisma, product.id, itineraryDays)
          await deleteStaleItineraryDaysWithoutHero(prisma, product.id, itineraryDays)
        }
      } else {
        // 일차 대표 이미지(heroImageBundle)가 이미 들어 있는 행이 하나라도 있으면 삭제·재적재하지 않고 빠진 일차만 추가한다.
        // 새 원문에 없고 번들도 없는 낡은 일차만 제거(schedule 병합과 같은 규칙).
        const withHero = existing
          ? await prisma.itineraryDay.findMany({
              where: { productId: product.id, heroImageBundle: { not: null } },
              select: { day: true, heroImageBundle: true },
            })
          : []
        if (withHero.some((r) => typeof r.heroImageBundle === 'string' && r.heroImageBundle.trim() !== '')) {
          await insertMissingItineraryDays(prisma, product.id, itineraryDays)
          await deleteStaleItineraryDaysWithoutHero(prisma, product.id, itineraryDays)
        } else {
          await upsertItineraryDays(prisma, product.id, itineraryDays)
        }
      }
    } catch (e) {
      console.warn('[hanjintour-register] itinerary days skipped', { productId: product.id, error: String(e) })
    }
  }

  // REGRESSION-FREEZE[departure-cache-from-rows]: 출발 row 쓰기 직후 캐시 재계산 — manifest
  await recomputeProductDepartureCacheSafe(prisma, product.id, 'hanjintour-register')

  return { ok: true, productId: product.id, registrationStatus: HANJINTOUR_PENDING_STATUS }
}
