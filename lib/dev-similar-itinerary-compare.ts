/**
 * 「비슷한 일정」사실 체크리스트 비교 (우열·추천 문구 없음).
 * 동일 상품이 아니라 목적지+박일 후보 묶음만.
 * REGRESSION-FREEZE[compare-cluster-supplier-gap-ingest]: 등록대기로만 · missingCanonicalSuppliers — manifest
 * REGRESSION-FREEZE[similar-itinerary-compare-entry]: 공개는 place+duration 필수(프리셋 폴백 금지) — manifest
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  productMatchesSimilarItineraryCompareKind,
  prismaWhereForSimilarItineraryCompareKind,
  similarItineraryCompareDisclaimer,
} from '@/lib/similar-itinerary-compare-kind'
import { formatOriginSourceForDisplay } from '@/lib/supplier-origin'
import { publicProductPath } from '@/lib/product-public-path'
import { resolvePublicBrowseCardTitle } from '@/lib/bongtour-product-display-title-ssot'
import { normalizeSupplierRegisterListingTitle } from '@/lib/supplier-product-title-display'
import { computeEffectivePricePerPersonKrwFromRow } from '@/lib/product-price-per-person'
import { selectVisibleCompareRows } from '@/lib/similar-itinerary-compare-visible'
import {
  parseSimilarItineraryCompareKind,
  type SimilarItineraryCompareKind,
} from '@/lib/similar-itinerary-compare-href'
import {
  deriveAirlineFact,
  deriveHotelMealFact,
  deriveOptionalFact,
  deriveShoppingFact,
  formatFactTriState,
} from '@/lib/supplier-product-fact-ssot'
import { normalizeSupplierOrigin } from '@/lib/normalize-supplier-origin'
import {
  CANONICAL_OVERSEAS_SUPPLIER_KEYS,
  isCanonicalOverseasSupplierKey,
  type CanonicalOverseasSupplierKey,
} from '@/lib/overseas-supplier-canonical-keys'
import { deriveTripNightsDays } from '@/lib/derive-trip-nights-days'
import {
  comparePlaceClustersMatch,
  comparePlaceDbSearchTerms,
  compareProductTripLengths,
  normalizeCompareDurationLabel,
  resolveComparePlaceCluster,
} from '@/lib/similar-itinerary-compare-cluster'
import {
  pickGloballyCheapestDepartureRowByAdultPrice,
  publicDateKeyFromRowDate,
} from '@/lib/public-default-departure-selection'
import { departureAirportDisplay } from '@/lib/similar-itinerary-airport-label'
import { resolveProductComparePlaceCluster, resolveProductListGroupPlace } from '@/lib/similar-itinerary-compare-product-place'
import { cityKeyGroupCluster } from '@/lib/similar-itinerary-compare-citykey-group'
import { isRegionalDepartureItem } from '@/lib/overseas-regional-departure'
import {
  deriveStayCitySequence,
  parseStayScheduleRows,
  sameSimilarGroup,
  similarGroupDepartureAirport,
  similarGroupKind,
  isSimilarCompareSupplierKey,
  pickSimilarSeriesForCompare,
  type SimilarCompareSupplierKey,
  type SimilarGroupFacts,
} from '@/lib/similar-itinerary-group-criteria'
import {
  formatCompareDayLabel,
  formatCompareWeekPriceLabel,
  listCompareWeekOptions,
  parseCompareWeekParam,
  pickCompareWeekDeparture,
  resolveSimilarGroupDefaultWeek,
  toCompareWeekRows,
  type CompareWeekOption,
  type CompareWeekRow,
} from '@/lib/similar-itinerary-compare-week'

export type TriStateFact =
  | { kind: 'yes'; detail?: string }
  | { kind: 'no' }
  | { kind: 'unknown' }

export type SimilarItineraryCompareRow = {
  id: string
  slug: string | null
  href: string
  supplierKey: SimilarCompareSupplierKey | null
  supplierLabel: string
  title: string
  duration: string
  /** 출발공항 — 저장된 칸(지방출발 태그·공항 라벨·출발일 행) 그대로. 모르면 '정보 없음' */
  airportLabel: string
  priceLabel: string
  airlineLabel: string
  shopping: TriStateFact
  optional: TriStateFact
  hotelLabel: string
  mealLabel: string
  /** 같은 출발 주간 — 그 주 성인가가 낮은 출발 1건의 DB 가격(원). 그 주 출발 없으면 null */
  weekAdultKrw: number | null
  weekPriceLabel: string
  /** 그 출발의 날짜 YMD / 표시 `11/12(목)` */
  weekDepartureYmd: string | null
  weekDepartureLabel: string
}

