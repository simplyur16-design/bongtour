/**
 * 자유관광일 예시 이미지 키워드 — 옛 lib/hanatour-schedule-image-keyword.ts(삭제)의 자유일 규칙을 그대로 옮김.
 *  - 자유일 판정: 옛 :166-174 isHanatourScheduleFreeLeisureDay (같은 정규식)
 *  - 선택관광 이름 점수: 옛 :176-184 scoreHanatourOptionalTourNameForExampleKeyword (같은 점수)
 *  - 예시 고르기: 옛 :186-213 pickHanatourFreeDayExampleImageKeyword (안 쓴 것, 앞 자유일 수만큼 다음 후보)
 *  - 영문 형식 검사: 옛 :271-289 isHanatourLlmImageKeywordFormatOk (같은 조건)
 * 키워드 재료는 상품 원문의 선택관광 이름(optionalToursStructured)뿐이다. 상품명·제목·생성 문장으로 만들지 않는다.
 * 제목·설명은 '자유일인가' 판정에만 쓴다(옛 코드와 같음).
 *
 * REGRESSION-FREEZE[hanatour-register-kk-live-gate]: 자유일 예시 키워드 pickFreeDayExampleImageKeyword · isFreeLeisureDayText — manifest
 */
import { acceptLlmScheduleImageKeyword } from '@/lib/register-schedule-llm-image-keyword-fallback'
import { extractEnglishPoiFromLabel, mapKoreanPoiSegment } from '@/lib/pexels-keyword'
import {
  isAirlineCarrierImageKeyword,
  isHotelLodgingImageKeyword,
  isNonLandmarkFoodOrDiningImageKeyword,
  isNonLandmarkSpaShoppingLoungeImageKeyword,
  isWeakOpaqueImageKeyword,
} from '@/lib/pexels-place-name-keyword'
import { isBlockedScheduleImageKeyword } from '@/lib/schedule-image-keyword-blocklist'
import { isRegisterScheduleCrossContinentHallucinationKeyword } from '@/lib/register-schedule-cross-continent-keyword-guard'
import { isAirportOrHubPlace } from './keywords'

/** 옛 :166-174 */
export function isFreeLeisureDayText(haystack: string): boolean {
  const h = String(haystack ?? '').slice(0, 8_000)
  if (!h.trim()) return false
  if (!/전\s*일정\s*자유|자유\s*시간|자유\s*일정|자유일정|free\s*time|at\s+leisure/i.test(h)) return false
  if (/자유(?:롭게|롭게)?\s*관광|자유\s*관광/u.test(h)) return true
  if (/(방문|탐방|투어|체험|국립|공원|사원|유적|박물관|폭포|섬)/u.test(h)) return false
  if (/관광/u.test(h)) return false
  return true
}

/** 옛 :176-184 */
export function scoreOptionalTourNameForExampleKeyword(name: string): number {
  let score = 0
  if (/MD추천|스페셜포함/.test(name)) score += 2
  if (mapKoreanPoiSegment(name) || extractEnglishPoiFromLabel(name)) score += 3
  if (/섬|아일랜드|공원|투어|폭포|크루즈|사원|유적|폭포/.test(name)) score += 1
  if (/마사지|발마사지|라운지|골프|쇼핑/.test(name) && !/(섬|아일랜드|공원)/.test(name)) score -= 2
  return score
}

const TOXIC_RE = /\bscenic\s+asian\s+city\s+travel\s+skyline\s+dusk\b/i
const DAY_TRAVEL_RE = /^day\s*\d+\s*travel$/i

/** 옛 :271-289 */
export function isLatinPlaceKeywordFormatOk(kw: string): boolean {
  const k = kw.trim()
  if (!k || k.length < 3 || k.length > 120) return false
  if (/[\uAC00-\uD7AF]/.test(k)) return false
  if (TOXIC_RE.test(k)) return false
  if (DAY_TRAVEL_RE.test(k)) return false
  if (/\b(hotel|resort|buffet|breakfast|lunch|dinner|brunch)\b/i.test(k)) return false
  if (isNonLandmarkFoodOrDiningImageKeyword(k)) return false
  if (isNonLandmarkSpaShoppingLoungeImageKeyword(k)) return false
  if (isAirlineCarrierImageKeyword(k)) return false
  if (isBlockedScheduleImageKeyword(k)) return false
  if (isHotelLodgingImageKeyword(k)) return false
  if (isWeakOpaqueImageKeyword(k)) return false
  if (/\d{1,2}\/\d{1,2}/.test(k) || /\d{1,2}-\d{1,2}\b/.test(k)) return false
  const words = k.split(/\s+/).filter(Boolean).length
  if (words < 1 || words > 10) return false
  return /^[A-Za-z0-9\s,.'-]+$/.test(k)
}

const normKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9가-힣]+/g, '')

/** 선택관광 이름 → 영문 지명 키워드(옛 :754-760 toKeyword) */
export function optionalTourNameToKeyword(name: string, productDestination?: string | null): string {
  const mapped = extractEnglishPoiFromLabel(name) || mapKoreanPoiSegment(name)
  return acceptLlmScheduleImageKeyword(mapped || name, {
    productDestination: productDestination ?? null,
    isFormatOk: isLatinPlaceKeywordFormatOk,
    isDomesticHub: isAirportOrHubPlace,
    isCrossContinentHallucination: (kw, dest) => isRegisterScheduleCrossContinentHallucinationKeyword(kw, dest),
  })
}

/** 옛 :186-213 — 점수순 정렬, 이미 쓴 키워드 제외, 앞 자유일 수(freeDayIndex)번째 후보 */
export function pickFreeDayExampleImageKeyword(args: {
  optionalTourNames: readonly string[]
  freeDayIndex: number
  usedKeys?: ReadonlySet<string>
  productDestination?: string | null
}): string {
  const used = args.usedKeys ?? new Set<string>()
  const sorted = [...args.optionalTourNames]
    .map((n) => String(n).trim())
    .filter((n) => n.length > 1)
    .sort((a, b) => scoreOptionalTourNameForExampleKeyword(b) - scoreOptionalTourNameForExampleKeyword(a))
  const candidates: string[] = []
  for (const name of sorted) {
    const kw = optionalTourNameToKeyword(name, args.productDestination)
    if (!kw) continue
    if (used.has(normKey(kw))) continue
    candidates.push(kw)
  }
  if (!candidates.length) return ''
  const idx = Math.max(0, Math.min(args.freeDayIndex, candidates.length - 1))
  return candidates[idx]!
}

export const freeDayKeywordNormKey = normKey
