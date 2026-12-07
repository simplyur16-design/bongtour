/**
 * 하나투어 등록 파이프: 일정 표현층만 보정.
 * REGRESSION-FREEZE[hanatour-register-schedule-2030]: confirm 2030 일정 표현 게이트 — manifest
 * @see docs/register_schedule_expression_ssot.md
 */
import {
  classifyHanatourScheduleCardDayKind,
  hanatourJoinedHasTourismEvidence,
  hanatourMovementSignalsStrong,
  inferHanatourMovementTitle,
  isHanatourMovementPatternDay,
  type HanatourScheduleCardDayKind,
} from '@/lib/hanatour-schedule-card-day-kind'
import type { DetailBodyParseSnapshot } from '@/lib/detail-body-parser-types'
import { mergeScheduleDaysPreservingExpressionMergingMealHotel } from '@/lib/register-schedule-meal-hotel-merge'
import { parseScheduleMealFieldsFromText } from '@/lib/register-schedule-meal-parse'
import type { RegisterParsed, RegisterScheduleDay } from '@/lib/register-llm-schema-hanatour'
import { getGenAI, getModelName, geminiTimeoutOpts } from '@/lib/gemini-client'
import { parseLlmJsonObject } from '@/lib/llm-json-extract'
import { stripCounselingTermsFromScheduleRow } from '@/lib/itinerary-counseling-terms-strip'
import {
  registerScheduleToDayInputs,
  type ItineraryDayInput,
} from '@/lib/upsert-itinerary-days-hanatour'
import { applyAugmentScheduleImageKeywordsBySupplier } from '@/lib/register-schedule-augment-image-keywords'
import { hanatourOptionalTourNamesFromParsed } from '@/lib/register-parse-hanatour'
import { isRegisterAirtelListing } from '@/lib/register-admin-airtel-listing'
import { gatherHanatourScheduleSectionBodiesByDay } from '@/lib/hanatour-schedule-section-by-day'

export { gatherHanatourScheduleSectionBodiesByDay } from '@/lib/hanatour-schedule-section-by-day'
import { applyItineraryPlaceKeywordsToRows } from '@/lib/parse2/common/register-keywords'
import { hanatour2030RegisterScheduleOkAtConfirm } from '@/lib/hanatour-register-schedule-2030'
import { isRegisterAirHotelListing } from '@/lib/register-admin-airtel-listing'

export {
  classifyHanatourScheduleCardDayKind,
  type HanatourScheduleCardDayKind,
} from '@/lib/hanatour-schedule-card-day-kind'

export const DAY_N_TRAVEL_RE = /^day\s*\d+\s*travel$/i

/** 카드 description: 3~4문장·300자 이내(본문이 짧으면 그 이하 허용) */
const HANATOUR_CARD_DESCRIPTION_MAX = 300
/** 교체·보강 판정 하한(문자 수·문장 수 병행) */
const HANATOUR_CARD_DESCRIPTION_MIN = 72
/** 설명 밀도 목표 하한(가능하면 3문장 이상) */
const HANATOUR_CARD_DESCRIPTION_TARGET = 180
const HANATOUR_CARD_DESCRIPTION_MAX_SENTENCES = 4
const HANATOUR_CARD_DESCRIPTION_IDEAL_SENTENCES = 3

/** 본문에 실제로 있을 때만 제목·설명 재료로 쓰는 관광·동선 토막(긴 문자열 우선 매칭) */
const HANATOUR_KNOWN_POI_SUBSTRINGS: readonly string[] = [
  '스타벅스 리저브 로스터리',
  '스타벅스 리저브',
  '푸동국제공항',
  '임시정부청사',
  '금강대협곡',
  '장백폭포',
  '하나투어 미팅',
  '우캉로',
  '우캉루',
  '남경로',
  '신천지',
  '동방명주',
  '장위엔',
  '방생교',
  '북대가',
  '주가각',
  '외탄',
  '와이탄',
  '예원',
  '황포강',
  '백두산',
  '장백산',
  '이도백하',
  '연길',
  '상해',
  '인천',
  '푸동',
  '김포',
  '서울',
  '방콕',
  '도쿄',
  '파리',
  '금강대',
  '서파',
  '북파',
  'PVG',
  'ICN',
  'GMP',
  'YNJ',
]

const HANATOUR_TITLE_FORBIDDEN = new Set(
  ['상세내용을 확인해보세요', '상세보기', '일정 전체펼침', '큐알', '출입국 정보'].map((s) => s.toLowerCase())
)

const HANATOUR_LINE_NOISE_RES: RegExp[] = [
  /^\d+\/\d+이전다음$/i,
  /1\/2\s*이전다음/i,
  /이전다음$/,
  /일정표_\d?|_\d*일정표_/i,
  /^상세보기\s*$/i,
  /^상세내용을 확인해보세요\s*$/i,
  /^큐알\s*$/,
  /^출입국\s*정보\s*$/,
  /^예약\s*전\s*유의사항\s*$/,
  /^식사\s*$/,
  /^호텔\s*$/,
  /^이전\s*$/,
  /^다음\s*$/,
  /^요금\s*[:：]/,
  /^소요시간\s*[:：]/,
  /^대체일정\s*[:：]/,
  /^미선택시/i,
  /^\[TIP\]/i,
  /^※/,
  /^▶/,
  /^■/,
]

export function isHanatourDateLikeScheduleToken(s: string): boolean {
  const t = s.trim()
  if (!t) return true
  if (/^\d{1,2}\/\d{1,2}\s*\([월화수목금토일]\)\s*$/.test(t)) return true
  if (/^\d{1,2}\/\d{1,2}\s*$/.test(t)) return true
  if (/^\d{1,2}-\d{1,2}\s*$/.test(t)) return true
  if (/^\d{4}\.\d{1,2}\.\d{1,2}/.test(t)) return true
  return false
}

/** 일정 요약(description)·관광지 키워드에서 제외: 식사·숙박 박스 전용 줄 */
function isHanatourMealOrHotelLine(s: string): boolean {
  const t = s.trim()
  if (/^조식|^중식|^석식|^식사\s*[：:]|^아침\s|^점심\s|^저녁\s/i.test(t)) return true
  if (/호텔\s*식|호텔식|현지식|딤섬|삼겹살|우육면|사천요리/i.test(t) && t.length < 80) return true
  if (/홀리데이|Holiday\s+Inn|호텔\s*투숙|예정\s*호텔|숙박\s*없음|기내숙박|리조트|콘도/i.test(t)) return true
  return false
}

function stripLeadingHanatourDatePrefix(s: string): string {
  return s
    .replace(/^\d{1,2}\/\d{1,2}\s*\([월화수목금토일]\)\s*/, '')
    .replace(/^\d{1,2}-\d{1,2}\s+/, '')
    .replace(/^\d{1,2}\/\d{1,2}\s+/, '')
    .trim()
}

/** 장문 일정표·리스트·과다 문장이 카드 description으로 들어온 경우(정상 3~4문장은 허용) */
function hanatourDescriptionLooksLikeDetailDump(s: string): boolean {
  const t = s.trim()
  if (!t) return false
  if (t.length > HANATOUR_CARD_DESCRIPTION_MAX) return true
  const sentenceCount = hanatourCountKrSentences(t)
  if (sentenceCount > HANATOUR_CARD_DESCRIPTION_MAX_SENTENCES) return true
  const lines = t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
  if (lines.length >= 3) return true
  if (lines.length === 2 && lines.some((l) => l.length > 70)) return true
  if (/※\s*※|[▶■]{2,}/.test(t)) return true
  if (/\d{1,2}\/\d{1,2}\s*\([월화수목금토일]\)/.test(t)) return true
  if (/유의사항|개요\s*[:：]|선택관광\s*안내|TIP\]/i.test(t)) return true
  return false
}

/** 일차 헤더 직후 본문이 메타 섹션이면 해당 줄을 일차로 인식하지 않음 */
function isHanatourScheduleMetaSectionHead(rest: string): boolean {
  const t = rest.trim()
  return /^(여행일정 변경에 관한|사전 동의안내|가이드\/인솔자 및 미팅정보|가이드\/인솔자|여행 시 유의사항|출입국 카드 정보)/.test(
    t
  )
}

/** 일차 블록 밖에서 단독으로 등장하는 메타 섹션 — 마지막 일차에 병합하지 않음 */
function isHanatourStandaloneMetaScheduleLine(line: string): boolean {
  const t = line.trim()
  return /^(여행일정 변경에 관한|사전 동의안내|가이드\/인솔자 및 미팅정보|가이드\/인솔자|여행 시 유의사항|출입국 카드 정보)/.test(
    t
  )
}

