/**
 * 봉투어 등록 기준 한 장(공통) — 어느 공급사 상품이든 같은 칸·같은 추천일정 형식·같은 화면 구역으로 나온다.
 * 사장님 2026-12-07 22:43 "기준잡고 어딜봐도 그렇게 나와야지" — 기준은 12/7 이전 등록 기존 해외 패키지·자유여행 표본에서 잡았다(docs: step4/STANDARD.md).
 * 이 모듈은 공급사를 모른다: 새 파서/등록 경로가 저장한 칸 값을 RegisterStandardInput 으로 넘기면 빠진 칸만 알려 준다(검사만, 값 추정·덮어쓰기 없음).
 * REGRESSION-FREEZE[register-standard-1207]: 공통 기준 모듈 — manifest
 */
import { checkBongtourFreeDayFormat } from '@/lib/bongtour-free-day-postcheck'
import { checkLocalCostNote } from '@/lib/fit-local-cost'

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

/* ───────────── 일차 표시 기준(사장님 2026-12-07 22:53 캡처 3장 기준) ─────────────
 * 패키지 일차(Product.schedule[i]) — components/itinerary/ScheduleDayItineraryBlocks.tsx·ScheduleDaySupplierOriginalToggle.tsx 가 그린다:
 *   DAY 번호(day) · 일차 제목(title, 우리가 씀) · 장소 줄(routeText) · '일정 요약' 카드(description, 우리가 다시 쓴 2~3문장)
 *   · '자세한 일정 보기' 펼침(supplierOriginal.items 원문 그대로 — 없으면 버튼이 안 나옴) · 숙소(hotelText) · 식사(breakfastText·lunchText·dinnerText)
 *   · 패키지 안 자유일정 일차는 description 이 추천일정(그날 도시 기준 가볼 곳+먹을 것 3~4문장, 시간표·목록·가격 금지).
 * 자유여행·에어텔 일차(FitItineraryDay+Activity, status=published 일 때만 — lib/product-public-detail/build-render-model.ts:1100):
 *   DAY 번호(dayNumber) · 제목(title) · 설명(summary) · 대표사진(Product.schedule[i].imageUrl — components/itinerary/ItineraryView.tsx:704)
 *   · 항목 카드(category 교통/숙소/식사/관광/쇼핑, title, description, durationMinutes, location, transportMode=이동).
 *   Fit 마스터가 없으면 schedule 로 대체 표시(fit-public-schedule-fallback) → 자유여행 배치가 아니므로 기준 미달.
 */
export type DayDisplayScheduleDay = {
  day: number
  title?: string | null
  routeText?: string | null
  description?: string | null
  detailItems?: number | null
  hotelText?: string | null
  breakfastText?: string | null
  lunchText?: string | null
  dinnerText?: string | null
  hasImage?: boolean | null
  /** 일차 사진 URL(있으면 hasImage 대신 이 값으로 판정) */
  imageUrl?: string | null
  /** 호출 쪽이 사진 URL 을 HEAD 로 확인한 HTTP 상태(확인 안 했으면 비움) — 200 아니면 실패 */
  imageHttpStatus?: number | null
  /** 새 파서가 표시한 자유일정 일차 */
  isFreeDay?: boolean | null
}
export type DayDisplayFitActivity = {
  category?: string | null
  title?: string | null
  hasDescription?: boolean | null
  durationMinutes?: number | null
  location?: string | null
  transportMode?: string | null
}
export type DayDisplayFitDay = { dayNumber: number; title?: string | null; summary?: string | null; activities?: DayDisplayFitActivity[] | null }

export const DAY_DISPLAY_FIT_CATEGORIES = ['transport', 'hotel', 'meal', 'attraction', 'shopping', 'tip', 'leisure'] as const

export type DayDisplayIssue = { day: number; cell: string }

/** 장소 줄·제목의 빈 괄호 `( )`·`（ ）` — 소요시간 등을 지우고 괄호만 남은 흔적 */
export const DAY_DISPLAY_EMPTY_PAREN_RE = /[(（]\s*[)）]/u

/**
 * REGRESSION-FREEZE[empty-paren-display-1208]: 사장님 2026-12-08 01:24 「빈 괄호는 화면 표시 코드에서 지우게 해」 —
 * 이미 저장된 빈 괄호 "( )"는 화면에 내보내기 직전에만 지운다(DB 문장·캐시 불변). 내용 있는 괄호는 그대로 두고,
 * 지운 자리에 남는 겹친 공백·문장부호 앞 공백만 정리한다. 빈 괄호가 없으면 원래 문자열을 그대로 돌려준다 — manifest
 */
export function stripEmptyParensForDisplay(text: string): string {
  if (!text || !/[(（]\s*[)）]/u.test(text)) return text
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/[ \t]*[(（][ \t\u3000]*[)）]/gu, '')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+([,.，。:;!?])/g, '$1')
        .trim(),
    )
    .join('\n')
}

