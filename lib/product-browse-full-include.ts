/**
 * 상품 목록 browse 전용 — 필터(출발확정·항공시간·요일·현지옵션 등)에 필요한 필드까지 포함.
 * 인당 가격 계산은 `adultPrice`·`departureDate`만 필수이며 나머지는 필터 전용.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getPublicBookableMinDate, toSeoulYmd } from '@/lib/public-bookable-date'

/** 목록·필터·정렬에 쓰는 Product 스칼라 — schedule/rawMeta/counselingNotes 등 대용량 JSON·TEXT 제외 */
export function buildProductBrowseListSelect() {
  return {
    id: true,
    slug: true,
    originSource: true,
    originCode: true,
    title: true,
    destination: true,
    destinationRaw: true,
    primaryDestination: true,
    primaryRegion: true,
    continent: true,
    country: true,
    city: true,
    countryKey: true,
    nodeKey: true,
    groupKey: true,
    continentKey: true,
    cityKey: true,
    duration: true,
    airline: true,
    bgImageUrl: true,
    bgImageSource: true,
    bgImageIsGenerated: true,
    bgImagePhotographer: true,
    bgImageSourceUrl: true,
    publicImageHeroSeoKeywordsJson: true,
    publicImageHeroSeoLine: true,
    productType: true,
    listingKind: true,
    airportTransferType: true,
    airtelHotelInfoJson: true,
    tripDays: true,
    shoppingCount: true,
    shoppingVisitCountTotal: true,
    hasOptionalTours: true,
    priceFrom: true,
    travelScope: true,
    displayCategory: true,
    includedText: true,
    excludedText: true,
    localDepartureTag: true,
    departureAirportLabel: true,
    sportsThemeTag: true,
    hasUrgentDeal: true,
    urgentDealNextDate: true,
    updatedAt: true,
    minBookableAdultPrice: true,
    nextBookableDepartureAt: true,
    bookableDepartureCount: true,
    hasBookableDepartures: true,
  } satisfies Prisma.ProductSelect
}

export type ProductBrowseFindManyRow = Prisma.ProductGetPayload<{
  select: ReturnType<typeof buildProductBrowseFindManySelect>
}>

export type ProductBrowseFindManyRowWithoutDepartures = Prisma.ProductGetPayload<{
  select: ReturnType<typeof buildProductBrowseFindManySelectWithoutDepartures>
}>

export type ProductBrowseListRow = ProductBrowseFindManyRow

/** browse 관계 — departures는 별도 `fetchBrowseDeparturesByProductIds` */
export function buildProductBrowseRelationSelect() {
  return {
    brand: {
      select: { brandKey: true, displayName: true },
    },
    countryTags: {
      select: {
        countryKey: true,
        nodeKey: true,
      },
    },
    cityTags: {
      select: { cityKey: true },
    },
  } satisfies Prisma.ProductSelect
}

export function buildProductBrowseFindManySelect(baseDate: Date = new Date()) {
  const minDeparture = getPublicBookableMinDate(baseDate)
  return {
    ...buildProductBrowseListSelect(),
    ...buildProductBrowseRelationSelect(),
    departures: {
      where: { departureDate: { gte: minDeparture } },
      orderBy: { departureDate: 'asc' as const },
      select: buildProductBrowseDepartureSelect(),
      take: BROWSE_DEPARTURE_PER_PRODUCT_TAKE,
    },
  }
}

/** Product findMany select — 출발은 별도 조회 (단계 3) */
export function buildProductBrowseFindManySelectWithoutDepartures() {
  return {
    ...buildProductBrowseListSelect(),
    ...buildProductBrowseRelationSelect(),
  }
}

export const BROWSE_DEPARTURE_PER_PRODUCT_TAKE = 100

/** browse 출발 행 — 필터·인당가·긴급모객 카드 */
export function buildProductBrowseDepartureSelect() {
  return {
    productId: true,
    adultPrice: true,
    baselineAdultPrice: true,
    departureDate: true,
    minPax: true,
    outboundDepartureAt: true,
    carrierName: true,
    seatCount: true,
    seatsStatusRaw: true,
    statusRaw: true,
    isBookable: true,
  } satisfies Prisma.ProductDepartureSelect
}

export type ProductBrowseDepartureRow = Prisma.ProductDepartureGetPayload<{
  select: ReturnType<typeof buildProductBrowseDepartureSelect>
}>

/** @deprecated `buildProductBrowseFindManySelect()` + 분리 departures 조회 */
export function buildProductBrowseFullInclude(baseDate: Date = new Date()) {
  const minDeparture = getPublicBookableMinDate(baseDate)
  return {
    departures: {
      where: { departureDate: { gte: minDeparture } },
      orderBy: { departureDate: 'asc' as const },
      select: {
        adultPrice: true,
        baselineAdultPrice: true,
        departureDate: true,
        minPax: true,
        outboundDepartureAt: true,
        carrierName: true,
        seatCount: true,
        seatsStatusRaw: true,
        statusRaw: true,
        isBookable: true,
      },
      take: BROWSE_DEPARTURE_PER_PRODUCT_TAKE,
    },
    ...buildProductBrowseRelationSelect(),
  } as const
}

/** @deprecated `buildProductBrowseFullInclude()` 사용 */
export const PRODUCT_BROWSE_FULL_INCLUDE = buildProductBrowseFullInclude()

export type ProductBrowseIncludedRow = ProductBrowseFindManyRowWithoutDepartures & {
  departures: ProductBrowseDepartureRow[]
}