function stripHanatourScheduleNoiseLines(raw: string): string[] {
  const lines = raw.replace(/\r/g, '').split('\n')
  const out: string[] = []
  let prev = ''
  for (let line of lines) {
    line = line.trim()
    if (!line) continue
    if (/\(\d+\)\s*\d*일정표_/i.test(line) || /\d+일정표_/i.test(line)) {
      const head = line.split(/[\(（]/)[0]?.trim() ?? ''
      if (head.length >= 4 && head.length <= 80) line = head.replace(/\s+/g, ' ').trim()
      else continue
    }
    const low = line.toLowerCase()
    if (HANATOUR_TITLE_FORBIDDEN.has(low)) continue
    if (HANATOUR_LINE_NOISE_RES.some((re) => re.test(line))) continue
    if (isHanatourMealOrHotelLine(line)) continue
    if (line.length > 200) continue
    const compact = line.replace(/\s+/g, '')
    if (compact.length >= 24 && /^(.{6,40})\1{2,}/.test(compact)) continue
    if (line === prev && line.length < 120) continue
    out.push(line)
    prev = line
  }
  return out
}

function extractHanatourMealsFromScheduleBlock(t: string): Partial<
  Pick<RegisterScheduleDay, 'breakfastText' | 'lunchText' | 'dinnerText' | 'mealSummaryText'>
> {
  const out: Partial<
    Pick<RegisterScheduleDay, 'breakfastText' | 'lunchText' | 'dinnerText' | 'mealSummaryText'>
  > = {}
  const bracket3 =
    t.match(
      /\[조식\]\s*([\s\S]*?)\s*\[중식\]\s*([\s\S]*?)\s*\[석식\]\s*([\s\S]+?)(?=\s*(?:\[TIP\]|상세보기|※\s*※|\n\n|$))/i
    ) || t.match(/\[조식\]\s*([\s\S]*?)\s*\[중식\]\s*([\s\S]*?)\s*\[석식\]\s*([\s\S]+)/i)
  if (bracket3) {
    const a = bracket3[1]?.replace(/상세보기.*/i, '').trim()
    const b = bracket3[2]?.replace(/상세보기.*/i, '').trim()
    const c = bracket3[3]?.replace(/상세보기.*/i, '').trim()
    if (a) out.breakfastText = a.slice(0, 200)
    if (b) out.lunchText = b.slice(0, 200)
    if (c) out.dinnerText = c.slice(0, 200)
    out.mealSummaryText = [a, b, c].filter(Boolean).join(' · ').slice(0, 500)
    return out
  }
  const slashTrip = t.match(
    /(?:조식|아침)\s*[:：]?\s*([^/|｜\n]+?)\s*[/／｜]\s*(?:중식|점심)\s*[:：]?\s*([^/|｜\n]+?)\s*[/／｜]\s*(?:석식|저녁)\s*[:：]?\s*([^\n|]+)/i
  )
  if (slashTrip) {
    const a = slashTrip[1]?.replace(/상세보기.*/i, '').trim()
    const b = slashTrip[2]?.replace(/상세보기.*/i, '').trim()
    const c = slashTrip[3]?.replace(/상세보기.*/i, '').trim()
    if (a) out.breakfastText = a.slice(0, 200)
    if (b) out.lunchText = b.slice(0, 200)
    if (c) out.dinnerText = c.slice(0, 200)
    out.mealSummaryText = [a, b, c].filter(Boolean).join(' · ').slice(0, 500)
    return out
  }
  const spacedTrip = t.match(
    /(?:조식|아침)\s+([^\n중석]{1,120}?)\s+(?:중식|점심)\s+([^\n중석]{1,120}?)\s+(?:석식|저녁)\s+([^\n]+)/i
  )
  if (spacedTrip) {
    const a = spacedTrip[1]?.replace(/상세보기.*/i, '').trim()
    const b = spacedTrip[2]?.replace(/상세보기.*/i, '').trim()
    const c = spacedTrip[3]?.replace(/상세보기.*/i, '').trim()
    if (a) out.breakfastText = a.slice(0, 200)
    if (b) out.lunchText = b.slice(0, 200)
    if (c) out.dinnerText = c.slice(0, 200)
    out.mealSummaryText = [a, b, c].filter(Boolean).join(' · ').slice(0, 500)
    return out
  }
  const bp2 = t.match(/조식\s*[（(]\s*([^)）\n]+)[)）]/i)
  const lp2 = t.match(/중식\s*[（(]\s*([^)）\n]+)[)）]/i)
  const dp2 = t.match(/석식\s*[（(]\s*([^)）\n]+)[)）]/i)
  if (bp2?.[1]) out.breakfastText = bp2[1].trim().slice(0, 200)
  if (lp2?.[1]) out.lunchText = lp2[1].trim().slice(0, 200)
  if (dp2?.[1]) out.dinnerText = dp2[1].trim().slice(0, 200)
  if (out.breakfastText || out.lunchText || out.dinnerText) {
    out.mealSummaryText = [out.breakfastText, out.lunchText, out.dinnerText].filter(Boolean).join(' · ').slice(0, 500)
    return out
  }
  const bp = t.match(/(?:조식|아침)\s*[-:：]\s*([^\n]+)/i)
  const lp = t.match(/(?:중식|점심)\s*[-:：]\s*([^\n]+)/i)
  const dp = t.match(/(?:석식|저녁)\s*[-:：]\s*([^\n]+)/i)
  if (bp?.[1]) out.breakfastText = bp[1].trim().slice(0, 200)
  if (lp?.[1]) out.lunchText = lp[1].trim().slice(0, 200)
  if (dp?.[1]) out.dinnerText = dp[1].trim().slice(0, 200)
  if (out.breakfastText || out.lunchText || out.dinnerText) {
    out.mealSummaryText = [out.breakfastText, out.lunchText, out.dinnerText].filter(Boolean).join(' · ').slice(0, 500)
    return out
  }
  const ssot = parseScheduleMealFieldsFromText(t)
  if (ssot.breakfastText || ssot.lunchText || ssot.dinnerText) return ssot
  return out
}

function extractHanatourHotelFromScheduleBlock(t: string): Partial<Pick<RegisterScheduleDay, 'hotelText'>> {
  if (/숙박\s*없음/.test(t)) return { hotelText: '숙박 없음' }
  if (/기내\s*숙박|기내숙박/.test(t)) return { hotelText: '기내숙박' }
  const hp = t.match(/(?:예정\s*호텔|예정숙소|숙소|숙박|투숙|호텔)\s*[:：]\s*([^\n]+)/i)
  if (hp?.[1]) return { hotelText: hp[1].trim().replace(/상세보기.*/i, '').slice(0, 500) }
  const hol = t.match(/(?:홀리데이\s*인[^\n]{5,120}|Holiday\s+Inn[^\n]{5,140})/i)
  if (hol?.[0]) return { hotelText: hol[0].replace(/상세보기.*/i, '').trim().slice(0, 200) }
  return {}
}

