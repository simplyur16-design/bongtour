/**
 * 사진 자동 채움 뒤 '등록 완료' 자동 전환 판정 — 순수 함수(쓰기·네트워크 없음).
 * 파이프라인 05(정합성) → registered 연결. 관리자 PATCH(registered) 게이트와 같은 조건을 그대로 쓰고,
 * 사진 자동 검사(iStock 신규 금지·CC BY 금지·AI 표시·도시 일치·상품 안 중복)를 더한다.
 * 2026-12-11 ②: 1200px·측정 실패·용량·허용 출처 목록은 사장님 사진 기준 다섯 가지 밖이라 빼었다(lib/photo-owner-standard-1211.ts).
 * - 가격은 '있는지'만 본다(값을 읽거나 바꾸지 않음). 공급사 원문은 건드리지 않는다.
 * - 하나라도 걸리면 registered 로 바꾸지 않고 사유만 돌려준다(사진을 지어내거나 아무 사진이나 넣지 않음).
 * REGRESSION-FREEZE[register-auto-register-gate]: 관리자 게이트 동일 + 사진 자동 검사, 실패=보류 — manifest
 */
import { ownerStandardImagePolicyFails } from '@/lib/photo-owner-standard-1211'
import { isRegisterPendingPhotosReady } from '@/lib/register-pending-photos-ready'
import { verifyRegisterPrePhotoForStoredProduct } from '@/lib/register-pre-photo-verify'
import { evaluateImageCandidatePolicy } from '@/lib/product-image-source-policy'
import { mapDestination } from '@/lib/pexels-keyword'
// REGRESSION-FREEZE[register-day-photo-policy]: 일차 사진 도시 일치 — manifest
import { dayPhotoCityVerified } from '@/lib/register-day-photo-policy'
import { autoHealRegisterProduct, type FlightStructured } from '@/lib/register-gate-v2-heal'
import { REGION_MISMATCH_GATE_ENFORCE, type RegionConsistencyResult } from '@/lib/register-region-consistency'
import { dayPhotoLabelMatchesDayPlan, dropOwnRouteIssuesOnDayPlan } from '@/lib/register-after-photo-1205'

/** 카드에도 쓰이는 대표 사진 상한(카드 기준) */
export const AUTO_REGISTER_CARD_MAX_BYTES = 200_000
/** 상세 화면 사진(일차 사진) 상한 */
export const AUTO_REGISTER_DETAIL_MAX_BYTES = 400_000

export type ProbedImage = { url: string; bytes: number | null; width: number | null }

export type AutoRegisterGateInput = {
  registrationStatus: string | null
  listingKind: string | null
  productType: string | null
  sportsThemeTag: string[] | null
  schedule: string | null
  destination: string | null
  primaryDestination?: string | null
  title: string | null
  countryKey: string | null
  bgImageUrl: string | null
  bgImageSource: string | null
  bgImageIsGenerated: boolean | null
  bgImageAiPrompt?: string | null
  bgImagePhotographer?: string | null
  bgImageSourceUrl?: string | null
  bgImageCityName?: string | null
  bgImagePlaceName?: string | null
  bgImageRehostSearchLabel?: string | null
  departureCount: number
  itineraryDayCount: number
  /** 오늘(한국 날짜) 이후 출발일 수. 없으면(undefined) departureCount 로 대신 */
  futureDepartureCount?: number
  /** 자유여행: 제미나이 추천일정 일차 수(FitItineraryDay)와 필요한 일수. 패키지는 undefined */
  fitItinerary?: { masterDays: number; requiredDays: number | null }
  /** 예약 가능 출발일의 저장된 공개 가격이 있는지(값은 받지 않음) */
  hasBookablePrice: boolean
  /** URL → 측정 결과. 없으면 '측정 안 됨'으로 보류 */
  probes: Record<string, ProbedImage | undefined>
  localDepartureTag?: readonly string[] | string | null
  departureAirportLabel?: string | null
  flightStructured?: FlightStructured | null
  rawMeta?: string | null
  country?: string | null
  photoPool?: import('@/lib/register-gate-v2-heal').PhotoPoolPixabayRow[] | null
  fixesApplied?: boolean
  slug?: string | null
  photosReady?: boolean | null
  /** REGRESSION-FREEZE[ingest-region-guard-1204]: 지역 일관성 판정(호출측이 미리 계산). 시험 모드면 기록만 */
  regionConsistency?: RegionConsistencyResult | null
}

