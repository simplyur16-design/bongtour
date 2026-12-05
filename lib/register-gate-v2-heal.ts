/**
 * Register gate v2 — departure/flight/caption/photo self-heal (순수 함수, 쓰기·네트워크 없음).
 * 검사: (1) 제목·태그 출발 도시 vs 항공 출발 공항
 *       (2) 가는편·오는편 시각이 뒤집히거나 복사된 경우
 *       (3) 오는편 출발 도시 vs 마지막 날 도시
 *       (4) 출발 도시가 방문지처럼 쓰인 캡션·요약(예: 청주시)
 *       (5) 일차 사진 장소 vs 그날 제목·동선 장소
 * 상품 원문(일정, flightStructured, PhotoPool Pixabay)으로 고칠 수 있으면 패치를 만들고,
 * 고칠 수 없으면 hold 사유 코드를 남긴다. DB 쓰기는 호출 쪽이 결정한다.
 * 이미 맞은 문구·사진은 손대지 않는다. 틀린 것만 고친다.
 * 빈 일차 사진 칸은 맞는 Pixabay/풀 사진으로 채우고, 없으면 그 상품만 hold(빈 칸 등록 불가).
 */
import { parseFlightSectionHanatour } from '@/lib/flight-parser-hanatour'
import { parseFlightSectionModetour } from '@/lib/flight-parser-modetour'
import { parseFlightSectionVerygoodtour } from '@/lib/flight-parser-verygoodtour'
import { parseFlightSectionYbtour } from '@/lib/flight-parser-ybtour'
import { parseFlightSectionHanjintour, parseHanjintourFlightsFromDays } from '@/lib/flight-parser-hanjintour'
import { isRegisterPendingPhotosReady, scheduleDayPhotoNotRequired } from '@/lib/register-pending-photos-ready'
import { sightMatchInText, sightProfile } from '@/lib/photo-autofill-sight'
import { firstMatchingScheduleSpotEn } from '@/lib/schedule-poi-regex-ssot'
import { buildPixabaySlotQueries, slotSearchAttempts, type SlotSearchQuery } from '@/lib/photo-slot-query-1204'
import { dayPhotoLabelMatchesDayPlan } from '@/lib/register-after-photo-1205'

export const GATE_V2_REASON = {
  departure_city_flight_mismatch: 'departure_city_flight_mismatch',
  departure_unverified: 'departure_unverified',
  flight_times_inconsistent: 'flight_times_inconsistent',
  return_city_flight_mismatch: 'return_city_flight_mismatch',
  departure_city_as_visited: 'departure_city_as_visited',
  day_photo_place_mismatch: 'day_photo_place_mismatch',
  heal_fix_unapplied: 'heal_fix_unapplied',
  missing_slug: 'missing_slug',
  missing_schedule: 'missing_schedule',
  missing_flights: 'missing_flights',
  missing_return_flight: 'missing_return_flight',
  photos_not_ready: 'photos_not_ready',
  ferry_departure: 'ferry_departure',
  overseas_departure_flights_separate: 'overseas_departure_flights_separate',
  domestic_day_trip: 'domestic_day_trip',
} as const

export type GateV2Reason = (typeof GATE_V2_REASON)[keyof typeof GATE_V2_REASON]

export const GATE_V2_REASON_KO: Record<GateV2Reason, string> = {
  departure_city_flight_mismatch: '제목·태그 출발 도시와 항공 출발 공항이 다름',
  departure_unverified: '항공 출발 공항이 확인되지 않음',
  flight_times_inconsistent: '가는편·오는편 시각이 복사되거나 불가능함',
  return_city_flight_mismatch: '오는편 출발 도시와 마지막 날 도시가 다름',
  departure_city_as_visited: '출발 도시가 방문지처럼 일정 문구에 쓰임',
  day_photo_place_mismatch: '일차 사진 장소가 그날 제목·동선과 안 맞음',
  heal_fix_unapplied: '자동 수정이 확인 적용되기 전까지 등록 보류',
  missing_slug: '상품 slug 없음',
  missing_schedule: '일정(schedule) 없음',
  missing_flights: '항공 정보 없음',
  missing_return_flight: '오는편 항공 정보 없음',
  photos_not_ready: 'photos_ready 가 아직 true 가 아님',
  ferry_departure: '선박·페리 출발(항공 패키지가 아님)',
  overseas_departure_flights_separate: '현지·해외 출발이거나 항공권 별도 판매',
  domestic_day_trip: '국내 당일 상품',
}

export type FlightLeg = {
  flightNo?: string | null
  departureDate?: string | null
  departureTime?: string | null
  arrivalDate?: string | null
  arrivalTime?: string | null
  departureAirport?: string | null
  arrivalAirport?: string | null
  departureAirportCode?: string | null
  arrivalAirportCode?: string | null
  durationText?: string | null
}

export type FlightStructured = {
  outbound?: FlightLeg | null
  inbound?: FlightLeg | null
  airlineName?: string | null
}

export type DayRow = {
  day?: number | null
  title?: string | null
  city?: string | null
  routeText?: string | null
  description?: string | null
  imageDisplayName?: string | null
  imageDisplayName2?: string | null
  supplierOriginal?: {
    items?: Array<{ text?: string | null; name?: string | null; label?: string | null }>
    [k: string]: unknown
  } | null
  imageKeyword?: string | null
  imageUrl?: string | null
  imagePhotographer?: string | null
  imageSourcePageUrl?: string | null
  imageSource?: Record<string, unknown> | string | null
}

export type PhotoPoolPixabayRow = {
  sourcePhotoId?: string | null
  attractionName?: string | null
  cityName?: string | null
  countryName?: string | null
  countryKey?: string | null
  filePath?: string | null
  photographer?: string | null
  sourceUrl?: string | null
  source?: string | null
}

export type GateV2Input = {
  slug?: string | null
  title: string | null
  destination?: string | null
  primaryDestination?: string | null
  localDepartureTag?: readonly string[] | string | null
  departureAirportLabel?: string | null
  schedule?: string | DayRow[] | null
  flightStructured?: FlightStructured | null
  rawMeta?: string | null
  routeSummary?: string | null
  cities?: string[] | null
  citiesCaption?: string | null
  itineraries?: Array<{ id?: number | string; day?: number | null; description?: string | null }> | null
  bgImageUrl?: string | null
  bgImageCityName?: string | null
  bgImagePlaceName?: string | null
  photoPool?: readonly PhotoPoolPixabayRow[] | null
  /** 상품 국가(한글명 또는 countryKey). 풀 매칭 시 국가 일치에 사용 */
  country?: string | null
  countryKey?: string | null
  /** true 일 때만 auto-fix 패치가 이미 DB에 적용된 것으로 보고 wouldRegister 를 허용 */
  fixesApplied?: boolean
  /** Product.registerPhotosReady. wouldRegister 하드 전제 */
  photosReady?: boolean | null
  /** 슬러그 발급에 쓰는 원본 공급사·상품 종류. 없으면 pkg-xx- 로 계획하고 워커가 공식 경로로 확정한다. */
  originSource?: string | null
  listingKind?: string | null
  productType?: string | null
  /** dry-run·계획용 이미 쓰인 slug. 워커는 generateProductSlug 유일성 확인을 쓴다. */
  usedSlugs?: readonly string[] | null
}

export type GateV2Fix = {
  field: string
  from: unknown
  to: unknown
  reason: GateV2Reason | 'destination_itinerary_mismatch'
  note: string
}

export type GateV2Hold = {
  reason: GateV2Reason | 'destination_itinerary_mismatch'
  detail: string
  autoFixed: boolean
}

export type GateV2Result = {
  holds: GateV2Hold[]
  fixes: GateV2Fix[]
  log: string[]
  patched: {
    title: string | null
    localDepartureTag: string[]
    destination: string | null
    primaryDestination: string | null
    days: DayRow[]
    flightStructured: FlightStructured | null
    routeSummary: string | null
    cities: string[] | null
    citiesCaption: string | null
    itineraries: Array<{ id?: number | string; day?: number | null; description?: string | null }>
    rawMeta: string | null
    bgImageUrl: string | null
    slug: string | null
    photosReady: boolean | null
    departureAirportLabel: string | null
  }
  /** true if after applying fixes there is no remaining hold */
  wouldRegister: boolean
  wouldAutoFix: boolean
  wouldHold: boolean
}

const LOCAL_DEP: Record<string, { codes: string[]; names: RegExp; ko: string[] }> = {
  busan: { codes: ['PUS'], names: /부산|김해|PUS|busan|gimhae/i, ko: ['부산', '김해'] },
  cheongju: { codes: ['CJJ'], names: /청주|CJJ|cheongju/i, ko: ['청주', '청주시'] },
  daegu: { codes: ['TAE'], names: /대구|TAE|daegu/i, ko: ['대구'] },
  jeju: { codes: ['CJU'], names: /제주|CJU|jeju/i, ko: ['제주', '제주시'] },
  muan: { codes: ['MWX'], names: /무안|MWX|muan/i, ko: ['무안'] },
  yangyang: { codes: ['YNY'], names: /양양|YNY|yangyang/i, ko: ['양양'] },
  gwangju: { codes: ['KWJ'], names: /광주|KWJ|gwangju/i, ko: ['광주'] },
}

const SEOUL_HUB = { codes: ['ICN', 'GMP', 'SEL'], names: /인천|김포|ICN|GMP|서울/i, ko: ['인천', '김포'] }

/** 잘 구별되는 도시 별칭 — 서로 다른 키는 불일치로 본다 */
const CITY_ALIASES: Record<string, string[]> = {
  madrid: ['마드리드', 'madrid', 'mad', '마드리드바ajas', '아도르포수아레스마드리드'],
  barcelona: ['바르셀로나', 'barcelona', 'bcn'],
  seville: ['세비야', 'seville', 'sevilla'],
  granada: ['그라나다', 'granada'],
  ronda: ['론다', 'ronda'],
  montserrat: ['몬세라트', 'montserrat'],
  lisbon: ['리스본', '리스보아', 'lisbon', 'lisboa', 'lis'],
  porto: ['포르투', 'porto', 'opo'],
  danang: ['다낭', 'danang', 'da nang', 'dad'],
  hoian: ['호이안', 'hoi an', 'hoian', '내원교', 'japanese covered bridge'],
  linhung: ['영응사', '손짜', 'linh ung', 'linhung', 'lady buddha', '관음상', '관음'],
  mykhe: ['미케', '미케비치', 'my khe', 'mykhe', 'my khe beach'],
  marble: ['마블마운틴', '오행산', 'marble mountains', 'ngu hanh son', 'marble mountain'],
  banahills: ['바나힐', '바나 힐', 'ba na hills', 'banahills', 'sun world'],
  cathedral: ['대성당', '핑크성당', 'cathedral', 'pink church'],
  goldenbridge: ['황금다리', 'golden bridge', '바나힐다리'],
  hanoi: ['하노이', 'hanoi', 'han'],
  halong: ['하롱', '하롱베이', 'halong', 'ha long'],
  hochiminh: ['호치민', '호찌민', '사이공', 'hochiminh', 'ho chi minh', 'sgn', 'sgn'],
  clark: ['클락', 'clark', 'crk'],
  boracay: ['보라카이', 'boracay'],
  incheon: ['인천', '인천국제공항', 'icn'],
  gimpo: ['김포', '김포공항', 'gmp'],
  busan: ['부산', '부산시', '김해', '김해공항', '부산공항', 'busan', 'gimhae', 'pus'],
  cheongju: ['청주', '청주시', '청주공항', '청주국제공항', 'cheongju', 'cheongju airport', 'cheongju international', 'cjj'],
  daegu: ['대구', '대구시', '대구공항', '대구국제공항', 'daegu', 'tae'],
  jeju: ['제주', '제주시', '제주공항', '제주국제공항', 'jeju', 'cju'],
  muan: ['무안', '무안공항', '무안국제공항', 'muan', 'mwx'],
  yangyang: ['양양', '양양공항', '양양국제공항', 'yangyang', 'yny'],
  gwangju: ['광주', '광주공항', 'gwangju', 'kwj'],
  // 문과장 2255 오탐 표본의 검증된 한영 장소 별칭만 (추측 추가 금지)
  sounkyo: ['소운쿄', 'sounkyo'],
  vinpearl: ['빈펄', '빈펄사파리', 'vinpearl', 'vinpearlsafari'],
  sydney: ['시드니', 'sydney', 'syd'],
  // 파일명·캡션이 홍콩 할리우드로드인데 출처 URL이 LA 할리우드 사인인 경우를 가리기 위함 (vg-0135)
  losangeles: ['로스앤젤레스', 'los angeles', 'hollywood sign', 'hollywood hills', 'la los angeles', 'california hollywood'],
  // 도시명 제목 vs 같은 도시 랜드마크 판별용 (표본 (C))
  singapore: ['싱가포르', 'singapore', 'sg'],
  siemreap: ['씨엠립', 'siem reap', 'siemreap'],
  hongkong: ['홍콩', 'hong kong', 'hongkong', 'hk'],
  dubai: ['두바이', 'dubai'],
}

function norm(s: string | null | undefined): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\s\-_,.·()[\]#]/g, '')
}

function tagList(v: GateV2Input['localDepartureTag']): string[] {
  if (Array.isArray(v)) return v.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
  if (typeof v === 'string' && v.trim()) {
    try {
      const p = JSON.parse(v)
      if (Array.isArray(p)) return p.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
    } catch {
      /* raw */
    }
    // Postgres text[] literal from SQL dumps: {busan} / {busan,daegu} / {}
    const pg = v.trim().match(/^\{(.*)\}$/)
    if (pg) {
      const inner = pg[1].trim()
      if (!inner) return []
      return inner
        .split(',')
        .map((t) => t.trim().replace(/^"|"$/g, '').toLowerCase())
        .filter(Boolean)
    }
    return v.split(/[,|]/).map((t) => t.trim().toLowerCase()).filter(Boolean)
  }
  return []
}

function parseDays(schedule: GateV2Input['schedule']): DayRow[] {
  if (!schedule) return []
  if (Array.isArray(schedule)) return schedule
  try {
    const v = JSON.parse(schedule)
    return Array.isArray(v) ? (v as DayRow[]) : []
  } catch {
    return []
  }
}

const DEP_SI_RE = /청주시|부산시|대구시|제주시/
const VISIT_SENTENCE_RE = /이어서\s*(청주|부산|대구|제주)시?도\s*방문합니다\.?\s*/g

function depLabelFromText(text: string): string | null {
  if (/청주/.test(text)) return '청주'
  if (/부산/.test(text)) return '부산'
  if (/대구/.test(text)) return '대구'
  if (/제주/.test(text)) return '제주'
  return null
}

function rewriteDepRouteText(text: string, depLabel: string): string {
  const si = `${depLabel}시`
  return text
    .replace(VISIT_SENTENCE_RE, '')
    .replace(new RegExp(`([^\\s·\\-–—]+)(\\s*[·\\-–—]\\s*)${si}`, 'g'), `$1 → ${depLabel}`)
    .replace(new RegExp(`${si}(\\s*[·\\-–—]\\s*)`, 'g'), `${depLabel} → `)
}

function rewriteStandaloneDepSi(text: string, depLabel: string, destCity: string, asPhoto: boolean): string {
  const si = `${depLabel}시`
  const trimmed = text.trim()
  if (trimmed === si || trimmed === depLabel && asPhoto) return destCity
  return text.replace(new RegExp(si, 'g'), asPhoto ? destCity : depLabel)
}