function findHanatourItineraryHeadline(lines: string[]): string | null {
  for (const line of lines) {
    if (line.length < 10 || line.length > 130) continue
    if (/일정표_|이전다음|\(\d+\)\s*\d*일정표_/i.test(line)) continue
    if (isHanatourDateLikeScheduleToken(line)) continue
    if (isHanatourMealOrHotelLine(line)) continue
    if (/^조식|^중식|^석식|^식사\s*[：:]/.test(line)) continue
    if (HANATOUR_TITLE_FORBIDDEN.has(line.toLowerCase())) continue
    if (/이동\s*\(/.test(line) && line.length < 80) continue
    if (
      /[，,]/.test(line) ||
      /관광|유람|데이투어|명소|거리|마을|출발|도착|공항|코스|탐방|폭포|협곡/.test(line)
    )
      return line
  }
  return null
}

export function extractOrderedKnownPoiFromJoined(joined: string): string[] {
  const j = joined.slice(0, 14_000)
  const known = [...HANATOUR_KNOWN_POI_SUBSTRINGS].sort((a, b) => b.length - a.length)
  type Hit = { start: number; end: number; s: string }
  const hits: Hit[] = []
  for (const s of known) {
    if (!s || !j.includes(s)) continue
    let from = 0
    let idx: number
    while ((idx = j.indexOf(s, from)) !== -1) {
      hits.push({ start: idx, end: idx + s.length, s })
      from = idx + Math.max(1, s.length)
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start))
  const picked: Hit[] = []
  let lastEnd = -1
  for (const h of hits) {
    if (h.start < lastEnd) continue
    picked.push(h)
    lastEnd = h.end
  }
  return picked.map((h) => h.s).slice(0, 8)
}

/** title·route 후보에서 옵션관광 대괄호 태그 제거 */
function stripHanatourBracketSalesTags(s: string): string {
  return s
    .replace(/\[\s*현지투어플러스\s*\]/gi, ' ')
    .replace(/\[\s*옵션관광\s*\]/gi, ' ')
    .replace(/\[\s*선택관광\s*\]/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function normaliseHanatourTitleSegment(s: string): string {
  return stripHanatourBracketSalesTags(
    stripLeadingHanatourDatePrefix(s)
      .replace(/\s+/g, ' ')
      .replace(/[,.，、·]$/, '')
      .trim()
  )
}

function mergeHanatourTitlePlaceParts(parts: string[], maxParts: number): string | null {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of parts) {
    const n = normaliseHanatourTitleSegment(raw)
    if (n.length < 2 || n.length > 22) continue
    if (isHanatourMealOrHotelLine(n)) continue
    if (/요금|소요시간|대체일정|TIP|호텔|조식|중식|석식|선택관광|유의사항/i.test(n)) continue
    if (isHanatourDateLikeScheduleToken(n)) continue
    if (seen.has(n)) continue
    const contained = [...seen].some((o) => o.includes(n) || n.includes(o))
    if (contained && n.length < 4) continue
    seen.add(n)
    out.push(n)
    if (out.length >= maxParts) break
  }
  if (out.length >= 2) return out.join(' - ').slice(0, 80)
  if (out.length === 1) return out[0]!
  return null
}

function buildHanatourMovementRouteTitle(joined: string, day: number, maxDay: number): string | null {
  const j = joined.slice(0, 12_000)
  const movementSignal =
    inferHanatourMovementTitle(joined, day, maxDay) != null ||
    (day === maxDay &&
      maxDay >= 2 &&
      /(귀국|인천\s*도착|ICN\s*도착|서울\s*도착)/.test(j) &&
      /출발/.test(j)) ||
    (day === 1 &&
      /출발/.test(j) &&
      /(도착|입국)/.test(j) &&
      /(공항|ICN|PVG|GMP|김포|인천)/.test(j)) ||
    (day === 1 && hanatourMovementSignalsStrong(j, 1) && !hanatourJoinedHasTourismEvidence(j))
  if (!movementSignal) return null
  const inc = /인천|ICN|김포|GMP/.test(joined) ? '인천' : null
  const sh = /상해|푸동|PVG/.test(joined) ? '상해' : null
  const yj = /연길|YNJ/.test(joined) ? '연길' : null
  if (day === 1) {
    if (inc && sh) return `${inc} - ${sh}`.slice(0, 80)
    if (yj && sh && !inc) return `${yj} - ${sh}`.slice(0, 80)
    if (inc && yj && !sh) return `${inc} - ${yj}`.slice(0, 80)
  }
  const p = extractHanatourOrderedPlaceHints(joined)
  if (p.length >= 2) return `${p[0]} - ${p[p.length - 1]}`.slice(0, 80)
  if (day === maxDay && maxDay >= 2) {
    if (sh && inc) return `${sh} - ${inc}`
    if (yj && inc) return `${yj} - ${inc}`
    if (p.length === 1) return `${p[0]!} - 인천`.slice(0, 80)
  }
  if (inc || sh || yj) {
    const u = [inc, yj, sh].filter(Boolean) as string[]
    const uniq = [...new Set(u)]
    if (uniq.length >= 2) return `${uniq[0]!} - ${uniq[uniq.length - 1]!}`.slice(0, 80)
    if (uniq.length === 1) return uniq[0]!
  }
  return null
}

/** 카드 title: 장소·동선을 ` - ` 로 연결(2~6개), 문장형·날짜·placeholder 금지 */
function buildHanatourCardPlaceTitle(day: number, maxDay: number, lines: string[], joined: string): string {
  const j0 = joined.slice(0, 12_000)
  if (day === 1 && hanatourMovementSignalsStrong(j0, 1) && !hanatourJoinedHasTourismEvidence(j0)) {
    const inc = /인천|ICN|김포|GMP/.test(j0)
    const sh = /상해|푸동|PVG/.test(j0)
    if (inc && sh) return '인천 - 상해'
  }
  const route = buildHanatourMovementRouteTitle(joined, day, maxDay)
  if (route) return route
  const pois = extractOrderedKnownPoiFromJoined(joined)
  const head = findHanatourItineraryHeadline(lines)
  const seg = headlineTourismSegments(head)
  const merged = mergeHanatourTitlePlaceParts([...pois, ...seg], 6)
  if (merged) return merged
  const geo =
    joined.match(/(연길|상해|주가각|백두산|방콕|도쿄|파리|인천|이도백하|금강대|장백)/)?.[1] ?? null
  if (geo) {
    const extra = pois[0] || seg[0]
    if (extra && extra !== geo) return `${geo} - ${extra}`.slice(0, 80)
    return geo
  }
  const plain = lines.find(
    (l) =>
      l.length >= 6 &&
      l.length <= 48 &&
      !isHanatourMealOrHotelLine(l) &&
      !isHanatourDateLikeScheduleToken(l) &&
      !HANATOUR_TITLE_FORBIDDEN.has(l.toLowerCase()) &&
      !/요금|소요시간|대체일정|TIP|^※|^▶|^■/i.test(l)
  )
  if (plain) return normaliseHanatourTitleSegment(plain).slice(0, 24)
  const jl = joined
    .split('\n')
    .map((l) => l.trim())
    .find(
      (l) =>
        l.length >= 8 &&
        l.length <= 44 &&
        !isHanatourDateLikeScheduleToken(l) &&
        !isHanatourMealOrHotelLine(l) &&
        !/요금|소요시간|대체일정|TIP|^※|^▶|^■/i.test(l)
    )
  if (jl) return normaliseHanatourTitleSegment(jl).slice(0, 22)
  return '일차 동선'
}

function longestCommonSubstringLen(a: string, b: string): number {
  let best = 0
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i]![j] = dp[i - 1]![j - 1]! + 1
        if (dp[i]![j]! > best) best = dp[i]![j]!
      }
    }
  }
  return best
}

/** title 과 description 이 사실상 동일·과도하게 겹치면 description 을 다시 쓴다 */
function hanatourDescriptionOverlapsTitle(title: string, desc: string): boolean {
  const t = title.replace(/\s+/g, '').trim()
  const d = desc.replace(/\s+/g, '').replace(/\./g, '').trim()
  if (!t || !d) return false
  if (t === d) return true
  if (
    title.includes(' - ') &&
    /(둘러본뒤|마무리합니다|호텔로이동|도착후|관광합니다|미팅을진행)/.test(d)
  ) {
    const m = Math.min(t.length, d.length)
    return m > 14 && longestCommonSubstringLen(t, d) / m >= 0.82
  }
  const shorter = t.length <= d.length ? t : d
  const longer = t.length > d.length ? t : d
  if (shorter.length >= 8 && longer.includes(shorter) && shorter.length / longer.length >= 0.55) return true
  const m = Math.min(t.length, d.length)
  return m > 8 && longestCommonSubstringLen(t, d) / m >= 0.68
}

function extractHanatourOrderedPlaceHints(j: string): string[] {
  const j0 = j.slice(0, 8000)
  const found: { idx: number; name: string }[] = []
  const push = (idx: number, name: string | undefined) => {
    const n = (name ?? '').trim()
    if (n.length < 2 || n.length > 14) return
    if (/^(출발|도착|입국|귀국|공항|미팅|이동|관광|당일|현지|일정|국제)$/.test(n)) return
    found.push({ idx, name: n })
  }
  const res: RegExp[] = [
    /([\uAC00-\uD7AF]{2,10})\s*에서\s*출발/g,
    /([\uAC00-\uD7AF]{2,10})(?:을|를)\s*경유/g,
    /([\uAC00-\uD7AF]{2,10})(?:공항|국제공항)?\s*에\s*도착/g,
    /([\uAC00-\uD7AF]{2,10})로\s*귀국/g,
    /([\uAC00-\uD7AF]{2,10})\s*출발/g,
  ]
  for (const re of res) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(j0)) !== null) push(m.index, m[1])
  }
  found.sort((a, b) => a.idx - b.idx)
  const out: string[] = []
  const seen = new Set<string>()
  for (const { name } of found) {
    if (!seen.has(name)) {
      seen.add(name)
      out.push(name)
    }
  }
  return out.slice(0, 5)
}

function headlineTourismSegments(headLine: string | null): string[] {
  if (!headLine) return []
  const t = stripLeadingHanatourDatePrefix(headLine)
  return t
    .split(/[,，、·]/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 2 &&
        s.length <= 28 &&
        !isHanatourMealOrHotelLine(s) &&
        !isHanatourDateLikeScheduleToken(s) &&
        !/요금|소요시간|대체일정|TIP|호텔|조식|중식|석식/i.test(s)
    )
    .slice(0, 3)
}

function pickBestHanatourMotionSummaryLine(lines: string[]): string | null {
  let best: string | null = null
  let bestScore = 0
  for (const raw of lines) {
    const line = stripLeadingHanatourDatePrefix(raw).replace(/\s+/g, ' ').trim()
    if (line.length < 12 || line.length > 160) continue
    if (isHanatourMealOrHotelLine(line)) continue
    if (/요금|소요시간|대체일정|TIP|상세내용|이전다음|일정표_|^이동\s*\(/i.test(line)) continue
    if (!/(출발|도착|입국|귀국|경유|미팅|공항|터미널|항공)/.test(line)) continue
    const score =
      (line.match(/출발|도착|입국|귀국|경유|미팅/g) ?? []).length * 12 + Math.min(line.length, 110)
    if (score > bestScore) {
      bestScore = score
      best = line
    }
  }
  return best
}

function pickBestHanatourTourismSummaryLine(lines: string[]): string | null {
  let best: string | null = null
  let bestScore = 0
  for (const raw of lines) {
    const line = stripLeadingHanatourDatePrefix(raw).replace(/\s+/g, ' ').trim()
    if (line.length < 12 || line.length > 160) continue
    if (isHanatourMealOrHotelLine(line)) continue
    if (/요금|소요시간|대체일정|TIP|상세내용|이전다음|일정표_|유의사항/i.test(line)) continue
    if (!/(관광|탐방|명소|유람|코스|방문|데이투어)/.test(line)) continue
    if (/^이동\s*\(/.test(line) && line.length < 70) continue
    const score = (line.match(/관광|탐방|명소|유람|코스|방문/g) ?? []).length * 10 + Math.min(line.length, 100)
    if (score > bestScore) {
      bestScore = score
      best = line
    }
  }
  return best
}

/** 본문 줄에서 설명용 스니펫(템플릿·메타 제외) */
function pickHanatourDescriptionSnippetFromLines(lines: string[], joined: string, maxLen: number = 400): string {
  const parts: string[] = []
  for (const raw of lines) {
    const line = stripLeadingHanatourDatePrefix(raw).replace(/\s+/g, ' ').trim()
    if (line.length < 14 || line.length > 220) continue
    if (isHanatourMealOrHotelLine(line)) continue
    if (
      /요금|소요시간|대체일정|TIP|상세내용|이전다음|일정표_|유의사항|여행일정 변경|사전 동의|미팅정보|출입국 카드/i.test(line)
    )
      continue
    if (
      /일정표에 따라 관광|일정표에 따라 이동|핵심\s*일정을\s*중심으로|일대를\s*순서대로\s*둘러본\s*뒤|현지\s*공항에\s*입국한\s*뒤/.test(
        line
      )
    )
      continue
    parts.push(line)
    if (parts.join(' ').length >= maxLen) break
  }
  const s = parts.join(' ').trim()
  if (s.length >= 24) return s.slice(0, maxLen)
  const j = joined.replace(/\s+/g, ' ').trim().slice(0, maxLen)
  return j.length >= 24 ? j : ''
}

function hanatourCountKrSentences(s: string): number {
  const t = s.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return 0
  const parts = t
    .split(/(?<=[.!?。…])\s+/)
    .map((x) => x.trim())
    .filter((x) => x.replace(/[.!?。…]+$/u, '').length >= 4)
  return parts.length > 0 ? parts.length : t.length >= 8 ? 1 : 0
}

function hanatourSplitKrSentences(t: string): string[] {
  return t
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?。…])\s+/)
    .map((x) => x.trim())
    .filter((x) => x.replace(/[.!?。…]+$/u, '').length >= 4)
}