export type AutoRegisterBlockReason =
  | 'status_out_of_scope'
  | 'no_departures'
  | 'no_itinerary_days'
  | 'no_bookable_price'
  | 'no_country'
  | 'verify_failed'
  | 'photo_needed'
  | 'cover_policy_failed'
  | 'cover_city_unverified'
  | 'cover_over_card_bytes'
  | 'cover_not_measured'
  | 'day_photo_policy_failed'
  | 'day_photo_low_res'
  | 'day_photo_over_detail_bytes'
  | 'day_photo_not_measured'
  | 'day_photo_city_unverified'
  | 'cover_day_duplicate'
  | 'photo_review_pending'
  | 'photo_sight_mismatch'
  | 'photo_public_duplicate'
  | 'photo_irrelevant_subject'
  | 'photo_wrong_kind'
  | 'no_future_departures'
  | 'fit_itinerary_missing'
  | 'departure_city_flight_mismatch'
  | 'flight_times_inconsistent'
  | 'return_city_flight_mismatch'
  | 'departure_city_as_visited'
  | 'day_photo_place_mismatch'
  | 'destination_itinerary_mismatch'
  | 'heal_fix_unapplied'
  | 'missing_slug'
  | 'missing_schedule'
  | 'missing_flights'
  | 'photos_not_ready'
  | 'ferry_departure'
  | 'overseas_departure_flights_separate'
  | 'domestic_day_trip'
  | 'region_mismatch'

export const AUTO_REGISTER_BLOCK_REASON_KO: Record<AutoRegisterBlockReason, string> = {
  status_out_of_scope: '등록대기 상태 아님',
  no_departures: '출발일 수집 없음',
  no_itinerary_days: '원문 일정표 없음',
  no_bookable_price: '예약 가능 출발 가격 없음',
  no_country: '국가 분류 없음',
  verify_failed: '일정·키워드 검증 실패',
  photo_needed: '사진 필요',
  cover_policy_failed: '대표 사진 기준 미달',
  cover_city_unverified: '대표 사진 도시 일치 확인 안 됨',
  cover_over_card_bytes: '대표 사진 용량 초과(카드 200,000B)',
  cover_not_measured: '대표 사진 측정 실패',
  day_photo_policy_failed: '일차 사진 출처 기준 미달',
  day_photo_low_res: '일차 사진 1200px 미만',
  day_photo_over_detail_bytes: '일차 사진 용량 초과(상세 400,000B)',
  day_photo_not_measured: '일차 사진 측정 실패',
  day_photo_city_unverified: '일차 사진 도시 일치 확인 안 됨',
  cover_day_duplicate: '대표·일차 사진 중복',
  photo_review_pending: '사진 검수 대기(문과장 통과 전)',
  photo_sight_mismatch: '사진이 그날 방문지와 안 맞음(자동 교체 실패)',
  photo_public_duplicate: '목록 카드 대표 사진이 다른 공개 상품과 같음(자동 교체 실패)',
  photo_irrelevant_subject: '무관 사진(인물·회의실·로고 등, 자동 교체 실패)',
  // REGRESSION-FREEZE[photo-replace-wrong-1128]: 지도·간판·노선도·AI 생성·흑백·상품 안 중복 사진 — manifest
  photo_wrong_kind: '지도·간판·AI 생성·흑백·상품 안 중복 사진(자동 교체 실패)',
  no_future_departures: '향후 출발일 없음(등록 안 함)',
  fit_itinerary_missing: '자유여행 추천일정 없음·일차 부족',
  departure_city_flight_mismatch: '제목·태그 출발 도시와 항공 출발 공항이 다름',
  flight_times_inconsistent: '가는편·오는편 시각이 복사되거나 불가능함',
  return_city_flight_mismatch: '오는편 출발 도시와 마지막 날 도시가 다름',
  departure_city_as_visited: '출발 도시가 방문지처럼 일정 문구에 쓰임',
  day_photo_place_mismatch: '일차·대표 사진 장소가 그날 제목·목적지와 안 맞음',
  destination_itinerary_mismatch: 'destination 이 제목·일정과 다름',
  heal_fix_unapplied: '자동 수정이 확인 적용되기 전까지 등록 보류',
  missing_slug: '상품 slug 없음',
  missing_schedule: '일정(schedule) 없음',
  missing_flights: '항공 정보 없음',
  photos_not_ready: 'photos_ready 가 아직 true 가 아님',
  ferry_departure: '선박·페리 출발(항공 패키지가 아님)',
  overseas_departure_flights_separate: '현지·해외 출발이거나 항공권 별도 판매',
  domestic_day_trip: '국내 당일 상품',
  region_mismatch: '지역(나라·도시) 태그가 제목·일정과 안 맞음 — 운영자 확인',
}