function rewriteSupplierItems(
  items: Array<{ text?: string | null; name?: string | null; label?: string | null }>,
  depLabel: string,
  destCity: string,
  role: 'outbound' | 'return' | 'other',
): typeof items {
  const si = `${depLabel}시`
  return items.map((it, idx) => {
    const t = String(it.text ?? '')
    if (!t) return it
    if (t === si || t === depLabel && role === 'outbound' && idx === 0) {
      const next = role === 'return' || (role !== 'outbound' && idx === items.length - 1) ? depLabel : `${depLabel} 출발`
      return { ...it, text: next }
    }
    return { ...it, text: rewriteStandaloneDepSi(rewriteDepRouteText(t, depLabel), depLabel, destCity, false) }
  })
}

function dropDepSiFromCities(cities: string[], depLabel: string): string[] {
  const si = `${depLabel}시`
  return cities.filter((c) => c !== si)
}

function rewriteRouteSummary(text: string, depLabel: string): string {
  const si = `${depLabel}시`
  return rewriteDepRouteText(text, depLabel)
    .replace(new RegExp(`^${si}\\s*→\\s*`), '')
    .replace(new RegExp(`${si}`, 'g'), depLabel)
}

type RouteCityFields = {
  routeSummary: string | null
  cities: string[] | null
  citiesCaption: string | null
  rawMetaObj: Record<string, unknown> | null
}

function extractRouteCityFields(input: GateV2Input): RouteCityFields {
  let routeSummary = input.routeSummary ?? null
  let cities = input.cities ?? null
  let citiesCaption = input.citiesCaption ?? null
  let rawMetaObj: Record<string, unknown> | null = null
  if (input.rawMeta) {
    try {
      const v = JSON.parse(input.rawMeta) as unknown
      if (v && typeof v === 'object') rawMetaObj = v as Record<string, unknown>
    } catch {
      rawMetaObj = null
    }
  }
  const pick = (obj: unknown) => {
    if (!obj || typeof obj !== 'object') return
    const rec = obj as Record<string, unknown>
    if (typeof rec.routeSummary === 'string' && routeSummary == null) routeSummary = rec.routeSummary
    if (Array.isArray(rec.cities) && cities == null) cities = rec.cities.map((c) => String(c))
    if (typeof rec.citiesCaption === 'string' && citiesCaption == null) citiesCaption = rec.citiesCaption
  }
  if (rawMetaObj) {
    pick(rawMetaObj)
    for (const v of Object.values(rawMetaObj)) pick(v)
  }
  return { routeSummary, cities, citiesCaption, rawMetaObj }
}

function patchRouteFieldsInObj(obj: Record<string, unknown>, routeSummary: string | null, cities: string[] | null, citiesCaption: string | null): void {
  if ('routeSummary' in obj && routeSummary != null) obj.routeSummary = routeSummary
  if ('cities' in obj && cities != null) obj.cities = cities
  if ('citiesCaption' in obj && citiesCaption != null) obj.citiesCaption = citiesCaption
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      patchRouteFieldsInObj(v as Record<string, unknown>, routeSummary, cities, citiesCaption)
    }
  }
}


function flightLegsHaveData(flight: FlightStructured | null | undefined): boolean {
  const legs = [flight?.outbound, flight?.inbound]
  return legs.some((leg) =>
    !!(leg && (leg.departureAirport || leg.arrivalAirport || leg.flightNo || (leg.departureTime && leg.departureDate))),
  )
}

function asFlightStructured(v: unknown): FlightStructured | null {
  if (!v || typeof v !== 'object') return null
  const f = v as FlightStructured
  return f.outbound || f.inbound ? f : null
}

/** 저장된 flightRaw 를 기존 공급사 파서로 다시 읽는다. 새 크롤링 인프라는 쓰지 않는다. */
export function parseSupplierFlightRaw(raw: string): FlightStructured | null {
  const text = raw.trim()
  if (!text) return null
  const parsers = [
    parseFlightSectionHanatour,
    parseFlightSectionModetour,
    parseFlightSectionVerygoodtour,
    parseFlightSectionYbtour,
  ]
  for (const parse of parsers) {
    try {
      const got = asFlightStructured(parse(text, text))
      if (got && flightLegsHaveData(got)) return got
    } catch {
      /* 다음 파서 */
    }
  }
  return null
}

function flightFromStructuredSignals(ss: Record<string, unknown>): FlightStructured | null {
  const structured = asFlightStructured(ss.flightStructured)
  if (structured && flightLegsHaveData(structured)) return structured
  const raw = typeof ss.flightRaw === 'string' ? ss.flightRaw : ''
  const parsed = raw.trim() ? parseSupplierFlightRaw(raw) : null
  if (parsed && flightLegsHaveData(parsed)) return parsed
  const outNo = ss.outboundFlightNo != null && String(ss.outboundFlightNo).trim() ? String(ss.outboundFlightNo).trim() : null
  const inNo = ss.inboundFlightNo != null && String(ss.inboundFlightNo).trim() ? String(ss.inboundFlightNo).trim() : null
  const airline = typeof ss.airlineName === 'string' ? ss.airlineName : null
  if (outNo || inNo) {
    return {
      airlineName: airline,
      outbound: outNo ? { flightNo: outNo } : null,
      inbound: inNo ? { flightNo: inNo } : null,
    }
  }
  return structured
}

export function parseFlightStructured(
  flight: FlightStructured | null | undefined,
  rawMeta?: string | null,
): FlightStructured | null {
  if (flight && flightLegsHaveData(flight)) return flight
  if (!rawMeta) return flight ?? null
  try {
    const v = JSON.parse(rawMeta) as { structuredSignals?: Record<string, unknown> }
    const fromSignals = v?.structuredSignals ? flightFromStructuredSignals(v.structuredSignals) : null
    if (fromSignals && flightLegsHaveData(fromSignals)) return fromSignals
  } catch {
    /* rawMeta 가 JSON 이 아니면 아래 원문 파싱 */
  }
  const parsed = parseSupplierFlightRaw(rawMeta)
  return parsed ?? flight ?? null
}


/** 항공 구간 필드의 한국 공항명·코드를 IATA 로 정규화한다. 일정 본문 추론은 하지 않는다. */
export function normalizeKrDepartureAirport(
  name: string | null | undefined,
  code: string | null | undefined,
): { name: string | null; code: string | null } {
  const c = String(code ?? '').trim().toUpperCase()
  const n = String(name ?? '').replace(/\s+/g, '')
  const byCode: Record<string, string> = {
    ICN: '인천국제공항',
    GMP: '김포국제공항',
    PUS: '김해국제공항',
    TAE: '대구국제공항',
    CJJ: '청주국제공항',
    CJU: '제주국제공항',
    MWX: '무안국제공항',
    YNY: '양양국제공항',
    KWJ: '광주공항',
  }
  if (c && byCode[c]) return { name: name?.trim() || byCode[c], code: c }
  const byName: Array<{ re: RegExp; code: string; label: string }> = [
    { re: /인천국제공항|인천공항/, code: 'ICN', label: '인천국제공항' },
    { re: /^인천$/, code: 'ICN', label: '인천' },
    { re: /김포국제공항|김포공항|^김포$/, code: 'GMP', label: '김포국제공항' },
    { re: /김해국제공항|김해공항|부산공항|^부산$|^김해$/, code: 'PUS', label: '김해국제공항' },
    { re: /청주국제공항|청주공항|^청주$/, code: 'CJJ', label: '청주국제공항' },
    { re: /대구국제공항|대구공항|^대구$/, code: 'TAE', label: '대구국제공항' },
    { re: /제주국제공항|제주공항|^제주$/, code: 'CJU', label: '제주국제공항' },
    { re: /무안/, code: 'MWX', label: '무안국제공항' },
    { re: /양양/, code: 'YNY', label: '양양국제공항' },
    { re: /광주공항|^광주$/, code: 'KWJ', label: '광주공항' },
  ]
  for (const row of byName) {
    if (row.re.test(n) || row.re.test(String(name ?? ''))) {
      return { name: name?.trim() || row.label, code: row.code }
    }
  }
  return { name: name?.trim() || null, code: c || null }
}

/** 출국 구간이 ICN/GMP 임이 공항 코드(또는 그로 정규화되는 공항명)로 확인된 때에만 true. */
export function isVerifiedIcnGmpDeparture(leg: { departureAirport?: string | null; departureAirportCode?: string | null } | null | undefined): boolean {
  if (!leg) return false
  const normed = normalizeKrDepartureAirport(leg.departureAirport, leg.departureAirportCode)
  return normed.code === 'ICN' || normed.code === 'GMP'
}

/**
 * 국내 KTX/SRT 로 인천·김포 공항에 가는 것이 원문에 명시된 경우만 true.
 * 제목의 '고속열차'만, 또는 장가계 등 현지 고속철은 해당하지 않는다 (사장님 00:53).
 */
export function isDomesticKoreanKtxSrtToHub(text: string | null | undefined): boolean {
  const t = String(text ?? '')
  if (!t.trim()) return false
  const hub = /인천공항|인천국제공항|김포공항|김포국제공항/
  const station = /오송|천안아산|대전역|대전\s*역/
  const ktx = /KTX|SRT/
  if (ktx.test(t) && (hub.test(t) || /공항\s*이동/.test(t) || station.test(t))) return true
  if (/(?:고속열차|고속철도).{0,40}(?:인천공항|인천국제공항|김포공항|김포국제공항)/.test(t)) return true
  if (/(?:인천공항|인천국제공항|김포공항|김포국제공항).{0,40}(?:고속열차|고속철도|KTX|SRT)/.test(t)) return true
  return false
}

function healSourceText(input: {
  title?: string | null
  routeSummary?: string | null
  citiesCaption?: string | null
  itineraries?: Array<{ description?: string | null }> | null
}, days: Array<{ title?: unknown; routeText?: unknown; description?: unknown; descriptions?: unknown }>): string {
  const parts: string[] = [String(input.title ?? ''), String(input.routeSummary ?? ''), String(input.citiesCaption ?? '')]
  for (const d of days) {
    if (typeof d.title === 'string') parts.push(d.title)
    if (typeof d.routeText === 'string') parts.push(d.routeText)
    if (typeof d.description === 'string') parts.push(d.description)
    if (Array.isArray(d.descriptions)) parts.push(...d.descriptions.filter((x): x is string => typeof x === 'string'))
  }
  for (const it of input.itineraries ?? []) {
    if (typeof it.description === 'string') parts.push(it.description)
  }
  return parts.filter(Boolean).join('\n')
}

function declaredLocalTags(title: string | null, tags: string[], label: string | null): string[] {
  const out = new Set<string>(tags.filter((t) => t in LOCAL_DEP))
  const t = String(title ?? '')
  const labelN = String(label ?? '').toLowerCase()
  for (const [key, conf] of Object.entries(LOCAL_DEP)) {
    const titleHit =
      new RegExp(`\\[?${conf.ko[0]}출발\\]?`).test(t) ||
      (key === 'cheongju' && /\[청주\]/.test(t))
    if (titleHit || conf.names.test(labelN) || conf.codes.includes(labelN.toUpperCase())) out.add(key)
  }
  return [...out]
}

function airportKeys(airport: string | null | undefined, code: string | null | undefined): Set<string> {
  const keys = new Set<string>()
  const blob = `${airport ?? ''} ${code ?? ''}`
  const n = norm(blob)
  const rawCode = String(code ?? '').toUpperCase()
  for (const [key, aliases] of Object.entries(CITY_ALIASES)) {
    if (aliases.some((a) => n.includes(norm(a)))) keys.add(key)
  }
  for (const [key, conf] of Object.entries(LOCAL_DEP)) {
    if (conf.codes.includes(rawCode) || conf.names.test(blob)) keys.add(key)
  }
  if (SEOUL_HUB.codes.includes(rawCode) || SEOUL_HUB.names.test(blob)) keys.add('incheon')
  return keys
}

// REGRESSION-FREEZE[register-after-photo-1205]: 3글자 이하 영문 별칭(공항 코드 han·mad·sg·opo 등)은 낱말 단위로만 — 'zhangjiajie' 안의 han 을 하노이로 읽어
// 장가계 사진 전부를 '다른 나라 사진'으로 막던 오탐(2026-12-05) 교정 — manifest
const SHORT_LATIN_ALIAS_RE = /^[a-z]{1,3}$/
export function textCityKeys(text: string | null | undefined): Set<string> {
  const n = norm(text)
  const keys = new Set<string>()
  if (!n) return keys
  let tokens: Set<string> | null = null
  const tokenSet = () => (tokens ??= new Set(String(text ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)))
  for (const [key, aliases] of Object.entries(CITY_ALIASES)) {
    if (aliases.some((a) => (SHORT_LATIN_ALIAS_RE.test(a) ? tokenSet().has(a) : n.includes(norm(a))))) keys.add(key)
  }
  return keys
}

function parseDateTime(date?: string | null, time?: string | null): Date | null {
  const d = String(date ?? '').trim()
  const t = String(time ?? '').trim()
  if (!d || !t) return null
  const iso = `${d}T${t.length === 5 ? `${t}:00` : t}`
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? new Date(ms) : null
}

function elapsedHours(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / 3_600_000
}

/** 알려진 공항·도시 대략 좌표. 구간 거리로 경과 시간 상한을 잡을 때만 쓴다. */
const LEG_COORDS: Record<string, [number, number]> = {
  incheon: [37.46, 126.44],
  gimpo: [37.56, 126.8],
  busan: [35.18, 128.94],
  cheongju: [36.72, 127.5],
  daegu: [35.89, 128.66],
  jeju: [33.51, 126.49],
  muan: [34.99, 126.38],
  yangyang: [38.06, 128.67],
  gwangju: [35.13, 126.81],
  clark: [15.19, 120.56],
  boracay: [11.92, 121.95],
  danang: [16.04, 108.2],
  hanoi: [21.22, 105.81],
  hochiminh: [10.82, 106.65],
  madrid: [40.47, -3.56],
  barcelona: [41.3, 2.08],
  lisbon: [38.77, -9.13],
  porto: [41.24, -8.68],
  sydney: [-33.95, 151.18],
  singapore: [1.36, 103.99],
  hongkong: [22.31, 113.91],
  dubai: [25.25, 55.36],
}

function haversineKm(a: [number, number], b: [number, number]): number {
  const rad = (x: number) => (x * Math.PI) / 180
  const dLat = rad(b[0] - a[0])
  const dLon = rad(b[1] - a[1])
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(s)))
}

function coordForKeys(keys: Iterable<string>): [number, number] | null {
  for (const k of keys) {
    const c = LEG_COORDS[k]
    if (c) return c
  }
  return null
}

/**
 * 한 구간(가는편·오는편 각각 dep→arr 한 쌍)의 경과 시간 상한.
 * 직항 추정(대권거리/750km/h + 2시간 지상)에 한 번 경유 여유 8시간을 더하고,
 * 시계·날짜 파싱 흔들림을 위해 하한 10시간. 옛 일률 36시간은 ICN 20:45 → 클락
 * 다음날 23:50(27시간, 직항은 약 4시간) 같은 오류를 놓쳤다. 공항을 모르면
 * 18시간(현존 최장 직항보다 짧지 않으면서 27시간 오류는 잡힘).
 */
export function maxPlausibleLegHours(leg: FlightLeg | null | undefined): number {
  if (!leg) return 18
  const dep = coordForKeys(airportKeys(leg.departureAirport, leg.departureAirportCode))
  const arr = coordForKeys(airportKeys(leg.arrivalAirport, leg.arrivalAirportCode))
  if (!dep || !arr) return 18
  const direct = haversineKm(dep, arr) / 750 + 2
  return Math.max(10, direct + 8)
}