function hanatourClampToMaxSentences(text: string, maxSentences: number): string {
  const parts = hanatourSplitKrSentences(text)
  if (!parts.length) return text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim()
  if (parts.length <= maxSentences) return parts.map((p) => (/[.!?…]$/.test(p) ? p : `${p}.`)).join(' ')
  return parts
    .slice(0, maxSentences)
    .map((p) => (/[.!?…]$/.test(p) ? p : `${p}.`))
    .join(' ')
    .trim()
}

/** 본문 근거 description: 1문장으로 자르지 않고 최대 N문장·max자만 제한 */
function hanatourTrimDescriptionMax(s: string, max: number = HANATOUR_CARD_DESCRIPTION_MAX): string {
  let t = s.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  t = hanatourClampToMaxSentences(t, HANATOUR_CARD_DESCRIPTION_MAX_SENTENCES)
  if (t.length > max) {
    const clipped = hanatourClampToMaxSentences(t.slice(0, max + 120), HANATOUR_CARD_DESCRIPTION_MAX_SENTENCES)
    t = clipped.length <= max ? clipped : clipped.slice(0, max).trim()
    const lastDot = t.lastIndexOf('.')
    if (lastDot > max * 0.45) t = t.slice(0, lastDot + 1).trim()
    else {
      const sp = t.lastIndexOf(' ')
      if (sp > 48) t = t.slice(0, sp).trim()
    }
  }
  if (t && !/[.!?…]$/.test(t)) t = `${t}.`
  return t.slice(0, max).trim()
}

function hanatourBodyLinesEligibleForDescription(lines: string[]): string[] {
  const out: string[] = []
  for (const raw of lines) {
    const line = stripLeadingHanatourDatePrefix(raw).replace(/\s+/g, ' ').trim()
    if (line.length < 14 || line.length > 220) continue
    if (isHanatourMealOrHotelLine(line)) continue
    if (
      /요금|소요시간|대체일정|TIP|상세내용|이전다음|일정표_|유의사항|여행일정 변경|사전 동의|미팅정보|출입국 카드/i.test(line)
    )
      continue
    if (
      /일정표에 따라 관광|일정표에 따라 이동|핵심\s*일정을\s*중심으로|일대를\s*순서대로\s*둘러본\s*뒤|현지\s*공항에\s*입국한\s*뒤/.test(
        line
      )
    )
      continue
    out.push(line)
  }
  return out
}

/** 본문 줄에서 최대 maxSentences개 문장(억지 패딩 없음) */
function buildHanatourDescriptionFromBodyLines(
  lines: string[],
  joined: string,
  maxSentences: number = HANATOUR_CARD_DESCRIPTION_MAX_SENTENCES
): string {
  const eligible = hanatourBodyLinesEligibleForDescription(lines)
  const sentences: string[] = []
  for (const line of eligible) {
    let sent = line
    if (!/[.!?…]$/.test(sent)) sent = `${sent}.`
    const key = sent.slice(0, 28)
    if (sentences.some((s) => s.slice(0, 28) === key)) continue
    sentences.push(sent)
    if (sentences.length >= maxSentences) break
  }
  if (!sentences.length) {
    const fallback = joined.replace(/\s+/g, ' ').trim().slice(0, 280)
    if (fallback.length >= 20) {
      const one = /[.!?…]$/.test(fallback) ? fallback : `${fallback}.`
      return hanatourTrimDescriptionMax(one)
    }
    return ''
  }
  return hanatourTrimDescriptionMax(sentences.join(' '))
}

function hanatourExpandDescriptionFromBodyIfNeeded(
  desc: string,
  lines: string[],
  joined: string,
  idealMin: number = HANATOUR_CARD_DESCRIPTION_IDEAL_SENTENCES
): string {
  let current = desc.trim()
  if (!current) return buildHanatourDescriptionFromBodyLines(lines, joined)
  const seen = new Set(hanatourSplitKrSentences(current).map((s) => s.slice(0, 28)))
  while (hanatourCountKrSentences(current) < idealMin) {
    const extraLines = buildHanatourDescriptionFromBodyLines(lines, joined, idealMin)
    if (!extraLines) break
    let added = false
    for (const part of hanatourSplitKrSentences(extraLines)) {
      if (hanatourCountKrSentences(current) >= HANATOUR_CARD_DESCRIPTION_MAX_SENTENCES) break
      const key = part.slice(0, 28)
      if (seen.has(key)) continue
      seen.add(key)
      current = `${current.replace(/\s+$/, '')} ${part}`
      added = true
    }
    if (!added) break
  }
  return hanatourTrimDescriptionMax(current)
}

function hanatourLlmDescriptionLooksUsable(llm: string): boolean {
  const d = llm.trim()
  if (!d || d.length < 12) return false
  if (hanatourDescriptionLooksLikeDetailDump(d)) return false
  if (
    /일정표에 따라 관광·이동을|핵심\s*일정을\s*중심으로|일대를\s*순서대로\s*둘러본\s*뒤|현지\s*공항에\s*입국한\s*뒤/.test(d)
  )
    return false
  return true
}

function pickPreservedHanatourDescription(
  llmDescRaw: string,
  polishedDesc: string,
  lines: string[],
  joined: string
): string {
  const llmT = llmDescRaw.trim()
  const polishedT = polishedDesc.trim()
  const bodyRich = hanatourBodyLinesEligibleForDescription(lines).length >= 3

  if (llmT && hanatourLlmDescriptionLooksUsable(llmT)) {
    const n = hanatourCountKrSentences(llmT)
    if (n >= 3 && n <= HANATOUR_CARD_DESCRIPTION_MAX_SENTENCES) return hanatourTrimDescriptionMax(llmT)
    if (n >= 1 && n <= 2 && !bodyRich) return hanatourTrimDescriptionMax(llmT)
  }

  if (polishedT) {
    let out = polishedT
    if (bodyRich && hanatourCountKrSentences(out) < HANATOUR_CARD_DESCRIPTION_IDEAL_SENTENCES) {
      out = hanatourExpandDescriptionFromBodyIfNeeded(out, lines, joined)
    }
    return hanatourTrimDescriptionMax(out)
  }

  if (llmT && hanatourLlmDescriptionLooksUsable(llmT)) {
    if (bodyRich && hanatourCountKrSentences(llmT) < HANATOUR_CARD_DESCRIPTION_IDEAL_SENTENCES) {
      return hanatourExpandDescriptionFromBodyIfNeeded(llmT, lines, joined)
    }
    return hanatourTrimDescriptionMax(llmT)
  }
  return polishedT
}

function hanatourEnsureDescriptionMinLength(
  sentence: string,
  lines: string[],
  motionLinesOnly: boolean = false
): string {
  let t = sentence.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim()
  const bare = () => t.replace(/\.$/, '').length
  if (bare() >= HANATOUR_CARD_DESCRIPTION_TARGET) return t
  let guard = 0
  while (bare() < HANATOUR_CARD_DESCRIPTION_TARGET && guard < 4) {
    guard += 1
    const ml =
      pickBestHanatourMotionSummaryLine(lines) ??
      (!motionLinesOnly ? pickBestHanatourTourismSummaryLine(lines) : null)
    if (!ml || /(호텔\s*[:：]|조식|중식|석식)/i.test(ml)) break
    const frag = stripLeadingHanatourDatePrefix(ml).replace(/\s+/g, ' ').trim()
    if (frag.length < 14) break
    const need = HANATOUR_CARD_DESCRIPTION_TARGET - bare()
    const clip = frag.slice(0, Math.min(frag.length, need + 72))
    const sp = clip.lastIndexOf(' ')
    const prefix = (sp > 22 ? clip.slice(0, sp) : clip).trim()
    if (prefix.length < 12) break
    const merged = `${prefix} ${t}`.replace(/\s+/g, ' ').trim()
    if (merged.length <= bare() + 2) break
    t = merged
  }
  return t
}

function hanatourMovementDescriptionFallback(_joined: string, _day: number, _maxDay: number): string {
  return ''
}

function hanatourTourismDescriptionFallback(
  _joined: string,
  _title: string,
  _day: number,
  _maxDay: number
): string {
  return ''
}

function buildHanatourMovementDayDescription(
  lines: string[],
  joined: string,
  day: number,
  maxDay: number
): string {
  const j0 = joined.slice(0, 8000)
  if (day === maxDay && maxDay >= 2) {
    if (/(인천|ICN|김포|GMP)/.test(j0) && /(출발|귀국|탑승)/.test(j0) && /(상해|PVG|푸동|연길|YNJ)/.test(j0)) {
      const core = buildDenseReturnHomeDescription(joined, maxDay)
      return hanatourExpandDescriptionFromBodyIfNeeded(core, lines, joined, 1)
    }
  }
  let out = buildHanatourDescriptionFromBodyLines(lines, joined)
  if (movementDescriptionHasForbiddenTourismWording(out))
    out = rebuildMovementDayDescriptionWithoutTourismWording(lines, joined, day, maxDay)
  return out
}