/**
 * 사장님 11/01 19:01 — 향후 출발일 없는 상품은 등록하지 않고, 추천일정 없는 자유여행은 공개하지 않는다.
 * 관리자 PATCH(registered)와 자동 전환이 같이 쓴다.
 * REGRESSION-FREEZE[fit-gemini-recommended-itinerary-1101]: 향후 출발일·자유여행 추천일정 게이트 — manifest
 */
export function registerPublishBlockReasons(p: {
  futureDepartureCount: number
  fitItinerary?: { masterDays: number; requiredDays: number | null }
}): Array<'no_future_departures' | 'fit_itinerary_missing'> {
  const out: Array<'no_future_departures' | 'fit_itinerary_missing'> = []
  if (p.futureDepartureCount <= 0) out.push('no_future_departures')
  if (p.fitItinerary) {
    const { masterDays, requiredDays } = p.fitItinerary
    if (masterDays <= 0 || (requiredDays != null && masterDays < requiredDays)) out.push('fit_itinerary_missing')
  }
  return out
}

export type AutoRegisterGateResult = {
  ok: boolean
  reasons: AutoRegisterBlockReason[]
  detail: string[]
  /** 시험 모드로만 기록한 항목(보류 아님) — 예: region_mismatch(shadow): R6_extra_tag_without_evidence */
  shadowNotes?: string[]
}

type DayRow = {
  day?: unknown
  imageUrl?: unknown
  imageManualSelected?: unknown
  imageSource?: unknown
  imageKeyword?: unknown
  title?: unknown
  description?: unknown
  routeText?: unknown
}

function parseDays(schedule: string | null): DayRow[] {
  if (!schedule) return []
  try {
    const v = JSON.parse(schedule) as unknown
    return Array.isArray(v) ? (v as DayRow[]) : []
  } catch {
    return []
  }
}

function norm(s: string | null | undefined): string {
  return String(s ?? '').toLowerCase().replace(/[\s\-_.,·]/g, '')
}

/** 대표 사진을 고른 도시·명소 이름이 상품 목적지·제목·일정에 있는지 (한글 목적지는 영문 매핑도 비교) */
export function coverCityMatchesProduct(p: AutoRegisterGateInput): boolean {
  const photoPlaces = [p.bgImageCityName, p.bgImagePlaceName, p.bgImageRehostSearchLabel]
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
  if (photoPlaces.length === 0) return false
  const productText = [
    p.destination,
    p.primaryDestination,
    p.title,
    p.schedule,
    mapDestination(p.destination),
    mapDestination(p.primaryDestination ?? null),
  ]
    .map(norm)
    .join('|')
  return photoPlaces.some((place) => {
    const n = norm(place)
    if (n.length < 2) return false
    if (productText.includes(n)) return true
    // 'Da Nang Dragon Bridge' 처럼 도시+명소 → 첫 단어 묶음(도시)만으로도 비교
    const words = place.split(/\s+/).filter(Boolean)
    for (let k = words.length - 1; k >= 1; k--) {
      const head = norm(words.slice(0, k).join(' '))
      if (head.length >= 3 && productText.includes(head)) return true
    }
    return false
  })
}

