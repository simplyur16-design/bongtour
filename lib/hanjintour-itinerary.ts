/**
 * 한진관광 일차 정보 → 일차 title/routeText(+호텔·식사 문구)와 ItineraryDay 입력.
 * 원문(수집한 일정의 cities·spots·hotels·meals·description)에 있는 이름만 쓴다. 없는 장소를 만들지 않는다.
 * 쓰임:
 *  1) 수집(hanjintour-register.ts scheduleJson) — 새로 수집·재수집되는 상품
 *  2) 저장된 schedule 보강(planHanjintourStoredScheduleBackfill) — 이미 대기 중인 상품(재수집을 기다리지 않음)
 * REGRESSION-FREEZE[hanjintour-itinerary-day-rows]: 한진 대기 상품도 ItineraryDay·일차 title/routeText 를 원문에서 채운다 — manifest
 */
import type { ItineraryDayInput } from '@/lib/upsert-itinerary-days-hanatour'
import { registerScheduleToDayInputs } from '@/lib/upsert-itinerary-days-hanatour'
import type { ScheduleDaySupplierOriginal, ScheduleDaySupplierOriginalItem } from '@/lib/schedule-day-supplier-original'

type StoredDay = Record<string, unknown>

/** 공급사가 붙인 「추천일정」 표식(자유시간 추천 방문지). 이름은 원문 그대로, 표식만 뗀다. */
const RECOMMENDED_PREFIX_RE = /^\s*(?:📌\s*)?\[\s*추천\s*일정\s*\]\s*/u
/** 방문지가 아니라 안내·서류 문구인 항목(예: 「영국 ETA 발급 안내」). 지우기만 하고 대체하지 않는다. */
const NON_VISIT_NOTICE_RE = /(?:\bETA\b|발급|안내|서류|입국\s*(?:조건|절차|신고)|비자|유의\s*사항|공지|약관)/u
/** 식사 코드(ML_TP_xxx)는 한글 뜻을 알 수 없으므로 문구로 쓰지 않는다. */
const MEAL_CODE_RE = /^ML_TP_\d+$/i
/** 수집 응답 줄머리 표식(_@@_). 화면에 나오면 안 된다. */
const SOURCE_LINE_MARK_RE = /_@@_/g

const MAX_STOPS = 8
const MAX_TITLE_STOPS = 3

/** 이름 안의 「 - 」는 경로 구분자와 겹치므로 공백으로 푼다(글자는 그대로: 「베르디 - 오페라」→「베르디 오페라」). */
function cleanName(x: string): string {
  return x.replace(/\s+[-–—]\s+/g, ' ').replace(/\s{2,}/g, ' ').trim()
}

function strs(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? cleanName(x) : '')).filter(Boolean) : []
}

function uniq(xs: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of xs) {
    const k = x.replace(/\s+/g, '').toLowerCase()
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(x)
  }
  return out
}