function sightText(day: DayRow): string {
  const src = day.imageSource && typeof day.imageSource === 'object' ? day.imageSource : {}
  const sight = typeof src.sight === 'string' ? src.sight : ''
  // 파일명만 쓴다. 전체 URL 의 photo-pool 경로가 porto/opo 등에 오탐된다.
  return [day.imageDisplayName, day.imageKeyword, sight, fileNameFromUrl(String(day.imageUrl ?? ''))].filter(Boolean).join(' ')
}

function dayPlaceText(day: DayRow): string {
  return [day.title, day.city, day.routeText, day.description].filter(Boolean).join(' ')
}

function pixabayOnly(pool: readonly PhotoPoolPixabayRow[] | null | undefined): PhotoPoolPixabayRow[] {
  return (pool ?? []).filter((p) => /pixabay/i.test(String(p.source ?? 'Pixabay')))
}

const KR_DEP_KEYS = new Set(['seoul', 'incheon', 'gimpo', 'busan', 'cheongju', 'daegu', 'jeju', 'muan', 'yangyang', 'gwangju'])

/** Destination cities from a title or destination field, excluding Korean departure airports. */
function destinationTravelKeys(text: string): Set<string> {
  return new Set([...textCityKeys(text)].filter((k) => !KR_DEP_KEYS.has(k)))
}


const BLOCKED_POOL_IDS = new Set(['pb-4567909'])

const COUNTRY_NORM: Record<string, string> = {
  베트남: 'vn', vietnam: 'vn', vn: 'vn', vie: 'vn',
  필리핀: 'ph', philippines: 'ph', ph: 'ph', php: 'ph',
  스페인: 'es', spain: 'es', es: 'es', españa: 'es', espana: 'es',
  포르투갈: 'pt', portugal: 'pt', pt: 'pt',
  이탈리아: 'it', italy: 'it', it: 'it',
  그리스: 'gr', greece: 'gr', gr: 'gr',
  브루나이: 'bn', brunei: 'bn', bn: 'bn',
  태국: 'th', thailand: 'th', th: 'th',
  일본: 'jp', japan: 'jp', jp: 'jp',
  중국: 'cn', china: 'cn', cn: 'cn',
  대만: 'tw', taiwan: 'tw', tw: 'tw',
  홍콩: 'hk', hongkong: 'hk', hk: 'hk',
  싱가포르: 'sg', singapore: 'sg', sg: 'sg',
  말레이시아: 'my', malaysia: 'my', my: 'my',
  인도네시아: 'id', indonesia: 'id', id: 'id',
  미국: 'us', usa: 'us', us: 'us',
  한국: 'kr', korea: 'kr', kr: 'kr', 대한민국: 'kr',
  프랑스: 'fr', france: 'fr', fr: 'fr',
  영국: 'gb', uk: 'gb', 'unitedkingdom': 'gb', gb: 'gb',
  독일: 'de', germany: 'de', de: 'de',
  오스트리아: 'at', austria: 'at', at: 'at',
  체코: 'cz', czech: 'cz', cz: 'cz',
  스위스: 'ch', switzerland: 'ch', ch: 'ch',
  호주: 'au', australia: 'au', au: 'au',
  괌: 'gu', guam: 'gu', gu: 'gu',
}

const CITY_COUNTRY: Record<string, string> = {
  danang: 'vn', hoian: 'vn', linhung: 'vn', mykhe: 'vn', marble: 'vn', banahills: 'vn',
  cathedral: 'vn', goldenbridge: 'vn', hanoi: 'vn', halong: 'vn', hochiminh: 'vn',
  clark: 'ph', boracay: 'ph',
  sydney: 'au', singapore: 'sg', siemreap: 'kh', hongkong: 'hk', dubai: 'ae',
  losangeles: 'us',
  sounkyo: 'jp', vinpearl: 'vn',
  madrid: 'es', barcelona: 'es', seville: 'es', granada: 'es', ronda: 'es',
  lisbon: 'pt', porto: 'pt',
  athens: 'gr',
  brunei: 'bn',
  vatican: 'it',
}

function normCountry(s: string | null | undefined): string | null {
  const raw = String(s ?? '').trim()
  if (!raw) return null
  const n = norm(raw)
  return COUNTRY_NORM[n] ?? COUNTRY_NORM[raw.toLowerCase()] ?? null
}

function countryFromText(text: string): string | null {
  const direct = normCountry(text)
  if (direct) return direct
  for (const k of textCityKeys(text)) {
    if (CITY_COUNTRY[k]) return CITY_COUNTRY[k]
    if (COUNTRY_NORM[k]) return COUNTRY_NORM[k]
  }
  return null
}

export type FindPoolPhotoOpts = {
  country?: string | null
  destText?: string | null
  slotPlaceText?: string | null
  excludeUrls?: Set<string>
  minScore?: number
  /** 대표 사진처럼 목적지 도시만으로도 매칭을 허용. 일차 슬롯은 false */
  allowCityOnly?: boolean
}

export function findPoolPhoto(
  pool: readonly PhotoPoolPixabayRow[],
  query: string,
  opts?: FindPoolPhotoOpts,
): PhotoPoolPixabayRow | null {
  const q = norm(query)
  if (q.length < 2) return null
  const wantCountry =
    normCountry(opts?.country ?? '') ||
    countryFromText(String(opts?.destText ?? '')) ||
    countryFromText(query)
  const destKeys = textCityKeys(String(opts?.destText ?? ''))
  const slotKeys = new Set([...textCityKeys(String(opts?.slotPlaceText ?? query)), ...textCityKeys(query)])
  const specific = [...slotKeys].filter((k) => !destKeys.has(k) && !KR_DEP_KEYS.has(k))
  if (specific.length === 0 && !opts?.allowCityOnly) return null
  const pix = pixabayOnly(pool)
  const scored = pix
    .map((p) => {
      const id = String(p.sourcePhotoId ?? '')
      if (id && BLOCKED_POOL_IDS.has(id)) return { p, score: 0 }
      const path = String(p.filePath ?? '')
      if (opts?.excludeUrls?.has(path)) return { p, score: 0 }
      const hay = `${p.attractionName ?? ''} ${p.cityName ?? ''} ${p.countryName ?? ''} ${fileNameFromUrl(path)}`
      const rowCountry =
        normCountry(p.countryName) ||
        normCountry(p.countryKey) ||
        countryFromText(hay)
      if (wantCountry && rowCountry && wantCountry !== rowCountry) return { p, score: 0 }
      if (wantCountry && !rowCountry) return { p, score: 0 }
      const rowKeys = textCityKeys(hay)
      const foreignCity = [...rowKeys].filter(
        (k) => CITY_COUNTRY[k] && !destKeys.has(k) && !slotKeys.has(k) && !KR_DEP_KEYS.has(k),
      )
      if (foreignCity.length > 0) return { p, score: 0 }
      if (specific.length > 0 && !specific.some((k) => rowKeys.has(k))) return { p, score: 0 }
      if (specific.length === 0 && opts?.allowCityOnly) {
        const cityHit = [...slotKeys].some((k) => !KR_DEP_KEYS.has(k) && rowKeys.has(k))
        if (!cityHit) return { p, score: 0 }
      }
      const hayN = norm(`${p.attractionName ?? ''} ${p.cityName ?? ''}`)
      let score = 0
      if (hayN && q && (hayN.includes(q) || q.includes(hayN))) score += 5
      for (const tok of query.split(/[\s·,/()]+/).filter((t) => t.length >= 2)) {
        if (hayN.includes(norm(tok))) score += 2
      }
      const overlap = [...(specific.length > 0 ? specific : slotKeys)].filter((k) => rowKeys.has(k) && !KR_DEP_KEYS.has(k))
      if (overlap.length > 0) score += 6
      return { p, score }
    })
    .filter((x) => x.score >= (opts?.minScore ?? 4))
    .sort((a, b) => b.score - a.score)
  return scored[0]?.p ?? null
}

/** Strip stock-photo source tokens so "PhotoPool" never matches porto/opo, pexels, etc. */
function sanitizeFilenamePlace(text: string): string {
  return String(text ?? '').replace(/photo[-_ ]?pool|pixabay|pexels|unsplash|wikimedia/gi, ' ')
}

function fileNameFromUrl(url: string): string {
  const tail = (url.split('/').pop() ?? '').split('?')[0]
  let decoded = tail
  try {
    decoded = decodeURIComponent(tail)
  } catch {
    decoded = tail
  }
  return sanitizeFilenamePlace(decoded)
}

/** 캡션·키워드가 실제 사진(파일명)과 다른지. 동선에 그 장소가 있는지는 보지 않는다. */
export function captionMismatchesPhoto(day: DayRow): boolean {
  const cap = `${day.imageDisplayName ?? ''} ${day.imageDisplayName2 ?? ''} ${day.imageKeyword ?? ''}`.trim()
  const file = fileNameFromUrl(String(day.imageUrl ?? ''))
  const sight =
    day.imageSource && typeof day.imageSource === 'object' && typeof day.imageSource.sight === 'string'
      ? day.imageSource.sight
      : ''
  const photo = `${file} ${sight}`.trim()
  if (!cap || !photo) return false
  const capN = norm(cap)
  const photoN = norm(photo)
  if (capN.length >= 2 && photoN.includes(capN)) return false
  const capKeys = [...textCityKeys(cap)].filter((k) => !KR_DEP_KEYS.has(k))
  const photoKeys = [...textCityKeys(photo)].filter((k) => !KR_DEP_KEYS.has(k))
  const capPlace = capKeys.filter((k) => k !== 'danang')
  const photoPlace = photoKeys.filter((k) => k !== 'danang')
  const sharedPlace = capPlace.filter((k) => photoPlace.includes(k))
  if (capPlace.length > 0 && photoPlace.length > 0 && sharedPlace.length === 0) return true
  if (sharedPlace.length > 0) return false
  if (capKeys.some((k) => k !== 'danang' && photoKeys.includes(k))) return false
  const skipTok = new Set(['pixabay', 'pexels', 'photopool', 'danang', 'vietnam', 'webp', 'jpeg', 'jpg', 'png'])
  const isCityFragment = (tok: string) =>
    Object.values(CITY_ALIASES).some((aliases) => aliases.some((a) => norm(a).includes(tok) && norm(a) !== tok && norm(a).length > tok.length))
  const capToks = cap.split(/[\s_\-()/·]+/).map(norm).filter((t) => t.length >= 4 && !skipTok.has(t) && !isCityFragment(t))
  const photoToks = photo.split(/[\s_\-()/·]+/).map(norm).filter((t) => t.length >= 4 && !skipTok.has(t) && !isCityFragment(t))
  if (capToks.some((t) => photoToks.some((f) => f.includes(t) || t.includes(f)))) return false
  return true
}

/** 문과장 2255 오탐 (C) — 도시명 제목과 같은 도시 랜드마크 */
const LANDMARK_CITY: Record<string, string> = {
  머라이언: 'singapore',
  merlion: 'singapore',
  merlionpark: 'singapore',
  앙코르: 'siemreap',
  앙코르와트: 'siemreap',
  angkor: 'siemreap',
  angkorwat: 'siemreap',
  오페라하우스: 'sydney',
  operahouse: 'sydney',
  sydneyoperahouse: 'sydney',
  아베뉴오브스타즈: 'hongkong',
  avenueofstars: 'hongkong',
}

function captionPlaceText(day: DayRow): string {
  return `${day.imageDisplayName ?? ''} ${day.imageDisplayName2 ?? ''} ${day.imageKeyword ?? ''}`.trim()
}

/** 한글 캡션(표시 이름·키워드)이 그날 제목·동선 글자 안에 그대로 있는지 — 자동 채움이 일차 제목 앞부분을 캡션으로 옮긴 경우 */
function captionCopiedFromDayText(day: DayRow): boolean {
  const cap = String(day.imageDisplayName ?? '').trim() || String(day.imageKeyword ?? '').trim()
  const capN = cap.replace(/\s+/g, '')
  if (capN.length < 2 || !/[가-힣]/.test(capN)) return false
  const dayText = `${day.title ?? ''} ${day.routeText ?? ''}`.replace(/\s+/g, '')
  return dayText.includes(capN)
}

function captionPlaceInRouteText(day: DayRow): boolean {
  const cap = captionPlaceText(day)
  const route = String(day.routeText ?? '').trim()
  if (!cap || !route) return false
  if (norm(route).includes(norm(cap)) || norm(cap).length >= 2 && norm(route).includes(norm(cap))) return true
  const capKeys = [...textCityKeys(cap)].filter((k) => !KR_DEP_KEYS.has(k))
  const routeKeys = textCityKeys(route)
  if (capKeys.some((k) => routeKeys.has(k))) return true
  const capToks = cap.split(/[\s_\-()/·]+/).map(norm).filter((tok) => tok.length >= 2)
  const routeN = norm(route)
  return capToks.some((tok) => tok.length >= 2 && routeN.includes(tok))
}

function titleIsOnlyACityName(title: string | null | undefined): boolean {
  const t = String(title ?? '').trim()
  if (!t) return false
  const keys = [...textCityKeys(t)].filter((k) => !KR_DEP_KEYS.has(k))
  if (keys.length !== 1) return false
  let stripped = norm(t)
  for (const a of CITY_ALIASES[keys[0]] ?? []) stripped = stripped.replaceAll(norm(a), '')
  stripped = stripped.replace(/시$/g, '')
  return stripped.length <= 2
}

function landmarkCityKeys(text: string): Set<string> {
  const keys = new Set<string>()
  const n = norm(text)
  if (!n) return keys
  for (const [name, city] of Object.entries(LANDMARK_CITY)) {
    if (n.includes(norm(name))) keys.add(city)
  }
  return keys
}

function photoIsKoreanDepartureCity(day: DayRow): boolean {
  const primary = [...textCityKeys(`${captionPlaceText(day)} ${fileNameFromUrl(String(day.imageUrl ?? ''))}`)]
  const primaryDest = primary.filter((k) => !KR_DEP_KEYS.has(k))
  if (primary.some((k) => KR_DEP_KEYS.has(k)) && primaryDest.length === 0) return true
  const keys = [...textCityKeys(sightText(day))]
  return keys.length > 0 && keys.every((k) => KR_DEP_KEYS.has(k))
}

function photoCountriesOf(day: DayRow): string[] {
  const keys = [...textCityKeys(sightText(day)), ...landmarkCityKeys(sightText(day))]
  return [...new Set(keys.map((k) => CITY_COUNTRY[k]).filter((c): c is string => !!c))]
}

function photoIsOtherCountry(day: DayRow, productCountry: string | null): boolean {
  if (!productCountry) return false
  const pc = photoCountriesOf(day)
  return pc.some((c) => c !== productCountry)
}

function photoMatchesVisitedKeys(day: DayRow, visited: Set<string>): boolean {
  if (visited.size === 0) return false
  const keys = new Set([...textCityKeys(sightText(day)), ...landmarkCityKeys(sightText(day))])
  const nonDep = [...keys].filter((k) => !KR_DEP_KEYS.has(k))
  return nonDep.some((k) => visited.has(k))
}

/** Destination-level cities (not attractions). A generic city/beach photo may illustrate these, not a more specific title. */
const BROAD_DEST_CITIES = new Set([
  'danang', 'hanoi', 'halong', 'hochiminh', 'clark', 'boracay',
  'madrid', 'barcelona', 'seville', 'granada', 'lisbon', 'porto',
  'sydney', 'singapore', 'hongkong', 'dubai', 'athens', 'brunei', 'vatican',
])

