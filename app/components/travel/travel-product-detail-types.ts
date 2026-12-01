/**
 * TravelProductDetail 공유 타입 — 컴포넌트 본문과 분리(동적 ItineraryView 청크 순환 참조 방지).
 */
import type { DayHotelPlan } from '@/lib/day-hotel-plans-hanatour'
import type { PublicRouteMapView } from '@/lib/bongtour-route-map-public'
import type { DepartureKeyFacts } from '@/lib/departure-key-facts'
import type { FlightManualCorrectionPayload } from '@/lib/flight-manual-correction-hanatour'
import type { FlightStructuredBody, PublicPricePromotionView, ShoppingStopRow } from '@/lib/public-product-extras'
import type { SimilarItineraryDetailShelf } from '@/lib/similar-itinerary-detail-shelf'

/** Prisma ProductPrice + quote price* fields (lib/price-utils PriceRowLike compatible) */
export type ProductPriceRow = {
  id: string
  productId: string
  date: string
  adult: number
  childBed: number | null
  childNoBed: number | null
  infant: number | null
  localPrice: string | null
  priceGap: number
  priceAdult: number
  priceChildWithBed: number | null
  priceChildNoBed: number | null
  priceInfant: number | null
  status?: string
  availableSeats?: number
  seatsStatusRaw?: string
  /** 긴급모객 — baseline 대비 인하 판정용 (ProductDeparture.baselineAdultPrice) */
  baselineAdultPrice?: number | null
}

export type ProductItinerary = { id: number; day: number; description: string }

export type CounselingPoint = {
  title: string
  content: string
  script: string
}

export type ScheduleDay = {
  day: number
  description: string
  imageUrl?: string | null
  imageDisplayName?: string | null
  title?: string
  imageKeyword?: string | null
  imageKeyword2?: string | null
  imageUrl2?: string | null
  imageDisplayName2?: string | null
  imagePhotographer?: string | null
  imageSource?: string | null
  /** schedule imageSource AI 생성 기록 — 공개 일차 사진 'AI 생성 이미지' 표시 */
  imageIsGenerated?: boolean
  imageIsGenerated2?: boolean
  imagePhotographer2?: string | null
  imageSource2?: string | null
  city?: string | null
  hotelText?: string | null
  breakfastText?: string | null
  lunchText?: string | null
  dinnerText?: string | null
  mealSummaryText?: string | null
  meals?: string | null
  /** 일정 동선. 공개 화면은 제목 아래 한 줄로만 표시 */
  routeText?: string | null
  /** 공급사 원문. 없으면 자세한 일정 버튼을 그리지 않음 */
  supplierOriginal?: import('@/lib/schedule-day-supplier-original').ScheduleDaySupplierOriginal | null
}