function buildHanatourTourismDayDescription(
  lines: string[],
  joined: string,
  _title: string,
  _day: number,
  _maxDay: number
): string {
  return buildHanatourDescriptionFromBodyLines(lines, joined)
}

function inferHanatourReturnHomeDay(day: number, maxDay: number, joined: string): boolean {
  const j = joined.slice(0, 8000)
  return (
    day === maxDay &&
    maxDay >= 2 &&
    /(인천|ICN|김포|GMP)/.test(j) &&
    /(출발|귀국|탑승)/.test(j) &&
    /(상해|PVG|푸동|연길|YNJ)/.test(j)
  )
}

function buildDenseReturnHomeDescription(joined: string, maxDay: number): string {
  const j = joined.slice(0, 8000)
  const origin = /상해|PVG|푸동/.test(j) ? '상해' : /연길|YNJ/.test(j) ? '연길' : '현지'
  return `${origin} 쪽 공항에서 국제선에 탑승한 뒤 인천국제공항으로 귀국하며, 비행·출국 심사와 탑승 동선을 마친 뒤 막일 공항 일정을 끝내고 ${maxDay}일차 전체 여정을 마무리합니다.`.replace(/\s+/g, ' ')
}

/** 이동일 설명에 들어가면 안 되는 관광형 표현(포함 시 재생성). */
const HANATOUR_MOVEMENT_DESC_FORBIDDEN_TOURISM_RE =
  /(관광합니다|둘러봅니다|둘러본\s*뒤|탐방합니다|방문합니다|핵심\s*일정을\s*중심으로\s*관광합니다|일대를\s*둘러본\s*뒤\s*일정을\s*마무리합니다|당일\s*관광|관광과\s*이동을\s*이어가며\s*당일\s*관광|핵심\s*코스를\s*관광|명소를\s*방문)/

function movementDescriptionHasForbiddenTourismWording(s: string): boolean {
  return HANATOUR_MOVEMENT_DESC_FORBIDDEN_TOURISM_RE.test(s)
}

function rebuildMovementDayDescriptionWithoutTourismWording(
  lines: string[],
  joined: string,
  day: number,
  maxDay: number
): string {
  const arrivalish = day === 1 || /입국|도착|공항/.test(joined.slice(0, 4000))
  const base = arrivalish ? buildDenseMovementArrivalDescription(joined, lines) : ''
  if (!base.trim()) return buildHanatourDescriptionFromBodyLines(lines, joined, 2)
  return hanatourExpandDescriptionFromBodyIfNeeded(base, lines, joined, 1)
}

function buildDenseMovementArrivalDescription(joined: string, lines: string[]): string {
  const ml = pickBestHanatourMotionSummaryLine(lines)
  if (ml) {
    const hint = stripLeadingHanatourDatePrefix(ml).replace(/\s+/g, ' ').trim()
    if (hint.length >= 16 && hint.length <= 220) return hint
  }
  return pickHanatourDescriptionSnippetFromLines(lines, joined, 220)
}

/**
 * 3~4문장(본문이 짧으면 그 이하). 유형별 정보 부족 시 본문 줄로만 보강(호텔명·식사 메뉴 없음).
 */
function finalizeHanatourCardDescriptionInformation(
  desc: string,
  movementDay: boolean,
  returnHome: boolean,
  day: number,
  maxDay: number,
  lines: string[],
  joined: string,
  _title: string
): string {
  let out = desc.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim()
  if (!out) out = buildHanatourDescriptionFromBodyLines(lines, joined)

  if (returnHome) {
    if (!/(귀국|인천)/.test(out) || /(관광합니다|핵심\s*코스)/.test(out)) {
      out = buildDenseReturnHomeDescription(joined, maxDay)
    }
  } else if (movementDay) {
    const badTourismInMovement =
      movementDescriptionHasForbiddenTourismWording(out) ||
      /일대를\s*둘러본|핵심\s*코스를\s*관광|핵심\s*일정을\s*중심으로/.test(out)
    if (badTourismInMovement) {
      const rebuilt = rebuildMovementDayDescriptionWithoutTourismWording(lines, joined, day, maxDay)
      if (rebuilt) out = rebuilt
    }
    if (!out.trim()) out = buildHanatourDescriptionFromBodyLines(lines, joined, 2)
  } else if (
    /핵심\s*일정을\s*중심으로|일정표에 따라 관광|일대를\s*순서대로\s*둘러본\s*뒤/.test(out)
  ) {
    out = buildHanatourDescriptionFromBodyLines(lines, joined)
  }

  const bodyRich = hanatourBodyLinesEligibleForDescription(lines).length >= 3
  if (bodyRich && hanatourCountKrSentences(out) < HANATOUR_CARD_DESCRIPTION_IDEAL_SENTENCES) {
    out = hanatourExpandDescriptionFromBodyIfNeeded(out, lines, joined)
  }
  if (!out.trim()) return ''
  return hanatourTrimDescriptionMax(out, HANATOUR_CARD_DESCRIPTION_MAX)
}

/**
 * 일정 카드 description: 한국어 3~4문장(본문이 짧으면 그 이하)·본문 근거만. 호텔·식사·장문 dump 금지.
 */
function composeHanatourScheduleDescriptionSentence(
  lines: string[],
  joined: string,
  day: number,
  maxDay: number,
  movementTitle: string | null,
  title: string
): string {
  const tourismEvidence = hanatourJoinedHasTourismEvidence(joined)
  const movementStrong = hanatourMovementSignalsStrong(joined, day)
  let movementDay = Boolean(movementTitle) || isHanatourMovementPatternDay(joined, day, maxDay)
  if (day === 1 && movementStrong && !tourismEvidence) movementDay = true
  const returnHome = inferHanatourReturnHomeDay(day, maxDay, joined)
  let desc = movementDay
    ? buildHanatourMovementDayDescription(lines, joined, day, maxDay)
    : buildHanatourTourismDayDescription(lines, joined, title, day, maxDay)
  if (!desc.trim() || hanatourDescriptionOverlapsTitle(title, desc)) {
    desc = buildHanatourDescriptionFromBodyLines(lines, joined)
  }
  if (/핵심\s*일정을\s*중심으로\s*관광합니다/.test(desc) && isHanatourMovementPatternDay(joined, day, maxDay)) {
    desc = buildHanatourMovementDayDescription(lines, joined, day, maxDay)
  }
  desc = finalizeHanatourCardDescriptionInformation(desc, movementDay, returnHome, day, maxDay, lines, joined, title)
  return hanatourTrimDescriptionMax(desc, HANATOUR_CARD_DESCRIPTION_MAX)
}

/** itnr fact·API 일정 — 붙여넣기와 동일 compose 경로( Gemini 없음 ). REGRESSION-FREEZE[hanatour-register-detail-collect] */
export function composeHanatourScheduleDescriptionFromRawBody(
  day: number,
  maxDay: number,
  rawBody: string,
  cardTitle?: string | null,
): string {
  const lines = stripHanatourScheduleNoiseLines(rawBody)
  const joined = lines.join('\n')
  const movementTitle = inferHanatourMovementTitle(joined, day, maxDay)
  const title =
    cardTitle?.trim() ||
    buildHanatourCardPlaceTitle(day, maxDay, lines, joined)
  return composeHanatourScheduleDescriptionSentence(lines, joined, day, maxDay, movementTitle, title)
}

function hanatourTitleLooksLikePlaceRoute(t: string): boolean {
  const s = t.trim()
  if (!s || s.length > 80) return false
  if (DAY_N_TRAVEL_RE.test(s)) return false
  if (isHanatourDateLikeScheduleToken(s)) return false
  if (/\d{1,2}\/\d{1,2}/.test(s)) return false
  if (/일차\s*동선$/.test(s)) return false
  if (/출발\s*및|및\s*.*도착|출발\s*및\s*인천/.test(s)) return false
  if (HANATOUR_TITLE_FORBIDDEN.has(s.toLowerCase())) return false
  if (/ - /.test(s)) {
    const parts = s.split(/\s*-\s*/).map((p) => p.trim()).filter(Boolean)
    return parts.length >= 2 && parts.every((p) => p.length >= 2 && p.length <= 24)
  }
  return s.length >= 2 && s.length <= 24
}

function hanatourTitleNeedsReplace(title: string, description?: string): boolean {
  const t = title.trim()
  if (!t) return true
  if (isHanatourDateLikeScheduleToken(t)) return true
  if (HANATOUR_TITLE_FORBIDDEN.has(t.toLowerCase())) return true
  if (DAY_N_TRAVEL_RE.test(t)) return true
  if (/\r?\n/.test(t)) return true
  if (!hanatourTitleLooksLikePlaceRoute(t)) return true
  const d = description?.trim() ?? ''
  if (d && t === d) return true
  return false
}

function hanatourDescriptionNeedsReplace(desc: string, title?: string): boolean {
  const d = desc.trim()
  if (!d) return false
  if (
    /일정표에 따라 관광·이동을|일정표에 따라 이동|핵심\s*일정을\s*중심으로|일대를\s*순서대로\s*둘러본\s*뒤|현지\s*공항에\s*입국한\s*뒤/.test(
      d
    )
  )
    return true
  if (d.length < HANATOUR_CARD_DESCRIPTION_MIN) return false
  if (d.length > HANATOUR_CARD_DESCRIPTION_MAX) return true
  if (hanatourDescriptionLooksLikeDetailDump(desc)) return true
  if (/이전다음|상세보기|상세내용을 확인/.test(desc)) return true
  if (/핵심\s*일정을\s*중심으로\s*관광합니다/.test(desc)) return true
  if (/식사\s|조식|중식|석식|홀리데이|Holiday\s*Inn|호텔\s*투숙|호텔식|딤섬|예정\s*호텔|숙박\s*없음/i.test(desc)) return true
  const ti = title?.trim() ?? ''
  if (ti && ti === desc.trim()) return true
  if (ti && hanatourDescriptionOverlapsTitle(ti, desc.trim())) return true
  return false
}