const GENERIC_BEACH_OR_SCENIC = /whitebeach|diniwidbeach|beach|해변|비치|sunset|석양|sunrise|일출|야자|palm|sand|바다|ocean|sea|island|섬|skyline|cityscape|전경/

const TITLE_FILLER_RE = /출발|귀국|도착|자유일정|무료강습|체험|투어|일정|일차|호텔|리조트|항공|이동|and|with|free|tour|day/g

function leftoverPlaceTokens(text: string): string[] {
  let raw = sanitizeFilenamePlace(String(text ?? ''))
  raw = raw.replace(/__[a-z0-9]+/gi, ' ')
  raw = raw.replace(/\.(webp|jpg|jpeg|png|gif|avif)\b/gi, ' ')
  let n = norm(raw)
  for (const aliases of Object.values(CITY_ALIASES)) {
    for (const a of aliases) {
      const an = norm(a)
      if (an.length >= 2) n = n.replaceAll(an, ' ')
    }
  }
  n = n.replace(TITLE_FILLER_RE, ' ')
  return n.split(/[^a-z0-9가-힣]+/).filter((t) => t.length >= 2 && !GENERIC_BEACH_OR_SCENIC.test(t) && !/^(webp|jpg|jpeg|png|gif|avif)$/.test(t))
}

/** True when the day title names a specific place (디몰, 다이빙, 쇼핑센터, 바나힐…) but the photo is only the city or a generic beach. */
export function photoTooGenericForSpecificTitle(day: DayRow): boolean {
  const title = String(day.title ?? '')
  if (!title.trim()) return false
  const titleKeys = [...textCityKeys(title)].filter((k) => !KR_DEP_KEYS.has(k) && !BROAD_DEST_CITIES.has(k))
  const titleLeft = leftoverPlaceTokens(title)
  if (titleKeys.length === 0 && titleLeft.length === 0) return false
  const photo = `${captionPlaceText(day)} ${fileNameFromUrl(String(day.imageUrl ?? ''))} ${sightText(day)}`
  const photoKeys = textCityKeys(photo)
  if (titleKeys.some((k) => photoKeys.has(k))) return false
  const photoN = norm(photo)
  if (titleLeft.some((t) => photoN.includes(t))) return false
  const photoLeft = leftoverPlaceTokens(photo)
  const photoOnlyBroad =
    photoLeft.length === 0 &&
    [...photoKeys].filter((k) => !KR_DEP_KEYS.has(k)).every((k) => BROAD_DEST_CITIES.has(k) || photoKeys.size === 0)
  return photoOnlyBroad || (photoLeft.length === 0 && ![...photoKeys].some((k) => !BROAD_DEST_CITIES.has(k) && !KR_DEP_KEYS.has(k)))
}

function isDepartureDay(_day: DayRow, index: number): boolean {
  return index === 0
}

function isReturnDay(day: DayRow, index: number, n: number): boolean {
  if (n <= 1) return false
  if (index === n - 1) return true
  return /귀국/.test(`${day.title ?? ''} ${day.routeText ?? ''} ${day.description ?? ''}`)
}

function visitedKeysFromDay(day: DayRow): Set<string> {
  const keys = new Set(
    [...textCityKeys(dayPlaceText(day))].filter((k) => !KR_DEP_KEYS.has(k)),
  )
  return keys
}

function firstVisitedPlaceKeys(days: DayRow[], destination: string | null, title: string | null): Set<string> {
  const keys = new Set<string>()
  for (const k of [...textCityKeys(`${destination ?? ''} ${title ?? ''}`)].filter((x) => !KR_DEP_KEYS.has(x))) keys.add(k)
  if (days[0]) for (const k of visitedKeysFromDay(days[0])) keys.add(k)
  return keys
}

function lastVisitedPlaceKeys(days: DayRow[], destination: string | null): Set<string> {
  const keys = new Set<string>()
  for (const k of [...textCityKeys(destination ?? '')].filter((x) => !KR_DEP_KEYS.has(x))) keys.add(k)
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i]
    const isPureReturn =
      /귀국|숙박\s*없음/.test(`${d.title ?? ''} ${d.routeText ?? ''} ${d.description ?? ''}`) &&
      visitedKeysFromDay(d).size === 0
    if (isPureReturn && i > 0) continue
    for (const k of visitedKeysFromDay(d)) keys.add(k)
    if (keys.size > 0) break
  }
  return keys
}

function placeLabelFromKeys(keys: Set<string>): string {
  const ko: Record<string, string> = {
    danang: '다낭', hoian: '호이안', hanoi: '하노이', halong: '하롱', hochiminh: '호치민',
    clark: '클락', boracay: '보라카이', sydney: '시드니', singapore: '싱가포르',
    siemreap: '씨엠립', hongkong: '홍콩', dubai: '두바이',
  }
  return [...keys].map((k) => ko[k] ?? k).join(' ')
}

function hasFlightLeg(leg: FlightLeg | null | undefined): boolean {
  return !!(leg && (leg.departureAirport || leg.arrivalAirport || leg.flightNo || (leg.departureTime && leg.departureDate)))
}

function hasFlightData(flight: FlightStructured | null | undefined): boolean {
  return hasFlightLeg(flight?.outbound) || hasFlightLeg(flight?.inbound)
}

function isFerryDeparture(input: GateV2Input, flight: FlightStructured | null): boolean {
  const o = flight?.outbound
  const i = flight?.inbound
  const blob = `${input.title ?? ''} ${o?.departureAirport ?? ''} ${o?.arrivalAirport ?? ''} ${i?.departureAirport ?? ''} ${i?.arrivalAirport ?? ''} ${o?.flightNo ?? ''} ${i?.flightNo ?? ''}`
  return /부산항|여객터미널|국제여객|여객선|페리\b|\bferry\b|배편/.test(blob)
}

function isOverseasOrTicketlessDeparture(input: GateV2Input): boolean {
  const t = `${input.title ?? ''} ${input.destination ?? ''}`
  if (/항공권별도|항공별도|항공\s*불포함|항공권\s*별도/.test(t)) return true
  const m = t.match(/\[([^\]]+출발)\]/g) ?? []
  const local = /인천출발|김포출발|부산출발|청주출발|대구출발|제주출발|무안출발|양양출발|광주출발|서울출발/
  return m.some((tag) => !local.test(tag))
}

function isDomesticDayTrip(input: GateV2Input, flight: FlightStructured | null): boolean {
  const t = `${input.title ?? ''} ${input.destination ?? ''} ${input.primaryDestination ?? ''}`
  if (!/당일/.test(t)) return false
  if (isOverseasOrTicketlessDeparture(input)) return false
  const c = normCountry(input.country ?? input.countryKey)
  const krDest = /철원|강원|속초|설악|전주|경주|부산|제주|국내|한탄강|고석정|노동당사/.test(t)
  const intl = hasFlightData(flight) && !isFerryDeparture(input, flight)
  if (intl && c && c !== 'kr') return false
  return c == null || c === 'kr' || krDest || !intl
}


const SUPPLIER_SLUG_CODE: Record<string, string> = {
  modetour: 'mt',
  hanatour: 'hn',
  ybtour: 'yb',
  verygoodtour: 'vg',
  lottetour: 'lt',
  kyowontour: 'ky',
  naeiltour: 'nl',
  windsor: 'wn',
  overseas_training: 'bt',
}

/** 공식 generateProductSlug 과 같은 접두어. prisma 없이 다음 번호를 계획한다(유일성은 워커가 쓸 때 확인). */
export function planUniqueProductSlug(input: {
  originSource?: string | null
  listingKind?: string | null
  productType?: string | null
  usedSlugs?: readonly string[] | null
}): string {
  const listingKind = (input.listingKind ?? '').trim()
  const productType = (input.productType ?? '').trim().toLowerCase()
  const category =
    listingKind === 'overseas_training' ? 'otr' : listingKind === 'air_hotel' || productType === 'air_hotel' || productType === 'fit' ? 'fit' : 'pkg'
  const origin = String(input.originSource ?? '').trim().toLowerCase()
  let supplier = 'xx'
  if (listingKind === 'overseas_training') supplier = 'bt'
  else {
    for (const [key, code] of Object.entries(SUPPLIER_SLUG_CODE)) {
      if (origin === key || origin.includes(key)) {
        supplier = code
        break
      }
    }
  }
  const prefix = `${category}-${supplier}-`
  let max = 0
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d{4})$`)
  for (const s of input.usedSlugs ?? []) {
    const m = re.exec(String(s).trim())
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}${String(max + 1).padStart(4, '0')}`
}

export function formatHealKst(at = new Date()): string {
  return (
    new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
      .format(at)
      .replace(' ', 'T') + '+09:00'
  )
}

function koLabelForCityKey(key: string): string {
  const aliases = CITY_ALIASES[key]
  if (aliases?.[0]) return aliases[0]
  return key
}

/** 항공 출발 공항을 제목·태그에 쓸 한글 출발지와 태그로. 서울 허브(인천·김포)는 지방 태그를 비운다. */
export function departureFixFromFlightKeys(flightKeys: Set<string>): { ko: string; tag: string | null; label: string } | null {
  const regional: Array<[string, string]> = [
    ['busan', '부산'],
    ['cheongju', '청주'],
    ['daegu', '대구'],
    ['jeju', '제주'],
    ['muan', '무안'],
    ['yangyang', '양양'],
    ['gwangju', '광주'],
  ]
  for (const [key, ko] of regional) {
    if (flightKeys.has(key)) return { ko, tag: key, label: key }
  }
  if (flightKeys.has('gimpo') && !flightKeys.has('incheon')) return { ko: '김포', tag: null, label: 'gimpo' }
  if (flightKeys.has('incheon') || flightKeys.has('gimpo')) return { ko: '인천', tag: null, label: 'incheon' }
  return null
}

const BRACKET_DEP_RE = /\[(?:청주|부산|대구|제주|무안|양양|광주|인천|김포|서울)출발\]/g

export function rewriteTitleDepartureAirport(title: string, ko: string): string {
  let t = title
  if (/\[(?:청주|부산|대구|제주|무안|양양|광주|인천|김포|서울)출발\]/.test(t)) {
    t = t.replace(BRACKET_DEP_RE, `[${ko}출발]`)
  }
  if (/\[청주\]/.test(t) && ko !== '청주') t = t.replace(/\[청주\]/g, `[${ko}출발]`)
  return t
}

export function pathnameWordsFromUrl(url: string | null | undefined): string {
  const raw = String(url ?? '').trim()
  if (!raw) return ''
  try {
    const path = decodeURIComponent(new URL(raw).pathname)
    return path.replace(/\.[a-z0-9]+$/i, '').replace(/[-_+/]+/g, ' ')
  } catch {
    return ''
  }
}

/** 출처 페이지 URL·태그. 우리가 붙인 파일명·sight 보다 신뢰한다. */
export function photoAttributionText(day: DayRow): string {
  const src = day.imageSource && typeof day.imageSource === 'object' ? day.imageSource : {}
  const rec = src as Record<string, unknown>
  const urls = [day.imageSourcePageUrl, rec.originalLink, rec.pageUrl, rec.sourceUrl, rec.sourcePageUrl]
  const slugs = urls.map((u) => pathnameWordsFromUrl(u != null ? String(u) : null)).filter(Boolean)
  const tags = Array.isArray(rec.tags) ? rec.tags.map(String).join(' ') : rec.tags != null ? String(rec.tags) : ''
  return `${slugs.join(' ')} ${tags}`.trim()
}

/**
 * 파일명·캡션은 홍콩 할리우드로드인데 출처 URL 이 LA 할리우드 사인인 경우처럼,
 * 출처 메타가 그날 장소(또는 파일명이 주장하는 장소)와 다른 나라·도시이면 true.
 * 출처 메타가 없으면 false — 파일명만으로는 구별하지 못하는 한계를 남긴다.
 */
export function photoAttributionConflictsPlace(day: DayRow, placeText: string): boolean {
  const attr = photoAttributionText(day)
  if (!norm(attr)) return false
  const attrKeys = textCityKeys(attr)
  if (attrKeys.size === 0) return false
  const attrCountries = new Set([...attrKeys].map((k) => CITY_COUNTRY[k]).filter((c): c is string => !!c))
  const placeKeys = textCityKeys(placeText)
  const placeCountries = new Set([...placeKeys].map((k) => CITY_COUNTRY[k]).filter((c): c is string => !!c))
  if (placeCountries.size > 0 && [...attrCountries].some((c) => !placeCountries.has(c))) return true
  const claim = `${day.imageDisplayName ?? ''} ${day.imageKeyword ?? ''} ${fileNameFromUrl(String(day.imageUrl ?? ''))} ${
    day.imageSource && typeof day.imageSource === 'object' && typeof (day.imageSource as { sight?: unknown }).sight === 'string'
      ? String((day.imageSource as { sight: string }).sight)
      : ''
  }`
  const claimKeys = textCityKeys(claim)
  const claimCountries = new Set([...claimKeys].map((k) => CITY_COUNTRY[k]).filter((c): c is string => !!c))
  if (claimCountries.size > 0 && [...attrCountries].some((c) => !claimCountries.has(c))) return true
  return false
}

export type PixabayPlaceCandidate = {
  title?: string | null
  altText?: string | null
  tags?: readonly string[] | null
  pageUrl?: string | null
  originalLink?: string | null
  width?: number | null
  height?: number | null
}

/** FLIP=1 에서 rows[0] 을 그대로 쓰지 않는다. 장소·별칭·크기(1200+)가 맞는 후보만. 인물 필터는 검색 단계에서 이미 적용. */
export function pixabayCandidateMatchesDayPlace(candidate: PixabayPlaceCandidate, placeText: string): boolean {
  const w = Math.floor(Number(candidate.width) || 0)
  const h = Math.floor(Number(candidate.height) || 0)
  if (w > 0 && w < 1200) return false
  const meta = [
    candidate.title ?? '',
    candidate.altText ?? '',
    ...(candidate.tags ?? []),
    pathnameWordsFromUrl(candidate.pageUrl),
    pathnameWordsFromUrl(candidate.originalLink),
  ].join(' ')
  const metaN = norm(meta)
  if (!metaN) return false
  const placeKeys = textCityKeys(placeText)
  const metaKeys = textCityKeys(meta)
  const placeCountries = new Set([...placeKeys].map((k) => CITY_COUNTRY[k]).filter((c): c is string => !!c))
  const metaCountries = new Set([...metaKeys].map((k) => CITY_COUNTRY[k]).filter((c): c is string => !!c))
  if (placeCountries.size > 0 && [...metaCountries].some((c) => !placeCountries.has(c))) return false
  // 관광지명·설명문 기준 일치(확인된 현지어 고유명 포함). 도시명만 같은 사진은 여기서 통과시키지 않는다.
  const placeSight = firstMatchingScheduleSpotEn(placeText) || String(placeText ?? '').trim()
  const prof = sightProfile(placeSight)
  if ((prof.kind === 'sight' || prof.kind === 'generic') && sightMatchInText(prof, meta)) return true
  // 그날 장소가 도시보다 구체적(바나힐·오행산 등)이면 그 장소 키가 후보에 있어야 한다. 도시명만 같은 사진은 쓰지 않는다.
  const specific = [...placeKeys].filter((k) => !BROAD_DEST_CITIES.has(k) && !KR_DEP_KEYS.has(k))
  if (specific.length > 0 && metaKeys.size > 0) return specific.some((k) => metaKeys.has(k))
  if (placeKeys.size > 0 && metaKeys.size > 0) return [...placeKeys].some((k) => metaKeys.has(k))
  const tokens = String(placeText)
    .split(/[\s·,/\-]+/)
    .map((s) => s.replace(/엘리베이터|출발|귀국|도착/g, '').trim())
    .filter((s) => s.length >= 2)
  if (tokens.length === 0) return false
  return tokens.some((tok) => metaN.includes(norm(tok)) || norm(tok).includes(metaN))
}