export function groupBrowseDeparturesByProductId(
  departures: ProductBrowseDepartureRow[],
  perProductTake: number = BROWSE_DEPARTURE_PER_PRODUCT_TAKE,
): Map<string, ProductBrowseDepartureRow[]> {
  const out = new Map<string, ProductBrowseDepartureRow[]>()
  for (const d of departures) {
    const list = out.get(d.productId) ?? []
    if (list.length >= perProductTake) continue
    list.push(d)
    out.set(d.productId, list)
  }
  return out
}

/**
 * 상품당 가장 이른 출발 `BROWSE_DEPARTURE_PER_PRODUCT_TAKE`행만 조회.
 * 선택 컬럼·정렬·상한은 기존 findMany+JS cap 과 동일. 스키마·인덱스 변경 없음.
 */
export async function fetchBrowseDeparturesByProductIds(
  productIds: string[],
  baseDate: Date = new Date()
): Promise<Map<string, ProductBrowseDepartureRow[]>> {
  if (productIds.length === 0) return new Map()

  const minDeparture = getPublicBookableMinDate(baseDate)
  const departures = await prisma.$queryRaw<ProductBrowseDepartureRow[]>`
    SELECT
      "productId",
      "adultPrice",
      "baselineAdultPrice",
      "departureDate",
      "minPax",
      "outboundDepartureAt",
      "carrierName",
      "seatCount",
      "seatsStatusRaw",
      "statusRaw",
      "isBookable"
    FROM (
      SELECT
        "productId",
        "adultPrice",
        "baselineAdultPrice",
        "departureDate",
        "minPax",
        "outboundDepartureAt",
        "carrierName",
        "seatCount",
        "seatsStatusRaw",
        "statusRaw",
        "isBookable",
        ROW_NUMBER() OVER (PARTITION BY "productId" ORDER BY "departureDate" ASC) AS "_rn"
      FROM "ProductDeparture"
      WHERE "productId" IN (${Prisma.join(productIds)})
        AND "departureDate" >= ${minDeparture}
    ) "browse_dep_capped"
    WHERE "_rn" <= ${BROWSE_DEPARTURE_PER_PRODUCT_TAKE}
    ORDER BY "productId" ASC, "departureDate" ASC
  `

  return groupBrowseDeparturesByProductId(departures)
}

export function attachBrowseDeparturesToProducts(
  rows: ProductBrowseFindManyRowWithoutDepartures[],
  departureByProductId: Map<string, ProductBrowseDepartureRow[]>
): ProductBrowseIncludedRow[] {
  return rows.map((p) => ({
    ...p,
    departures: departureByProductId.get(p.id) ?? [],
  }))
}

export function productBrowseRowsWithEmptyDepartures(
  rows: ProductBrowseFindManyRowWithoutDepartures[],
): ProductBrowseIncludedRow[] {
  return rows.map((p) => ({ ...p, departures: [] }))
}

/** 달력 월(YYYY-MM)에 출발 행이 하나라도 있는 productId — departMonth 필터용 경량 조회 */
export async function fetchProductIdsWithDepartureInCalendarMonth(
  productIds: string[],
  monthKey: string,
): Promise<Set<string>> {
  if (productIds.length === 0 || !/^\d{4}-\d{2}$/.test(monthKey)) return new Set()
  const [yStr, mStr] = monthKey.split('-')
  const y = parseInt(yStr!, 10)
  const m = parseInt(mStr!, 10)
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return new Set()

  const startYmd = `${y}-${String(m).padStart(2, '0')}-01`
  const start = new Date(`${startYmd}T00:00:00+09:00`)
  const endAnchor = new Date(`${startYmd}T12:00:00+09:00`)
  endAnchor.setUTCMonth(endAnchor.getUTCMonth() + 1)
  const end = new Date(`${toSeoulYmd(endAnchor)}T00:00:00+09:00`)

  const rows = await prisma.productDeparture.findMany({
    where: {
      productId: { in: productIds },
      departureDate: { gte: start, lt: end },
    },
    select: { productId: true },
    distinct: ['productId'],
  })
  return new Set(rows.map((r) => r.productId))
}

const EARLIEST_OUTBOUND_AIRPORT_CHUNK = 1500

/**
 * 상품별 가장 이른 예약가능 출발의 outboundDepartureAirport.
 * 행이 없거나 공항 문자열이 비면 null. 인천으로 채우지 않는다.
 * REGRESSION-FREEZE[mobile-departure-group-actual-airport]: missing airport is unknown — manifest
 */
export async function fetchEarliestOutboundDepartureAirportByProductIds(
  productIds: string[],
  baseDate: Date = new Date(),
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  const ids = [...new Set(productIds.map((id) => id.trim()).filter(Boolean))]
  if (ids.length === 0) return out
  const minDeparture = getPublicBookableMinDate(baseDate)
  for (let i = 0; i < ids.length; i += EARLIEST_OUTBOUND_AIRPORT_CHUNK) {
    const chunk = ids.slice(i, i + EARLIEST_OUTBOUND_AIRPORT_CHUNK)
    const rows = await prisma.productDeparture.findMany({
      where: {
        productId: { in: chunk },
        departureDate: { gte: minDeparture },
      },
      distinct: ['productId'],
      orderBy: [{ productId: 'asc' }, { departureDate: 'asc' }],
      select: { productId: true, outboundDepartureAirport: true },
    })
    for (const row of rows) {
      const airport = String(row.outboundDepartureAirport ?? '').trim()
      out.set(row.productId, airport.length > 0 ? airport : null)
    }
  }
  return out
}

export async function fetchProductBrowseScheduleByIds(
  productIds: string[]
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  if (productIds.length === 0) return out
  const rows = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, schedule: true },
  })
  for (const r of rows) out.set(r.id, r.schedule)
  return out
}