export function polishHanatourScheduleDayFromRawBody(
  day: number,
  maxDay: number,
  rawBody: string
): RegisterScheduleDay {
  const lines = stripHanatourScheduleNoiseLines(rawBody)
  const joined = lines.join('\n')
  const meals = extractHanatourMealsFromScheduleBlock(rawBody)
  const hotel = extractHanatourHotelFromScheduleBlock(rawBody)
  const movementTitle = inferHanatourMovementTitle(joined, day, maxDay)
  const title = buildHanatourCardPlaceTitle(day, maxDay, lines, joined)
  const description = composeHanatourScheduleDescriptionSentence(
    lines,
    joined,
    day,
    maxDay,
    movementTitle,
    title
  )
  return {
    day,
    title,
    description,
    routeText: title ? title.slice(0, 500) : null,
    imageKeyword: '',
    breakfastText: meals.breakfastText ?? null,
    lunchText: meals.lunchText ?? null,
    dinnerText: meals.dinnerText ?? null,
    mealSummaryText: meals.mealSummaryText ?? null,
    hotelText: hotel.hotelText ?? null,
  }
}

export function polishHanatourScheduleDayForItinerary(
  row: RegisterScheduleDay,
  maxDay: number
): RegisterScheduleDay {
  const rawBlob = [row.title, row.description, row.imageKeyword].filter(Boolean).join('\n')
  const rebuilt = polishHanatourScheduleDayFromRawBody(row.day, maxDay, rawBlob)
  const descTooLong = row.description.trim().length > HANATOUR_CARD_DESCRIPTION_MAX
  const titleTrim = row.title.trim().slice(0, 200)
  const descTrim = row.description.trim()
  const title = hanatourTitleNeedsReplace(row.title, descTrim) ? rebuilt.title : titleTrim
  let descriptionRaw =
    hanatourDescriptionNeedsReplace(row.description, title) || descTooLong ? rebuilt.description : descTrim
  if (hanatourDescriptionOverlapsTitle(title, descriptionRaw)) {
    const lines2 = stripHanatourScheduleNoiseLines(rawBlob)
    const joined2 = lines2.join('\n')
    const movementTitle2 = inferHanatourMovementTitle(joined2, row.day, maxDay)
    descriptionRaw = composeHanatourScheduleDescriptionSentence(
      lines2,
      joined2,
      row.day,
      maxDay,
      movementTitle2,
      title
    )
  }
  const description = descriptionRaw.slice(0, HANATOUR_CARD_DESCRIPTION_MAX).trim()
  // 이미지 키워드는 여기서 만들지 않는다(제목·설명·LLM 문구에서 뽑던 옛 규칙 삭제) — 등록 단계에서 일정 장소로 채운다
  const imageKeyword = ''
  return {
    ...row,
    title: title.slice(0, 200).trim(),
    description,
    routeText: row.routeText?.trim() || rebuilt.routeText?.trim() || null,
    imageKeyword,
    breakfastText: row.breakfastText?.trim() || rebuilt.breakfastText || null,
    lunchText: row.lunchText?.trim() || rebuilt.lunchText || null,
    dinnerText: row.dinnerText?.trim() || rebuilt.dinnerText || null,
    mealSummaryText: row.mealSummaryText?.trim() || rebuilt.mealSummaryText || null,
    hotelText: row.hotelText?.trim() || rebuilt.hotelText || null,
  }
}

export function polishHanatourScheduleDaysForItinerary(schedule: RegisterScheduleDay[]): RegisterScheduleDay[] {
  const maxDay = schedule.length ? Math.max(1, ...schedule.map((s) => s.day)) : 1
  return schedule.map((r) => polishHanatourScheduleDayForItinerary(r, maxDay))
}

/**
 * LLM 일정 행에 대해, 같은 일차의 `schedule_section` 원문이 있으면 그 본문으로 카드 title·description을 다시 만든다.
 */
export function polishHanatourScheduleRowsPreferDetailBody(
  rows: RegisterScheduleDay[],
  detailBody: DetailBodyParseSnapshot | null | undefined
): RegisterScheduleDay[] {
  if (!rows.length) return rows
  const bodies = detailBody ? gatherHanatourScheduleSectionBodiesByDay(detailBody) : new Map<number, string>()
  const dayNums = rows.map((r) => Math.max(1, Number(r.day) || 1))
  const maxDay = Math.max(1, ...dayNums, ...[...bodies.keys()])
  return rows.map((row) => {
    const day = Math.max(1, Number(row.day) || 1)
    const chunk = bodies.get(day)?.trim() ?? ''
    if (chunk.length >= 36) {
      const polished = polishHanatourScheduleDayFromRawBody(day, maxDay, chunk)
      // 이미지 키워드는 일정 장소에서만 채운다(LLM·제목에서 뽑던 옛 규칙 삭제) — 등록 단계 applyItineraryPlaceKeywordsToRows
      const preservedImageKeyword = ''
      const llmDescRaw = (row.description ?? '').trim()
      const chunkLines = stripHanatourScheduleNoiseLines(chunk)
      const chunkJoined = chunkLines.join('\n')
      const preservedDescription = pickPreservedHanatourDescription(
        llmDescRaw,
        polished.description,
        chunkLines,
        chunkJoined
      )
      return {
        ...polished,
        day: row.day,
        routeText: row.routeText?.trim() || polished.routeText?.trim() || null,
        breakfastText: polished.breakfastText?.trim() || row.breakfastText?.trim() || null,
        lunchText: polished.lunchText?.trim() || row.lunchText?.trim() || null,
        dinnerText: polished.dinnerText?.trim() || row.dinnerText?.trim() || null,
        mealSummaryText: polished.mealSummaryText?.trim() || row.mealSummaryText?.trim() || null,
        hotelText: polished.hotelText?.trim() || row.hotelText?.trim() || null,
        imageKeyword: preservedImageKeyword,
        imageKeyword2: null,
        description: preservedDescription,
      }
    }
    return {
      ...polishHanatourScheduleDayForItinerary(row, maxDay),
      imageKeyword2: null,
    }
  })
}

/**
 * 미리보기용: `schedule_section` 본문에서 `N일차` / `DAY N` 경계만 보고 최소 `RegisterScheduleDay[]`를 만든다.
 * (LLM 일정 미출력·`finalizePreviewRegisterRaw`에서 schedule을 비우지 않을 때 상류 보강.)
 */
export function buildPreviewHanatourScheduleFromDetailBody(detailBody: DetailBodyParseSnapshot): RegisterScheduleDay[] {
  const byDay = gatherHanatourScheduleSectionBodiesByDay(detailBody)
  if (!byDay.size) return []
  const orderedDays = [...byDay.keys()].sort((a, b) => a - b)
  const maxDay = Math.max(...orderedDays)
  return orderedDays.map((d) => polishHanatourScheduleDayFromRawBody(d, maxDay, byDay.get(d)!))
}

/** LLM·API 일정 행 → RegisterScheduleDay (등록 파이프 공통) */
export function normalizeHanatourRegisterScheduleDayRows(schedule: unknown): RegisterScheduleDay[] {
  if (!Array.isArray(schedule)) return []
  const out: RegisterScheduleDay[] = []
  for (const s of schedule) {
    const rec = s as Record<string, unknown>
    const day = Number(rec.day) || 0
    if (day < 1) continue
    out.push({
      day,
      title: String(rec.title ?? '').trim(),
      description: String(rec.description ?? '').trim(),
      routeText: typeof rec.routeText === 'string' ? rec.routeText.trim() || null : null,
      imageKeyword: String(rec.imageKeyword ?? '').trim(),
      imageKeyword2: typeof rec.imageKeyword2 === 'string' ? rec.imageKeyword2.trim() || null : null,
      hotelText: typeof rec.hotelText === 'string' ? rec.hotelText.trim() || null : null,
      breakfastText: typeof rec.breakfastText === 'string' ? rec.breakfastText.trim() || null : null,
      lunchText: typeof rec.lunchText === 'string' ? rec.lunchText.trim() || null : null,
      dinnerText: typeof rec.dinnerText === 'string' ? rec.dinnerText.trim() || null : null,
      mealSummaryText: typeof rec.mealSummaryText === 'string' ? rec.mealSummaryText.trim() || null : null,
    })
  }
  return out
}

/** detailBody `schedule_section`·normalizedRaw에 일차별 본문이 있는지 */
export function detailBodyHasHanatourScheduleSection(
  detailBody: DetailBodyParseSnapshot | null | undefined,
): boolean {
  if (!detailBody) return false
  return gatherHanatourScheduleSectionBodiesByDay(detailBody).size > 0
}

/**
 * REGRESSION-FREEZE[hanatour-schedule-image-keyword-landmark]: 등록 일정 SSOT — manifest
 * 본문(schedule_section) 표현·식사·호텔 우선, LLM은 빈 칸 보강만.
 */
export function mergeHanatourBodyFirstScheduleRows(
  bodyRows: RegisterScheduleDay[],
  llmRows: RegisterScheduleDay[],
): RegisterScheduleDay[] {
  const body = bodyRows.filter((r) => Number(r.day) > 0)
  const llm = llmRows.filter((r) => Number(r.day) > 0)
  let merged: RegisterScheduleDay[]
  if (body.length > 0) {
    merged = llm.length > 0 ? mergeScheduleDaysPreservingExpressionMergingMealHotel(body, llm) : body
  } else {
    merged = llm
  }
  if (!merged.length) return []
  return merged.map(stripCounselingTermsFromScheduleRow)
}