function isAdminLockedCover(source: string | null): boolean {
  return /manual|admin/i.test(String(source ?? ''))
}

export function evaluateAutoRegisterGate(p: AutoRegisterGateInput): AutoRegisterGateResult {
  const reasons = new Set<AutoRegisterBlockReason>()
  const detail: string[] = []
  const st = String(p.registrationStatus ?? '').trim()
  if (st !== '' && st !== 'pending') reasons.add('status_out_of_scope')

  // 관리자 PATCH(registered)와 같은 조건
  if (p.departureCount <= 0) reasons.add('no_departures')
  for (const r of registerPublishBlockReasons({
    futureDepartureCount: p.futureDepartureCount ?? p.departureCount,
    fitItinerary: p.fitItinerary,
  })) {
    reasons.add(r)
  }
  if (p.itineraryDayCount <= 0) reasons.add('no_itinerary_days')
  if (!p.hasBookablePrice) reasons.add('no_bookable_price')
  if (!String(p.countryKey ?? '').trim()) reasons.add('no_country')
  const v = verifyRegisterPrePhotoForStoredProduct({
    listingKind: p.listingKind,
    productType: p.productType,
    sportsThemeTag: p.sportsThemeTag,
    schedule: p.schedule,
    destination: p.destination,
    title: p.title,
    countryKey: p.countryKey,
  } as never)
  // REGRESSION-FREEZE[register-after-photo-1205]: 'dayN_keyword_not_on_own_route' 중 영문 키워드가 그날 일정에서 뽑은 명소(planDayPhotoSave)와 같은 것은 빼고 본다(한글 동선 vs 영문 명소명 오탐) — manifest
  const verifyIssues = dropOwnRouteIssuesOnDayPlan(v.ok ? [] : (v.issues ?? []), p.schedule, [p.destination, p.primaryDestination].filter(Boolean).join(' '))
  if (!v.ok && verifyIssues.length > 0) {
    reasons.add('verify_failed')
    detail.push(...verifyIssues.slice(0, 5))
  }
  // REGRESSION-FREEZE[ingest-region-guard-1204]: region_mismatch — 시험 모드(기본)는 기록만, 보류 전환은 REGION_MISMATCH_GATE_ENFORCE.
  // 사진 대기(photo_needed)로 일찍 끝나는 상품도 기록되도록 사진 검사보다 앞에서 본다.
  const shadowNotes: string[] = []
  const rc = p.regionConsistency
  if (rc && !rc.ok) {
    const line = `region_mismatch${REGION_MISMATCH_GATE_ENFORCE ? '' : '(shadow)'}: ${rc.rules.join(',')}${rc.fixable ? ' [fixable]' : ''}`
    if (REGION_MISMATCH_GATE_ENFORCE) {
      reasons.add('region_mismatch')
      detail.push(line)
    } else {
      shadowNotes.push(line)
    }
  }
  if (!isRegisterPendingPhotosReady(p.bgImageUrl, p.schedule)) {
    reasons.add('photo_needed')
    return { ok: false, reasons: [...reasons], detail, ...(shadowNotes.length ? { shadowNotes } : {}) }
  }

  // 대표 사진
  const cover = String(p.bgImageUrl ?? '').trim()
  const coverProbe = p.probes[cover]
  const coverPolicy = evaluateImageCandidatePolicy({
    source: p.bgImageSource,
    url: cover,
    isGenerated: p.bgImageIsGenerated === true,
    prompt: p.bgImageAiPrompt ?? null,
    photographer: p.bgImagePhotographer ?? null,
    authorProfileUrl: p.bgImageSourceUrl ?? null,
    originalLink: p.bgImageSourceUrl ?? null,
    width: coverProbe?.width ?? null,
  })
  const coverLocked = isAdminLockedCover(p.bgImageSource)
  // 2026-12-11 ②: 사장님 사진 기준 다섯 가지 밖(해상도·측정 못 함·허용 출처 목록)은 빼고 본다. 대표 측정 실패·200KB 초과도 막지 않는다(저장 때 줄임).
  const coverOwnerFails = ownerStandardImagePolicyFails(coverPolicy.fails)
  if (!coverLocked && coverOwnerFails.length > 0) {
    reasons.add('cover_policy_failed')
    detail.push(...coverOwnerFails.map((f) => `cover:${f}`))
  }
  if (!coverLocked && !coverCityMatchesProduct(p)) reasons.add('cover_city_unverified')

  // 일차 사진
  const seen = new Set<string>([cover])
  const allDays = parseDays(p.schedule)
  const dayDestText = [p.destination, p.primaryDestination].filter(Boolean).join(' ')
  for (const d of allDays) {
    const url = String(d.imageUrl ?? '').trim()
    if (!url) continue
    if (seen.has(url)) reasons.add('cover_day_duplicate')
    seen.add(url)
    const locked = d.imageManualSelected === true
    const pr = p.probes[url]
    // 2026-12-11 ②: 일차 사진 측정 실패·400KB 초과·1200px 미만은 사장님 기준 밖 — 막지 않는다(저장 때 줄임).
    if (locked) continue
    const src =
      d.imageSource && typeof d.imageSource === 'object'
        ? (d.imageSource as Record<string, unknown>)
        : {}
    const pol = evaluateImageCandidatePolicy({
      source: typeof src.source === 'string' ? src.source : null,
      url,
      license: typeof src.license === 'string' ? src.license : null,
      isGenerated: src.isGenerated === true || /gemini|generated/i.test(String(src.source ?? '')),
      prompt: typeof src.prompt === 'string' ? src.prompt : null,
      photographer: typeof src.photographer === 'string' ? src.photographer : null,
      authorProfileUrl: typeof src.originalLink === 'string' ? src.originalLink : null,
      originalLink: typeof src.originalLink === 'string' ? src.originalLink : null,
      width: pr?.width ?? null,
    })
    const dayOwnerFails = ownerStandardImagePolicyFails(pol.fails)
    if (dayOwnerFails.length > 0) {
      reasons.add('day_photo_policy_failed')
      detail.push(...dayOwnerFails.map((f) => `day${String(d.day ?? '?')}:${f}`))
    }
    // REGRESSION-FREEZE[register-after-photo-1205]: 영문 사진 라벨이 그날 일정에서 뽑은 명소·도시(planDayPhotoSave)와 같으면 도시 확인으로 본다 — manifest
    if (
      !dayPhotoCityVerified(d, { destination: p.destination, title: p.title }) &&
      !dayPhotoLabelMatchesDayPlan(d as Record<string, unknown>, allDays as Record<string, unknown>[], dayDestText, { allowCity: true })
    ) {
      reasons.add('day_photo_city_unverified')
      detail.push(`day${String(d.day ?? '?')}:city`)
    }
  }
  const heal = autoHealRegisterProduct({
    slug: p.slug,
    title: p.title,
    destination: p.destination,
    primaryDestination: p.primaryDestination,
    localDepartureTag: p.localDepartureTag,
    departureAirportLabel: p.departureAirportLabel,
    schedule: p.schedule,
    flightStructured: p.flightStructured,
    rawMeta: p.rawMeta,
    bgImageUrl: p.bgImageUrl,
    bgImageCityName: p.bgImageCityName,
    bgImagePlaceName: p.bgImagePlaceName,
    country: p.country ?? p.countryKey,
    countryKey: p.countryKey,
    photoPool: p.photoPool,
    fixesApplied: p.fixesApplied,
    photosReady: p.photosReady,
  })
  for (const h of heal.holds) {
    reasons.add(h.reason as AutoRegisterBlockReason)
    detail.push(h.detail)
  }
  return { ok: reasons.size === 0, reasons: [...reasons], detail, ...(shadowNotes.length ? { shadowNotes } : {}) }
}

/** 관리자 화면용 한 줄 사유 */
export function formatAutoRegisterBlockReasons(reasons: readonly AutoRegisterBlockReason[]): string {
  return reasons.map((r) => AUTO_REGISTER_BLOCK_REASON_KO[r] ?? r).join(', ')
}