export function stripHanjintourSourceLineMarks(text: string): string {
  return text.replace(SOURCE_LINE_MARK_RE, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export type HanjintourDayStops = {
  /** 도시(원문 cities) */
  cities: string[]
  /** 방문지(원문 spots, 추천일정 표식 제외) */
  spots: string[]
  /** 자유시간 「추천일정」 방문지(표식 제거) */
  recommended: string[]
}

export function hanjintourDayStops(day: { cities?: unknown; spots?: unknown }): HanjintourDayStops {
  const cities = uniq(strs(day.cities).filter((x) => !NON_VISIT_NOTICE_RE.test(x)))
  const spots: string[] = []
  const recommended: string[] = []
  for (const raw of strs(day.spots)) {
    if (NON_VISIT_NOTICE_RE.test(raw.replace(RECOMMENDED_PREFIX_RE, ''))) continue
    if (RECOMMENDED_PREFIX_RE.test(raw)) recommended.push(raw.replace(RECOMMENDED_PREFIX_RE, '').trim())
    else spots.push(raw)
  }
  return { cities, spots: uniq(spots), recommended: uniq(recommended).filter(Boolean) }
}

/**
 * 일차 title·routeText. 원문 방문지·도시 이름만 쓴다.
 * title: 그날 방문지(없으면 도시, 그것도 없으면 추천일정) 최대 3개를 「 · 」로.
 * routeText: 도시 → 방문지 → 추천일정 순, 중복 제거, 「 - 」로. 이름이 하나도 없으면 둘 다 null.
 */
export function hanjintourDayTitleRoute(day: { cities?: unknown; spots?: unknown }): {
  title: string | null
  routeText: string | null
} {
  const s = hanjintourDayStops(day)
  const route = uniq([...s.cities, ...s.spots, ...s.recommended]).slice(0, MAX_STOPS)
  const titleSrc = s.spots.length ? s.spots : s.cities.length ? s.cities : s.recommended
  const title = uniq(titleSrc).slice(0, MAX_TITLE_STOPS)
  return {
    title: title.length ? title.join(' · ') : null,
    routeText: route.length ? route.join(' - ') : null,
  }
}

function mealText(v: unknown): string | null {
  const t = typeof v === 'string' ? v.trim() : ''
  if (!t || MEAL_CODE_RE.test(t)) return null
  return t
}

/** 수집 단계 일차 → schedule JSON 행(원문 필드는 그대로 두고 title·routeText·호텔·식사 문구만 더한다). */
export function hanjintourScheduleRow(day: {
  day: number
  descriptions?: string[]
  description?: string
  cities?: string[]
  spots?: string[]
  hotels?: string[]
  meals?: { breakfast?: string | null; lunch?: string | null; dinner?: string | null } | null
}): Record<string, unknown> {
  const { title, routeText } = hanjintourDayTitleRoute(day)
  const description = stripHanjintourSourceLineMarks(
    Array.isArray(day.descriptions) ? day.descriptions.join('\n') : String(day.description ?? ''),
  )
  const hotels = uniq(strs(day.hotels))
  const meals = day.meals ?? { breakfast: null, lunch: null, dinner: null }
  const row: Record<string, unknown> = {
    day: day.day,
    title,
    routeText,
    description,
    cities: day.cities ?? [],
    spots: day.spots ?? [],
    hotels: day.hotels ?? [],
    meals,
  }
  if (hotels.length) row.hotelText = hotels.join(' / ')
  const b = mealText(meals.breakfast)
  const l = mealText(meals.lunch)
  const d = mealText(meals.dinner)
  if (b) row.breakfastText = b
  if (l) row.lunchText = l
  if (d) row.dinnerText = d
  // REGRESSION-FREEZE[register-standard-1207]: 일차 '자세한 일정 보기' 원문(supplierOriginal) — 방문지 이름·일정 설명 줄을 저장값 그대로 복사(요약·추론 없음) — manifest
  const items: ScheduleDaySupplierOriginalItem[] = [
    ...uniq(strs(day.spots)).map((name) => ({ label: null, name, text: null })),
    ...description
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean)
      .map((text) => ({ label: null, name: null, text })),
  ]
  if (items.length) {
    const orig: ScheduleDaySupplierOriginal = { v: 1, source: 'hanjintour', items }
    if (hotels.length) orig.hotelText = hotels.join(' / ')
    if (b) orig.breakfastText = b
    if (l) orig.lunchText = l
    if (d) orig.dinnerText = d
    row.supplierOriginal = orig
  }
  return row
}

/** schedule JSON 행 → ItineraryDay 입력. 같은 일차는 첫 행만, 일차 번호가 없으면 버린다. */
export function hanjintourItineraryDayInputs(rows: StoredDay[]): ItineraryDayInput[] {
  const seen = new Set<number>()
  const forInputs: Array<Record<string, unknown>> = []
  for (const r of rows) {
    const n = Number(r.day)
    if (!Number.isInteger(n) || n < 1 || seen.has(n)) continue
    seen.add(n)
    const cities = uniq(strs(r.cities))
    forInputs.push({
      day: n,
      title: typeof r.title === 'string' ? r.title : '',
      description: typeof r.description === 'string' ? stripHanjintourSourceLineMarks(r.description) : '',
      imageKeyword: '',
      routeText: typeof r.routeText === 'string' ? r.routeText : '',
      cityText: cities.length ? cities.join(' / ') : null,
      hotelText: (typeof r.hotelText === 'string' && r.hotelText.trim()) || uniq(strs(r.hotels)).join(' / ') || null,
      breakfastText: typeof r.breakfastText === 'string' ? r.breakfastText : mealText((r.meals as { breakfast?: unknown } | undefined)?.breakfast),
      lunchText: typeof r.lunchText === 'string' ? r.lunchText : mealText((r.meals as { lunch?: unknown } | undefined)?.lunch),
      dinnerText: typeof r.dinnerText === 'string' ? r.dinnerText : mealText((r.meals as { dinner?: unknown } | undefined)?.dinner),
    })
  }
  return registerScheduleToDayInputs(forInputs as never)
}

export type HanjintourBackfillPlan = {
  /** 보강 후 schedule JSON(바뀐 게 없으면 입력 그대로) */
  schedule: string | null
  scheduleChanged: boolean
  titleFilled: number
  routeFilled: number
  /** 원문 이름(cities·spots)이 저장돼 있지 않아 채우지 못한 일차 번호 — 재수집이 필요 */
  noSourceDays: number[]
  itineraryDays: ItineraryDayInput[]
}

/**
 * 저장된 schedule(수집 당시 cities·spots·hotels·meals·description 포함)에서 비어 있는 일차 title·routeText 만 채운다.
 * 이미 값이 있는 title·routeText·description·사진 필드는 건드리지 않는다.
 */
export function planHanjintourStoredScheduleBackfill(scheduleJson: string | null | undefined): HanjintourBackfillPlan {
  const empty: HanjintourBackfillPlan = {
    schedule: scheduleJson ?? null,
    scheduleChanged: false,
    titleFilled: 0,
    routeFilled: 0,
    noSourceDays: [],
    itineraryDays: [],
  }
  if (!scheduleJson) return empty
  let rows: StoredDay[]
  try {
    const v = JSON.parse(scheduleJson) as unknown
    if (!Array.isArray(v)) return empty
    rows = v.filter((x): x is StoredDay => !!x && typeof x === 'object' && !Array.isArray(x))
  } catch {
    return empty
  }
  let titleFilled = 0
  let routeFilled = 0
  const noSourceDays: number[] = []
  const next = rows.map((r) => {
    const have = (k: string) => typeof r[k] === 'string' && (r[k] as string).trim() !== ''
    const derived = hanjintourDayTitleRoute(r)
    if (!derived.title && !derived.routeText) {
      if (!have('title') || !have('routeText')) noSourceDays.push(Number(r.day) || 0)
      return r
    }
    const out: StoredDay = { ...r }
    if (!have('title') && derived.title) {
      out.title = derived.title
      titleFilled += 1
    }
    if (!have('routeText') && derived.routeText) {
      out.routeText = derived.routeText
      routeFilled += 1
    }
    return out
  })
  const scheduleChanged = titleFilled + routeFilled > 0
  return {
    schedule: scheduleChanged ? JSON.stringify(next) : scheduleJson,
    scheduleChanged,
    titleFilled,
    routeFilled,
    noSourceDays,
    itineraryDays: hanjintourItineraryDayInputs(next),
  }
}

function isEmptyValue(v: unknown): boolean {
  if (v == null) return true
  if (typeof v === 'string') return v.trim() === ''
  if (Array.isArray(v)) return v.length === 0
  return false
}

/** 힐·이전 수집이 상품명·귀국 문구를 일차 title/route 에 넣은 값. 비어 있는 칸으로 보고 새 원문을 받는다. */
const PLACEHOLDER_DAY_TEXT_RE = /숙박\s*없음|(?:^|\s)귀국\s*$/u
const MARKETING_DAY_TEXT_RE = /#|\[(?:NEW|좌석확보|추석연휴|출발확정|예약마감)/u

export function hanjintourScheduleTextIsPlaceholder(v: unknown): boolean {
  if (typeof v !== 'string') return false
  const t = v.trim()
  if (!t) return true
  return PLACEHOLDER_DAY_TEXT_RE.test(t) || MARKETING_DAY_TEXT_RE.test(t)
}

function isFillable(key: string, current: unknown): boolean {
  if (key === 'title' || key === 'routeText') return isEmptyValue(current) || hanjintourScheduleTextIsPlaceholder(current)
  return isEmptyValue(current)
}

function rowHasPhotoOrKeyword(o: StoredDay): boolean {
  return ['imageUrl', 'imageUrl2', 'imageKeyword', 'imageKeyword2'].some((k) => !isEmptyValue(o[k]))
}

/** 일차 사진·키워드가 하나라도 들어 있는가(셀프힐·사진 채움이 넣은 값). */
export function hanjintourScheduleHasPhotoOrKeyword(scheduleJson: string | null | undefined): boolean {
  if (!scheduleJson) return false
  try {
    const v = JSON.parse(scheduleJson) as unknown
    if (!Array.isArray(v)) return false
    return v.some((r) => !!r && typeof r === 'object' && !Array.isArray(r) && rowHasPhotoOrKeyword(r as StoredDay))
  } catch {
    return false
  }
}

/**
 * 재수집 병합: 이미 사진·키워드가 있는 대기 상품의 schedule 은 덮어쓰지 않는다.
 * 기존 일차 행은 그대로 두고 비어 있는 칸(null·''·[])만 새 원문 값으로 채운다. 기존에 없던 일차는 덧붙인다.
 * title·routeText 가 상품명·해시태그·「숙박 없음(귀국)」이면 비어 있는 칸으로 보고 새 원문을 받는다.
 * 새 원문에 없고 사진·키워드도 없는 기존 일자는 버린다(사진·키워드가 있으면 유지).
 * 사진·키워드(image*)는 새 행에서 무시하므로 바뀌지 않는다.
 */
export function mergeHanjintourScheduleKeepingExisting(
  existingJson: string,
  freshRows: StoredDay[],
): { rows: StoredDay[]; schedule: string } | null {
  let existing: StoredDay[]
  try {
    const v = JSON.parse(existingJson) as unknown
    if (!Array.isArray(v)) return null
    existing = v.filter((x): x is StoredDay => !!x && typeof x === 'object' && !Array.isArray(x))
  } catch {
    return null
  }
  const freshByDay = new Map<number, StoredDay>()
  for (const r of freshRows) {
    const n = Number(r.day)
    if (Number.isInteger(n) && n >= 1 && !freshByDay.has(n)) freshByDay.set(n, r)
  }
  const usedDays = new Set<number>()
  const rows: StoredDay[] = []
  for (const e of existing) {
    const n = Number(e.day)
    usedDays.add(n)
    const f = freshByDay.get(n)
    if (!f) {
      if (rowHasPhotoOrKeyword(e)) rows.push(e)
      continue
    }
    const out: StoredDay = { ...e }
    for (const [k, val] of Object.entries(f)) {
      if (/^image/i.test(k)) continue
      if (k === 'meals') {
        const em = (e.meals && typeof e.meals === 'object' ? e.meals : {}) as Record<string, unknown>
        const fm = (val && typeof val === 'object' ? val : {}) as Record<string, unknown>
        const merged: Record<string, unknown> = { ...em }
        for (const [mk, mv] of Object.entries(fm)) if (isEmptyValue(merged[mk])) merged[mk] = mv
        out.meals = merged
        continue
      }
      if (isFillable(k, out[k]) && !isEmptyValue(val)) out[k] = val
      else if (!(k in out)) out[k] = val
    }
    rows.push(out)
  }
  for (const [n, f] of freshByDay) if (!usedDays.has(n)) rows.push(f)
  rows.sort((a, b) => (Number(a.day) || 0) - (Number(b.day) || 0))
  return { rows, schedule: JSON.stringify(rows) }
}