export function composeHanatourRegisterScheduleRows(
  detailBody: DetailBodyParseSnapshot | null | undefined,
  llmSchedule: RegisterScheduleDay[] | unknown,
): RegisterScheduleDay[] {
  const llmRows = normalizeHanatourRegisterScheduleDayRows(llmSchedule)
  const bodyRows = detailBody ? buildPreviewHanatourScheduleFromDetailBody(detailBody) : []
  return mergeHanatourBodyFirstScheduleRows(bodyRows, llmRows)
}

export type ApplyHanatourRegisterSchedulePipelineOpts = {
  detailBody: DetailBodyParseSnapshot | null | undefined
  productDestination?: string | null
  optionalTourNames?: readonly string[]
  scheduleSectionByDay?: ReadonlyMap<number, string> | null
  skipImageKeywords?: boolean
  /** true면 Gemini 카드 polish 생략(미리보기+본문 일정 있을 때 기본) */
  skipGeminiPolish?: boolean
  onTiming?: (label: string) => void
}

/** 등록 parse·augment·confirm 공통 — 본문 일정 → polish → (선택) Gemini → imageKeyword */
export async function applyHanatourRegisterSchedulePipeline(
  llmSchedule: RegisterScheduleDay[] | unknown,
  opts: ApplyHanatourRegisterSchedulePipelineOpts,
): Promise<RegisterScheduleDay[]> {
  let schedule = composeHanatourRegisterScheduleRows(opts.detailBody, llmSchedule)
  if (!schedule.length) return []
  schedule = polishHanatourScheduleRowsPreferDetailBody(schedule, opts.detailBody)
  const skipPolish =
    opts.skipGeminiPolish === true ||
    (opts.skipGeminiPolish !== false && detailBodyHasHanatourScheduleSection(opts.detailBody))
  if (!skipPolish) {
    schedule = await polishHanatourScheduleRowsGeminiCardTextIfNeeded(schedule, opts.detailBody, {
      onTiming: opts.onTiming,
    })
  }
  if (opts.skipImageKeywords) return schedule
  // 이미지 키워드: 일정 원문 장소에서만(lib/parse2/common/keywords.ts) — 상품명·제목·설명·LLM 키워드 미사용
  return applyItineraryPlaceKeywordsToRows(schedule)
}

function isPlaceholderHotel(ht: string): boolean {
  const t = ht.trim()
  return !t || t === '-' || t === '—' || t === '–'
}

/** 등록 파이프라인: imageKeyword는 LLM·상위 단계 값을 그대로 둔다(상담어 제거만 상위에서 처리). */
export function sanitizeHanatourScheduleRowExpression(
  row: RegisterScheduleDay,
  _maxDay: number = 7,
  _productContextBlob?: string
): RegisterScheduleDay {
  return { ...row }
}

export function augmentHanatourScheduleExpressionParsed(
  parsed: RegisterParsed,
  ctx?: { pastedBodyText?: string; travelScope?: string },
): RegisterParsed {
  const sched0 = parsed.schedule ?? []
  if (!sched0.length) return parsed
  const hasDetailBody =
    Boolean(parsed.detailBodyStructured?.normalizedRaw?.trim()) ||
    (parsed.detailBodyStructured?.sections?.length ?? 0) > 0
  // API-only(붙여넣기 detailBody 없음): LLM compose/polish 생략 — itnr SSOT 일정을 일차 동선 placeholder로 망가뜨리지 않음
  if (!hasDetailBody) {
    const skipPackageImageKw = isRegisterAirtelListing(ctx?.travelScope, parsed.productType)
    const scheduleRows = skipPackageImageKw
      ? sched0
      : applyAugmentScheduleImageKeywordsBySupplier(sched0, {
          supplierKey: 'hanatour',
          productTitle: null,
          productDestination: parsed.destination,
          travelScope: ctx?.travelScope,
          productType: parsed.productType,
          optionalTourNames: hanatourOptionalTourNamesFromParsed(parsed),
          scheduleSectionByDay: null,
        })
    return { ...parsed, schedule: scheduleRows }
  }

  let sched = composeHanatourRegisterScheduleRows(parsed.detailBodyStructured, sched0)
  if (!sched.length) return parsed
  sched = polishHanatourScheduleRowsPreferDetailBody(sched, parsed.detailBodyStructured)
  const scheduleSectionByDay = parsed.detailBodyStructured
    ? gatherHanatourScheduleSectionBodiesByDay(parsed.detailBodyStructured)
    : null
  // REGRESSION-FREEZE[schedule-image-keyword-dual-slot]: 등록 augment — imageKeyword SSOT 재적용 — manifest
  const skipPackageImageKw = isRegisterAirtelListing(ctx?.travelScope, parsed.productType)
  const scheduleRows = skipPackageImageKw
    ? sched
    : applyAugmentScheduleImageKeywordsBySupplier(sched, {
        supplierKey: 'hanatour',
        productTitle: null,
        productDestination: parsed.destination,
        travelScope: ctx?.travelScope,
        productType: parsed.productType,
        optionalTourNames: hanatourOptionalTourNamesFromParsed(parsed),
        scheduleSectionByDay,
      })
  return {
    ...parsed,
    schedule: scheduleRows,
  }
}

function isHanatourScheduleCardGeminiPolishGloballyEnabled(): boolean {
  if (process.env.HANATOUR_SCHEDULE_CARD_GEMINI_POLISH === '0') return false
  return Boolean((process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '').trim())
}

function mergeHanatourPlaceCandidatesFromTitleAndJoined(title: string, joined: string): string[] {
  const fromTitle = title
    .split(/\s*-\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 24)
  const fromJoined = extractOrderedKnownPoiFromJoined(joined)
  const out: string[] = []
  const seen = new Set<string>()
  for (const s of [...fromTitle, ...fromJoined]) {
    const k = s.trim()
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(k)
    if (out.length >= 8) break
  }
  return out
}

function extractHanatourCityCandidates(joined: string): string[] {
  const j = joined.slice(0, 8000)
  const hits = j.match(/(연길|상해|주가각|인천|푸동|YNJ|PVG|김포|GMP|방콕|도쿄|파리|백두산|장백)/gi) ?? []
  const out: string[] = []
  const seen = new Set<string>()
  for (const h of hits) {
    const u = h.trim()
    if (!u || seen.has(u)) continue
    seen.add(u)
    out.push(u)
    if (out.length >= 6) break
  }
  return out
}

function extractHanatourMovementCueLine(lines: string[]): string {
  const ml = pickBestHanatourMotionSummaryLine(lines)
  return (ml ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)
}

function shouldHanatourScheduleCardInvokeGeminiPolish(
  row: RegisterScheduleDay,
  joined: string,
  kind: HanatourScheduleCardDayKind,
  placeCandidates: string[],
  lines: string[]
): boolean {
  const t = row.title.trim()
  const d = row.description.trim()
  const genericDesc =
    /핵심\s*일정을\s*중심으로\s*관광합니다/.test(d) ||
    /일정표에\s*따라\s*(관광·이동을\s*진행합니다|이동·관광을\s*진행합니다|관광합니다)/.test(d) ||
    /관광·이동\s*순서에\s*따라/.test(d) ||
    /공항·구간\s*이동에\s*따라/.test(d)
  const titleWeak =
    !hanatourTitleLooksLikePlaceRoute(t) || t === '일차 동선' || t.length < 5 || t.length > 48
  const descSentenceWeak =
    hanatourBodyLinesEligibleForDescription(lines).length >= 3 &&
    hanatourCountKrSentences(d) < HANATOUR_CARD_DESCRIPTION_IDEAL_SENTENCES
  const descLenWeak =
    d.length < HANATOUR_CARD_DESCRIPTION_MIN ||
    d.length > HANATOUR_CARD_DESCRIPTION_MAX ||
    descSentenceWeak
  const returnMismatch =
    kind === 'return_home' && (!/(귀국|인천으로|인천\s*로|출발해\s*인천)/.test(d) || /(핵심\s*일정|핵심\s*코스를\s*관광)/.test(d))
  const movementTourismMismatch =
    kind === 'movement' &&
    (/(핵심\s*일정을\s*중심으로|핵심\s*코스를\s*관광합니다)/.test(d) || movementDescriptionHasForbiddenTourismWording(d))
  const movementThin =
    kind === 'movement' &&
    d.length < HANATOUR_CARD_DESCRIPTION_MIN &&
    !/(입국|미팅|공항|도착|탑승|출발|귀국|인천)/.test(d)
  const returnThin = kind === 'return_home' && d.length < HANATOUR_CARD_DESCRIPTION_MIN
  const tourismThin =
    kind === 'tourism' &&
    placeCandidates.length >= 3 &&
    d.length < HANATOUR_CARD_DESCRIPTION_TARGET &&
    !placeCandidates.slice(0, 4).some((p) => d.includes(p))
  const tourismFewPlaces =
    kind === 'tourism' &&
    placeCandidates.length >= 4 &&
    placeCandidates.slice(0, 4).filter((p) => d.includes(p)).length < 2 &&
    d.length < HANATOUR_CARD_DESCRIPTION_TARGET
  if (
    genericDesc ||
    titleWeak ||
    descLenWeak ||
    returnMismatch ||
    movementTourismMismatch ||
    movementThin ||
    returnThin ||
    tourismThin ||
    tourismFewPlaces
  )
    return true
  if (hanatourDescriptionOverlapsTitle(t, d) && placeCandidates.length >= 2) return true
  return false
}