export type TravelProduct = {
  /** 상품 국가 근거 — 상세 짧은 제목 place 대조 (geo-consistent-place-render 후처리, DB 불변) */
  publicPlaceEvidence?: import('@/lib/public-title-place-evidence').ProductPlaceEvidence | null
  id: number | string
  originSource: string
  originCode: string
  /** REGRESSION-FREEZE[hero-departure-code-1031]: 히어로 표시 코드(가장 가까운 판매 중 출발 회차) — 없으면 originCode */
  heroOriginCodeDisplay?: string | null
  title: string
  slug?: string | null
  destination: string
  duration: string
  airline: string | null
  mandatoryLocalFee: number | null
  mandatoryCurrency: string | null
  includedText: string | null
  excludedText: string | null
  counselingNotes?: { counseling_points: CounselingPoint[] } | null
  criticalExclusions?: string | null
  productType?: string | null
  airportTransferType?: string | null
  optionalToursStructured?: string | null
  prices: ProductPriceRow[]
  itineraries: ProductItinerary[]
  schedule?: ScheduleDay[] | null
  bgImageUrl?: string | null
  bgImageSource?: string | null
  bgImageIsGenerated?: boolean | null
  bgImagePhotographer?: string | null
  /** 원본 페이지 주소 — Unsplash 사진이면 작가 프로필(크레딧 링크) */
  bgImageSourceUrl?: string | null
  heroCoverCaptionFromAsset?: string | null
  heroImageSeoKeywordOverlay?: string | null
  optionalTours?: Array<{ id: string; name: string; priceUsd: number; duration: string; waitPlaceIfNotJoined: string }>
  shoppingCount?: number | null
  shoppingItems?: string | null
  optionalTourNoticeRaw?: string | null
  optionalTourNoticeItems?: string[]
  optionalTourDisplayNoticeFinal?: string | null
  optionalToursPasteRaw?: string | null
  shoppingVisitCountTotal?: number | null
  shoppingNoticeRaw?: string | null
  shoppingPasteRaw?: string | null
  shoppingStopsStructured?: ShoppingStopRow[] | null
  freeTimeSummaryText?: string | null
  hasFreeTime?: boolean | null
  hasOptionalTours?: boolean | null
  pricePromotionView?: PublicPricePromotionView | null
  benefitSummary?: string | null
  highlightPoints?: string | null
  highlightPointsRaw?: string | null
  promotionLabelsRaw?: string | null
  priceFrom?: number | null
  priceCurrency?: string | null
  departureKeyFactsByDate?: Record<string, DepartureKeyFacts>
  departureKeyFactsByDepartureId?: Record<string, DepartureKeyFacts>
  flightStructured?: FlightStructuredBody | null
  priceTableRawText?: string | null
  hotelSummaryRaw?: string | null
  hotelSummaryText?: string | null
  hotelNames?: string[] | null
  dayHotelPlans?: DayHotelPlan[] | null
  hotelInfoRaw?: string | null
  hotelStatusText?: string | null
  hotelNoticeRaw?: string | null
  primaryRegion?: string | null
  primaryDestination?: string | null
  airtelHotelInfoJson?: string | null
  infantAgeRuleText?: string | null
  childAgeRuleText?: string | null
  reservationNoticeRaw?: string | null
  mustKnowItems?: Array<{ category: string; title: string; body: string; raw?: string }>
  singleRoomSurchargeDisplayText?: string | null
  singleRoomSurchargeAmount?: number | null
  singleRoomSurchargeCurrency?: string | null
  minimumDepartureCount?: number | null
  minimumDepartureText?: string | null
  isDepartureGuaranteed?: boolean | null
  currentBookedCount?: number | null
  remainingSeatsCount?: number | null
  departureStatusText?: string | null
  meetingInfoRaw?: string | null
  meetingPlaceRaw?: string | null
  meetingFallbackText?: string | null
  flightExposurePolicy?: 'public_full' | 'public_limited' | 'admin_only' | null
  flightManualCorrection?: FlightManualCorrectionPayload | null
  applyFlightManualCorrectionOverlay?: boolean
  modetourStickyLocalPayLine?: string | null
  listingKind?: string | null
  flightAdminJson?: string | null
  /** 인천·김포(서울권)는 null — 부산·청주·대구·제주만 표기 */
  departureAirportLabelDisplay?: string | null
  /** 지방출발 표시 머리말 태그(busan|cheongju|daegu|jeju) — 구 캐시 DTO엔 없음 → departureAirportLabelDisplay 폴백 */
  localDepartureDisplayTags?: string[]
  /** 테마여행 browse 태그 — 2030 성인 전용 판정용 */
  sportsThemeTag?: string[]
  /** 2030 성인 전용 — 아동·유아 스텝퍼/요금 비노출 */
  adultOnly2030?: boolean
  /** 등록 시 저장된 동선지도(공개 DTO) — rawMeta 미노출 */
  routeMap?: PublicRouteMapView | null
  /** 상세 요청 때 읽는 비슷한 일정. 캐시 payload에는 넣지 않는다. */
  similarItineraryShelf?: SimilarItineraryDetailShelf | null
}
