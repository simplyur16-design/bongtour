/**
 * 7곳 공급사 빈 칸 채우기 — 서버(Railway worker) 공통 작업 하나. 사장님 2026-12-08 00:37 「그걸왜 니가하냐고 서버로하게해야지」.
 *  1) 7곳(하나·한진·노랑풍선·모두·참좋은·교원·롯데) 공개·등록대기 해외 상품의 빈 칸을 센다:
 *     자세한 일정 항목(일차), 출발공항, 항공사, 포함·불포함, 호텔(요약·일차), 식사(일차), + Gemini 대상(일정 요약·추천일정) 수.
 *  2) 저장 원문(DB 의 출발일 행·저장 항공 구조·NCloud 비공개 원문)으로 **빈 칸만** 채운다. 값이 있는 칸은 덮어쓰지 않는다.
 *     출발공항은 새 파서(lib/parse2) 출력(buildRegisterParse2Geo → departureFieldsFromParse2)만 쓴다.
 *  3) 공급사에는 새 요청을 보내지 않는다 — 이 모듈은 네트워크 호출을 하지 않고(주입된 deps 만 DB·NCloud), 정적 검사·실행 테스트로 막는다.
 *  4) 쓰기 전 상품별 백업, 상품당 원자적 쓰기(일정 JSON 은 읽은 값과 같을 때만), 쓴 뒤 다시 읽어 확인. 가격·title·스키마·DELETE·캐시 비우기 0.
 * REGRESSION-FREEZE[register-supplier7-fill-1208]: 서버 공통 채우기 — 빈 칸만·공급사 요청 0·백업 후 쓰기·삭제 0 — manifest
 */
import { alignLocalDepartureTagsToAirport, buildRegisterParse2Geo, departureFieldsFromParse2 } from '@/lib/register-parse2-geo'
import type { RawCell } from '@/lib/parse2/common/departure-raw'
import type { StoredItineraryDay } from '@/lib/parse2/common/stored'
import { isAirHotelFitItineraryProduct } from '@/lib/air-hotel-product-ssot'
import { planDayTextTargets, type DayTextScheduleRow } from '@/lib/register-day-text-gemini'
import { extractTripNightsFromSource } from '@/lib/register-trip-nights-source'
import { hasValue } from '@/lib/parse2/common/spec'

export const SUPPLIER7 = ['hanatour', 'hanjintour', 'ybtour', 'modetour', 'verygoodtour', 'kyowontour', 'lottetour'] as const
export type Supplier7 = (typeof SUPPLIER7)[number]
export const SUPPLIER7_LABEL: Record<Supplier7, string> = {
  hanatour: '하나투어',
  hanjintour: '한진관광',
  ybtour: '노랑풍선',
  modetour: '모두투어',
  verygoodtour: '참좋은여행',
  kyowontour: '교원투어',
  lottetour: '롯데관광',
}
export const SUPPLIER7_STATUS_GROUP: Record<string, 'pub' | 'wait'> = { registered: 'pub', pending: 'wait', pre_photo_blocked: 'wait' }
export type StatusGroup = 'pub' | 'wait'

export const FILL_CELLS = ['dayItems', 'departureAirport', 'airline', 'included', 'excluded', 'hotelSummary', 'dayHotel', 'dayMeal'] as const
export type FillCell = (typeof FILL_CELLS)[number]

// ---------------------------------------------------------------- 입력
export type FillDeparture = {
  departureDate?: Date | string | null
  carrierName?: string | null
  outboundDepartureAirport?: string | null
  outboundFlightNo?: string | null
  meetingInfoRaw?: string | null
  meetingPointRaw?: string | null
  boardingPlace?: string | null
  departureTimeText?: string | null
  transportSegmentRaw?: string | null
  outboundDepartureAt?: Date | string | null
  outboundArrivalAt?: Date | string | null
  inboundDepartureAt?: Date | string | null
  inboundArrivalAt?: Date | string | null
}

export type FillProduct = {
  id: string
  originSource: string
  originCode: string
  originUrl?: string | null
  registrationStatus: string | null
  travelScope?: string | null
  listingKind?: string | null
  productType?: string | null
  title: string
  originalTitle?: string | null
  rawTitle?: string | null
  country?: string | null
  primaryDestination?: string | null
  destination?: string | null
  airline?: string | null
  duration?: string | null
  includedText?: string | null
  excludedText?: string | null
  hotelSummaryRaw?: string | null
  hotelSummaryText?: string | null
  shoppingCount?: number | null
  shoppingItems?: string | null
  tripNights?: number | null
  tripDays?: number | null
  optionalToursStructured?: string | null
  highlightPointsRaw?: string | null
  highlightPoints?: string | null
  schedule?: string | null
  rawMeta?: string | null
  flightAdminJson?: string | null
  departureAirportLabel?: string | null
  localDepartureTag?: string[] | null
  publicDetailPayloadBuiltAt?: Date | null
  departures: FillDeparture[]
  itineraryDays: Array<{ day: number; summaryTextRaw?: string | null; city?: string | null; hotelText?: string | null }>
  /** 에어텔 Fit 일차(없으면 빈 배열) */
  fitDays?: Array<{ dayNumber: number; title?: string | null; summary?: string | null }>
}