export type SimilarItineraryCompareBundle = {
  placeLabel: string
  durationLabel: string
  disclaimer: string
  rows: SimilarItineraryCompareRow[]
  /** 등록 클러스터에 없는 canonical 7사 — 갭 수집 대상 */
  missingSuppliers: CanonicalOverseasSupplierKey[]
  /** 같은 출발 주간 — 고를 수 있는 주(이른 주부터), 선택된 주 월요일 YMD, 그 주 출발이 없어 빠진 후보 수 */
  weekOptions: CompareWeekOption[]
  selectedWeekStartYmd: string | null
  rowsWithoutWeekDepartureCount: number
}

/** 등록 상품 originSource 목록 → 비어 있는 canonical 공급사 */
export function missingCanonicalSuppliersFromOrigins(
  originSources: Array<string | null | undefined>,
): CanonicalOverseasSupplierKey[] {
  const present = new Set<CanonicalOverseasSupplierKey>()
  for (const raw of originSources) {
    const n = normalizeSupplierOrigin(raw)
    if (isCanonicalOverseasSupplierKey(n)) present.add(n)
  }
  return CANONICAL_OVERSEAS_SUPPLIER_KEYS.filter((k) => !present.has(k))
}

/** 등록 originSources + onlySuppliers 필터 → 갭 수집 대상 (이미 있는 공급사 제외) */
export function resolveCompareClusterGapIngestTargets(opts: {
  presentOrigins: Array<string | null | undefined>
  onlySuppliers?: string[] | null
}): CanonicalOverseasSupplierKey[] {
  // REGRESSION-FREEZE[compare-cluster-supplier-gap-ingest]: 이미 있는 공급사 제외 — manifest
  let missing = missingCanonicalSuppliersFromOrigins(opts.presentOrigins)
  const onlyRaw = opts.onlySuppliers?.map((s) => String(s || '').trim()).filter(Boolean) ?? []
  if (onlyRaw.length > 0) {
    const only = new Set<CanonicalOverseasSupplierKey>()
    for (const raw of onlyRaw) {
      const n = normalizeSupplierOrigin(raw)
      if (isCanonicalOverseasSupplierKey(n)) only.add(n)
    }
    missing = missing.filter((k) => only.has(k))
  }
  return missing
}

export const DEV_COMPARE_PRESETS = [
  { place: '상해', duration: '3박 4일', note: '공급사 5곳 — 기본 예시' },
  { place: '방콕', duration: '3박 5일', note: '요청 시나리오' },
  { place: '푸꾸옥', duration: '3박 5일', note: '공급사 4곳' },
  { place: '다낭', duration: '3박 5일', note: '공급사 3곳+' },
] as const

function toTriState(state: 'yes' | 'no' | 'unknown', visitCount?: number | null): TriStateFact {
  if (state === 'yes') {
    return visitCount != null && visitCount > 0
      ? { kind: 'yes', detail: `${visitCount}회` }
      : { kind: 'yes' }
  }
  if (state === 'no') return { kind: 'no' }
  return { kind: 'unknown' }
}

function priceLabel(krw: number | null | undefined): string {
  if (krw == null || !Number.isFinite(krw) || krw <= 0) return '정보 없음'
  return `${Math.round(krw).toLocaleString('ko-KR')}원~`
}

/**
 * 비교표 항공사 — 상세 meta chip과 동일 축.
 * 기본(최저가) 출발일 carrier ≈ departureKeyFacts.airline; 없으면 Product.airline.
 * 첫 출발행 carrier를 key-facts로 위장하지 않음.
 */