function dayPhotoIssues(d: DayDisplayScheduleDay): string[] {
  const hasUrl = d.imageUrl !== undefined ? has(d.imageUrl) : !!d.hasImage
  if (!hasUrl) return ['photo']
  if (d.imageHttpStatus != null && d.imageHttpStatus !== 200) return [`photo:http${d.imageHttpStatus}`]
  return []
}

/**
 * 일차 표시 칸 검사(공급사 무관). 패키지: 모든 일차 제목·장소 줄·일정 요약·자세한 일정 원문 1개 이상·식사 칸 1개 이상,
 * 숙소는 마지막 일차 빼고 전부. 자유여행/에어텔: Fit 일차가 schedule 일차 수만큼 있고, 일차마다 제목·설명·대표사진·항목 카드 1개 이상,
 * 카드마다 분류·제목·설명·소요시간·장소. 이동(transportMode)은 선택. 검사만 — 값 추정·채움 없음.
 */
export function checkDayDisplayStandard(
  kind: RegisterStandardKind,
  scheduleDays: readonly DayDisplayScheduleDay[] | null | undefined,
  fitDays: readonly DayDisplayFitDay[] | null | undefined
): { ok: boolean; issues: DayDisplayIssue[] } {
  const issues: DayDisplayIssue[] = []
  const sd = [...(scheduleDays ?? [])].sort((a, b) => a.day - b.day)
  if (!sd.length) return { ok: false, issues: [{ day: 0, cell: 'scheduleDays' }] }
  const last = sd[sd.length - 1].day
  if (kind === 'package') {
    for (const d of sd) {
      const p = (cell: string) => issues.push({ day: d.day, cell })
      if (!has(d.title)) p('title')
      if (!has(d.routeText)) p('routeText')
      else if (DAY_DISPLAY_EMPTY_PAREN_RE.test(String(d.routeText))) p('routeText:emptyParen')
      if (has(d.title) && DAY_DISPLAY_EMPTY_PAREN_RE.test(String(d.title))) p('title:emptyParen')
      if (d.imageUrl !== undefined || d.imageHttpStatus != null) for (const k of dayPhotoIssues(d)) p(k)
      if (!has(d.description)) p('summary')
      if (!(Number(d.detailItems) > 0)) p('detailItems')
      if (d.day !== last && !has(d.hotelText)) p('hotel')
      if (!has(d.breakfastText) && !has(d.lunchText) && !has(d.dinnerText)) p('meals')
      if (d.isFreeDay) {
        for (const k of checkBongtourFreeDayFormat('summary', d.description).map((x) => x.kind)) p(`freeDayFormat:${k}`)
      }
    }
  } else {
    const fd = [...(fitDays ?? [])].sort((a, b) => a.dayNumber - b.dayNumber)
    if (!fd.length) return { ok: false, issues: [{ day: 0, cell: 'fitDays' }] }
    if (fd.length !== sd.length) issues.push({ day: 0, cell: 'fitDayCount' })
    const img = new Map(sd.map((d) => [d.day, dayPhotoIssues(d)]))
    for (const d of fd) {
      const p = (cell: string) => issues.push({ day: d.dayNumber, cell })
      if (!has(d.title)) p('title')
      if (!has(d.summary)) p('description')
      for (const k of img.get(d.dayNumber) ?? ['photo']) p(k)
      const acts = d.activities ?? []
      if (!acts.length) p('cards')
      acts.forEach((a, i) => {
        const c = (cell: string) => p(`card${i + 1}.${cell}`)
        if (!a.category || !(DAY_DISPLAY_FIT_CATEGORIES as readonly string[]).includes(a.category)) c('category')
        if (!has(a.title)) c('title')
        if (!a.hasDescription) c('description')
        if (a.durationMinutes == null) c('duration')
        if (!has(a.location)) c('place')
      })
    }
  }
  return { ok: issues.length === 0, issues }
}

/**
 * 추천일정 활동 금액 표시 검사(공급사 무관) — 사장님 2026-12-08 00:16 「현지 통화 금액은 기존 메모 칸에 넣어」.
 * 메모 칸 앞머리는 `통화코드 숫자`(KRW 금지), 화면 문구에 원화 금액(₩·원)이 0건이어야 한다. 검사만 — 값 추정·채움 없음.
 */
export function checkFitActivityCostDisplay(
  activities: readonly { estimatedCostNote?: string | null }[],
  renderLabel: (note: string | null | undefined) => string | null,
): { ok: boolean; noteFormat: number; krwOnScreen: number } {
  let noteFormat = 0
  let krwOnScreen = 0
  for (const a of activities) {
    if (checkLocalCostNote(a.estimatedCostNote).length) noteFormat++
    const shown = renderLabel(a.estimatedCostNote)
    if (shown && /₩|KRW|\d\s*원/.test(shown)) krwOnScreen++
  }
  return { ok: noteFormat === 0 && krwOnScreen === 0, noteFormat, krwOnScreen }
}