export type RawItem = { label?: string | null; name?: string | null; text?: string | null; city?: string | null }
export type RawDay = { day: number; items?: RawItem[]; hotelText?: string; breakfastText?: string; lunchText?: string; dinnerText?: string }
/** 저장 원문(NCloud) 한 개를 공통 모양으로 바꾼 값 — 공급사별 변환은 lib/register-supplier7-raw.ts */
export type RawContent = {
  source: string
  product: Partial<{ duration: string; includedText: string; excludedText: string; hotelSummaryRaw: string; shoppingCount: number; shoppingItems: string; airline: string; outboundDepartureAirport: string; tripNights: number; tripDays: number; optionalToursStructured: string; highlightPointsRaw: string }>
  days: RawDay[]
}
/** none: NCloud 에 이 상품 원문 없음 / no_adapter: 원문은 있으나 이 공급사 변환기가 아직 없음 / bad_shape: 원문이 기대 모양이 아님 / ok */
export type RawState = 'none' | 'no_adapter' | 'bad_shape' | 'ok'

// ---------------------------------------------------------------- 빈 칸 판정
const has = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
type Row = Record<string, unknown> & { day?: unknown; supplierOriginal?: { items?: unknown; [k: string]: unknown } | null }

export function parseScheduleRows(schedule: string | null | undefined): Row[] {
  if (!has(schedule)) return []
  try {
    const j = JSON.parse(schedule)
    return Array.isArray(j) ? j.filter((x): x is Row => !!x && typeof x === 'object') : []
  } catch {
    return []
  }
}
const dayNo = (r: Row, i: number): number => {
  const n = Number(r.day)
  return Number.isFinite(n) && n > 0 ? n : i + 1
}
const itemsBlank = (r: Row): boolean => !(Array.isArray(r.supplierOriginal?.items) && (r.supplierOriginal!.items as unknown[]).length > 0)
const mealsBlank = (r: Row): boolean => !has(r.breakfastText) && !has(r.lunchText) && !has(r.dinnerText)

export type Blanks = {
  dayItems: number[]
  dayHotel: number[]
  dayMeal: number[]
  departureAirport: boolean
  /**
   * 라벨만 빈 칸 — 지방출발 태그나 출발일 행 공항은 있는데 departureAirportLabel 이 비어 있음(departure-airport-selfheal-fix-1211).
   * departureAirport(세 칸 모두 빈 칸)와 따로 둔다: 기존 판정은 그대로.
   */
  departureAirportLabel: boolean
  airline: boolean
  included: boolean
  excluded: boolean
  hotelSummary: boolean
  days: number
}

export function blankCells(p: FillProduct): Blanks {
  const rows = parseScheduleRows(p.schedule)
  const nums = rows.map(dayNo)
  const last = nums.length ? Math.max(...nums) : 0
  const dayItems: number[] = []
  const dayHotel: number[] = []
  const dayMeal: number[] = []
  rows.forEach((r, i) => {
    const d = nums[i]!
    if (itemsBlank(r)) dayItems.push(d)
    if (d !== last && !has(r.hotelText)) dayHotel.push(d)
    if (mealsBlank(r)) dayMeal.push(d)
  })
  return {
    dayItems,
    dayHotel,
    dayMeal,
    departureAirport: !(p.localDepartureTag?.length ?? 0) && !has(p.departureAirportLabel) && !p.departures.some((d) => has(d.outboundDepartureAirport)),
    departureAirportLabel: !has(p.departureAirportLabel) && ((p.localDepartureTag?.length ?? 0) > 0 || p.departures.some((d) => has(d.outboundDepartureAirport))),
    airline: !has(p.airline),
    included: !has(p.includedText),
    excluded: !has(p.excludedText),
    hotelSummary: !has(p.hotelSummaryText) && !has(p.hotelSummaryRaw),
    days: rows.length,
  }
}

// ---------------------------------------------------------------- 채우기 계획
export type FillReason = 'NO_STORED_RAW' | 'NO_ADAPTER' | 'BAD_RAW_SHAPE' | 'NOT_IN_RAW' | 'DEFAULT_INCHEON_NOT_STORED'
export type ProductPatch = Partial<{
  airline: string
  duration: string
  includedText: string
  excludedText: string
  hotelSummaryRaw: string
  shoppingCount: number
  shoppingItems: string
  departureAirportLabel: string
  localDepartureTag: string[]
  tripNights: number
  tripDays: number
  optionalToursStructured: string
  highlightPointsRaw: string
}>
export type DayPatch = { items?: RawItem[]; hotelText?: string; breakfastText?: string; lunchText?: string; dinnerText?: string }
export type FillPlan = {
  product: ProductPatch
  days: Record<number, DayPatch>
  /** 못 채운 칸과 사유(칸 → 일차 또는 상품 단위 사유) */
  notFilled: Array<{ cell: FillCell; reason: FillReason; days?: number[] }>
}