export function resolveCompareAirlineLabel(input: {
  airline?: string | null
  prices?: Array<{ id: string; date: string; adult?: number | null }> | null
  departures?: Array<{
    departureDate: Date | string
    carrierName?: string | null
  }> | null
  baseDate?: Date
}): string {
  const priceRows = (input.prices ?? []).map((pr) => ({
    id: String(pr.id),
    date: String(pr.date),
    adult: pr.adult,
  }))
  const defaultPriceRow = pickGloballyCheapestDepartureRowByAdultPrice(
    priceRows,
    input.baseDate,
  )
  const selectedDateKey = defaultPriceRow
    ? publicDateKeyFromRowDate(defaultPriceRow.date)
    : null
  const selectedDepCarrier = selectedDateKey
    ? (input.departures ?? []).find((d) => {
        const depKey =
          d.departureDate instanceof Date
            ? d.departureDate.toISOString().slice(0, 10)
            : String(d.departureDate).slice(0, 10)
        return depKey === selectedDateKey
      })?.carrierName ?? null
    : null
  return deriveAirlineFact({
    departureKeyFactsAirline: selectedDepCarrier ?? input.airline ?? null,
    selectedDepartureCarrierName: selectedDepCarrier ?? null,
    rawMeta: null,
  }).airlineLabel
}

export function formatTriStateFact(f: TriStateFact): string {
  if (f.kind === 'yes') return f.detail ? `있음 (${f.detail})` : '있음'
  if (f.kind === 'no') return '없음'
  return '정보 없음'
}

type SimilarGroupCompareRow = {
  id: string
  originSource: string | null
  slug: string | null
  title: string
  duration: string | null
  tripNights: number | null
  tripDays: number | null
  listingKind: string | null
  productType: string | null
  localDepartureTag: string[] | null
  departureAirportLabel: string | null
  departures: ReadonlyArray<{ outboundDepartureAirport?: string | null }>
  itineraryDays: ReadonlyArray<{ day: number; city?: string | null }>
}

function compareGroupFacts(p: SimilarGroupCompareRow, schedule: string | null): SimilarGroupFacts {
  const length = {
    duration: p.duration,
    title: p.title,
    tripNights: p.tripNights,
    tripDays: p.tripDays,
    scheduleDayCount: p.itineraryDays.length || null,
  }
  return {
    id: p.id,
    kind: similarGroupKind(p),
    length,
    airport: similarGroupDepartureAirport({
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      departureAirports: p.departures.map((d) => d.outboundDepartureAirport ?? null),
    }),
    stay: deriveStayCitySequence({
      scheduleRows: parseStayScheduleRows(schedule),
      itineraryDays: p.itineraryDays.map((d) => ({ day: d.day, city: d.city ?? null })),
      tripDays: deriveTripNightsDays(length).tripDays,
    }),
  }
}

async function loadCompareScheduleById(rows: ReadonlyArray<{ id: string }>): Promise<Map<string, string | null>> {
  const scheduleRows = await prisma.product.findMany({
    where: { id: { in: rows.map((p) => p.id) } },
    select: { id: true, schedule: true },
  })
  return new Map(scheduleRows.map((r) => [r.id, r.schedule]))
}

/**
 * REGRESSION-FREEZE[similar-group-criteria-1211]: 기준 상품 없이 연 공개 비교 페이지도 새 기준(사장님 2026-12-11 22:18 「새 기준으로 바꿔」) —
 * 후보를 묶음으로 나눠 여행사 가장 많은 묶음 하나만 남긴다. 공항·박일·도시 순서 모르는 상품은 빠진다. DB 읽기만 — manifest
 */
async function pickCompareRowsBySimilarSeries<T extends SimilarGroupCompareRow>(rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows
  const scheduleById = await loadCompareScheduleById(rows)
  const facts = rows.map((p) => ({
    ...compareGroupFacts(p, scheduleById.get(p.id) ?? null),
    supplierKey: normalizeSupplierOrigin(p.originSource),
  }))
  const keep = new Set(pickSimilarSeriesForCompare(facts).map((f) => f.id))
  return rows.filter((p) => keep.has(p.id))
}