/**
 * 영문 명소 검색어(photo-slot-query-1204)로 받은 후보 판정. 도시명만 같은 사진은 통과시키지 않는다 — 검색한 명소가 후보 글(제목·태그·주소 slug)에 있어야 한다.
 * contextText(일차 제목·동선·상품 목적지)에서 알려진 도시의 나라와 후보 글의 나라가 다르면 거절한다.
 */
export function pixabayCandidateMatchesSight(candidate: PixabayPlaceCandidate, sight: string, contextText: string): boolean {
  const w = Math.floor(Number(candidate.width) || 0)
  if (w > 0 && w < 1200) return false
  const meta = [
    candidate.title ?? '',
    candidate.altText ?? '',
    ...(candidate.tags ?? []),
    pathnameWordsFromUrl(candidate.pageUrl),
    pathnameWordsFromUrl(candidate.originalLink),
  ].join(' ')
  if (!norm(meta)) return false
  const prof = sightProfile(sight)
  if (prof.kind !== 'sight') return false
  if (!sightMatchInText(prof, meta)) return false
  const ctxCountries = new Set([...textCityKeys(contextText)].map((k) => CITY_COUNTRY[k]).filter((c): c is string => !!c))
  const metaCountries = new Set([...textCityKeys(meta)].map((k) => CITY_COUNTRY[k]).filter((c): c is string => !!c))
  if (ctxCountries.size > 0 && [...metaCountries].some((c) => !ctxCountries.has(c))) return false
  return true
}

function primaryTitlePlace(title: string | null | undefined): string {
  const t = String(title ?? '').trim()
  if (!t) return ''
  const first = t.split(/[·,/]/)[0]?.trim() ?? t
  return first.replace(/엘리베이터|출발|귀국|도착/g, '').trim()
}