const jsonObj = (s: string | null | undefined): Record<string, unknown> | null => {
  if (!has(s)) return null
  try {
    const j = JSON.parse(s)
    return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** 출발일 행에서 항공사: 미래 출발 중 가장 많이 나온 값(없으면 전체 출발일 중). 저장 값만 */
export function carrierFromDepartures(deps: FillDeparture[], now: Date): string | null {
  const pick = (list: FillDeparture[]): string | null => {
    const c = new Map<string, number>()
    for (const d of list) {
      const n = String(d.carrierName ?? '').trim()
      if (n) c.set(n, (c.get(n) ?? 0) + 1)
    }
    return [...c.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null
  }
  const future = deps.filter((d) => d.departureDate && new Date(d.departureDate as string | Date).getTime() >= now.getTime())
  return pick(future) ?? pick(deps)
}

function departureRawCells(p: FillProduct): RawCell[] {
  const cells: RawCell[] = []
  const add = (cell: string, text: unknown) => {
    if (has(text)) cells.push({ cell, text })
  }
  p.departures.forEach((d, i) => {
    add(`ProductDeparture[${i}].outboundDepartureAirport`, d.outboundDepartureAirport)
    add(`ProductDeparture[${i}].outboundFlightNo`, d.outboundFlightNo)
    add(`ProductDeparture[${i}].meetingInfoRaw`, d.meetingInfoRaw)
    add(`ProductDeparture[${i}].meetingPointRaw`, d.meetingPointRaw)
    add(`ProductDeparture[${i}].boardingPlace`, d.boardingPlace)
    add(`ProductDeparture[${i}].departureTimeText`, d.departureTimeText)
    add(`ProductDeparture[${i}].transportSegmentRaw`, d.transportSegmentRaw)
  })
  add('Product.originalTitle', p.originalTitle)
  add('Product.rawTitle', p.rawTitle)
  add('Product.flightAdminJson', p.flightAdminJson)
  return cells
}

/**
 * 출발공항 — 새 파서 출력만. 기본 규칙(인천)은 칸에 쓰지 않는다(기존 규칙).
 * departure-airport-fill-1211: NCloud 저장 원문의 가는편 출발공항(raw.product.outboundDepartureAirport)도 원문 칸으로 넘기고,
 * 원문에 적힌 인천·김포도 라벨로 채운다(태그는 지방출발일 때만).
 */
export function planDepartureAirport(p: FillProduct, raw: RawContent | null = null): { patch: Pick<ProductPatch, 'departureAirportLabel' | 'localDepartureTag'> | null; reason: FillReason; basis?: string } {
  const meta = jsonObj(p.rawMeta)
  const ss = (meta?.structuredSignals ?? null) as never
  const idays: StoredItineraryDay[] = p.itineraryDays.map((d) => ({ day: d.day, summary: d.summaryTextRaw ?? null, city: d.city ?? null, hotel: d.hotelText ?? null }))
  const geo = buildRegisterParse2Geo({
    originSource: p.originSource,
    originCode: p.originCode,
    title: p.title,
    airline: p.airline ?? null,
    duration: p.duration ?? null,
    originUrl: p.originUrl ?? null,
    schedule: p.schedule ?? null,
    idays,
    ss,
    departureAirports: p.departures.map((d) => d.outboundDepartureAirport ?? null),
    rawCells: [...departureRawCells(p), ...(has(raw?.product.outboundDepartureAirport) ? [{ cell: `NCloud.${raw!.source}.outboundDepartureAirport`, text: raw!.product.outboundDepartureAirport! }] : [])],
  })
  const f = departureFieldsFromParse2(geo)
  const da = geo.departureAirport
  const basis = hasValue(da) ? da.value.basis : undefined
  if (f.departureAirportLabel) return { patch: { departureAirportLabel: f.departureAirportLabel, ...(f.localDepartureTag?.length ? { localDepartureTag: f.localDepartureTag } : {}) }, reason: 'NOT_IN_RAW', basis }
  if (hasValue(da) && da.value.kind === 'default-rule') return { patch: null, reason: 'DEFAULT_INCHEON_NOT_STORED', basis }
  return { patch: null, reason: 'NOT_IN_RAW', basis }
}

/** 저장 선택관광 칸이 비었는지('[]'·빈 글자·깨진 JSON 포함) */
export function optionalStructuredBlank(s: string | null | undefined): boolean {
  if (!has(s)) return true
  try {
    const j = JSON.parse(s)
    return !Array.isArray(j) || j.length === 0
  } catch {
    return false
  }
}

/** 박·일 — 저장 원문에서만(lib/register-trip-nights-source.ts). 박 수가 이미 있으면 null */
function rawDayHotels(row: Row): string | null {
  const so = (row as Record<string, unknown>).supplierOriginal as { rawDay?: { hotels?: unknown } } | null | undefined
  const hs = Array.isArray(so?.rawDay?.hotels) ? (so!.rawDay!.hotels as unknown[]).filter((h): h is string => typeof h === 'string' && h.trim().length > 0) : []
  return hs.length ? hs.join(' / ') : null
}

/** rawMeta.structuredSignals.flightStructured 가는편·오는편 날짜(저장 원문 글자 그대로) */
function storedFlightStructured(rawMeta: string | null | undefined): Array<{ outboundDepartureAt: string | null; outboundArrivalAt: string | null; inboundDepartureAt: string | null; inboundArrivalAt: string | null }> {
  const fs = (jsonObj(rawMeta)?.structuredSignals as { flightStructured?: { outbound?: Record<string, unknown> | null; inbound?: Record<string, unknown> | null } } | undefined)?.flightStructured
  const d = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)
  const o = fs?.outbound ?? null, i = fs?.inbound ?? null
  if (!o || !i || !d(o.arrivalDate) || !d(i.departureDate)) return []
  return [{ outboundDepartureAt: d(o.departureDate), outboundArrivalAt: d(o.arrivalDate), inboundDepartureAt: d(i.departureDate), inboundArrivalAt: d(i.arrivalDate) }]
}

export function planTripNights(p: FillProduct, raw: RawContent | null, dayHotelPatch: Record<number, string | undefined> = {}): { patch: { tripNights: number; tripDays: number } | null; basis?: string; evidence?: string; reason?: string } {
  if (p.tripNights != null) return { patch: null, reason: 'NOT_BLANK' }
  const rows = parseScheduleRows(p.schedule)
  const r = extractTripNightsFromSource({
    title: p.title,
    originalTitle: p.originalTitle ?? null,
    duration: p.duration ?? null,
    rawPeriod: raw && raw.product.tripNights != null && raw.product.tripDays != null ? { nights: raw.product.tripNights, days: raw.product.tripDays, source: "NCloud." + raw.source } : null,
    // 같은 실행에서 원문으로 채울 일차 호텔도 함께 본다(두 번째 실행에서 박 수가 새로 생기지 않게)
    // 일정 JSON 숙박: hotelText → 공급사 원문 일차(supplierOriginal.rawDay.hotels[] — 한진) → 같은 실행 채움
    scheduleHotels: rows.map((row, i) => ({ day: dayNo(row, i), hotel: typeof row.hotelText === 'string' && row.hotelText.trim() ? row.hotelText : rawDayHotels(row) ?? dayHotelPatch[dayNo(row, i)] ?? null })),
    itineraryHotels: p.itineraryDays.map((d) => ({ day: d.day, hotel: d.hotelText ?? null })),
    flights: [
      ...p.departures.map((d) => ({ outboundDepartureAt: d.outboundDepartureAt ?? null, outboundArrivalAt: d.outboundArrivalAt ?? null, inboundDepartureAt: d.inboundDepartureAt ?? null, inboundArrivalAt: d.inboundArrivalAt ?? null })),
      ...storedFlightStructured(p.rawMeta),
    ],
  })
  if (!r.ok) return { patch: null, reason: r.reason }
  // 일 수가 이미 있는데 다르면 쓰지 않는다(덮어쓰기 0)
  if (p.tripDays != null && p.tripDays !== r.days) return { patch: null, reason: 'DAYS_DIFFER' }
  return { patch: { tripNights: r.nights, tripDays: r.days }, basis: r.basis, evidence: r.evidence }
}

export function planFill(p: FillProduct, raw: RawContent | null, rawState: RawState, now: Date): FillPlan {
  const b = blankCells(p)
  const plan: FillPlan = { product: {}, days: {}, notFilled: [] }
  const rawReason: FillReason = rawState === 'none' ? 'NO_STORED_RAW' : rawState === 'no_adapter' ? 'NO_ADAPTER' : rawState === 'bad_shape' ? 'BAD_RAW_SHAPE' : 'NOT_IN_RAW'
  const miss = (cell: FillCell, reason: FillReason, days?: number[]) => plan.notFilled.push({ cell, reason, ...(days ? { days } : {}) })

  if (b.airline) {
    const a = carrierFromDepartures(p.departures, now) ?? raw?.product.airline ?? null
    if (a) plan.product.airline = a
    else miss('airline', rawState === 'ok' ? 'NOT_IN_RAW' : 'NO_STORED_RAW')
  }
  if (b.departureAirport) {
    const r = planDepartureAirport(p, raw)
    if (r.patch) Object.assign(plan.product, r.patch)
    else miss('departureAirport', r.reason)
  } else if (b.departureAirportLabel) {
    // REGRESSION-FREEZE[departure-airport-selfheal-fix-1211]: 태그·출발일 행만 있고 라벨이 빈 상품도 원문 공항으로 라벨을 채우고 태그를 그 값에 맞춘다 — manifest
    const r = planDepartureAirport(p, raw)
    if (r.patch) {
      plan.product.departureAirportLabel = r.patch.departureAirportLabel
      plan.product.localDepartureTag = alignLocalDepartureTagsToAirport(r.patch.departureAirportLabel, p.localDepartureTag ?? [])
    } else miss('departureAirport', r.reason)
  }
  const rp = raw?.product ?? {}
  if (b.included) (rp.includedText ? (plan.product.includedText = rp.includedText) : miss('included', rawReason))
  if (b.excluded) (rp.excludedText ? (plan.product.excludedText = rp.excludedText) : miss('excluded', rawReason))
  if (b.hotelSummary) (rp.hotelSummaryRaw ? (plan.product.hotelSummaryRaw = rp.hotelSummaryRaw) : miss('hotelSummary', rawReason))
  // 상품 칸 중 같은 원문에서 함께 읽히는 칸(한진 3개 때와 같은 칸) — 빈 칸일 때만
  if (!has(p.duration) && rp.duration) plan.product.duration = rp.duration
  if (p.shoppingCount == null && typeof rp.shoppingCount === 'number') plan.product.shoppingCount = rp.shoppingCount
  if (!has(p.shoppingItems) && rp.shoppingItems) plan.product.shoppingItems = rp.shoppingItems
  // fix-all-1212: 박·일(원문만), 선택관광·핵심 포인트(빈 칸일 때만, 원문 글자 그대로) — 등록 경로 공통
  if (optionalStructuredBlank(p.optionalToursStructured) && rp.optionalToursStructured) plan.product.optionalToursStructured = rp.optionalToursStructured
  if (!has(p.highlightPointsRaw) && !has(p.highlightPoints) && rp.highlightPointsRaw) plan.product.highlightPointsRaw = rp.highlightPointsRaw

  const byDay = new Map((raw?.days ?? []).map((d) => [d.day, d]))
  const missed: Record<'dayItems' | 'dayHotel' | 'dayMeal', number[]> = { dayItems: [], dayHotel: [], dayMeal: [] }
  const slot = (d: number): DayPatch => (plan.days[d] ??= {})
  for (const d of b.dayItems) {
    const r = byDay.get(d)
    if (r?.items?.length) slot(d).items = r.items
    else missed.dayItems.push(d)
  }
  for (const d of b.dayHotel) {
    const r = byDay.get(d)
    if (r?.hotelText) slot(d).hotelText = r.hotelText
    else missed.dayHotel.push(d)
  }
  for (const d of b.dayMeal) {
    const r = byDay.get(d)
    if (r && (r.breakfastText || r.lunchText || r.dinnerText)) {
      const s = slot(d)
      if (r.breakfastText) s.breakfastText = r.breakfastText
      if (r.lunchText) s.lunchText = r.lunchText
      if (r.dinnerText) s.dinnerText = r.dinnerText
    } else missed.dayMeal.push(d)
  }
  for (const k of ['dayItems', 'dayHotel', 'dayMeal'] as const) if (missed[k].length) miss(k, rawReason, missed[k])
  const tn = planTripNights(p, raw, Object.fromEntries(Object.entries(plan.days).map(([d, v]) => [Number(d), v.hotelText])))
  if (tn.patch) Object.assign(plan.product, tn.patch)
  return plan
}

// ---------------------------------------------------------------- 쓰기(빈 칸만)
export type ApplyCounts = { items: number; hotel: number; meal: number }

/** 일정 JSON 에 일차 패치를 넣는다 — 값이 이미 있는 칸은 건드리지 않는다 */
export function applyDayPatches(schedule: string | null | undefined, days: Record<number, DayPatch>, source: string): { json: string | null; counts: ApplyCounts } {
  const counts: ApplyCounts = { items: 0, hotel: 0, meal: 0 }
  const rows = parseScheduleRows(schedule)
  if (!rows.length) return { json: null, counts }
  rows.forEach((r, i) => {
    const pt = days[dayNo(r, i)]
    if (!pt) return
    if (pt.items?.length && itemsBlank(r)) {
      const so = (r.supplierOriginal && typeof r.supplierOriginal === 'object' ? r.supplierOriginal : { v: 1, source }) as Record<string, unknown>
      r.supplierOriginal = { ...so, items: pt.items } as Row['supplierOriginal']
      counts.items++
    }
    if (pt.hotelText && !has(r.hotelText)) {
      r.hotelText = pt.hotelText
      counts.hotel++
    }
    if (mealsBlank(r) && (pt.breakfastText || pt.lunchText || pt.dinnerText)) {
      if (pt.breakfastText) r.breakfastText = pt.breakfastText
      if (pt.lunchText) r.lunchText = pt.lunchText
      if (pt.dinnerText) r.dinnerText = pt.dinnerText
      counts.meal++
    }
  })
  const n = counts.items + counts.hotel + counts.meal
  return { json: n ? JSON.stringify(rows) : null, counts }
}

/** 방금 읽은 상품(fresh)의 빈 칸에만 계획을 적용한 쓰기 데이터 — 값이 생긴 칸은 건너뛴다 */
export function buildWriteData(fresh: FillProduct, plan: FillPlan, source: string): { data: Record<string, unknown>; cells: string[]; counts: ApplyCounts } {
  const data: Record<string, unknown> = {}
  const cells: string[] = []
  const pp = plan.product
  const put = (key: keyof ProductPatch, blank: boolean, cell: string) => {
    if (blank && pp[key] != null) {
      data[key] = pp[key]
      cells.push(cell)
    }
  }
  put('airline', !has(fresh.airline), 'airline')
  put('includedText', !has(fresh.includedText), 'included')
  put('excludedText', !has(fresh.excludedText), 'excluded')
  put('hotelSummaryRaw', !has(fresh.hotelSummaryText) && !has(fresh.hotelSummaryRaw), 'hotelSummary')
  put('duration', !has(fresh.duration), 'duration')
  put('shoppingCount', fresh.shoppingCount == null, 'shopping')
  put('shoppingItems', !has(fresh.shoppingItems), 'shopping')
  if (fresh.tripNights == null && pp.tripNights != null && pp.tripDays != null && (fresh.tripDays == null || fresh.tripDays === pp.tripDays)) {
    data.tripNights = pp.tripNights
    data.tripDays = pp.tripDays
    cells.push('tripNights')
  }
  put('optionalToursStructured', optionalStructuredBlank(fresh.optionalToursStructured), 'optionalTours')
  put('highlightPointsRaw', !has(fresh.highlightPointsRaw) && !has(fresh.highlightPoints), 'highlightPoints')
  if (blankCells(fresh).departureAirport && pp.departureAirportLabel) {
    data.departureAirportLabel = pp.departureAirportLabel
    if (pp.localDepartureTag?.length) data.localDepartureTag = pp.localDepartureTag
    cells.push('departureAirport')
  } else if (blankCells(fresh).departureAirportLabel && pp.departureAirportLabel && pp.localDepartureTag) {
    // 라벨만 빈 칸: 원문 공항 라벨 + 그 값에 맞춘 태그(인천·김포 → 태그 없음, 지방 → 그 지방 태그)
    data.departureAirportLabel = pp.departureAirportLabel
    data.localDepartureTag = pp.localDepartureTag
    cells.push('departureAirportLabel')
  }
  const ap = applyDayPatches(fresh.schedule, plan.days, source)
  if (ap.json) {
    data.schedule = ap.json
    if (ap.counts.items) cells.push('dayItems')
    if (ap.counts.hotel) cells.push('dayHotel')
    if (ap.counts.meal) cells.push('dayMeal')
  }
  return { data, cells: [...new Set(cells)], counts: ap.counts }
}

/** 쓰기 전 백업 — 바꿀 수 있는 칸의 현재 값만 */
export function backupCells(p: FillProduct): Record<string, unknown> {
  return {
    id: p.id,
    originSource: p.originSource,
    originCode: p.originCode,
    registrationStatus: p.registrationStatus,
    airline: p.airline ?? null,
    duration: p.duration ?? null,
    includedText: p.includedText ?? null,
    excludedText: p.excludedText ?? null,
    hotelSummaryRaw: p.hotelSummaryRaw ?? null,
    hotelSummaryText: p.hotelSummaryText ?? null,
    shoppingCount: p.shoppingCount ?? null,
    shoppingItems: p.shoppingItems ?? null,
    tripNights: p.tripNights ?? null,
    tripDays: p.tripDays ?? null,
    optionalToursStructured: p.optionalToursStructured ?? null,
    highlightPointsRaw: p.highlightPointsRaw ?? null,
    highlightPoints: p.highlightPoints ?? null,
    departureAirportLabel: p.departureAirportLabel ?? null,
    localDepartureTag: p.localDepartureTag ?? [],
    schedule: p.schedule ?? null,
  }
}

// ---------------------------------------------------------------- Gemini 대상(일정 요약·추천일정)
export function geminiTargets(p: FillProduct): { summaryDays: number; recommendDays: number; airtel: boolean } {
  const isFree = isAirHotelFitItineraryProduct({ productType: p.productType, listingKind: p.listingKind })
  const sched = parseScheduleRows(p.schedule) as unknown as DayTextScheduleRow[]
  const fit = p.fitDays ?? []
  const rows: DayTextScheduleRow[] = isFree && fit.length
    ? fit.map((d) => {
        const s = sched.find((r) => Number(r.day) === d.dayNumber)
        return { day: d.dayNumber, title: d.title, routeText: s?.routeText ?? null, description: d.summary, supplierOriginal: s?.supplierOriginal ?? null }
      })
    : sched
  const t = planDayTextTargets({ title: p.title, travelScope: p.travelScope, isFreeTravel: isFree, countryLabel: p.country, cityLabel: p.primaryDestination ?? p.destination, schedule: rows })
  return { summaryDays: t.filter((x) => x.kind === 'summary').length, recommendDays: t.filter((x) => x.kind === 'recommend').length, airtel: isFree }
}

// ---------------------------------------------------------------- 실행
export type ProductResult = {
  id: string
  src: string
  code: string
  group: StatusGroup
  rawState: RawState
  hasStoredRaw: boolean
  before: Blanks
  after: Blanks
  filledCells: string[]
  notFilled: FillPlan['notFilled']
  status: 'no_blank' | 'nothing_fillable' | 'dry_run' | 'written' | 'backup_failed' | 'write_conflict' | 'verify_mismatch' | 'error'
  error?: string
  gemini: { summaryDays: number; recommendDays: number; airtel: boolean }
  /** 채운 공개 상품 중 공개 상세 캐시가 쓰기 이전에 만들어져 화면에 안 보일 수 있는 것 */
  cacheStale: boolean
}

export type Supplier7Deps = {
  listProducts(): Promise<Array<{ id: string; originSource: string; originCode: string; registrationStatus: string | null }>>
  loadProduct(id: string): Promise<FillProduct | null>
  /** 공급사별 NCloud 원문 목록: 상품 코드 → 키(오래된 것 먼저) */
  listRaw(supplier: Supplier7): Promise<Map<string, string[]>>
  readRaw(key: string): Promise<unknown | null>
  /** 공급사별 원문 변환기가 있는지 */
  hasAdapter(supplier: Supplier7): boolean
  normalizeRaw(supplier: Supplier7, code: string, json: unknown): RawContent | null
  backup(productId: string, data: unknown): Promise<void>
  /** 일정 JSON 이 expectedSchedule 과 같을 때만 쓴다. 쓴 행 수(0 또는 1) */
  write(productId: string, expectedSchedule: string | null, data: Record<string, unknown>): Promise<number>
  now(): Date
}

const isSupplier7 = (s: string): s is Supplier7 => (SUPPLIER7 as readonly string[]).includes(s)

export async function processSupplier7Product(
  deps: Supplier7Deps,
  ref: { id: string; originSource: string; originCode: string; registrationStatus: string | null },
  rawIndex: Map<Supplier7, Map<string, string[]>>,
  opts: { dryRun?: boolean } = {},
): Promise<ProductResult | null> {
  const group = SUPPLIER7_STATUS_GROUP[ref.registrationStatus ?? '']
  if (!group || !isSupplier7(ref.originSource)) return null
  const sup = ref.originSource
  const p = await deps.loadProduct(ref.id)
  if (!p || p.travelScope !== 'overseas') return null
  const before = blankCells(p)
  const keys = rawIndex.get(sup)?.get(p.originCode) ?? []
  const base = { id: p.id, src: sup, code: p.originCode, group, hasStoredRaw: keys.length > 0, before }
  const finish = (r: Omit<ProductResult, 'id' | 'src' | 'code' | 'group' | 'hasStoredRaw' | 'before' | 'gemini'>, after: FillProduct): ProductResult => ({ ...base, ...r, gemini: geminiTargets(after) })
  const needsRaw = before.dayItems.length || before.dayHotel.length || before.dayMeal.length || before.included || before.excluded || before.hotelSummary
  let rawState: RawState = keys.length ? (deps.hasAdapter(sup) ? 'bad_shape' : 'no_adapter') : 'none'
  let raw: RawContent | null = null
  if (needsRaw && keys.length && deps.hasAdapter(sup)) {
    for (const k of [...keys].reverse().slice(0, 3)) {
      const j = await deps.readRaw(k).catch(() => null)
      const n = j == null ? null : deps.normalizeRaw(sup, p.originCode, j)
      if (n) {
        raw = n
        rawState = 'ok'
        break
      }
    }
  }
  const anyBlank = before.airline || before.departureAirport || before.departureAirportLabel || before.included || before.excluded || before.hotelSummary || before.dayItems.length || before.dayHotel.length || before.dayMeal.length
  if (!anyBlank) return finish({ rawState, after: before, filledCells: [], notFilled: [], status: 'no_blank', cacheStale: false }, p)
  const plan = planFill(p, raw, rawState, deps.now())
  const preview = buildWriteData(p, plan, raw?.source ?? sup)
  if (!preview.cells.length) return finish({ rawState, after: before, filledCells: [], notFilled: plan.notFilled, status: 'nothing_fillable', cacheStale: false }, p)
  if (opts.dryRun) return finish({ rawState, after: before, filledCells: preview.cells, notFilled: plan.notFilled, status: 'dry_run', cacheStale: false }, p)
  try {
    await deps.backup(p.id, backupCells(p))
  } catch (e) {
    return finish({ rawState, after: before, filledCells: [], notFilled: plan.notFilled, status: 'backup_failed', error: String(e instanceof Error ? e.message : e).slice(0, 200), cacheStale: false }, p)
  }
  // 일정 JSON 은 읽은 값과 같을 때만 쓴다. 다른 작업(일차 글 채우기)이 먼저 썼으면 다시 읽어 최대 3번 시도
  let cur: FillProduct = p
  let written: { cells: string[] } | null = null
  for (let attempt = 0; attempt < 3 && !written; attempt++) {
    const w = buildWriteData(cur, plan, raw?.source ?? sup)
    if (!w.cells.length) break
    const n = await deps.write(p.id, cur.schedule ?? null, w.data)
    if (n === 1) written = { cells: w.cells }
    else {
      const again = await deps.loadProduct(p.id)
      if (!again) break
      cur = again
    }
  }
  if (!written) return finish({ rawState, after: cur ? blankCells(cur) : before, filledCells: [], notFilled: plan.notFilled, status: 'write_conflict', cacheStale: false }, cur)
  // 쓴 뒤 다시 읽어 확인: 쓴 칸은 더 이상 비어 있으면 안 된다
  const post = await deps.loadProduct(p.id)
  if (!post) return finish({ rawState, after: before, filledCells: written.cells, notFilled: plan.notFilled, status: 'verify_mismatch', error: 'reload_failed', cacheStale: false }, p)
  const after = blankCells(post)
  const stillBlank = written.cells.filter((c) => {
    if (c === 'duration' || c === 'shopping') return false
    const av = (after as unknown as Record<string, boolean | number[]>)[c]
    const bv = (before as unknown as Record<string, boolean | number[]>)[c]
    if (Array.isArray(av)) return Array.isArray(bv) && bv.length > 0 && av.length >= bv.length
    return av === true
  })
  const cacheStale = group === 'pub' && !!post.publicDetailPayloadBuiltAt
  return finish(
    { rawState, after, filledCells: written.cells, notFilled: plan.notFilled, status: stillBlank.length ? 'verify_mismatch' : 'written', ...(stillBlank.length ? { error: `still_blank:${stillBlank.join(',')}` } : {}), cacheStale },
    post,
  )
}

export async function runSupplier7Fill(
  deps: Supplier7Deps,
  opts: { dryRun?: boolean; onProgress?: (results: ProductResult[], total: number) => Promise<unknown> } = {},
): Promise<{ results: ProductResult[]; table: Supplier7Table; errors: number }> {
  const refs = await deps.listProducts()
  const rawIndex = new Map<Supplier7, Map<string, string[]>>()
  for (const s of SUPPLIER7) rawIndex.set(s, await deps.listRaw(s).catch(() => new Map()))
  const results: ProductResult[] = []
  let errors = 0
  for (const ref of refs) {
    try {
      const r = await processSupplier7Product(deps, ref, rawIndex, { dryRun: opts.dryRun })
      if (r) results.push(r)
    } catch (e) {
      errors++
      const s = ref.originSource
      if (isSupplier7(s) && SUPPLIER7_STATUS_GROUP[ref.registrationStatus ?? '']) {
        const empty: Blanks = { dayItems: [], dayHotel: [], dayMeal: [], departureAirport: false, departureAirportLabel: false, airline: false, included: false, excluded: false, hotelSummary: false, days: 0 }
        results.push({ id: ref.id, src: s, code: ref.originCode, group: SUPPLIER7_STATUS_GROUP[ref.registrationStatus ?? '']!, rawState: 'none', hasStoredRaw: false, before: empty, after: empty, filledCells: [], notFilled: [], status: 'error', error: String(e instanceof Error ? e.message : e).slice(0, 200), gemini: { summaryDays: 0, recommendDays: 0, airtel: false }, cacheStale: false })
      }
    }
    if (opts.onProgress && results.length % 25 === 0) await opts.onProgress(results, refs.length).catch(() => undefined)
  }
  return { results, table: buildSupplier7Table(results), errors }
}

// ---------------------------------------------------------------- 결과 표
export type TableRow = {
  supplier: Supplier7
  label: string
  group: StatusGroup
  products: number
  hasStoredRaw: number
  /** 칸별: 빈 상품 수(앞→뒤), 일차 칸은 빈 일차 수도 */
  blank: Record<FillCell, { before: number; after: number; beforeDays?: number; afterDays?: number }>
  filled: Record<string, number>
  notFilled: Record<string, Record<string, number>>
  gemini: { summaryDays: number; summaryProducts: number; recommendDays: number; recommendProducts: number; airtelProducts: number }
  cacheStale: number
  status: Record<string, number>
}
export type Supplier7Table = { rows: TableRow[] }

const DAY_CELLS: ReadonlySet<string> = new Set(['dayItems', 'dayHotel', 'dayMeal'])

export function buildSupplier7Table(results: ProductResult[]): Supplier7Table {
  const rows: TableRow[] = []
  for (const sup of SUPPLIER7) {
    for (const group of ['pub', 'wait'] as const) {
      const rs = results.filter((r) => r.src === sup && r.group === group)
      if (!rs.length) continue
      const blank = Object.fromEntries(FILL_CELLS.map((c) => [c, { before: 0, after: 0, ...(DAY_CELLS.has(c) ? { beforeDays: 0, afterDays: 0 } : {}) }])) as TableRow['blank']
      const row: TableRow = { supplier: sup, label: SUPPLIER7_LABEL[sup], group, products: rs.length, hasStoredRaw: rs.filter((r) => r.hasStoredRaw).length, blank, filled: {}, notFilled: {}, gemini: { summaryDays: 0, summaryProducts: 0, recommendDays: 0, recommendProducts: 0, airtelProducts: 0 }, cacheStale: 0, status: {} }
      for (const r of rs) {
        for (const c of FILL_CELLS) {
          const b = r.before[c]
          const a = r.after[c]
          const bn = Array.isArray(b) ? b.length : b ? 1 : 0
          const an = Array.isArray(a) ? a.length : a ? 1 : 0
          if (bn) blank[c].before++
          if (an) blank[c].after++
          if (DAY_CELLS.has(c)) {
            blank[c].beforeDays = (blank[c].beforeDays ?? 0) + bn
            blank[c].afterDays = (blank[c].afterDays ?? 0) + an
          }
        }
        for (const c of r.filledCells) row.filled[c] = (row.filled[c] ?? 0) + 1
        for (const nf of r.notFilled) ((row.notFilled[nf.cell] ??= {})[nf.reason] = (row.notFilled[nf.cell]![nf.reason] ?? 0) + 1)
        if (r.gemini.summaryDays) {
          row.gemini.summaryDays += r.gemini.summaryDays
          row.gemini.summaryProducts++
        }
        if (r.gemini.recommendDays) {
          row.gemini.recommendDays += r.gemini.recommendDays
          row.gemini.recommendProducts++
        }
        if (r.gemini.airtel) row.gemini.airtelProducts++
        if (r.cacheStale) row.cacheStale++
        row.status[r.status] = (row.status[r.status] ?? 0) + 1
      }
      rows.push(row)
    }
  }
  return { rows }
}

export function renderSupplier7TableMd(t: Supplier7Table, meta: { runAt: string; dryRun?: boolean }): string {
  const L: string[] = [`# 7곳 빈 칸 채우기 결과 (${meta.runAt}${meta.dryRun ? ', 쓰기 없음(dry-run)' : ''})`, '']
  L.push('칸 = 빈 상품 수(앞→뒤). 일차 칸은 빈 상품 수[빈 일차 수]. 공급사 새 요청 0, 가격·title·스키마·삭제·캐시 비우기 0.', '')
  L.push('| 공급사 | 구분 | 상품 | 저장 원문 | 자세한 일정 항목 | 출발공항 | 항공사 | 포함 | 불포함 | 호텔 요약 | 일차 호텔 | 일차 식사 | 채운 칸(상품 수) | 못 채운 사유 | Gemini 일정요약 | Gemini 추천일정 | 캐시 오래됨 |')
  L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  const f = (r: TableRow, c: FillCell) => {
    const x = r.blank[c]
    return DAY_CELLS.has(c) ? `${x.before}→${x.after} [${x.beforeDays}→${x.afterDays}]` : `${x.before}→${x.after}`
  }
  for (const r of t.rows) {
    const filled = Object.entries(r.filled).map(([k, v]) => `${k} ${v}`).join(', ') || '-'
    const nf = Object.entries(r.notFilled).map(([c, m]) => `${c}: ${Object.entries(m).map(([k, v]) => `${k} ${v}`).join('/')}`).join('; ') || '-'
    L.push(`| ${r.label} | ${r.group === 'pub' ? '공개' : '등록대기'} | ${r.products} | ${r.hasStoredRaw} | ${f(r, 'dayItems')} | ${f(r, 'departureAirport')} | ${f(r, 'airline')} | ${f(r, 'included')} | ${f(r, 'excluded')} | ${f(r, 'hotelSummary')} | ${f(r, 'dayHotel')} | ${f(r, 'dayMeal')} | ${filled} | ${nf} | ${r.gemini.summaryDays}일/${r.gemini.summaryProducts}상품 | ${r.gemini.recommendDays}일/${r.gemini.recommendProducts}상품(에어텔 ${r.gemini.airtelProducts}) | ${r.cacheStale} |`)
  }
  return L.join('\n') + '\n'
}