/**
 * 기준 상품(from)과 한 묶음인 행만 남긴다(기준 상품 자신은 남김 — 표에서 빼는 건 excludeSlug/excludeId).
 * 기준 상품을 후보에서 못 찾으면(장소·박일·유형이 다름) 기존 그대로 둔다. 출발공항·도시 순서를 모르는 후보는 뺀다.
 * DB 읽기만(저장 일정 schedule 칸) — 공급사·외부 요청 0.
 */
async function filterCompareRowsBySimilarGroup<T extends SimilarGroupCompareRow>(rows: T[], anchorRef: string | null): Promise<T[]> {
  const ref = String(anchorRef ?? '').trim()
  if (!ref || rows.length === 0) return rows
  const anchor = rows.find((p) => p.slug === ref || p.id === ref)
  if (!anchor) return rows
  const scheduleById = await loadCompareScheduleById(rows)
  const anchorFacts = compareGroupFacts(anchor, scheduleById.get(anchor.id) ?? null)
  return rows.filter((p) => p.id === anchor.id || sameSimilarGroup(anchorFacts, compareGroupFacts(p, scheduleById.get(p.id) ?? null)))
}

export async function loadSimilarItineraryCompare(opts: {
  place?: string | null
  duration?: string | null
  /** package=해외패키지, fit=자유여행 — 혼입 금지 */
  kind?: SimilarItineraryCompareKind | string | null
  /** admin/ops only — DEV_COMPARE_PRESETS 폴백. 공개 travel 페이지는 false. */
  allowPresetFallback?: boolean
  /** 같은 출발 주간 `?week=YYYY-MM-DD`(그 주 아무 날짜) — 없거나 목록 밖이면 가까운 주 */
  week?: string | null
  /**
   * true = 공개 비교표: 고른 주에 출발이 있는 후보만 rows 에 남김.
   * 기본 false — 관리자·갭 수집(compare-cluster-supplier-gap-ingest)은 전 후보 기준 그대로(주 칸만 채움).
   */
  applyWeekFilter?: boolean
  /** 공개 표: 그 주 출발이 없어도 비슷한 박일 상품은 남긴다 */
  keepRowsWithoutWeekDeparture?: boolean
  /** 공개 표: 공급사당 1행 */
  dedupeBySupplier?: boolean
  excludeSlug?: string | null
  excludeId?: string | null
  /**
   * 공개 비교표 `from`(기준 상품 slug 또는 id) — 있으면 묶음 기준(같은 출발공항·도시 순서 대부분 같음)을
   * 기준 상품에 맞춰 적용한다. 없으면 장소·박일·유형만(기존 그대로).
   */
  groupAnchor?: string | null
  /**
   * true = 공개 비교 페이지: from 이 없거나 후보에 없어도 새 묶음 기준(여행사 가장 많은 묶음 하나).
   * 기본 false — 관리자·갭 수집은 그대로.
   */
  groupWhenNoAnchor?: boolean
  /**
   * true = 해외여행 목록 묶음 카드에서 연 비교 페이지(사장님 2026-12-12 12:18 「나라 아래 도시별로 비슷한 일정」):
   * 묶는 기준은 같은 도시(place)+같은 박일뿐이다 — 출발공항·도시 순서로 더 거르지 않고, 출발공항은 표의 칸으로 보여 준다.
   * 목록 카드가 센 상품과 이 표가 같은 상품이 되도록 groupAnchor·groupWhenNoAnchor 를 쓰지 않는다.
   */
  listGroup?: boolean
  /**
   * listGroup 전용: 메가메뉴 도시가 없는 묶음 — 저장된 Product.cityKey(목록 카드 group=<cityKey>).
   * 목록과 같은 키(resolveProductListGroupPlace 'ck:<cityKey>')로 모으고, 이름은 공용 사전 한글 이름. place 는 쓰지 않는다.
   */
  groupCityKey?: string | null
  /** 테스트용 기준 시각 */
  baseDate?: Date
}): Promise<SimilarItineraryCompareBundle> {
  const baseDate = opts.baseDate ?? new Date()
  // REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: kind로 패키지/FIT 분리 — manifest
  const compareKind = parseSimilarItineraryCompareKind(opts.kind)
  const allowPreset = opts.allowPresetFallback === true
  const hasPlaceOpt = Boolean(String(opts.place || '').trim())
  const hasDurOpt = Boolean(String(opts.duration || '').trim())
  const placeRaw = String(
    opts.place || (allowPreset ? DEV_COMPARE_PRESETS[0].place : ''),
  ).trim()
  const durationRaw = String(
    opts.duration || (allowPreset ? DEV_COMPARE_PRESETS[0].duration : ''),
  ).trim()
  // REGRESSION-FREEZE[similar-itinerary-compare-cluster]: 로더는 메가메뉴 leaf·박일 정규화 — manifest
  // REGRESSION-FREEZE[similar-itinerary-compare-entry]: 공개는 프리셋으로 몰지 않음 — manifest
  const cityKeyGroup = opts.listGroup === true ? cityKeyGroupCluster(opts.groupCityKey) : null
  const placeWant = cityKeyGroup
    ? cityKeyGroup
    : hasPlaceOpt || allowPreset
      ? resolveComparePlaceCluster({
          placeQuery: placeRaw || (allowPreset ? DEV_COMPARE_PRESETS[0].place : ''),
        })
      : null
  const durationWant =
    hasDurOpt || allowPreset
      ? normalizeCompareDurationLabel(
          durationRaw || (allowPreset ? DEV_COMPARE_PRESETS[0].duration : ''),
        )
      : ''

  if (!placeWant || !durationWant) {
    return {
      placeLabel: placeWant?.label || placeRaw,
      durationLabel: durationWant,
      disclaimer: similarItineraryCompareDisclaimer(compareKind),
      rows: [],
      missingSuppliers: [],
      weekOptions: [],
      selectedWeekStartYmd: null,
      rowsWithoutWeekDepartureCount: 0,
    }
  }

  // REGRESSION-FREEZE[similar-itinerary-compare-cluster]: DB는 leaf alias로 좁힘 — overseas 전량 금지 — manifest
  const placeTerms = cityKeyGroup ? [] : comparePlaceDbSearchTerms(placeWant)
  if (placeTerms.length === 0 && !cityKeyGroup) {
    return {
      placeLabel: placeWant.label,
      durationLabel: durationWant,
      disclaimer: similarItineraryCompareDisclaimer(compareKind),
      rows: [],
      missingSuppliers: [],
      weekOptions: [],
      selectedWeekStartYmd: null,
      rowsWithoutWeekDepartureCount: 0,
    }
  }
  const placeOr: Prisma.ProductWhereInput[] = placeTerms.flatMap((t) => [
    { primaryDestination: { contains: t } },
    { destination: { contains: t } },
    { title: { contains: t } },
  ])
  // 목적지·제목에 도시가 없어도 저장된 대표 도시(cityKey)가 이 leaf 로 가는 상품 — resolveProductComparePlaceCluster 와 같은 근거.
  // 저장된 cityKey 값 목록(DB 읽기만)에서 이 leaf 로 가는 키만 고른다.
  const cityKeyRows = cityKeyGroup ? [] : await prisma.product.findMany({
    where: {
      registrationStatus: 'registered',
      travelScope: 'overseas',
      cityKey: { not: null },
      AND: [prismaWhereForSimilarItineraryCompareKind(compareKind)],
    },
    distinct: ['cityKey'],
    select: { cityKey: true },
  })
  const placeCityKeys = cityKeyRows
    .map((r) => String(r.cityKey ?? '').trim())
    .filter((k) => k && resolveProductComparePlaceCluster({ cityKey: k })?.key === placeWant.key)
  if (placeCityKeys.length > 0) placeOr.push({ cityKey: { in: placeCityKeys } })
  // 메가메뉴 도시가 없는 목록 묶음: 저장된 cityKey 하나로만 좁힌다(해외 전량 조회 아님)
  if (cityKeyGroup) placeOr.push({ cityKey: String(opts.groupCityKey).trim() })

  const products = await prisma.product.findMany({
    where: {
      registrationStatus: 'registered',
      travelScope: 'overseas',
      OR: placeOr,
      // REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: DB where kind push-down — take 전 적용 — manifest
      AND: [prismaWhereForSimilarItineraryCompareKind(compareKind)],
    },
    take: 400,
    select: {
      id: true,
      slug: true,
      title: true,
      duration: true,
      tripNights: true,
      tripDays: true,
      primaryDestination: true,
      destination: true,
      cityKey: true,
      listingKind: true,
      productType: true,
      originSource: true,
      airline: true,
      priceFrom: true,
      minBookableAdultPrice: true,
      shoppingCount: true,
      shoppingVisitCountTotal: true,
      shoppingShopOptions: true,
      shoppingItems: true,
      shoppingCustomsNoticeRaw: true,
      hasOptionalTours: true,
      optionalToursStructured: true,
      hotelSummaryText: true,
      hotelSummaryRaw: true,
      includedText: true,
      excludedText: true,
      rawMeta: true,
      localDepartureTag: true,
      departureAirportLabel: true,
      // REGRESSION-FREEZE[browse-price-product-price-fallback]: 비교표 인당가 = ProductPriceSelect — manifest
      // REGRESSION-FREEZE[similar-itinerary-compare-cluster]: departures는 가격+항공사 동시 select — manifest
      prices: {
        select: { id: true, date: true, adult: true },
        take: 20,
        orderBy: { date: 'asc' as const },
      },
      // REGRESSION-FREEZE[similar-itinerary-compare-week]: 주간 비교는 지난 출발 빼고 DB adultPrice 만 — manifest
      departures: {
        where: { departureDate: { gte: new Date(baseDate.getTime() - 2 * 24 * 60 * 60 * 1000) } },
        select: {
          id: true,
          adultPrice: true,
          departureDate: true,
          carrierName: true,
          statusRaw: true,
          seatsStatusRaw: true,
          seatCount: true,
          isBookable: true,
          outboundDepartureAirport: true,
        },
        orderBy: { departureDate: 'asc' },
        take: 160,
      },
      itineraryDays: {
        select: {
          day: true,
          city: true,
          hotelText: true,
          mealSummaryText: true,
          meals: true,
          breakfastText: true,
          lunchText: true,
          dinnerText: true,
        },
        orderBy: { day: 'asc' },
        take: 10,
      },
    },
  })

  const durationWantInput = {
    duration: durationRaw || (allowPreset ? DEV_COMPARE_PRESETS[0].duration : ''),
    title: null as string | null,
  }

  const matched = placeWant
    ? products.filter((p) => {
        // 목록 묶음(listGroup)은 목록과 같은 키(leaf → 없으면 cityKey), 그 밖은 leaf 만
        const place = opts.listGroup === true ? resolveProductListGroupPlace(p) : resolveProductComparePlaceCluster(p)
        const scheduleDayCount = Array.isArray(p.itineraryDays) ? p.itineraryDays.length : null
        const durOk = compareProductTripLengths(
          {
            duration: p.duration,
            title: p.title,
            tripNights: p.tripNights,
            tripDays: p.tripDays,
            scheduleDayCount,
          },
          durationWantInput,
        )
        if (!comparePlaceClustersMatch(placeWant, place) || !durOk) return false
        // REGRESSION-FREEZE[similar-itinerary-compare-week]: 기존 7개 공급사만 쓰던 목록에 한진만 더함
        // (사장님 2026-12-11 22:18 「한진도 넣어」, 그 밖의 신규 공급사 추가 금지) — manifest
        const supplierOrigin = normalizeSupplierOrigin(p.originSource)
        if (!isCanonicalOverseasSupplierKey(normalizeSupplierOrigin(p.originSource)) && !isSimilarCompareSupplierKey(supplierOrigin)) return false
        // REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: 패키지 표에 FIT 금지·반대도 금지 — manifest
        return productMatchesSimilarItineraryCompareKind(p, compareKind)
      })
    : []

  // REGRESSION-FREEZE[similar-group-criteria-1211]: from 기준 상품이 있으면 같은 출발공항·도시 순서 대부분 같음까지 — manifest
  // 목록 묶음 카드(listGroup): 도시+박일이 같은 상품 전부(공항·도시 순서로 거르지 않음)
  // 지방출발 상품은 해외 메인 목록에 넣지 않는다(사장님 2026-12-07 「지방출발 메뉴정리」, lib/overseas-regional-departure.ts) — 목록 카드가 센 상품과 같게.
  const anchored =
    opts.listGroup === true
      ? matched.filter(
          (p) =>
            !isRegionalDepartureItem({ localDepartureTags: p.localDepartureTag }) &&
            // 1일 투어는 해외 목록에서 내림 — 목록 카드와 같게
            deriveTripNightsDays({
              duration: p.duration,
              title: p.title,
              tripNights: p.tripNights,
              tripDays: p.tripDays,
              scheduleDayCount: Array.isArray(p.itineraryDays) ? p.itineraryDays.length : null,
            }).tripDays !== 1,
        )
      : await filterCompareRowsBySimilarGroup(matched, opts.groupAnchor ?? null)
  // from 이 없거나 후보에 없으면(anchored === matched) 공개 페이지는 새 기준 묶음 하나
  const grouped =
    opts.listGroup !== true && anchored === matched && opts.groupWhenNoAnchor === true
      ? await pickCompareRowsBySimilarSeries(matched)
      : anchored

  // REGRESSION-FREEZE[similar-itinerary-compare-week]: 같은 출발 주간 — 기본은 가까운 주, 사용자가 주를 고름 — manifest
  const weekRowsById = new Map<string, CompareWeekRow[]>(
    grouped.map((p) => [p.id, toCompareWeekRows(p.departures ?? [])]),
  )
  const weekOptions = listCompareWeekOptions(
    grouped.map((p) => ({
      id: p.id,
      supplierKey: normalizeSupplierOrigin(p.originSource),
      rows: weekRowsById.get(p.id) ?? [],
    })),
    baseDate,
  )
  // 기본 주 = 여행사 2곳 이상 출발하는 가장 가까운 주(없으면 가까운 주)
  const selectedWeekStartYmd = resolveSimilarGroupDefaultWeek(parseCompareWeekParam(opts.week), weekOptions)

  const allRows: SimilarItineraryCompareRow[] = grouped.map((p) => {
    const weekPick = selectedWeekStartYmd
      ? pickCompareWeekDeparture(weekRowsById.get(p.id) ?? [], selectedWeekStartYmd, baseDate)
      : null
    // REGRESSION-FREEZE[supplier-product-fact-ssot]: 비교표 사실 도출 — manifest
    const shop = deriveShoppingFact(p)
    const opt = deriveOptionalFact(p)
    const hm = deriveHotelMealFact({
      ...p,
      listingKind: p.listingKind,
      productType: p.productType,
      slug: p.slug,
    })
    const airlineLabel = resolveCompareAirlineLabel({
      airline: p.airline,
      prices: (p.prices ?? []).map((pr) => ({
        id: String(pr.id),
        date: String(pr.date),
        adult: pr.adult,
      })),
      departures: p.departures,
    })
    // 주간 출발이 있으면 그 출발 회차 항공사(A-5: 가격·출발일·항공사 한 회차로 맞춤)
    const weekCarrier = weekPick?.carrierName?.trim() || null
    const airlineLabelForRow = weekCarrier
      ? deriveAirlineFact({
          departureKeyFactsAirline: weekCarrier,
          selectedDepartureCarrierName: weekCarrier,
          rawMeta: null,
        }).airlineLabel
      : airlineLabel
    const originKey = normalizeSupplierOrigin(p.originSource)
    const supplierKey = isSimilarCompareSupplierKey(originKey) ? originKey : null
    const scheduleDayCount = Array.isArray(p.itineraryDays) ? p.itineraryDays.length : null
    const tripLen = deriveTripNightsDays({
      duration: p.duration,
      title: p.title,
      tripNights: p.tripNights,
      tripDays: p.tripDays,
      scheduleDayCount,
    })
    return {
      id: p.id,
      slug: p.slug,
      href: publicProductPath({ id: p.id, slug: p.slug }),
      supplierKey,
      supplierLabel: formatOriginSourceForDisplay(p.originSource),
      // REGRESSION-FREEZE[public-card-hero-short-title]: 비교표도 권역헤더·EN 키워드 오염 제거 — manifest
      // plan-b-v6: 비교 노출도 디스플레이 클린 (DB 원문 유지)
      title: (() => {
        const planB =
          normalizeSupplierRegisterListingTitle(String(p.title || '')) ||
          String(p.title || '').trim() ||
          '(제목 없음)'
        return (
          resolvePublicBrowseCardTitle(
            {
              title: p.title,
              duration: p.duration,
              primaryDestination: p.primaryDestination,
              destination: p.destination,
            },
            planB,
          ).cardTitle || planB
        )
      })(),
      duration: tripLen.label || normalizeCompareDurationLabel(p.duration, p.title) || '정보 없음',
      airportLabel: departureAirportDisplay({
        localDepartureTag: p.localDepartureTag,
        departureAirportLabel: p.departureAirportLabel,
        departureAirports: (p.departures ?? []).map((d) => d.outboundDepartureAirport ?? null),
      }),
      priceLabel: priceLabel(computeEffectivePricePerPersonKrwFromRow(p)),
      airlineLabel: airlineLabelForRow,
      shopping: toTriState(shop.state, shop.visitCount),
      optional: toTriState(opt.state),
      hotelLabel: hm.hotelLabel,
      mealLabel: hm.mealLabel,
      weekAdultKrw: weekPick?.adultKrw ?? null,
      weekPriceLabel: formatCompareWeekPriceLabel(weekPick?.adultKrw ?? null),
      weekDepartureYmd: weekPick?.dateYmd ?? null,
      weekDepartureLabel: weekPick ? formatCompareDayLabel(weekPick.dateYmd) : '—',
    }
  })

  const rowsWithoutWeekDepartureCount = allRows.filter((r) => r.weekAdultKrw == null).length
  const weekFiltered =
    opts.applyWeekFilter === true && opts.keepRowsWithoutWeekDeparture !== true && selectedWeekStartYmd
      ? allRows.filter((r) => r.weekAdultKrw != null)
      : allRows
  // 목록 묶음 카드(listGroup): 카드가 센 상품을 모두 줄로(공급사당 1줄로 줄이지 않음 — 목록 카드와 같은 상품)
  const rows = opts.dedupeBySupplier && opts.listGroup !== true
    ? selectVisibleCompareRows(weekFiltered, {
        excludeId: opts.excludeId,
        excludeSlug: opts.excludeSlug,
      })
    : weekFiltered.filter((row) => {
        if (opts.excludeId && row.id === opts.excludeId) return false
        if (opts.excludeSlug && row.slug === opts.excludeSlug) return false
        return true
      })

  rows.sort((a, b) => {
    const s = a.supplierLabel.localeCompare(b.supplierLabel, 'ko')
    if (s !== 0) return s
    return a.title.localeCompare(b.title, 'ko')
  })

  // REGRESSION-FREEZE[compare-cluster-supplier-gap-ingest]: missingCanonicalSuppliers — manifest
  const missingSuppliers = missingCanonicalSuppliersFromOrigins(matched.map((p) => p.originSource))

  return {
    placeLabel: placeWant?.label || placeRaw,
    durationLabel: durationWant,
    // REGRESSION-FREEZE[similar-itinerary-compare-kind-split]: disclaimer도 kind 분리 — manifest
    disclaimer: similarItineraryCompareDisclaimer(compareKind),
    rows,
    missingSuppliers,
    weekOptions,
    selectedWeekStartYmd,
    rowsWithoutWeekDepartureCount,
  }
}

// re-export for callers that format labels
export { formatFactTriState }