export function autoHealRegisterProduct(input: GateV2Input): GateV2Result {
  const log: string[] = []
  const fixes: GateV2Fix[] = []
  const holds: GateV2Hold[] = []
  const tags = tagList(input.localDepartureTag)
  const days = parseDays(input.schedule).map((d) => ({ ...d }))
  let flightFromDaysText = false
  let flight = parseFlightStructured(input.flightStructured, input.rawMeta)
  if (!hasFlightData(flight)) {
    const fromDays = parseHanjintourFlightsFromDays(days)
    if (hasFlightData(fromDays)) {
      flight = fromDays
      flightFromDaysText = true
    }
  }
  const outbound = flight?.outbound ?? null
  const inbound = flight?.inbound ?? null
  let title = input.title ?? null
  let destination = input.destination ?? null
  let primaryDestination = input.primaryDestination ?? null
  let localDepartureTag = [...tags]
  let departureAirportLabel = input.departureAirportLabel ?? null
  let bgImageUrl = input.bgImageUrl ?? null
  const healSnapshots: Record<string, unknown> = {}
  const patchedFlight: FlightStructured | null = flight
    ? {
        ...flight,
        outbound: flight.outbound ? { ...flight.outbound } : flight.outbound,
        inbound: flight.inbound ? { ...flight.inbound } : flight.inbound,
      }
    : null

  const declared = declaredLocalTags(title, localDepartureTag, input.departureAirportLabel ?? null)

  // (1) title/tag departure city vs outbound departure airport
  if (outbound && declared.length > 0) {
    const flightKeys = airportKeys(outbound.departureAirport, outbound.departureAirportCode)
    const seoul = flightKeys.has('incheon') || flightKeys.has('gimpo')
    const mismatch = declared.filter((tag) => {
      if (seoul && tag in LOCAL_DEP) return true
      const want = airportKeys(LOCAL_DEP[tag]?.ko[0] ?? tag, LOCAL_DEP[tag]?.codes[0] ?? null)
      return flightKeys.size > 0 && ![...want].some((k) => flightKeys.has(k))
    })
    if (mismatch.length > 0 && flightKeys.size > 0) {
      // 사장님 00:21·00:25·00:53·00:54: 지역 출발 태그 삭제는 확인된 ICN/GMP 출발일 때만.
      // 실제 지방공항 출발은 태그를 유지한다. 국내 KTX/SRT 로 인천·김포에 가는 것이 원문에 명시된 경우만 HOLD.
      // 제목의 '고속열차'만, 또는 장가계 등 현지 고속철은 HOLD 가 아니다.
      const fixTo = departureFixFromFlightKeys(flightKeys)
      const trainLeg = isDomesticKoreanKtxSrtToHub(healSourceText(input, days))
      // 일정 문장에서 추정한 항공(출국 기본값 ICN 가정)은 ICN/GMP 확인으로 치지 않는다: 오는 편 한 줄만 있어도 ICN→ICN 이 만들어진다.
      const verifiedHub = isVerifiedIcnGmpDeparture(outbound) && !flightFromDaysText
      const declaredMatchesRegionalFlight =
        !seoul &&
        declared.some((tag) => {
          const want = airportKeys(LOCAL_DEP[tag]?.ko[0] ?? tag, LOCAL_DEP[tag]?.codes[0] ?? null)
          return [...want].some((k) => flightKeys.has(k))
        })
      if (trainLeg) {
        holds.push({
          reason: 'departure_city_flight_mismatch',
          detail: `원문에 국내 KTX·SRT 로 인천·김포 공항에 가는 구간이 있어 지역 출발 태그(${mismatch.join(',')})를 지우지 않고 대기`,
          autoFixed: false,
        })
        log.push(`hold(1): domestic KTX/SRT to hub — keep tag ${mismatch.join(',')}`)
      } else if (seoul && fixTo && verifiedHub) {
        const from = {
          title,
          localDepartureTag: [...localDepartureTag],
          departureAirportLabel: input.departureAirportLabel ?? null,
        }
        // 사장님 00:21:20: 지역 출발 표시만 지운다. 제목은 그대로 둔다.
        localDepartureTag = localDepartureTag.filter((tag) => !(tag in LOCAL_DEP))
        departureAirportLabel = flightKeys.has('gimpo') && !flightKeys.has('incheon') ? 'gimpo' : 'incheon'
        healSnapshots.departureTitle = { ...from, atKst: formatHealKst(), titleKept: true }
        fixes.push({
          field: 'localDepartureTag',
          from,
          to: { title, localDepartureTag: [...localDepartureTag], departureAirportLabel },
          reason: 'departure_city_flight_mismatch',
          note: `실제 항공이 ${departureAirportLabel === 'gimpo' ? '김포' : '인천'} 출발이라 지역 출발 태그를 지운다. 제목은 그대로 둔다. 고치기 전 태그는 rawMeta.healSnapshots 에 남긴다.`,
        })
        log.push(`fix(1): drop regional tag ${mismatch.join(',')} (title kept), flight ${[...flightKeys].join(',')}`)
      } else if (seoul && !verifiedHub) {
        holds.push({
          reason: 'departure_unverified',
          detail: `항공 출발지가 인천·김포로 보이지만 공항 코드가 확인되지 않아 지역 출발 태그(${mismatch.join(',')})를 지우지 않고 대기`,
          autoFixed: false,
        })
        log.push(`hold(1): unverified seoul-looking departure — keep tag ${mismatch.join(',')}`)
      } else if (declaredMatchesRegionalFlight) {
        log.push(`keep(1): regional flight ${[...flightKeys].join(',')} — leaving departure tags ${declared.join(',')} unchanged`)
      } else {
        holds.push({
          reason: 'departure_city_flight_mismatch',
          detail: `제목·태그의 출발 도시(${mismatch.join(',')})가 항공 출발지(${outbound.departureAirport ?? outbound.departureAirportCode ?? '?'})와 다름`,
          autoFixed: false,
        })
        log.push(`hold(1): declared ${mismatch.join(',')} vs flight ${[...flightKeys].join(',')}`)
      }
    }
  }

  // (2) outbound/return times swapped or copied
  if (outbound || inbound) {
    const outDep = parseDateTime(outbound?.departureDate, outbound?.departureTime)
    const outArr = parseDateTime(outbound?.arrivalDate, outbound?.arrivalTime)
    const inDep = parseDateTime(inbound?.departureDate, inbound?.departureTime)
    const inArr = parseDateTime(inbound?.arrivalDate, inbound?.arrivalTime)
    const copied =
      !!outbound?.arrivalTime &&
      !!inbound?.departureTime &&
      outbound.arrivalTime === inbound.departureTime &&
      (outbound.arrivalDate === inbound.departureDate || outbound.arrivalDate === inbound.arrivalDate) &&
      (inbound.arrivalTime == null || inbound.arrivalTime === inbound.departureTime || outbound.arrivalTime === inbound.arrivalTime)
    const outCap = maxPlausibleLegHours(outbound)
    const inCap = maxPlausibleLegHours(inbound)
    const outImpossible = !!(outDep && outArr && (outArr.getTime() <= outDep.getTime() || elapsedHours(outDep, outArr) > outCap))
    const inImpossible = !!(
      inDep &&
      inArr &&
      (inArr.getTime() <= inDep.getTime() || elapsedHours(inDep, inArr) > inCap)
    )
    const inSameClock =
      !!inbound?.departureTime &&
      inbound.departureTime === inbound.arrivalTime &&
      inbound.departureDate === inbound.arrivalDate &&
      norm(inbound.departureAirport) !== norm(inbound.arrivalAirport)
    if (copied || outImpossible) {
      if (patchedFlight?.outbound) {
        const from = { ...patchedFlight.outbound }
        patchedFlight.outbound.arrivalDate = null
        patchedFlight.outbound.arrivalTime = null
        fixes.push({
          field: 'flightStructured.outbound.arrival',
          from,
          to: { ...patchedFlight.outbound },
          reason: 'flight_times_inconsistent',
          note: '가는편 도착이 오는편에서 복사됐거나 경과 시간이 불가능해서 도착 시각을 비운다. 도착 시각을 지어내지 않는다.',
        })
        log.push('fix(2): blanked outbound arrival (copied or impossible)')
      }
    }
    if (inImpossible || inSameClock) {
      if (patchedFlight?.inbound) {
        const from = { ...patchedFlight.inbound }
        patchedFlight.inbound.arrivalDate = null
        patchedFlight.inbound.arrivalTime = null
        fixes.push({
          field: 'flightStructured.inbound.arrival',
          from,
          to: { ...patchedFlight.inbound },
          reason: 'flight_times_inconsistent',
          note: '오는편 도착이 출발과 같거나 불가능해서 도착 시각을 비운다. 도착 시각을 지어내지 않는다.',
        })
        log.push('fix(2): blanked inbound arrival (same clock or impossible)')
      }
    }
    // After blanks, leftover inconsistency that we cannot repair (no raw times to restore)
    const stillCopied =
      patchedFlight?.outbound?.arrivalTime &&
      patchedFlight?.inbound?.departureTime &&
      patchedFlight.outbound.arrivalTime === patchedFlight.inbound.departureTime
    if (stillCopied) {
      holds.push({
        reason: 'flight_times_inconsistent',
        detail: '가는편 도착과 오는편 시각이 같아 원문으로 복구할 수 없음',
        autoFixed: false,
      })
    }
  }

  // (3) return departure city vs last-day city
  if (days.length > 0 && inbound?.departureAirport) {
    const last = days[days.length - 1]
    const lastKeys = textCityKeys(dayPlaceText(last))
    const retKeys = airportKeys(inbound.departureAirport, inbound.departureAirportCode)
    const overlap = [...lastKeys].some((k) => retKeys.has(k))
    const lastOnly = [...lastKeys].filter((k) => !['incheon', 'gimpo', 'busan', 'cheongju', 'daegu', 'jeju'].includes(k))
    const retOnly = [...retKeys].filter((k) => !['incheon', 'gimpo', 'busan', 'cheongju', 'daegu', 'jeju'].includes(k))
    if (lastOnly.length > 0 && retOnly.length > 0 && !overlap) {
      const lastIsReturn =
        /귀국/.test(`${last.title ?? ''} ${last.routeText ?? ''} ${last.description ?? ''}`) ||
        (days.length >= 2 && (Number(last.day) || days.length) === (days.reduce((m, x) => Math.max(m, Number(x.day) || 0), 0))) &&
          /출발/.test(`${last.title ?? ''} ${last.routeText ?? ''}`)
      if (!lastIsReturn) {
        holds.push({
          reason: 'return_city_flight_mismatch',
          detail: `마지막 날(${lastOnly.join(',')}) vs 오는편 출발(${retOnly.join(',')}; ${inbound.departureAirport}). 귀국 구간으로 보이지 않아 도시를 바꾸지 않고 대기.`,
          autoFixed: false,
        })
        log.push('hold(3): last-day city vs inbound departure — last day is not a return leg')
      } else {
      // 항공이 기준. 마지막 날 도시·제목을 오는편 출발 도시에 맞추고, 관광 장소·사진은 지어내지 않는다.
      const retKo = retOnly.map(koLabelForCityKey).join(' ')
      const from = { title: last.title, city: last.city, routeText: last.routeText }
      const swap = (s: string | null | undefined): string | null | undefined => {
        if (!s) return s
        let out = s
        for (const k of lastOnly) {
          const aliases = (CITY_ALIASES[k] ?? [k]).filter((a) => a.length >= 2 && !/^\d+$/.test(a))
          for (const a of aliases) {
            if (a.length < 4 && !/[가-힣]/.test(a)) continue
            out = out.split(a).join(retKo)
          }
        }
        if (out === s && /출발|귀국/.test(s)) {
          const replaced = s.replace(/^.*?((?:\s*·\s*)?출발|\s*귀국)/, `${retKo}$1`)
          if (replaced !== s) out = replaced
        }
        return out
      }
      last.title = swap(last.title) ?? last.title
      if (last.city) last.city = retKo
      last.routeText = swap(last.routeText) ?? last.routeText
      healSnapshots.returnCity = { ...from, inboundDeparture: inbound.departureAirport ?? inbound.departureAirportCode ?? null, atKst: formatHealKst() }
      fixes.push({
        field: `schedule.day${last.day ?? days.length}.returnCity`,
        from,
        to: { title: last.title, city: last.city, routeText: last.routeText },
        reason: 'return_city_flight_mismatch',
        note: `오는편 출발지(${retKo})가 기준이다. 마지막 날 도시·제목만 맞추고 관광 장소는 지어내지 않는다.`,
      })
      log.push(`fix(3): last-day city ${lastOnly.join(',')} → inbound ${retOnly.join(',')} (${retKo})`)
      }
    }
  }

  // (4) departure city injected as a visited place (titles, visit lists, cities, photo names, route)
  let routeFields = extractRouteCityFields(input)
  let itineraries = (input.itineraries ?? []).map((it) => ({ ...it }))
  const depCityRe =
    /청주시|부산시|대구시|제주시|이어서\s*(청주|부산|대구|제주)시?도\s*방문/
  const destCityDefault = String(destination ?? input.destination ?? '').split('/')[0]?.trim() || '도착지'

  for (let i = 0; i < days.length; i++) {
    const d = days[i]
    const itemsText = (d.supplierOriginal?.items ?? []).map((it) => it.text ?? '').join(' ')
    const blob = `${d.title ?? ''} ${d.routeText ?? ''} ${d.description ?? ''} ${d.city ?? ''} ${d.imageDisplayName ?? ''} ${d.imageDisplayName2 ?? ''} ${itemsText}`
    if (!depCityRe.test(blob)) continue
    const destHint = input.destination || primaryTitlePlace(d.title) || destCityDefault
    const destCity = String(destination ?? destHint).split('/')[0]?.trim() || destCityDefault
    const depLabel = depLabelFromText(blob) ?? '청주'
    const from = {
      title: d.title,
      routeText: d.routeText,
      description: d.description,
      imageDisplayName: d.imageDisplayName,
      imageDisplayName2: d.imageDisplayName2,
      city: d.city,
      supplierOriginal: d.supplierOriginal,
    }
    const isReturnDay =
      i === days.length - 1 &&
      (/귀국/.test(`${d.title ?? ''} ${d.description ?? ''} ${d.routeText ?? ''}`) ||
        depCityRe.test(`${d.city ?? ''} ${itemsText}`))
    const isOutboundDay = i === 0 || (/도착/.test(`${d.title ?? ''} ${d.description ?? ''}`) && !isReturnDay)

    if (isReturnDay) {
      if (d.city && depCityRe.test(d.city)) d.city = `${destCity} → ${depLabel}`
      if (d.title && depCityRe.test(d.title)) d.title = rewriteDepRouteText(d.title, depLabel)
      if (d.routeText && depCityRe.test(d.routeText)) d.routeText = rewriteDepRouteText(d.routeText, depLabel)
      if (d.description) d.description = rewriteDepRouteText(d.description, depLabel)
      if (d.imageDisplayName && depCityRe.test(d.imageDisplayName)) d.imageDisplayName = destCity
      if (d.imageDisplayName2 && depCityRe.test(d.imageDisplayName2)) d.imageDisplayName2 = destCity
      if (d.supplierOriginal?.items) {
        d.supplierOriginal = {
          ...d.supplierOriginal,
          items: rewriteSupplierItems(d.supplierOriginal.items, depLabel, destCity, 'return'),
        }
      }
      fixes.push({
        field: `schedule.day${d.day ?? i + 1}`,
        from,
        to: {
          title: d.title,
          routeText: d.routeText,
          description: d.description,
          imageDisplayName: d.imageDisplayName,
          imageDisplayName2: d.imageDisplayName2,
          city: d.city,
          supplierOriginal: d.supplierOriginal,
        },
        reason: 'departure_city_as_visited',
        note: '귀국 구간은 도착 도시로만 표기하고 출발 도시를 방문지처럼 쓰지 않는다.',
      })
      log.push(`fix(4): day ${d.day ?? i + 1} return leg is ${destCity} → ${depLabel}, not a visited ${depLabel}시`)
    } else if (isOutboundDay) {
      // Title/route are rewritten only when they themselves treat the departure city as a visit place.
      // A lone supplier item "청주시" must not wipe a real first-day sight (두만강 강변공원, 클락 골프장 지도).
      if (d.title && depCityRe.test(d.title)) d.title = `${depLabel} → ${destCity}`
      else if (d.title) d.title = rewriteDepRouteText(d.title, depLabel)
      if (d.routeText && depCityRe.test(d.routeText)) d.routeText = `${depLabel}공항 → ${destCity}`
      else if (d.routeText) d.routeText = rewriteDepRouteText(d.routeText, depLabel)
      if (d.description) d.description = rewriteDepRouteText(d.description, depLabel)
      // Do not invent a caption; filling an empty slot with the destination caused false caption holds.
      if (d.imageDisplayName && depCityRe.test(d.imageDisplayName)) d.imageDisplayName = destCity
      if (d.imageDisplayName2 && depCityRe.test(d.imageDisplayName2)) d.imageDisplayName2 = destCity
      if (d.city && depCityRe.test(d.city)) d.city = `${depLabel} → ${destCity}`
      if (d.supplierOriginal?.items) {
        d.supplierOriginal = {
          ...d.supplierOriginal,
          items: rewriteSupplierItems(d.supplierOriginal.items, depLabel, destCity, 'outbound'),
        }
      }
      fixes.push({
        field: `schedule.day${d.day ?? i + 1}`,
        from,
        to: {
          title: d.title,
          routeText: d.routeText,
          description: d.description,
          imageDisplayName: d.imageDisplayName,
          imageDisplayName2: d.imageDisplayName2,
          city: d.city,
          supplierOriginal: d.supplierOriginal,
        },
        reason: 'departure_city_as_visited',
        note: '출발 도시가 방문지처럼 쓰여 출발→도착 문구로 고친다.',
      })
      log.push(`fix(4): day ${d.day ?? i + 1} caption no longer treats ${depLabel} as a visited city`)
    } else if (d.description && /이어서\s*(청주|부산|대구|제주)시?도\s*방문/.test(d.description)) {
      d.description = d.description.replace(VISIT_SENTENCE_RE, '')
      fixes.push({
        field: `schedule.day${d.day ?? i + 1}.description`,
        from,
        to: { description: d.description },
        reason: 'departure_city_as_visited',
        note: '본문에서 출발 도시 방문 문장을 제거한다.',
      })
      log.push(`fix(4): stripped departure-city visit sentence on day ${d.day ?? i + 1}`)
    } else {
      // Generic cleanup of 시 names in city/title/photo/route/supplier without inventing a new day title
      if (d.title) d.title = rewriteDepRouteText(d.title, depLabel)
      if (d.routeText) d.routeText = rewriteDepRouteText(d.routeText, depLabel)
      if (d.description) d.description = rewriteDepRouteText(d.description, depLabel)
      if (d.city && depCityRe.test(d.city)) d.city = rewriteDepRouteText(d.city, depLabel)
      if (d.imageDisplayName && depCityRe.test(d.imageDisplayName)) d.imageDisplayName = destCity
      if (d.imageDisplayName2 && depCityRe.test(d.imageDisplayName2)) d.imageDisplayName2 = destCity
      if (d.supplierOriginal?.items) {
        d.supplierOriginal = {
          ...d.supplierOriginal,
          items: rewriteSupplierItems(d.supplierOriginal.items, depLabel, destCity, 'other'),
        }
      }
      fixes.push({
        field: `schedule.day${d.day ?? i + 1}`,
        from,
        to: {
          title: d.title,
          routeText: d.routeText,
          description: d.description,
          imageDisplayName: d.imageDisplayName,
          city: d.city,
          supplierOriginal: d.supplierOriginal,
        },
        reason: 'departure_city_as_visited',
        note: '출발 도시 시 표기를 방문지가 아닌 출발/도착 표기로 고친다.',
      })
      log.push(`fix(4): day ${d.day ?? i + 1} dropped visited-place ${depLabel}시 wording`)
    }
  }

  // Product-level cities / routeSummary / photo-route lists / itinerary descriptions
  const routeBlob = `${routeFields.routeSummary ?? ''} ${(routeFields.cities ?? []).join(' ')} ${routeFields.citiesCaption ?? ''} ${itineraries.map((it) => it.description ?? '').join(' ')}`
  const routeDep = depLabelFromText(routeBlob) ?? depLabelFromText(`${title ?? ''} ${days.map((d) => d.title ?? '').join(' ')}`)
  if (routeDep && DEP_SI_RE.test(routeBlob)) {
    const destCity = destCityDefault === '도착지'
      ? (days[0]?.title?.split('→')[1]?.trim() || destCityDefault)
      : destCityDefault
    const fromRoute = {
      routeSummary: routeFields.routeSummary,
      cities: routeFields.cities,
      citiesCaption: routeFields.citiesCaption,
    }
    if (routeFields.routeSummary) routeFields.routeSummary = rewriteRouteSummary(routeFields.routeSummary, routeDep)
    if (routeFields.citiesCaption) routeFields.citiesCaption = rewriteRouteSummary(routeFields.citiesCaption, routeDep)
    if (routeFields.cities) routeFields.cities = dropDepSiFromCities(routeFields.cities, routeDep)
    for (const it of itineraries) {
      if (it.description && depCityRe.test(it.description)) {
        const parts = it.description.split(/\n+/)
        const dayIdx = Math.max(0, (it.day ?? 1) - 1)
        const isReturn = it.day != null && days.length > 0 && it.day === days.length
        if (isReturn) it.description = rewriteDepRouteText(it.description, routeDep)
        else if (dayIdx === 0) {
          const body = rewriteDepRouteText(parts.slice(1).join('\n\n') || it.description, routeDep)
          it.description = `${routeDep} → ${destCity}${body ? `\n\n${body.replace(/^\s+/, '')}` : ''}`
        } else it.description = rewriteDepRouteText(it.description, routeDep)
      }
    }
    if (routeFields.rawMetaObj) {
      patchRouteFieldsInObj(routeFields.rawMetaObj, routeFields.routeSummary, routeFields.cities, routeFields.citiesCaption)
    }
    fixes.push({
      field: 'route.cities',
      from: fromRoute,
      to: {
        routeSummary: routeFields.routeSummary,
        cities: routeFields.cities,
        citiesCaption: routeFields.citiesCaption,
        itineraries,
      },
      reason: 'departure_city_as_visited',
      note: '경로·방문 도시 목록에서 출발 도시를 방문지처럼 쓰지 않는다.',
    })
    log.push(`fix(4): routeSummary/cities no longer list ${routeDep}시 as a visited place`)
  }

  // Destination vs itinerary/title (0271-style). Auto-fix when the title clearly names a different destination.
  if (destination) {
    const destKeys = textCityKeys(destination)
    const titleKeys = textCityKeys(title)
    const itineraryKeys = new Set<string>()
    for (const d of days) for (const k of textCityKeys(dayPlaceText(d))) itineraryKeys.add(k)
    const titleOrItin = new Set([...titleKeys, ...itineraryKeys])
    if (
      destKeys.size > 0 &&
      titleOrItin.size > 0 &&
      ![...destKeys].some((k) => titleOrItin.has(k))
    ) {
      const from = { destination, primaryDestination }
      // Use title cities if present, else itinerary (skip KR departure cities)
      const prefer = [...titleKeys].filter((k) => !KR_DEP_KEYS.has(k))
      const nextKeys = prefer.length > 0 ? prefer : [...itineraryKeys].filter((k) => !KR_DEP_KEYS.has(k))
      const koName = (k: string) =>
        ({ hanoi: '하노이', halong: '하롱', hochiminh: '호치민', clark: '클락', boracay: '보라카이', danang: '다낭' } as Record<string, string>)[k] ?? k
      if (nextKeys.length > 0) {
        const label = nextKeys.map(koName).join('/')
        destination = label
        primaryDestination = koName(nextKeys[0])
        fixes.push({
          field: 'destination',
          from,
          to: { destination, primaryDestination },
          reason: 'destination_itinerary_mismatch',
          note: `destination(${[...destKeys].join(',')}) 이 제목·일정(${nextKeys.join(',')})과 달라 일정 기준으로 고친다.`,
        })
        log.push(`fix(dest): ${from.destination} → ${destination}`)
      } else {
        holds.push({
          reason: 'destination_itinerary_mismatch',
          detail: `destination ${destination} 이 제목·일정과 다른데 대체 값을 정할 수 없음`,
          autoFixed: false,
        })
      }
    }
  }

  // (5) day photo place vs day title/route place
  const pool = input.photoPool ?? []
  const usedUrls = new Set(
    days.map((d) => String(d.imageUrl ?? '')).filter(Boolean),
  )
  const tryPoolForDay = (d: DayRow, i: number, slotText: string, allowCityOnly: boolean): PhotoPoolPixabayRow | null => {
    const destText = `${destination ?? ''} ${title ?? ''}`
    const titlePlace = primaryTitlePlace(d.title)
    const titleParts = String(d.title ?? '')
      .split(/[·,]/)
      .map((s) => s.replace(/엘리베이터|출발|귀국|도착/g, '').trim())
      .filter((s) => s.length >= 2)
    const queries = [...titleParts, d.imageKeyword ?? '', titlePlace, slotText, String(destination ?? '')].filter(Boolean) as string[]
    for (const q of queries) {
      const hit = findPoolPhoto(pool, q, {
        excludeUrls: usedUrls,
        country: input.country ?? input.countryKey ?? null,
        destText,
        slotPlaceText: slotText,
        allowCityOnly,
      })
      if (hit) return hit
    }
    return null
  }
  const applyPoolPhoto = (d: DayRow, i: number, hit: PhotoPoolPixabayRow, note: string) => {
    if (!hit.filePath) return
    const from = {
      imageUrl: d.imageUrl,
      imageKeyword: d.imageKeyword,
      imageSource: d.imageSource,
      imageDisplayName: d.imageDisplayName,
    }
    d.imageUrl = hit.filePath
    d.imageKeyword = hit.attractionName ?? d.imageKeyword
    d.imageDisplayName = hit.attractionName ?? d.imageDisplayName
    d.imagePhotographer = hit.photographer ?? d.imagePhotographer
    d.imageSourcePageUrl = hit.sourceUrl ?? d.imageSourcePageUrl
    d.imageSource = {
      sight: hit.attractionName ?? 'Pixabay',
      source: 'Pixabay',
      cityMatch: 'pool',
      externalId: hit.sourcePhotoId ?? undefined,
      originalLink: hit.sourceUrl ?? undefined,
      photographer: hit.photographer ?? undefined,
    }
    usedUrls.add(hit.filePath)
    fixes.push({
      field: `schedule.day${d.day ?? i + 1}.photo`,
      from,
      to: { imageUrl: d.imageUrl, imageDisplayName: d.imageDisplayName, imageSource: d.imageSource },
      reason: 'day_photo_place_mismatch',
      note,
    })
    log.push(`fix(5): day ${d.day ?? i + 1} photo → ${hit.sourcePhotoId} ${hit.attractionName}`)
  }

  for (let i = 0; i < days.length; i++) {
    const d = days[i]
    const place = dayPlaceText(d)
    const hasPhoto = !!String(d.imageUrl ?? '').trim()
    if (!hasPhoto) {
      const maxDay = days.reduce((m, x) => Math.max(m, Number(x.day) || 0), 0)
      const dayForSkip = {
        day: Number(d.day) || i + 1,
        title: d.title ?? null,
        routeText: d.routeText ?? null,
        hotelText: typeof (d as { hotelText?: unknown }).hotelText === 'string' ? String((d as { hotelText: string }).hotelText) : null,
      }
      // 출발·귀국·공항 이동일(관광 장소 없음)만 사진 면제. 도시명만 있는 일차는 커버만으로 등록하지 않는다(봉실장 00:21·00:25).
      if (scheduleDayPhotoNotRequired(dayForSkip, maxDay)) {
        log.push(`skip(5): day ${d.day ?? i + 1} empty photo not required (transfer/return, no sightseeing place)`)
        continue
      }
      const slotText = `${d.title ?? ''} ${d.routeText ?? ''} ${d.city ?? ''} ${place} ${destination ?? ''}`
      const hit = tryPoolForDay(d, i, slotText, true)
      if (hit?.filePath) {
        applyPoolPhoto(d, i, hit, `빈 일차 사진을 PhotoPool Pixabay(${hit.sourcePhotoId}) 로 채운다.`)
      } else {
        holds.push({
          reason: 'day_photo_place_mismatch',
          detail: `day ${d.day ?? i + 1} 사진이 비어 있고 PhotoPool Pixabay 대체 없음(빈 칸은 등록 불가)`,
          autoFixed: false,
        })
        log.push(`hold(5): day ${d.day ?? i + 1} empty photo slot, no Pixabay match`)
      }
      continue
    }
    const photo = sightText(d)
    if (!photo && !place) continue
    if (!place) {
      if (photoAttributionConflictsPlace(d, `${destination ?? ''} ${title ?? ''}`)) {
        holds.push({
          reason: 'day_photo_place_mismatch',
          detail: `day ${d.day ?? i + 1} 출처 메타가 파일명과 다른데 그날 장소 문구가 없음`,
          autoFixed: false,
        })
      }
      continue
    }
    if (!photo) continue
    const placeKeys = textCityKeys(place)
    const photoKeys = textCityKeys(photo)
    const photoSight = String(
      (d.imageSource && typeof d.imageSource === 'object' && d.imageSource.sight) ||
        d.imageKeyword ||
        d.imageDisplayName ||
        '',
    )
    const photoN = norm(photo)
    const placeN = norm(place)
    const onRoute =
      !!photoN &&
      (placeN.includes(photoN) ||
        (photoSight && placeN.includes(norm(photoSight))) ||
        [...textCityKeys(photoSight)].some((k) => k !== 'danang' && placeKeys.has(k)))
    const cityClash =
      photoKeys.size > 0 && placeKeys.size > 0 && ![...photoKeys].some((k) => placeKeys.has(k))
    const titlePlace = primaryTitlePlace(d.title)
    const titleParts = String(d.title ?? '')
      .split(/[·,]/)
      .map((s) => s.replace(/엘리베이터|출발|귀국|도착/g, '').trim())
      .filter((s) => s.length >= 2)
    const captionMismatch =
      !!photoSight &&
      titleParts.length > 0 &&
      !titleParts.some((part) => norm(photoSight).includes(norm(part)) || norm(part).includes(norm(photoSight))) &&
      ![...textCityKeys(photoSight)].some((k) => k !== 'danang' && textCityKeys(String(d.title ?? '')).has(k))
    const capMismatch = captionMismatchesPhoto(d)
    const productCountry = normCountry(input.country ?? input.countryKey ?? null)
    const firstKeys = firstVisitedPlaceKeys(days, destination, title)
    const lastKeys = lastVisitedPlaceKeys(days, destination)
    const depDay = isDepartureDay(d, i)
    const retDay = isReturnDay(d, i, days.length)
    const otherCountryPhoto = photoIsOtherCountry(d, productCountry)
    const krDepPhoto = photoIsKoreanDepartureCity(d)
    const captionOnRoute = !capMismatch && captionPlaceInRouteText(d)
    const sameCityLandmarkOk =
      !capMismatch &&
      !otherCountryPhoto &&
      !krDepPhoto &&
      titleIsOnlyACityName(d.title) &&
      (photoMatchesVisitedKeys(d, textCityKeys(String(d.title ?? ''))) ||
        [...landmarkCityKeys(sightText(d))].some((k) => textCityKeys(String(d.title ?? '')).has(k)))
    // 사장님 23:06: 출국일=목적 여행지 관련, 귀국일=마지막 여행지 관련.
    // 한국 출발 도시(청주공항 등) 사진은 출발 자체 hold가 아니라, 그날 여행지 사진이 아니므로 교체·hold 대상.
    const attrConflict = photoAttributionConflictsPlace(d, place)
    const photoOkForDep =
      depDay && !capMismatch && !otherCountryPhoto && !attrConflict && !krDepPhoto && photoMatchesVisitedKeys(d, firstKeys)
    const photoOkForRet =
      retDay && !capMismatch && !otherCountryPhoto && !attrConflict && !krDepPhoto && photoMatchesVisitedKeys(d, lastKeys)
    const genericForTitle = photoTooGenericForSpecificTitle(d)
    // REGRESSION-FREEZE[register-after-photo-1205]: 저장 영문 명소명이 그날 일정에서 뽑은 명소(planDayPhotoSave)와 같으면 그날 장소 사진.
    // 한글 캡션은 그날 제목·동선 글자를 그대로 옮긴 경우에만 '사진과 다름'에서 뺀다(언어만 다른 같은 장소). 다른 나라·한국 출발 도시 사진은 그대로 막는다 — manifest
    const capFromDay = captionCopiedFromDayText(d)
    const planSightOk =
      (!capMismatch || capFromDay) &&
      !otherCountryPhoto &&
      !krDepPhoto &&
      dayPhotoLabelMatchesDayPlan(d as Record<string, unknown>, days as Record<string, unknown>[], `${destination ?? ''} ${input.primaryDestination ?? ''}`, { allowCity: false })
    const allowedByRelaxation =
      !genericForTitle && !attrConflict && (captionOnRoute || sameCityLandmarkOk || photoOkForDep || photoOkForRet || planSightOk)
    const wantReplace =
      genericForTitle ||
      attrConflict ||
      (!allowedByRelaxation &&
        (cityClash || captionMismatch || capMismatch || (titleParts.length > 0 && !onRoute && !!photoSight)))
    if (allowedByRelaxation || (!wantReplace && !capMismatch && !cityClash && !genericForTitle)) continue
    let hit: PhotoPoolPixabayRow | null = null
    const destText = `${destination ?? ''} ${title ?? ''}`
    const slotText = `${d.title ?? ''} ${d.routeText ?? ''} ${d.city ?? ''} ${titlePlace}`
    const depRetQuery =
      depDay && !allowedByRelaxation
        ? placeLabelFromKeys(firstKeys)
        : retDay && !allowedByRelaxation
          ? placeLabelFromKeys(lastKeys)
          : ''
    const queries = [
      depRetQuery,
      ...titleParts,
      d.imageKeyword ?? '',
      titlePlace,
    ].filter(Boolean) as string[]
    for (const q of queries) {
      hit = findPoolPhoto(pool, q, {
        excludeUrls: usedUrls,
        country: input.country ?? input.countryKey ?? null,
        destText,
        slotPlaceText: depRetQuery ? `${slotText} ${depRetQuery}` : slotText,
        allowCityOnly: !!depRetQuery,
      })
      if (hit) break
    }
    if (hit?.filePath) {
      const from = {
        imageUrl: d.imageUrl,
        imageKeyword: d.imageKeyword,
        imageSource: d.imageSource,
        imageDisplayName: d.imageDisplayName,
      }
      d.imageUrl = hit.filePath
      d.imageKeyword = hit.attractionName ?? d.imageKeyword
      d.imageDisplayName = hit.attractionName ?? d.imageDisplayName
      d.imagePhotographer = hit.photographer ?? d.imagePhotographer
      d.imageSourcePageUrl = hit.sourceUrl ?? d.imageSourcePageUrl
      d.imageSource = {
        sight: hit.attractionName ?? 'Pixabay',
        source: 'Pixabay',
        cityMatch: 'pool',
        externalId: hit.sourcePhotoId ?? undefined,
        originalLink: hit.sourceUrl ?? undefined,
        photographer: hit.photographer ?? undefined,
      }
      usedUrls.add(hit.filePath)
      fixes.push({
        field: `schedule.day${d.day ?? i + 1}.photo`,
        from,
        to: { imageUrl: d.imageUrl, imageDisplayName: d.imageDisplayName, imageSource: d.imageSource },
        reason: 'day_photo_place_mismatch',
        note: `PhotoPool Pixabay(${hit.sourcePhotoId}) 로 그날 장소 사진을 교체한다.`,
      })
      log.push(`fix(5): day ${d.day ?? i + 1} photo → ${hit.sourcePhotoId} ${hit.attractionName}`)
    } else if (capMismatch) {
      holds.push({
        reason: 'day_photo_place_mismatch',
        detail: `day ${d.day ?? i + 1} 캡션(${d.imageDisplayName || d.imageKeyword || ''}) 이 사진과 다름(동선에 있어도 보류)`,
        autoFixed: false,
      })
      log.push(`hold(5): day ${d.day ?? i + 1} caption vs photo mismatch — not skipped for being on-route`)
    } else if (cityClash) {
      holds.push({
        reason: 'day_photo_place_mismatch',
        detail: `day ${d.day ?? i + 1} 사진(${photoSight || photoN.slice(0, 40)}) 이 제목·동선(${titlePlace || placeN.slice(0, 40)})과 다른데 PhotoPool Pixabay 대체 없음`,
        autoFixed: false,
      })
      log.push(`hold(5): day ${d.day ?? i + 1} no Pixabay match for ${titleParts.join('|') || titlePlace}`)
    } else if (attrConflict) {
      holds.push({
        reason: 'day_photo_place_mismatch',
        detail: `day ${d.day ?? i + 1} 출처 메타(페이지 URL·태그)가 파일명·그날 장소와 다른데 PhotoPool Pixabay 대체 없음`,
        autoFixed: false,
      })
      log.push(`hold(5): day ${d.day ?? i + 1} attribution conflicts with filename or place`)
    } else if (wantReplace) {
      holds.push({
        reason: 'day_photo_place_mismatch',
        detail: `day ${d.day ?? i + 1} 사진이 그날 제목·동선과 다른데 PhotoPool Pixabay 대체 없음`,
        autoFixed: false,
      })
      log.push(`hold(5): day ${d.day ?? i + 1} place mismatch held (no skip for on-route)`)
    }
  }

  // Cover city vs destination (0270 Golden Bridge / Da Nang on Clark)
  if (input.bgImageUrl || input.bgImageCityName || input.bgImagePlaceName) {
    const fileBase = fileNameFromUrl(String(input.bgImageUrl ?? ''))
    const cover = `${fileBase} ${sanitizeFilenamePlace(String(input.bgImageCityName ?? ''))} ${sanitizeFilenamePlace(String(input.bgImagePlaceName ?? ''))}`
    const coverKeys = textCityKeys(cover)
    const destKeys = destinationTravelKeys(`${destination ?? ''} ${title ?? ''}`)
    if (coverKeys.size > 0 && destKeys.size > 0 && ![...coverKeys].some((k) => destKeys.has(k))) {
      const query = String(destination ?? title ?? '')
      const hit = findPoolPhoto(pool, query, {
        country: input.country ?? input.countryKey ?? null,
        destText: query,
        slotPlaceText: query,
        allowCityOnly: true,
      })
      if (hit?.filePath) {
        bgImageUrl = hit.filePath
        fixes.push({
          field: 'bgImageUrl',
          from: input.bgImageUrl,
          to: hit.filePath,
          reason: 'day_photo_place_mismatch',
          note: `대표 사진 도시가 목적지와 달라 PhotoPool Pixabay(${hit.sourcePhotoId}) 로 교체한다.`,
        })
        log.push(`fix(cover): ${hit.sourcePhotoId} ${hit.attractionName}`)
      } else {
        holds.push({
          reason: 'day_photo_place_mismatch',
          detail: `대표 사진 도시(${[...coverKeys].join(',')}) 가 목적지(${[...destKeys].join(',')})와 다른데 PhotoPool Pixabay 대체 없음`,
          autoFixed: false,
        })
        log.push('hold(cover): no honest Pixabay cover match')
      }
    }
  }

  if (isFerryDeparture(input, patchedFlight)) {
    holds.push({
      reason: 'ferry_departure',
      detail: '부산항·여객선 등 선박 출발 상품이라 항공 패키지 자동 등록 대상이 아님',
      autoFixed: false,
    })
    log.push('hold: ferry / passenger-port departure')
  }
  if (isOverseasOrTicketlessDeparture(input)) {
    holds.push({
      reason: 'overseas_departure_flights_separate',
      detail: '현지·해외 출발이거나 항공권 별도 판매라 자동 등록하지 않음',
      autoFixed: false,
    })
    log.push('hold: overseas departure or flights sold separately')
  }
  if (isDomesticDayTrip(input, patchedFlight)) {
    holds.push({
      reason: 'domestic_day_trip',
      detail: '국내 당일 상품이라 해외 패키지 자동 등록 대상이 아님',
      autoFixed: false,
    })
    log.push('hold: domestic day trip')
  }
  let slug = String(input.slug ?? '').trim() || null
  if (!slug) {
    slug = planUniqueProductSlug({
      originSource: input.originSource,
      listingKind: input.listingKind,
      productType: input.productType,
      usedSlugs: input.usedSlugs,
    })
    fixes.push({
      field: 'slug',
      from: input.slug ?? null,
      to: slug,
      reason: 'missing_slug',
      note: '공식 슬러그 규칙(pkg|fit|otr-공급사-NNNN)으로 발급한다. 유일성은 워커가 쓸 때 generateProductSlug 로 확인한다.',
    })
    log.push(`fix: planned slug ${slug}`)
  }
  if (days.length === 0) {
    holds.push({
      reason: 'missing_schedule',
      detail: '일정(schedule) 이 없어 등록할 수 없음',
      autoFixed: false,
    })
    log.push('hold: missing schedule')
  }
  if (!hasFlightData(input.flightStructured) && hasFlightData(patchedFlight)) {
    fixes.push({
      field: 'flightStructured',
      from: input.flightStructured ?? null,
      to: patchedFlight,
      reason: 'missing_flights',
      note: '저장된 rawMeta·flightRaw 를 기존 공급사 파서로 다시 읽어 항공 구간을 채운다.',
    })
    log.push('fix: recovered flights from stored rawMeta')
  }
  if (!hasFlightData(patchedFlight) && !isDomesticDayTrip(input, patchedFlight) && !isOverseasOrTicketlessDeparture(input) && !isFerryDeparture(input, patchedFlight)) {
    holds.push({
      reason: 'missing_flights',
      detail: '항공 구간 정보가 없어 등록할 수 없음(원문 rawMeta 에도 없음)',
      autoFixed: false,
    })
    log.push('hold: missing flights (also absent in stored raw)')
  } else if (
    hasFlightData(patchedFlight) &&
    !hasFlightLeg(patchedFlight?.inbound) &&
    !isDomesticDayTrip(input, patchedFlight) &&
    !isOverseasOrTicketlessDeparture(input) &&
    !isFerryDeparture(input, patchedFlight)
  ) {
    holds.push({
      reason: 'missing_return_flight',
      detail: '가는편만 있고 오는편이 없어 등록할 수 없음',
      autoFixed: false,
    })
    log.push('hold: missing return flight (outbound only)')
  }
  const scheduleJsonForReady = JSON.stringify(days)
  let photosReady: boolean | null = input.photosReady ?? null
  const photoPlaceHeld = holds.some((h) => h.reason === 'day_photo_place_mismatch')
  // 봉실장 00:21·00:25: photos_ready 자동 true 는 사진 장소 검사를 통과한 상품만.
  if (isRegisterPendingPhotosReady(bgImageUrl, scheduleJsonForReady) && !photoPlaceHeld) {
    if (photosReady !== true) {
      fixes.push({
        field: 'registerPhotosReady',
        from: photosReady,
        to: true,
        reason: 'photos_not_ready',
        note: '커버와 필수 일차 사진이 있고 장소 검사를 통과해 photos_ready 를 true 로 표시한다.',
      })
      log.push('fix: registerPhotosReady → true (cover + required day photos present, place checks passed)')
    }
    photosReady = true
  } else {
    if (photosReady === true) log.push('photos_ready was true but day photos are incomplete or fail place checks — clear')
    photosReady = false
    holds.push({
      reason: 'photos_not_ready',
      detail: photoPlaceHeld
        ? '일차 사진이 장소 검증을 통과하지 못해 photos_ready 를 켜지 않음'
        : '커버 또는 일차 사진이 아직 없어 photos_ready 를 켜지 않음',
      autoFixed: false,
    })
    log.push('hold: photos_ready not set (photos incomplete or place check failed)')
  }

  if (fixes.length > 0 && input.fixesApplied !== true) {
    const reasons = [...new Set(fixes.map((f) => String(f.reason)))]
    holds.push({
      reason: 'heal_fix_unapplied',
      detail: `자동 수정 ${fixes.length}건(${reasons.join(',')})이 DB에 적용·확인되기 전까지 등록 보류`,
      autoFixed: false,
    })
    log.push('hold: auto-fix pending confirmation (wouldRegister blocked)')
  }

  const unresolved = holds.filter((h) => !h.autoFixed)
  return {
    holds,
    fixes,
    log,
    patched: {
      title,
      localDepartureTag,
      destination,
      primaryDestination,
      days,
      flightStructured: patchedFlight,
      routeSummary: routeFields.routeSummary,
      cities: routeFields.cities,
      citiesCaption: routeFields.citiesCaption,
      itineraries,
      rawMeta: mergeHealSnapshots(
        routeFields.rawMetaObj ? JSON.stringify(routeFields.rawMetaObj) : (input.rawMeta ?? null),
        healSnapshots,
      ),
      bgImageUrl,
      slug,
      photosReady,
      departureAirportLabel,
    },
    wouldAutoFix: fixes.length > 0,
    wouldHold: unresolved.length > 0,
    wouldRegister: unresolved.length === 0,
  }
}

