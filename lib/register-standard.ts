/**
 * 봉투어 등록 기준 한 장(공통) — 어느 공급사 상품이든 같은 칸·같은 추천일정 형식·같은 화면 구역으로 나온다.
 * 사장님 2026-12-07 22:43 "기준잡고 어딜봐도 그렇게 나와야지" — 기준은 12/7 이전 등록 기존 해외 패키지·자유여행 표본에서 잡았다(docs: step4/STANDARD.md).
 * 이 모듈은 공급사를 모른다: 새 파서/등록 경로가 저장한 칸 값을 RegisterStandardInput 으로 넘기면 빠진 칸만 알려 준다(검사만, 값 추정·덮어쓰기 없음).
 * REGRESSION-FREEZE[register-standard-1207]: 공통 기준 모듈 — manifest
 */
import { checkBongtourFreeDayFormat } from '@/lib/bongtour-free-day-postcheck'

export type RegisterStandardKind = 'package' | 'free_travel'

/** 상품 한 개가 저장한 칸(채워졌는지만 본다). 공급사별 변환은 호출부 몫 */
export type RegisterStandardInput = {
  listingKind?: string | null
  productType?: string | null
  travelScope?: string | null
  title?: string | null
  countryKey?: string | null
  cityKey?: string | null
  countryTagCount?: number | null
  cityTagCount?: number | null
  includedText?: string | null
  excludedText?: string | null
  /** 쇼핑 횟수(0 = 노쇼핑도 채운 것) */
  shoppingCount?: number | null
  shoppingItems?: string | null
  hotelSummaryText?: string | null
  hotelSummaryRaw?: string | null
  /** "N박 M일" */
  duration?: string | null
  airline?: string | null
  itineraryDayCount?: number | null
  /** 일차 중 호텔/식사 칸이 있는 일수 */
  itineraryDayHotelCount?: number | null
  itineraryDayMealCount?: number | null
  /** 미래 출발일 중 가격이 있는 출발일 수 */
  departurePriceCount?: number | null
  heroImageUrl?: string | null
  /** 자유여행 추천일정 일차 요약(FitItineraryDay.summary) — 없으면 null */
  recommendedDaySummaries?: string[] | null
}

const AIR_HOTEL_TYPES = new Set(['air-hotel', 'airtel', 'air-tel', 'air_hotel'])

export function registerStandardKind(input: Pick<RegisterStandardInput, 'listingKind' | 'productType'>): RegisterStandardKind {
  const pt = (input.productType ?? '').trim().toLowerCase()
  return input.listingKind === 'air_hotel_free' || AIR_HOTEL_TYPES.has(pt) ? 'free_travel' : 'package'
}

const has = (s: string | null | undefined) => typeof s === 'string' && s.trim().length > 0
const pos = (n: number | null | undefined) => typeof n === 'number' && n > 0

/** 패키지·자유여행 공통 필수 칸(이름 → 채워졌는지) */
export const REGISTER_STANDARD_COMMON_CELLS: Record<string, (i: RegisterStandardInput) => boolean> = {
  title: (i) => has(i.title),
  travelScope: (i) => i.travelScope === 'overseas',
  listingKind: (i) => has(i.listingKind),
  productType: (i) => has(i.productType),
  countryKey: (i) => has(i.countryKey),
  countryTag: (i) => pos(i.countryTagCount),
  cityTag: (i) => pos(i.cityTagCount),
  includedText: (i) => has(i.includedText),
  excludedText: (i) => has(i.excludedText),
  shopping: (i) => typeof i.shoppingCount === 'number' || has(i.shoppingItems),
  hotelSummary: (i) => has(i.hotelSummaryText) || has(i.hotelSummaryRaw),
  duration: (i) => has(i.duration),
  airline: (i) => has(i.airline),
  itineraryDays: (i) => pos(i.itineraryDayCount),
  itineraryDayHotel: (i) => pos(i.itineraryDayHotelCount),
  itineraryDayMeal: (i) => pos(i.itineraryDayMealCount),
  departurePrice: (i) => pos(i.departurePriceCount),
  heroImage: (i) => has(i.heroImageUrl),
}

/** 자유여행에만 더 있는 칸 — 예시(추천)일정 일차 요약이 일차 수만큼 */
export const REGISTER_STANDARD_FREE_TRAVEL_CELLS: Record<string, (i: RegisterStandardInput) => boolean> = {
  recommendedItinerary: (i) => !!i.recommendedDaySummaries?.length && i.recommendedDaySummaries.every(has),
}

/** 화면에 보여야 할 구역(상세 페이지) — 칸이 채워지면 나오는 구역 이름. 캡처 대조용 */
export const REGISTER_STANDARD_SCREEN_SECTIONS: Record<RegisterStandardKind, readonly string[]> = {
  package: ['상품 핵심 포인트', '포함 사항', '불포함 사항', '현지옵션(선택관광)', '쇼핑', '일차별 일정(호텔·식사·사진)', '출발일·가격'],
  free_travel: ['예시일정 배지', '항공편 정보', '포함 사항', '불포함 사항', '예시 일정 안내(추천일정 일차)', '일차별 카드', '출발일·가격'],
}

export type RegisterStandardResult = {
  kind: RegisterStandardKind
  ok: boolean
  /** 빠진 칸 이름 */
  missing: string[]
  /** 추천일정 형식에 걸린 일차(1부터) — 문장 수·시각/가격·목록 기호 */
  recommendedFormatIssues: { day: number; kinds: string[] }[]
}

export function checkRegisterStandard(input: RegisterStandardInput): RegisterStandardResult {
  const kind = registerStandardKind(input)
  const cells = { ...REGISTER_STANDARD_COMMON_CELLS, ...(kind === 'free_travel' ? REGISTER_STANDARD_FREE_TRAVEL_CELLS : {}) }
  const missing = Object.entries(cells)
    .filter(([, f]) => !f(input))
    .map(([k]) => k)
  const recommendedFormatIssues: RegisterStandardResult['recommendedFormatIssues'] = []
  if (kind === 'free_travel') {
    ;(input.recommendedDaySummaries ?? []).forEach((s, i) => {
      const kinds = checkBongtourFreeDayFormat('summary', s).map((x) => x.kind)
      if (kinds.length) recommendedFormatIssues.push({ day: i + 1, kinds })
    })
  }
  return { kind, ok: missing.length === 0 && recommendedFormatIssues.length === 0, missing, recommendedFormatIssues }
}