function validateHanatourGeminiCardPolishOutput(
  title: string,
  description: string,
  kind: HanatourScheduleCardDayKind
): { title: string; description: string } | null {
  const t = title.replace(/\s+/g, ' ').trim()
  const d = description.replace(/\s+/g, ' ').trim()
  if (t.length < 12 || t.length > 40) return null
  const sentenceCount = hanatourCountKrSentences(d)
  if (sentenceCount < 1 || sentenceCount > HANATOUR_CARD_DESCRIPTION_MAX_SENTENCES) return null
  if (d.length < 24 || d.length > HANATOUR_CARD_DESCRIPTION_MAX) return null
  if (isHanatourDateLikeScheduleToken(t)) return null
  if (DAY_N_TRAVEL_RE.test(t)) return null
  const forbid =
    /(조식|중식|석식|호텔\s*투숙|예정\s*호텔|Holiday\s*Inn|홀리데이\s*인|딤섬|일정표_|상세보기|이전다음|요금\s*:|소요시간|대체일정|\[TIP\]|※\s*※)/i
  if (forbid.test(t) || forbid.test(d)) return null
  if (!d.endsWith('.')) return null
  if (kind === 'return_home') {
    if (!/(귀국|인천)/.test(d)) return null
    if (/(관광합니다|핵심\s*코스)/.test(d)) return null
  }
  if (kind === 'movement' && (/핵심\s*일정을\s*중심으로\s*관광합니다/.test(d) || movementDescriptionHasForbiddenTourismWording(d)))
    return null
  if (kind === 'return_home' && movementDescriptionHasForbiddenTourismWording(d)) return null
  if (kind === 'tourism' && /(입국\s*후\s*귀국|인천으로\s*귀국합니다)/.test(d) && !/(관광|둘러본|코스)/.test(d)) return null
  return { title: t.slice(0, 80), description: d.slice(0, HANATOUR_CARD_DESCRIPTION_MAX) }
}

const HANATOUR_CARD_GEMINI_POLISH_TIMEOUT_MS = Math.min(
  45_000,
  Math.max(12_000, Number(process.env.HANATOUR_SCHEDULE_CARD_GEMINI_TIMEOUT_MS) || 22_000)
)

/**
 * 규칙 기반으로 만든 일정 카드 1행에 대해, 필요할 때만 제미나이로 title·description(3~4문장)만 다듬는다.
 * 실패·검증 실패 시 `row` 그대로 반환한다. hotel·식사·imageKeyword는 변경하지 않는다.
 */
export async function polishHanatourScheduleRowTitleDescriptionWithGeminiIfNeeded(
  row: RegisterScheduleDay,
  ctx: {
    maxDay: number
    dayBlockRefined: string
    lines: string[]
    joined: string
  }
): Promise<RegisterScheduleDay> {
  if (!isHanatourScheduleCardGeminiPolishGloballyEnabled()) return row
  const day = Math.max(1, Number(row.day) || 1)
  const { maxDay, dayBlockRefined, lines, joined } = ctx
  const kind = classifyHanatourScheduleCardDayKind(day, maxDay, joined)
  const placeCandidates = mergeHanatourPlaceCandidatesFromTitleAndJoined(row.title, joined)
  const cityCandidates = extractHanatourCityCandidates(joined)
  const movementCue = extractHanatourMovementCueLine(lines)
  if (!shouldHanatourScheduleCardInvokeGeminiPolish(row, joined, kind, placeCandidates, lines)) return row

  const forbiddenList = [
    '상세보기',
    '이전다음',
    '1/2이전다음',
    '일정표_',
    '요금',
    '소요시간',
    'TIP',
    '조식',
    '중식',
    '석식',
    '호텔명',
    'Holiday Inn',
    '큐알',
  ]
  const payload = {
    day,
    maxDay,
    day_kind: kind === 'return_home' ? '귀국일' : kind === 'movement' ? '이동일' : '관광일',
    city_candidates: cityCandidates,
    place_candidates: placeCandidates,
    movement_cue: movementCue || null,
    code_title_draft: row.title.trim().slice(0, 200),
    code_description_draft: row.description.trim().slice(0, 200),
    day_block_refined: dayBlockRefined.slice(0, 2800),
    forbidden_phrases: forbiddenList,
    reference_hotel_text: row.hotelText?.trim().slice(0, 120) ?? null,
    reference_meals_one_line: [row.breakfastText, row.lunchText, row.dinnerText].filter(Boolean).join(' / ').slice(0, 160) || null,
    instructions:
      '참고용 hotel/meals는 title·description에 넣지 말 것. JSON만 출력: {"title":"...","description":"..."}. title 12–40자 장소·동선 요약, description 한국어 3~4문장·300자 이내(본문이 짧으면 있는 만큼만, 억지로 4문장 채우지 말 것). day_block_refined에 없는 지명·활동 금지.',
  }

  const systemPreamble = `역할: 하나투어 일정 카드용 한국어 카피 편집만 한다.
출력은 반드시 JSON 객체 하나이며 키는 title, description 만 허용한다.
구조화·추출은 이미 서버가 했다. 너는 받은 day_kind·place_candidates·day_block_refined에 맞춰 문장만 다듬는다.
귀국일이면 귀국·인천 도착 흐름만. 이동일이면 입국·미팅·공항·이동 등 관광 나열 금지. 관광일이면 장소 2~4개가 자연스럽게 드러나게.
description은 3~4문장·300자 이내(본문이 매우 짧으면 1~2문장 허용). 본문에 없는 사실·지명은 추가하지 않는다.
title·description에 호텔명·식사 메뉴·요금·소요시간·TIP·상세보기·슬라이더·일정표_류는 넣지 않는다.
날짜만 title 금지. placeholder·일차 동선 금지.`

  try {
    const model = getGenAI().getGenerativeModel({ model: getModelName() })
    const userText = `${systemPreamble}\n\n입력(JSON):\n${JSON.stringify(payload)}`
    const result = await model.generateContent(
      {
        contents: [{ role: 'user', parts: [{ text: userText }] }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 512,
          ...( { responseMimeType: 'application/json' } as { responseMimeType?: string }),
        },
      },
      geminiTimeoutOpts(HANATOUR_CARD_GEMINI_POLISH_TIMEOUT_MS)
    )
    const text = result.response.text()
    const obj = parseLlmJsonObject<Record<string, unknown>>(text, { logLabel: 'hanatour-schedule-card-polish' })
    const nt = String(obj.title ?? '').trim()
    const nd = String(obj.description ?? '').trim()
    const ok = validateHanatourGeminiCardPolishOutput(nt, nd, kind)
    if (!ok) return row
    return {
      ...row,
      title: ok.title,
      description: ok.description,
    }
  } catch {
    return row
  }
}

/**
 * schedule 전체에 대해 일차별로 조건부 제미나이 카드 문장 polish를 적용한다.
 */
export async function polishHanatourScheduleRowsGeminiCardTextIfNeeded(
  rows: RegisterScheduleDay[],
  detailBody: DetailBodyParseSnapshot | null | undefined,
  opts?: { onTiming?: (label: string) => void }
): Promise<RegisterScheduleDay[]> {
  if (!rows.length || !isHanatourScheduleCardGeminiPolishGloballyEnabled()) return rows
  const bodies = detailBody ? gatherHanatourScheduleSectionBodiesByDay(detailBody) : new Map<number, string>()
  const maxDay = Math.max(1, ...rows.map((r) => Math.max(1, Number(r.day) || 1)))
  const out: RegisterScheduleDay[] = []
  for (const row of rows) {
    const day = Math.max(1, Number(row.day) || 1)
    const rawBlock = (bodies.get(day)?.trim() || `${row.title}\n${row.description}`).trim().slice(0, 8000)
    const lines = stripHanatourScheduleNoiseLines(rawBlock)
    const joined = lines.join('\n')
    opts?.onTiming?.(`hanatour-card-gemini-polish-day-${day}`)
    const next = await polishHanatourScheduleRowTitleDescriptionWithGeminiIfNeeded(row, {
      maxDay,
      dayBlockRefined: rawBlock.slice(0, 2800),
      lines,
      joined,
    })
    out.push(next)
  }
  return out
}

/**
 * `parsed.schedule`를 ItineraryDay 초안의 단일 소스로 삼고, hotelText가 있으면 accommodation을 맞춘다.
 * schedule이 비어 있으면 기존 drafts를 그대로 둔다.
 */
export function finalizeHanatourItineraryDayDraftsFromSchedule(
  _drafts: ItineraryDayInput[],
  schedule: RegisterScheduleDay[]
): ItineraryDayInput[] {
  if (!schedule?.length) return _drafts
  const fromSchedule = registerScheduleToDayInputs(schedule.map(stripCounselingTermsFromScheduleRow))
  return fromSchedule.map((d) => {
    const ht = d.hotelText?.trim()
    if (isPlaceholderHotel(ht ?? '')) return d
    return { ...d, accommodation: ht!.slice(0, 500) }
  })
}

/** confirm: 일정 표현층 존재 + 2030 TRP 일정·제목 계약. */
export function hanatourConfirmHasScheduleExpressionLayer(
  parsed: RegisterParsed,
  drafts: ItineraryDayInput[],
): boolean {
  /** 자유여행(항공+호텔) — 일차 패키지 일정 표현층 없이 확정 가능 */
  if (isRegisterAirHotelListing(null, parsed.productType)) return true

  const hasBaseLayer =
    (parsed.schedule?.length ?? 0) > 0 ||
    drafts.some((d) => {
      const s = String(d.summaryTextRaw ?? '').trim()
      if (s.length >= 8) return true
      const ht = d.hotelText?.trim()
      if (ht && !isPlaceholderHotel(ht)) return true
      const m = String(d.meals ?? '').trim()
      if (m.length > 0) return true
      return false
    })
  if (!hasBaseLayer) return false
  return hanatour2030RegisterScheduleOkAtConfirm(parsed)
}