export function formatGateV2Holds(holds: readonly GateV2Hold[]): string {
  return holds
    .map((h) => {
      const ko = h.reason in GATE_V2_REASON_KO ? GATE_V2_REASON_KO[h.reason as GateV2Reason] : h.reason
      return `${h.reason}: ${ko} — ${h.detail}`
    })
    .join(', ')
}

/** Columns the register job would write when persisting an auto-fix patch. Dry-run safe (no I/O). */
export type HealPersistColumns = {
  title?: string | null
  destination?: string | null
  primaryDestination?: string | null
  localDepartureTag?: string[]
  departureAirportLabel?: string | null
  schedule?: string | null
  rawMeta?: string | null
  bgImageUrl?: string | null
  slug?: string | null
  registerPhotosReady?: boolean
  registrationStatus?: string | null
  autoRegisterBlockReason?: string | null
  autoRegisterCheckedAt?: Date | string | null
  needsImageReview?: boolean | null
}

/** Prisma updateMany data: title is required so only include it when it is a string. */
export function healPersistColumnsForPrisma(columns: HealPersistColumns): {
  title?: string
  destination?: string | null
  primaryDestination?: string | null
  localDepartureTag?: string[]
  departureAirportLabel?: string | null
  schedule?: string | null
  rawMeta?: string | null
  bgImageUrl?: string | null
  slug?: string
  registerPhotosReady?: boolean
} {
  const data: {
    title?: string
    destination?: string | null
    primaryDestination?: string | null
    localDepartureTag?: string[]
    departureAirportLabel?: string | null
    schedule?: string | null
    rawMeta?: string | null
    bgImageUrl?: string | null
    slug?: string
    registerPhotosReady?: boolean
  } = {}
  if (typeof columns.title === 'string') data.title = columns.title
  if (columns.destination !== undefined) data.destination = columns.destination
  if (columns.primaryDestination !== undefined) data.primaryDestination = columns.primaryDestination
  if (columns.localDepartureTag !== undefined) data.localDepartureTag = columns.localDepartureTag
  if (columns.departureAirportLabel !== undefined) data.departureAirportLabel = columns.departureAirportLabel
  if (columns.schedule !== undefined) data.schedule = columns.schedule
  if (columns.rawMeta !== undefined) data.rawMeta = columns.rawMeta
  if (columns.bgImageUrl !== undefined) data.bgImageUrl = columns.bgImageUrl
  if (typeof columns.slug === 'string' && columns.slug.trim()) data.slug = columns.slug.trim()
  if (columns.registerPhotosReady !== undefined) data.registerPhotosReady = columns.registerPhotosReady
  return data
}

export type HealPersistWrite = {
  table: 'Product'
  columns: HealPersistColumns
  from: HealPersistColumns
  reasons: string[]
  fixCount: number
  fields: string[]
}

function parseJsonObject(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value)
}

function daysFromSchedule(schedule: string | DayRow[] | null | undefined): DayRow[] {
  if (!schedule) return []
  if (Array.isArray(schedule)) return schedule
  try {
    const v = JSON.parse(schedule) as unknown
    return Array.isArray(v) ? (v as DayRow[]) : []
  } catch {
    return []
  }
}

export type HealSnapshotEntry = {
  atKst: string
  kind: string
  from?: unknown
  fields?: string[]
  reasons?: string[]
  columns?: unknown
  fixCount?: number
  productId?: string
  titleKept?: boolean
}

function isSnapshotEntry(v: unknown): v is HealSnapshotEntry {
  return !!v && typeof v === 'object' && !Array.isArray(v) && typeof (v as HealSnapshotEntry).kind === 'string'
}

/** rawMeta.healSnapshots 를 배열로 읽는다. 예전 객체 형식은 항목으로 펼친다. */
export function listHealSnapshots(rawMeta: string | null | undefined): HealSnapshotEntry[] {
  const base = parseJsonObject(rawMeta)
  if (!base) return []
  const v = base.healSnapshots
  if (Array.isArray(v)) return v.filter(isSnapshotEntry)
  if (v && typeof v === 'object') {
    return Object.entries(v as Record<string, unknown>).map(([kind, val]) => {
      const row = val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : {}
      return { atKst: typeof row.atKst === 'string' ? row.atKst : '', kind, from: val }
    })
  }
  return []
}

function snapshotSafeColumns(cols: HealPersistColumns | undefined): HealPersistColumns | undefined {
  if (!cols) return cols
  if (cols.rawMeta == null) return { ...cols }
  const obj = parseJsonObject(cols.rawMeta)
  if (!obj) return { ...cols }
  const { healSnapshots: _drop, ...rest } = obj
  return { ...cols, rawMeta: JSON.stringify(rest) }
}

export function appendHealSnapshots(rawMeta: string | null | undefined, entries: HealSnapshotEntry[]): string {
  const base = parseJsonObject(rawMeta) ?? {}
  const list = listHealSnapshots(JSON.stringify(base))
  base.healSnapshots = [...list, ...entries]
  return JSON.stringify(base)
}

function mergeHealSnapshots(raw: string | null | undefined, snaps: Record<string, unknown>): string | null {
  if (Object.keys(snaps).length === 0) return raw ?? null
  const entries = Object.entries(snaps).map(([kind, val]) => {
    const row = val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : {}
    return {
      atKst: typeof row.atKst === 'string' ? row.atKst : '',
      kind,
      from: val,
    }
  })
  return appendHealSnapshots(raw, entries)
}

/** 워커 쓰기의 롤백 기록을 rawMeta.healSnapshots[] 에 붙인다(디스크·새 env 없이 DB에 남김). */
export function embedHealRollbackInRawMeta(currentRawMeta: string | null | undefined, rec: HealRollbackRecord): string {
  return appendHealSnapshots(currentRawMeta, [
    {
      atKst: rec.atKst,
      kind: 'product_write',
      productId: rec.productId,
      from: snapshotSafeColumns(rec.from),
      fields: rec.fields,
      reasons: rec.reasons,
      columns: snapshotSafeColumns(rec.columns),
      fixCount: rec.fixCount,
    },
  ])
}

/** Merge patched flight + route rawMeta into a storeable JSON string. */
export function mergePatchedRawMeta(inputRawMeta: string | null | undefined, patched: GateV2Result['patched']): string | null {
  const base = parseJsonObject(patched.rawMeta) ?? parseJsonObject(inputRawMeta) ?? {}
  if (patched.flightStructured) {
    const prev = base.structuredSignals
    const sig =
      prev && typeof prev === 'object' && !Array.isArray(prev) ? { ...(prev as Record<string, unknown>) } : {}
    sig.flightStructured = patched.flightStructured
    base.structuredSignals = sig
  }
  if (Object.keys(base).length === 0) return patched.rawMeta ?? inputRawMeta ?? null
  return JSON.stringify(base)
}

/**
 * Pure planner: the Product columns that would be written if the job persists this heal patch.
 * Returns null when there is nothing to write. Does not touch the DB.
 */
export function buildHealPersistWrite(input: GateV2Input, heal: GateV2Result): HealPersistWrite | null {
  if (heal.fixes.length === 0) return null
  const columns: HealPersistColumns = {}
  const from: HealPersistColumns = {}
  if ((input.title ?? null) !== (heal.patched.title ?? null)) {
    from.title = input.title ?? null
    columns.title = heal.patched.title ?? null
  }
  if ((input.destination ?? null) !== (heal.patched.destination ?? null)) {
    from.destination = input.destination ?? null
    columns.destination = heal.patched.destination ?? null
  }
  if ((input.primaryDestination ?? null) !== (heal.patched.primaryDestination ?? null)) {
    from.primaryDestination = input.primaryDestination ?? null
    columns.primaryDestination = heal.patched.primaryDestination ?? null
  }
  const tagBefore = tagList(input.localDepartureTag)
  const tagAfter = tagList(heal.patched.localDepartureTag)
  if (canonicalJson(tagBefore) !== canonicalJson(tagAfter)) {
    from.localDepartureTag = tagBefore
    columns.localDepartureTag = tagAfter
  }
  const beforeDays = daysFromSchedule(input.schedule)
  if (canonicalJson(beforeDays) !== canonicalJson(heal.patched.days)) {
    from.schedule = typeof input.schedule === 'string' ? input.schedule : input.schedule ? JSON.stringify(input.schedule) : null
    columns.schedule = JSON.stringify(heal.patched.days)
  }
  const nextRaw = mergePatchedRawMeta(input.rawMeta, heal.patched)
  const prevRawObj = parseJsonObject(input.rawMeta)
  const nextRawObj = parseJsonObject(nextRaw)
  if (canonicalJson(prevRawObj) !== canonicalJson(nextRawObj)) {
    from.rawMeta = input.rawMeta ?? null
    columns.rawMeta = nextRaw
  }
  if ((input.bgImageUrl ?? null) !== (heal.patched.bgImageUrl ?? null)) {
    from.bgImageUrl = input.bgImageUrl ?? null
    columns.bgImageUrl = heal.patched.bgImageUrl ?? null
  }
  if ((input.departureAirportLabel ?? null) !== (heal.patched.departureAirportLabel ?? null)) {
    from.departureAirportLabel = input.departureAirportLabel ?? null
    columns.departureAirportLabel = heal.patched.departureAirportLabel ?? null
  }
  const slugBefore = String(input.slug ?? '').trim() || null
  const slugAfter = String(heal.patched.slug ?? '').trim() || null
  if (slugBefore !== slugAfter && slugAfter) {
    from.slug = slugBefore
    columns.slug = slugAfter
  }
  if (heal.patched.photosReady === true && input.photosReady !== true) {
    from.registerPhotosReady = false
    columns.registerPhotosReady = true
  }
  const fields = Object.keys(columns)
  if (fields.length === 0) return null
  return {
    table: 'Product',
    columns,
    from,
    reasons: [...new Set(heal.fixes.map((f) => String(f.reason)))],
    fixCount: heal.fixes.length,
    fields,
  }
}

/** Apply a planned Product patch in memory and mark fixesApplied so heal_fix_unapplied can clear. */
export function applyHealPatchToInput(input: GateV2Input, heal: GateV2Result): GateV2Input {
  const write = buildHealPersistWrite(input, heal)
  return {
    ...input,
    title: heal.patched.title,
    destination: heal.patched.destination,
    primaryDestination: heal.patched.primaryDestination,
    localDepartureTag: heal.patched.localDepartureTag,
    schedule: heal.patched.days,
    flightStructured: heal.patched.flightStructured,
    rawMeta: write?.columns.rawMeta ?? heal.patched.rawMeta ?? input.rawMeta,
    routeSummary: heal.patched.routeSummary,
    cities: heal.patched.cities,
    citiesCaption: heal.patched.citiesCaption,
    itineraries: heal.patched.itineraries,
    bgImageUrl: heal.patched.bgImageUrl,
    slug: heal.patched.slug,
    photosReady: heal.patched.photosReady,
    departureAirportLabel: heal.patched.departureAirportLabel,
    fixesApplied: true,
  }
}

export type HealRollbackRecord = {
  productId: string
  atKst: string
  table: 'Product'
  from: HealPersistColumns
  columns: HealPersistColumns
  reasons: string[]
  fixCount: number
  fields: string[]
}

/** Per-product before-snapshot so a persisted auto-fix can be rolled back. Pure: no I/O. */
export function buildHealRollbackRecord(productId: string, write: HealPersistWrite, at = new Date()): HealRollbackRecord {
  const atKst = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(at).replace(' ', 'T') + '+09:00'
  return {
    productId,
    atKst,
    table: 'Product',
    from: write.from,
    columns: write.columns,
    reasons: write.reasons,
    fixCount: write.fixCount,
    fields: write.fields,
  }
}

export type OpenPhotoSlot = {
  day: number
  query: string
  kind: 'empty' | 'mismatch'
  detail: string
  /**
   * 명소 검색어(영어 최대 2 + 같은 명소 현지어, 칸당 최대 3, photo-slot-query-1204). undefined = 계산 안 함(호출하지 않음 — 한글 query 폴백 없음, 12/05), [] = 검색할 명소 없음(호출하지 않음).
   */
  searchQueries?: SlotSearchQuery[]
}

/** Slots the worker may search Pixabay for (one query each, cache first, no bulk). Passing photos are not listed. */
export function collectOpenPhotoSlots(heal: GateV2Result, opts: { slotQueryV2?: boolean; cityFallback?: boolean; destinationText?: string | null } = {}): OpenPhotoSlot[] {
  const out: OpenPhotoSlot[] = []
  const maxDay = Math.max(1, ...heal.patched.days.map((x, i) => (Math.floor(Number(x.day)) > 0 ? Math.floor(Number(x.day)) : i + 1)))
  for (const h of heal.holds) {
    if (h.reason !== 'day_photo_place_mismatch') continue
    const m = /day\s+(\d+)/.exec(h.detail)
    const day = m ? Number(m[1]) : NaN
    const d = Number.isFinite(day) ? heal.patched.days.find((x) => x.day === day) : undefined
    const query = [d?.title, d?.routeText, d?.city].filter(Boolean).join(' ').trim()
    const kind: OpenPhotoSlot['kind'] = /비어/.test(h.detail) ? 'empty' : 'mismatch'
    const searchQueries =
      opts.slotQueryV2 && d
        ? slotSearchAttempts(
            buildPixabaySlotQueries(d as never, {
              destinationText: opts.destinationText ?? [heal.patched.destination, heal.patched.primaryDestination].filter(Boolean).join(' '),
              maxDay,
              allRows: heal.patched.days as never,
              cityFallback: opts.cityFallback === true,
            }),
          )
        : undefined
    if (query || Number.isFinite(day)) out.push({ day: Number.isFinite(day) ? day : 0, query, kind, detail: h.detail, ...(searchQueries ? { searchQueries } : {}) })
  }
  return out
}

/** Passing day photos (URL + caption) must stay identical in the patch. */
export function passingDayPhotosUntouched(beforeDays: readonly DayRow[], afterDays: readonly DayRow[], fixes: readonly GateV2Fix[]): boolean {
  const touched = new Set(
    fixes
      .map((f) => {
        const m = /schedule\.day(\d+)\.photo/.exec(f.field)
        return m ? Number(m[1]) : null
      })
      .filter((n): n is number => n != null),
  )
  for (const b of beforeDays) {
    const day = b.day
    if (day == null || touched.has(day)) continue
    const a = afterDays.find((d) => d.day === day)
    if (!a) continue
    // Only the photo file must stay. Wrong captions (청주시 as a visited place) may still be wording-fixed.
    if ((b.imageUrl ?? null) !== (a.imageUrl ?? null)) return false
  }
  return true
}
