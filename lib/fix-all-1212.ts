/**
 * fix-all-1212 — 서버(Railway worker) 다시 채우기 작업 하나. 사장님 2026-12-12 12:28 「대추대충 부분적으로 고치지말고 제대로 한번에 끝내자 좀」, 12:45 「박수를 모르는 4일이 나오는자체가 웃기는일이지?」, 12:46 「부분적으로 고치는게 아니라는것 확실하게하라」, 12:49 「삭제해」(AKP616261212003 1건).
 *  - 대상: 7곳(하나·한진·노랑·모두·참좋은·교원·롯데) 해외 상품 전부(등록·대기·사진전보류·자동비공개·반려).
 *  - 쓰는 칸만: tripNights·tripDays(박·일), optionalToursStructured(금액 빈 행만 원문 금액·통화·priceText·priceAmounts), highlightPointsRaw(빈 칸만),
 *    departureAirportLabel·localDepartureTag(빈 칸만, 원문만), country·countryKey(나라 이름 2개 이상 제목인 오스트리아 분류 상품만),
 *    registrationStatus→auto_unpublished(1일 현지 투어, autoUnpublishedAt·autoUnpublishedReason 함께). 제목·가격·스키마 변경 0.
 *  - DELETE 는 AKP616261212003(하나투어 철원 당일, 국내) 1건만: 상품과 딸린 행 전부 NCloud 백업 → 상품 코드로 묶은 트랜잭션 → 지운 상품 수 1 아니면 되돌림.
 *  - 값은 저장 원문(DB·NCloud)과 등록 경로와 같은 코드(register-supplier7-fill · parse2 · match-overseas-product)로만. 공급사 요청 0, LLM 0, 환산 0.
 *  - 쓰기 전 상품별 NCloud 백업 → 트랜잭션 안에서 다시 읽어 같은 조건일 때만 쓰고 쓴 행 수 1 확인(아니면 되돌림).
 *  - 결과표: 칸별 쓰기 전 빈 칸 수·쓴 수·쓴 뒤 빈 칸 수, 원문에 없어 남는 상품(코드·확인한 원문 위치).
 *  - dryRun: 읽기만(백업·쓰기 0).
 * REGRESSION-FREEZE[fix-all-1212]: 요청 행 있을 때만·백업 후 쓰기·칸 제한·삭제 1건(코드 고정) — manifest
 */
import { PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'
import { dictCityByKey, dictCityByName, isCountryOnlyCityKey, isDictCityKey, isTransitDay, mainStayCity, mainStayDaysFromStored, overnightCityOfDay } from '@/lib/parse2/common/main-stay-city'
import { inferSportsThemeTagsFromListingHaystack } from '@/lib/product-listing-kind'
import { planCountryNameFixes } from '@/lib/country-name-canonical-1212'
import { blankCells, optionalStructuredBlank, planDepartureAirport, planTripNights, SUPPLIER7, type FillProduct, type RawContent, type Supplier7 } from '@/lib/register-supplier7-fill'
import { earlyMatchTitleListedMainCountry, matchProductToOverseasNode } from '@/lib/match-overseas-product'
import { fillEmptyCountry, itineraryCountryContradiction, liveItinCountryCtx, type CityRow, type ItinCountryCtx } from '@/lib/itinerary-country-contradiction'
import { resolveProductCountryToKoreanDisplay } from '@/lib/browse-country-url-resolve'
import { isOneDayLocalTour } from '@/lib/register-ingest-reject-day-tour'
import { parseHanatourContentFromStored } from '@/lib/parse2/hanatour/content'
import { parseYbtourContentFromStored } from '@/lib/parse2/ybtour/content'
import { parseModetourContentFromStored } from '@/lib/parse2/modetour/content'
import { parseVerygoodContentFromText } from '@/lib/parse2/verygoodtour/content'
import { hasValue } from '@/lib/parse2/common/spec'
import type { Parse2OptionalTour } from '@/lib/parse2/common/content'
import { readOptionalTourPriceFromRow } from '@/lib/parse2/common/option-price-text'
import { keyPointsFromStoredSignals, keyPointsSourceLocation } from '@/lib/parse2/common/key-points-text'

export const FIX_ALL_1212 = { requestKey: 'fix-all-1212:request', runKey: 'fix-all-1212:run', prefix: 'fix-all-1212' } as const
/** 사장님 12/12 12:49 「삭제해」 — 이 코드 1건만 */
export const FIX_ALL_1212_DELETE = { originSource: 'hanatour', originCode: 'AKP616261212003' } as const
export const FIX_ALL_1212_FIELDS = ['tripNights', 'optionalTourPrice', 'highlightPoints', 'departureAirport', 'country', 'countryItinerary', 'countryEmpty', 'countryAlias', 'countryGroupName', 'destinationName', 'dayTourUnpublish', 'domesticDelete', 'countryTags', 'themeTag', 'mainStayCity', 'hkMacauCountry', 'countryMainStay'] as const
export type FixAllField = (typeof FIX_ALL_1212_FIELDS)[number]
export const DAY_TOUR_UNPUBLISH_REASON = 'fix-all-1212: 1일 현지 투어 수집 제외(사장님 12/11 15:17)'

export type FixAllCountryTag = { countryKey: string; nodeKey: string | null; groupKey: string | null; isPrimary: boolean; sortOrder: number }
export type FixAllCityTag = { cityKey: string; isPrimary: boolean; sortOrder: number }
export type FixAllTagFix = { countryTags: FixAllCountryTag[]; cityTags: FixAllCityTag[] }
export type FixAllProduct = FillProduct & {
  hasOptionalTours?: boolean | null
  countryKey?: string | null
  cityKey?: string | null
  /** 나라·도시 태그(ProductCountryTag·ProductCityTag, sortOrder 순) — 태그 교정·전체 검사용. 안 읽었으면 undefined */
  countryTags?: FixAllCountryTag[] | null
  cityTags?: FixAllCityTag[] | null
  /** 테마 태그(Product.sportsThemeTag) — 안 읽었으면 undefined */
  sportsThemeTag?: string[] | null
}

/**
 * REGRESSION-FREEZE[niagara-border-1212]: 태그 교정은 코드로 고정한 이 1건만(사장님 12/12 17:00 「캐나다 안 뉴욕 카드도 같이 고쳐」, 봉실장 17:45 메가메뉴 캐나다 필터에도 안 나오게).
 * NEP1015(pkg-yb-0117) 뉴욕·워싱턴·나이아가라 7일 — 일정은 뉴욕·워싱턴 D.C.·나이아가라 폭포(해리스버그 경유)·뉴욕이고 캐나다 글자 없음.
 * 미국 동부 상품과 같은 태그 틀(나라 united-states/nyc/americas, 도시 nyc·washington·dc). 미국 트리에는 나이아가라 칸이 없고 도시 태그 niagara 는
 * 메가메뉴 캐나다 > 나이아가라 칸에 걸리므로 넣지 않는다. Product.cityKey 도 niagara → nyc(대표 도시 태그와 같게).
 */
export const FIX_ALL_1212_TAG_FIX: ReadonlyArray<{ originSource: string; originCode: string; cityKey: string } & FixAllTagFix> = [
  {
    originSource: 'ybtour',
    originCode: 'NEP1015',
    cityKey: 'nyc',
    countryTags: [{ countryKey: 'united-states', nodeKey: 'nyc', groupKey: 'americas', isPrimary: true, sortOrder: 0 }],
    cityTags: [
      { cityKey: 'nyc', isPrimary: true, sortOrder: 0 },
      { cityKey: 'washington', isPrimary: false, sortOrder: 1 },
      { cityKey: 'dc', isPrimary: false, sortOrder: 2 },
    ],
  },
]
const tagSig = (t: FixAllTagFix) => JSON.stringify({ c: t.countryTags.map((x) => [x.countryKey, x.nodeKey, x.groupKey, x.isPrimary, x.sortOrder]), y: t.cityTags.map((x) => [x.cityKey, x.isPrimary, x.sortOrder]) })
/** 저장 태그가 교정 대상과 같은지(같으면 쓰지 않음) */
/** 제목(원제목 포함) 테마어 → 테마 태그. 새 상품 등록(register-pre-photo-ingest-confirm)과 같은 함수 */
export function themeTagsFromTitle(p: { title?: string | null; originalTitle?: string | null }): string[] {
  return inferSportsThemeTagsFromListingHaystack([p.title, p.originalTitle].filter(Boolean).join(' '))
}

/** 카드 도시 계획: need = 저장 cityKey 가 카드 도시가 될 수 없음, city = 일정 원문 대표 도시 */
export function mainStayCityPlan(p: Pick<FixAllProduct, 'cityKey' | 'countryKey' | 'title' | 'schedule' | 'itineraryDays'>) {
  const need = !p.cityKey || isCountryOnlyCityKey(p.cityKey) || !isDictCityKey(p.cityKey)
  return { need, city: need ? mainStayCity(mainStayDaysFromStored(p.schedule, p.itineraryDays as any), { countryKey: p.countryKey ?? null, title: p.title }) : null }
}

/** 홍콩·마카오·중국 본토 도시만 센다(중국 본토 도시 심천·주해·광저우 등도 묵는 곳으로 — 경유 허브로 빼지 않음) */
const HK_MO_COUNTRIES: ReadonlySet<string> = new Set(['china', 'hongkong', 'hong-kong', 'macau'])
/** 저장 나라를 실제로 가는가: 제목에 그 나라 이름, 또는 제목·일정 글(마지막 귀국일 제외 — 경유지)에 그 나라 사전 도시 이름 */
function storedCountryVisited(p: Pick<FixAllProduct, 'title' | 'schedule' | 'itineraryDays'>, stored: string): boolean {
  const label = PLACE_DICT_COUNTRIES[stored]
  if (label && String(p.title ?? '').includes(label)) return true
  const texts = [String(p.title ?? ''), ...mainStayDaysFromStored(p.schedule, p.itineraryDays as any).sort((x, y) => (x.day ?? 0) - (y.day ?? 0)).slice(0, -1).map((d) => [d.routeText, d.title, d.city].join(' '))]
  for (const t of texts) for (const w of t.split(/[\s#/,·()\[\]{}\-→>~+&]+/)) { const c = w ? dictCityByName(w) : null; if (c && c.countryKey === stored) return true }
  return false
}
const ALL_TOUR_COUNTRIES: ReadonlySet<string> = new Set(Object.keys(PLACE_DICT_COUNTRIES).filter((k) => k !== 'korea' && k !== 'south-korea'))
/** 나라 판정(규칙 2·3): 일차마다 묵는 도시의 나라를 센다(마지막 날 제외). 묶음 나라 키거나, 저장 나라 0박·다른 나라 2박 이상일 때만 결과를 낸다. 홍콩·마카오·중국은 hkMacauPlan 이 맡는다 */
export function countryMainStayPlan(p: Pick<FixAllProduct, 'countryKey' | 'title' | 'schedule' | 'itineraryDays'>): { best: string; decided: boolean; cityKey: string; nights: Record<string, number>; evidence: string } | null {
  const stored = String(p.countryKey ?? '').trim()
  if (!stored || HK_MO_COUNTRIES.has(stored)) return null
  const isGroup = !PLACE_DICT_COUNTRIES[stored]
  const days = mainStayDaysFromStored(p.schedule, p.itineraryDays as any).slice()
  days.sort((a, b) => (a.day ?? 0) - (b.day ?? 0))
  const per = days.slice(0, -1).map((d) => overnightCityOfDay(d, ALL_TOUR_COUNTRIES))
  const nights: Record<string, number> = {}
  const cityN: Record<string, Record<string, number>> = {}
  const order: string[] = []
  per.forEach((c) => {
    if (!c || !c.cityKey) return
    nights[c.countryKey] = (nights[c.countryKey] ?? 0) + 1
    ;((cityN[c.countryKey] ??= {})[c.cityKey] = (cityN[c.countryKey]![c.cityKey] ?? 0) + 1)
    if (!order.includes(c.countryKey)) order.push(c.countryKey)
  })
  if (!order.length) return null
  let best = order[0]!
  for (const g of order) if (nights[g]! > nights[best]!) best = g
  if (!isGroup && (nights[stored] || nights[best]! < 2 || storedCountryVisited(p, stored))) return null
  const unknown = per.filter((c, i) => !c?.cityKey && !isTransitDay(days[i]!)).length
  const second = Math.max(0, ...order.filter((g) => g !== best).map((g) => nights[g]!))
  const decided = best === 'hong-kong' || best === 'macau' ? false : unknown === 0 ? nights[best]! >= second : nights[best]! > second + unknown
  const cities = Object.entries(cityN[best]!).sort((a, b) => b[1] - a[1])
  return { best, decided, cityKey: cities[0]![0], nights, evidence: '일차별 묵는 곳 ' + per.map((c) => c?.label ?? '-').join(',') + ' · 박 ' + order.map((g) => (PLACE_DICT_COUNTRIES[g] ?? g) + ' ' + nights[g]).join(', ') + (unknown ? ' · 모르는 날 ' + unknown : '') }
}
const HK_MO_LABEL: Record<string, string> = { 'hong-kong': '홍콩', macau: '마카오', china: '중국' }
const HK_MO_GROUP = (countryKey: string): string | null => (countryKey === 'hongkong' || countryKey === 'hong-kong' ? 'hong-kong' : countryKey === 'macau' ? 'macau' : countryKey === 'china' ? 'china' : null)
/** 홍콩·마카오·중국 본토 판정: 일차마다 묵는 곳을 셈(마지막 날 제외). 홍콩·마카오가 일정에 없으면 null */
export function hkMacauPlan(p: Pick<FixAllProduct, 'countryKey' | 'title' | 'schedule' | 'itineraryDays' | 'cityKey'>): { stored: string | null; best: string; decided: boolean; cityKey: string; nights: Record<string, number>; mixed: boolean; evidence: string } | null {
  const stored = p.countryKey ? HK_MO_GROUP(p.countryKey === 'hong-kong' ? 'hongkong' : p.countryKey) : null
  if (p.countryKey && !stored) return null
  const days = mainStayDaysFromStored(p.schedule, p.itineraryDays as any).slice()
  days.sort((a, b) => (a.day ?? 0) - (b.day ?? 0))
  const per = days.slice(0, -1).map((d) => overnightCityOfDay(d, HK_MO_COUNTRIES))
  const nights: Record<string, number> = {}
  const cityN: Record<string, Record<string, number>> = {}
  const order: string[] = []
  per.forEach((c) => {
    const g = c ? HK_MO_GROUP(c.countryKey) : null
    if (!c || !g || !c.cityKey) return
    nights[g] = (nights[g] ?? 0) + 1
    ;((cityN[g] ??= {})[c.cityKey] = (cityN[g]![c.cityKey] ?? 0) + 1)
    if (!order.includes(g)) order.push(g)
  })
  if (!nights['hong-kong'] && !nights.macau) return null
  let best = order[0]!
  for (const g of order) if (nights[g]! > nights[best]!) best = g
  // 묵는 곳을 모르는 날(-)이 판정을 뒤집을 수 있으면 정하지 않는다(저장 나라 유지, 감사·판단 목록에 남김). 모르는 날이 없을 때 같으면 먼저 간 곳
  const unknown = per.filter((c, i) => !(c && HK_MO_GROUP(c.countryKey)) && !isTransitDay(days[i]!)).length
  const second = Math.max(0, ...order.filter((g) => g !== best).map((g) => nights[g]!))
  const decided = unknown === 0 ? nights[best]! >= second : nights[best]! > second + unknown
  const cities = Object.entries(cityN[best]!).sort((a, b) => b[1] - a[1])
  return { stored, best, decided, cityKey: cities[0]![0], nights, mixed: order.length > 1, evidence: '일차별 묵는 곳 ' + per.map((c) => c?.label ?? '-').join(',') + ' · 박 ' + order.map((g) => HK_MO_LABEL[g] + ' ' + nights[g]).join(', ') + (unknown ? ' · 모르는 날 ' + unknown : '') }
}

/** 사전 도시 cityKey 의 나라 */
function dictCityCountryOf(cityKey: string | null | undefined): string | null {
  const k = String(cityKey ?? '').trim()
  if (!k || !isDictCityKey(k)) return null
  return dictCityByKey(k)?.countryKey ?? null
}

export function sameTagSet(a: FixAllTagFix, b: FixAllTagFix): boolean {
  return tagSig(a) === tagSig(b)
}

const has = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const isS7 = (s: string): s is Supplier7 => (SUPPLIER7 as readonly string[]).includes(s)

/** '$' 만 적힌 금액은 그 나라 통화가 달러일 때만 그 통화로 읽는다(봉실장 12/12 12:48). 나라가 불분명하면 null */
const DOLLAR_COUNTRY: Record<string, string> = {
  usa: 'USD', 'united-states': 'USD', us: 'USD', america: 'USD', hawaii: 'USD', guam: 'USD', saipan: 'USD', palau: 'USD', 'northern-mariana': 'USD',
  canada: 'CAD', australia: 'AUD', 'new-zealand': 'NZD', newzealand: 'NZD', singapore: 'SGD', hongkong: 'HKD', 'hong-kong': 'HKD', taiwan: 'TWD',
}
export function dollarCurrencyForCountry(countryKey: string | null | undefined): string | null {
  return DOLLAR_COUNTRY[String(countryKey ?? '').trim().toLowerCase()] ?? null
}
const DOLLAR_ONLY = /\$/
const OTHER_CODE = /\b(USD|EUR|JPY|CNY|RMB|AUD|NZD|CAD|GBP|CHF|THB|VND|PHP|SGD|HKD|TWD|IDR|MYR|KRW)\b|€|¥|£|유로|엔|위안|바트|원/i

type StoredRow = Record<string, unknown>
const amountOf = (r: StoredRow): number | null => {
  const a = typeof r.adultPrice === 'number' ? r.adultPrice : typeof r.priceAdult === 'number' ? r.priceAdult : null
  return a != null && a > 0 ? a : null
}

function parsedOptionalRows(p: FixAllProduct): Parse2OptionalTour[] | null {
  const meta = (() => {
    try {
      return p.rawMeta ? (JSON.parse(p.rawMeta) as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  })()
  const ss = (meta.structuredSignals ?? {}) as Record<string, unknown>
  const row = { code: p.originCode, optstruct: p.optionalToursStructured ?? null, hasopt: p.hasOptionalTours ?? null, ss }
  try {
    if (p.originSource === 'hanatour') return parseHanatourContentFromStored(row as never).optionalTours.rows
    if (p.originSource === 'ybtour') return parseYbtourContentFromStored(row as never).optionalTours.rows
    if (p.originSource === 'modetour') return parseModetourContentFromStored(row as never).optionalTours.rows
    if (p.originSource === 'verygoodtour') {
      const fs = (ss.flightStructured ?? {}) as { rawFlightLines?: unknown }
      const text = Array.isArray(fs.rawFlightLines) ? fs.rawFlightLines.join('\n') : ''
      let os: unknown[] = []
      try {
        os = p.optionalToursStructured ? (JSON.parse(p.optionalToursStructured) as unknown[]) : []
      } catch {
        os = []
      }
      return parseVerygoodContentFromText({ text, optstruct: os as never, ss }).optionalTours.rows
    }
  } catch {
    return null
  }
  return null
}

/** 저장 선택관광 행 중 금액이 빈 행에만 새 파서가 원문에서 읽은 금액을 넣는다(값 있는 행은 그대로) */
export function planOptionalAmounts(p: FixAllProduct, raw: RawContent | null): { json: string | null; filledRows: number; missingRows: number } {
  if (optionalStructuredBlank(p.optionalToursStructured)) {
    // 저장 행이 없고 원문(NCloud) 변환 결과가 있으면 그대로(등록 경로와 같은 칸)
    if (raw?.product.optionalToursStructured) return { json: withDollarRule(raw.product.optionalToursStructured, p.countryKey), filledRows: 1, missingRows: 0 }
    return { json: null, filledRows: 0, missingRows: 0 }
  }
  let stored: StoredRow[]
  try {
    const j = JSON.parse(p.optionalToursStructured!)
    stored = Array.isArray(j) ? (j as StoredRow[]) : []
  } catch {
    return { json: null, filledRows: 0, missingRows: 0 }
  }
  const parsed = parsedOptionalRows(p)
  let filled = 0
  let missing = 0
  const out = stored.map((r, i) => {
    if (amountOf(r) != null) return r
    const nm = String(r.tourName ?? r.name ?? '').trim()
    const pr = parsed ? (parsed.find((x) => x.name === nm) ?? parsed[i]) : undefined
    if (!pr || !hasValue(pr.adult)) {
      // 파서 출력에 없으면 저장 행 자기 글(요금·소요 칸 → 설명 글)에서 통화 붙은 금액만(공통 함수, 환산·추정 없음)
      const str = (k: string) => (typeof (r as Record<string, unknown>)[k] === 'string' ? ((r as Record<string, unknown>)[k] as string) : null)
      const t = readOptionalTourPriceFromRow([str('priceText'), str('durationText'), str('minPaxText')], [str('raw'), str('description'), str('descriptionText'), str('noteText')])
      if (!t) {
        missing++
        return r
      }
      let tc = t.currency
      if (!tc && DOLLAR_ONLY.test(t.text) && !OTHER_CODE.test(t.text)) tc = dollarCurrencyForCountry(p.countryKey)
      filled++
      return { ...r, adultPrice: t.amount, ...(tc ? { currency: tc } : {}), priceText: t.text, ...(t.amounts?.length ? { priceAmounts: t.amounts } : {}) }
    }
    let cur: string | null = hasValue(pr.currency) ? pr.currency.value : null
    const pt = pr.priceText ?? (typeof r.priceText === 'string' ? r.priceText : '')
    if (!cur && DOLLAR_ONLY.test(pt) && !OTHER_CODE.test(pt)) cur = dollarCurrencyForCountry(p.countryKey)
    filled++
    return {
      ...r,
      adultPrice: pr.adult.value,
      ...(cur ? { currency: cur } : {}),
      ...(pr.priceText ? { priceText: pr.priceText } : {}),
      ...(pr.priceAmounts?.length ? { priceAmounts: pr.priceAmounts } : {}),
    }
  })
  return { json: filled ? JSON.stringify(out) : null, filledRows: filled, missingRows: missing }
}

function withDollarRule(json: string, countryKey: string | null | undefined): string {
  try {
    const rows = JSON.parse(json) as StoredRow[]
    return JSON.stringify(
      rows.map((r) => {
        const pt = typeof r.priceText === 'string' ? r.priceText : ''
        if (r.currency == null && DOLLAR_ONLY.test(pt) && !OTHER_CODE.test(pt)) {
          const c = dollarCurrencyForCountry(countryKey)
          return c ? { ...r, currency: c } : r
        }
        return r
      }),
    )
  } catch {
    return json
  }
}

/** 저장 선택관광 행 중 금액 칸이 빈 행이 하나라도 있으면 빈 칸(채우기와 같은 기준 — 참좋은 3 vs 12 불일치 교정) */
export function optionalPriceMissing(p: Pick<FixAllProduct, 'optionalToursStructured'>): boolean {
  if (optionalStructuredBlank(p.optionalToursStructured)) return false
  try {
    const rows = JSON.parse(p.optionalToursStructured!) as StoredRow[]
    return Array.isArray(rows) && rows.some((r) => r && typeof r === 'object' && amountOf(r) == null)
  } catch {
    return false
  }
}

function verygoodHighlight(p: FixAllProduct): string | null {
  if (p.originSource !== 'verygoodtour') return null
  try {
    const meta = p.rawMeta ? (JSON.parse(p.rawMeta) as Record<string, unknown>) : {}
    const ss = (meta.structuredSignals ?? {}) as Record<string, unknown>
    const fs = (ss.flightStructured ?? {}) as { rawFlightLines?: unknown }
    const text = Array.isArray(fs.rawFlightLines) ? fs.rawFlightLines.join('\n') : ''
    const n = parseVerygoodContentFromText({ text, optstruct: [], ss }).notices.highlight
    return hasValue(n) ? n.value : null
  } catch {
    return null
  }
}

export type FixAllPlan = {
  data: Record<string, unknown>
  fields: FixAllField[]
  /** 원문에 없어 비는 칸: 칸 → 확인한 원문 위치 */
  notInRaw: Partial<Record<FixAllField, string>>
  blankBefore: Partial<Record<FixAllField, boolean>>
  deleteProduct?: boolean
  /** 나라·도시 태그 교정(FIX_ALL_1212_TAG_FIX 의 1건만) — 같은 트랜잭션에서 그 상품 태그만 지우고 새로 넣는다 */
  tags?: { before: FixAllTagFix; after: FixAllTagFix }
  /** 칸별 근거(원문 칸·위치) — 박 수 근거 기록(사장님 12/12 13:15) */
  evidence?: Partial<Record<FixAllField, string>>
}

let defaultItinCtx: ItinCountryCtx | null = null
export function fixAllItinCtx(cities?: readonly CityRow[]): ItinCountryCtx {
  if (cities) return liveItinCountryCtx((x) => matchProductToOverseasNode(x as never) as never, resolveProductCountryToKoreanDisplay, cities)
  return (defaultItinCtx ??= liveItinCountryCtx((x) => matchProductToOverseasNode(x as never) as never, resolveProductCountryToKoreanDisplay))
}

export function planFixAll(p: FixAllProduct, raw: RawContent | null, itinCtx?: ItinCountryCtx): FixAllPlan {
  const plan: FixAllPlan = { data: {}, fields: [], notInRaw: {}, blankBefore: {} }
  if (p.originSource === FIX_ALL_1212_DELETE.originSource && p.originCode === FIX_ALL_1212_DELETE.originCode) {
    plan.deleteProduct = true
    plan.fields.push('domesticDelete')
    plan.blankBefore.domesticDelete = true
    return plan
  }
  // 박·일
  plan.blankBefore.tripNights = p.tripNights == null
  if (p.tripNights == null) {
    const t = planTripNights(p, raw)
    if (t.patch) {
      plan.data.tripNights = t.patch.tripNights
      plan.data.tripDays = t.patch.tripDays
      plan.fields.push('tripNights')
      plan.evidence = { ...(plan.evidence ?? {}), tripNights: (t.basis ?? '') + ': ' + (t.evidence ?? '') }
    } else plan.notInRaw.tripNights = 'Product.title(# 앞)·originalTitle·duration·NCloud 원문(한진 trPrdLodgNody·노랑 scheduleDetailTm 날짜·롯데 여행기간)·ProductDeparture 항공 시각·schedule[].hotelText·ItineraryDay.hotelText·기내 박 표시' + (raw ? ' (NCloud 확인함)' : ' (NCloud 원문 없음)')
  }
  // 선택관광 금액
  plan.blankBefore.optionalTourPrice = optionalPriceMissing(p) || (optionalStructuredBlank(p.optionalToursStructured) && p.hasOptionalTours === true)
  const o = planOptionalAmounts(p, raw)
  if (o.json) {
    plan.data.optionalToursStructured = o.json
    plan.fields.push('optionalTourPrice')
  } else if (plan.blankBefore.optionalTourPrice) plan.notInRaw.optionalTourPrice = 'Product.optionalToursStructured[].priceText·durationText·raw·description(통화 붙은 금액 없음)·rawMeta.structuredSignals 파서 출력' + (raw ? '·NCloud 원문' : '')
  // 핵심 포인트
  const kpBlank = !has(p.highlightPointsRaw) && !has(p.highlightPoints)
  plan.blankBefore.highlightPoints = kpBlank
  if (kpBlank) {
    const ss = (() => {
      try {
        const m = p.rawMeta ? (JSON.parse(p.rawMeta) as Record<string, unknown>) : {}
        return (m.structuredSignals ?? null) as Record<string, unknown> | null
      } catch {
        return null
      }
    })()
    const v = raw?.product.highlightPointsRaw ?? verygoodHighlight(p) ?? keyPointsFromStoredSignals(p.originSource, ss)?.text ?? null
    if (v) {
      plan.data.highlightPointsRaw = v
      plan.fields.push('highlightPoints')
    } else plan.notInRaw.highlightPoints = keyPointsSourceLocation(p.originSource) + (raw ? ' (NCloud 원문 확인함)' : ' (NCloud 원문 없음·서버에서 다시 확인)')
  }
  // 출발공항(원문만, 인천 짐작 0)
  const b = blankCells(p)
  plan.blankBefore.departureAirport = b.departureAirport
  if (b.departureAirport) {
    const r = planDepartureAirport(p, raw)
    if (r.patch?.departureAirportLabel) {
      plan.data.departureAirportLabel = r.patch.departureAirportLabel
      if (r.patch.localDepartureTag?.length) plan.data.localDepartureTag = [...r.patch.localDepartureTag]
      plan.fields.push('departureAirport')
      ;(plan.evidence ??= {}).departureAirport = r.patch.departureAirportLabel + ' · ' + String(r.basis ?? r.reason)
    } else plan.notInRaw.departureAirport = 'Product.originalTitle·rawTitle·flightAdminJson·rawMeta 항공 구조·ProductDeparture 출발공항·모임 칸' + (raw ? '·NCloud 가는편 출발공항' : '') + (r.reason === 'DEFAULT_INCHEON_NOT_STORED' ? ' (기본 규칙 인천 — 원문 표기 없음)' : '')
  }
  // 나라: 오스트리아로 분류된 상품 중 제목에 나라 이름 2개 이상
  if (p.country === '오스트리아' || p.countryKey === 'austria') {
    const m = earlyMatchTitleListedMainCountry({ title: p.title } as never)
    plan.blankBefore.country = !!m && m.countryKey !== 'austria'
    if (m && m.countryKey !== 'austria' && m.countryKey) {
      plan.data.country = m.countryLabel
      plan.data.countryKey = m.countryKey
      plan.fields.push('country')
    }
  }
  // 나라·목적지·cityKey 가 일정 원문 도시와 분명히 어긋남 → 일정 나라로(제목은 그대로) — lib/itinerary-country-contradiction.ts
  {
    // 위 오스트리아 규칙이 나라를 이미 고쳤으면 고친 나라 기준으로 목적지·cityKey 만 본다
    const pc = 'countryKey' in plan.data ? { ...p, countryKey: String(plan.data.countryKey), country: String(plan.data.country ?? p.country ?? '') } : p
    const f = itineraryCountryContradiction(pc, itinCtx ?? fixAllItinCtx())
    if (f && 'countryKey' in plan.data) {
      delete f.data.countryKey
      delete f.data.country
    }
    plan.blankBefore.countryItinerary = !!f
    if (f && Object.keys(f.data).length) {
      Object.assign(plan.data, f.data)
      plan.fields.push('countryItinerary')
      const b = f.before
      ;(plan.evidence ??= {}).countryItinerary =
        'before ' + JSON.stringify({ countryKey: b.countryKey, country: b.country, destination: b.destination, primaryDestination: b.primaryDestination, cityKey: b.cityKey }) +
        ' → after ' + JSON.stringify(f.data) + ' · 일정 나라 일수 ' + JSON.stringify(f.days)
    }
  }
  // 저장 나라 빈 칸 → 원문 도시에서 나라가 정확히 하나일 때만(빈 칸만)
  {
    const e = fillEmptyCountry(p, itinCtx ?? fixAllItinCtx())
    if (e) {
      plan.blankBefore.countryEmpty = true
      if (e.data) {
        Object.assign(plan.data, e.data)
        plan.fields.push('countryEmpty')
        ;(plan.evidence ??= {}).countryEmpty = 'before ' + JSON.stringify({ country: p.country ?? null, countryKey: p.countryKey ?? null }) + ' → after ' + JSON.stringify(e.data) + ' · ' + e.from + ' 나라 ' + JSON.stringify(e.countries)
      } else plan.notInRaw.countryEmpty = e.why + ' ' + JSON.stringify(e.countries) + ' (일차 title·routeText·description → 저장 목적지)'
    }
  }
  // 나라 칸 이름(터키→튀르키예 · 이은 묶음 이름 → 짧은 묶음 이름 · 나라 빈 상품 목적지의 일정 밖 말) — lib/country-name-canonical-1212.ts (사장님 12/12 15:44)
  {
    const cur = { ...p, ...(plan.data as Partial<FixAllProduct>) }
    const fixes = [...planCountryNameFixes(cur).filter((f) => f.item !== 'destinationName'), ...planCountryNameFixes(p).filter((f) => f.item === 'destinationName')]
    for (const f of fixes) {
      plan.blankBefore[f.item] = true
      if ('country' in f.data && 'country' in plan.data) continue
      Object.assign(plan.data, f.data)
      plan.fields.push(f.item)
      ;(plan.evidence ??= {})[f.item] = f.evidence
    }
  }
  // 나라·도시 태그: 코드로 고정한 1건만(FIX_ALL_1212_TAG_FIX). 태그를 읽은 경우에만 본다.
  {
    const t = FIX_ALL_1212_TAG_FIX.find((x) => x.originSource === p.originSource && x.originCode === p.originCode)
    if (t && p.countryTags && p.cityTags) {
      const before: FixAllTagFix = { countryTags: p.countryTags, cityTags: p.cityTags }
      const after: FixAllTagFix = { countryTags: [...t.countryTags], cityTags: [...t.cityTags] }
      const tagsDiffer = !sameTagSet(before, after)
      plan.blankBefore.countryTags = tagsDiffer || (p.cityKey ?? null) !== t.cityKey
      if (plan.blankBefore.countryTags) {
        if (tagsDiffer) plan.tags = { before, after }
        if ((p.cityKey ?? null) !== t.cityKey) plan.data.cityKey = t.cityKey
        else delete plan.data.cityKey
        plan.fields.push('countryTags')
        ;(plan.evidence ??= {}).countryTags = 'before ' + JSON.stringify({ cityKey: p.cityKey ?? null, ...before }) + ' → after ' + JSON.stringify({ cityKey: t.cityKey, ...after })
      }
    }
  }
  // 나라가 묶음 이름(북유럽·중남미·코카서스·아프리카·발칸)이거나, 저장 나라에서 하루도 안 묵는데 다른 나라에서 2박 이상 → 일정 원문에서 가장 많이 묵는 나라로
  // (규칙 2·3: 다나라 상품은 저장 나라를 실제로 방문하면 그대로, 묶음 이름 칸 0). 모르는 날이 뒤집을 수 있으면 정하지 않는다
  if (!plan.deleteProduct && (p.travelScope ?? 'overseas') === 'overseas' && !('countryKey' in plan.data)) {
    const cm = countryMainStayPlan(p)
    if (cm && cm.decided && cm.best !== p.countryKey) {
      const lab = PLACE_DICT_COUNTRIES[cm.best]!
      plan.data.country = lab
      plan.data.countryKey = cm.best
      plan.data.primaryDestination = lab
      plan.data.cityKey = cm.cityKey
      const gi = plan.fields.indexOf('countryGroupName')
      if (gi >= 0) plan.fields.splice(gi, 1)
      plan.fields.push('countryMainStay')
      ;(plan.evidence ??= {}).countryMainStay = 'before ' + JSON.stringify({ countryKey: p.countryKey ?? null, country: p.country ?? null, cityKey: p.cityKey ?? null }) + ' → ' + cm.best + '/' + cm.cityKey + ' · ' + cm.evidence
    } else if (cm && !cm.decided) (plan.notInRaw ??= {}).countryMainStay = '판정 보류(모르는 날이 뒤집을 수 있음) · ' + cm.evidence
  }
  // 홍콩·마카오·중국 본토는 따로: 섞인 상품은 일정 원문에서 묵는 날이 가장 많은 곳(같으면 먼저 간 곳) 나라로 (사장님 12/12 18:45)
  if (!plan.deleteProduct && (p.travelScope ?? 'overseas') === 'overseas' && !('countryKey' in plan.data)) {
    const hm = hkMacauPlan(p)
    if (hm && hm.decided && hm.best !== hm.stored) {
      const lab = HK_MO_LABEL[hm.best]!
      plan.data.country = lab
      plan.data.countryKey = hm.best
      plan.data.primaryDestination = lab
      plan.data.cityKey = hm.cityKey
      plan.fields.push('hkMacauCountry')
      ;(plan.evidence ??= {}).hkMacauCountry = 'before ' + JSON.stringify({ countryKey: p.countryKey ?? null, primaryDestination: p.primaryDestination ?? null, cityKey: p.cityKey ?? null }) + ' → ' + hm.best + ' · ' + hm.evidence
    }
  }
  // 카드 도시: 저장 cityKey 가 비었거나 나라 이름 항목(at·ch·it…)이거나 사전 도시가 아니면 → 일정 원문 대표 도시(가장 많이 묵는 도시, 새 상품 등록과 같은 함수)
  // REGRESSION-FREEZE[niagara-border-1212]
  if (!plan.deleteProduct && (p.travelScope ?? 'overseas') === 'overseas' && !('cityKey' in plan.data)) {
    // 나라를 고친 상품은 고친 나라 기준(저장 cityKey 가 다른 나라 도시면 다시 정함)
    const newCk = 'countryKey' in plan.data ? String(plan.data.countryKey) : null
    const ms = mainStayCityPlan(newCk ? { ...p, countryKey: newCk, cityKey: dictCityCountryOf(p.cityKey) === newCk ? p.cityKey : null } : p)
    if (ms.need && ms.city) {
      plan.data.cityKey = ms.city.cityKey
      plan.fields.push('mainStayCity')
      ;(plan.evidence ??= {}).mainStayCity = 'cityKey ' + (p.cityKey ?? '(빈 칸)') + ' → ' + ms.city.cityKey + '(' + ms.city.label + ', ' + ms.city.nights + '박) · 일차별 묵는 도시 ' + ms.city.perDay.map((c) => c ?? '-').join(',')
    } else if (ms.need) (plan.notInRaw ??= {}).mainStayCity = '일정 원문(schedule[].routeText·title, ItineraryDay.city) 일차마다 묵는 사전 도시 없음 — 비워 둠(추측하지 않음)'
  }
  // 테마 태그 빈 칸 → 제목 테마어(공통 등록 경로와 같은 inferSportsThemeTagsFromListingHaystack)로 채움. 이미 있는 테마 태그는 그대로(사장님 12/12 17:42 「골프는 테마야」)
  if (Array.isArray(p.sportsThemeTag) && p.sportsThemeTag.length === 0) {
    const th = themeTagsFromTitle(p)
    if (th.length) {
      plan.data.sportsThemeTag = th
      plan.fields.push('themeTag')
      ;(plan.evidence ??= {}).themeTag = '제목 테마어 → ' + th.join(',')
    }
  }
  // 1일 현지 투어 → 자동 비공개(상태만)
  const st = p.registrationStatus ?? ''
  if (['registered', 'pending', 'pre_photo_blocked'].includes(st) && isOneDayLocalTour({ title: p.title, duration: p.duration ?? null })) {
    plan.blankBefore.dayTourUnpublish = true
    plan.data.registrationStatus = 'auto_unpublished'
    plan.data.autoUnpublishedReason = DAY_TOUR_UNPUBLISH_REASON
    plan.fields.push('dayTourUnpublish')
  }
  return plan
}

export type FixAllResult = { id: string; src: string; code: string; status: 'written' | 'dry_run' | 'nothing' | 'backup_failed' | 'write_skipped' | 'deleted' | 'delete_refused' | 'error'; fields: FixAllField[]; notInRaw: Partial<Record<FixAllField, string>>; error?: string; values?: Record<string, unknown>; tags?: FixAllPlan['tags']; evidence?: Partial<Record<FixAllField, string>> }

export type FixAllTable = {
  products: number
  /** 칸 → 공급사 → { before: 빈 칸 수, planned: 채울 수, written: 쓴 수, after: 쓴 뒤 빈 칸 수, notInRaw: 원문에 없는 수 } */
  fields: Record<string, Record<string, { before: number; planned: number; written: number; after: number; notInRaw: number }>>
  byStatus: Record<string, number>
}

export function buildFixAllTable(results: FixAllResult[], blank: Map<string, FixAllPlan['blankBefore']>, dryRun: boolean): FixAllTable {
  const t: FixAllTable = { products: results.length, fields: {}, byStatus: {} }
  for (const r of results) {
    t.byStatus[r.status] = (t.byStatus[r.status] ?? 0) + 1
    const bb = blank.get(r.id) ?? {}
    for (const f of FIX_ALL_1212_FIELDS) {
      const c = ((t.fields[f] ??= {})[r.src] ??= { before: 0, planned: 0, written: 0, after: 0, notInRaw: 0 })
      const wasBlank = !!bb[f]
      const did = r.fields.includes(f)
      const ok = did && (r.status === 'written' || r.status === 'deleted')
      if (wasBlank) c.before++
      if (did) c.planned++
      if (ok) c.written++
      if (wasBlank && !(dryRun ? did : ok)) c.after++
      if (r.notInRaw[f]) c.notInRaw++
    }
  }
  return t
}

export function renderFixAllTableMd(t: FixAllTable, meta: { runAt: string; dryRun?: boolean }): string {
  const L = [`# fix-all-1212 ${meta.dryRun ? '(dry-run: after = 채운 뒤 예상)' : ''} — ${meta.runAt}`, '', `상품 ${t.products} · ${Object.entries(t.byStatus).map(([k, v]) => `${k} ${v}`).join(' · ')}`, '', '| 칸 | 공급사 | 쓰기 전 빈 칸 | 채울 수 | 쓴 수 | 쓴 뒤 빈 칸 | 원문에 없음 |', '|---|---|---|---|---|---|---|']
  for (const [f, m] of Object.entries(t.fields)) for (const [s, c] of Object.entries(m)) if (c.before || c.planned || c.notInRaw) L.push(`| ${f} | ${s} | ${c.before} | ${c.planned} | ${c.written} | ${c.after} | ${c.notInRaw} |`)
  return L.join('\n') + '\n'
}

export type FixAllDeps = {
  listProducts(): Promise<Array<{ id: string; originSource: string; originCode: string }>>
  loadProduct(id: string): Promise<FixAllProduct | null>
  listRaw(s: Supplier7): Promise<Map<string, string[]>>
  readRaw(key: string): Promise<unknown | null>
  hasAdapter(s: Supplier7): boolean
  normalizeRaw(s: Supplier7, code: string, json: unknown): RawContent | null
  backup(productId: string, data: unknown): Promise<void>
  /** 트랜잭션: 다시 읽어 칸이 여전히 그 조건일 때만 쓰고 쓴 행 수 1 아니면 되돌림 */
  write(p: FixAllProduct, plan: FixAllPlan): Promise<number>
  /** 상품과 딸린 행 전부 백업용으로 읽기(삭제 1건 전용) */
  loadForDelete(productId: string): Promise<unknown>
  /** 상품 코드로 묶은 트랜잭션 삭제 — 지운 상품 수(1 아니면 되돌림) */
  deleteOne(productId: string, originSource: string, originCode: string): Promise<number>
  now(): Date
  /** City 표(cityKey·countryKey·한글 이름) — cityKey 교정용. 없으면 cityKey 는 보지 않는다 */
  listCities?(): Promise<CityRow[]>
}

export async function runFixAll1212(deps: FixAllDeps, opts: { dryRun?: boolean; onProgress?: (done: number, total: number) => Promise<unknown> } = {}): Promise<{ results: FixAllResult[]; table: FixAllTable; errors: number }> {
  const refs = await deps.listProducts()
  const rawIndex = new Map<Supplier7, Map<string, string[]>>()
  for (const s of SUPPLIER7) if (deps.hasAdapter(s)) rawIndex.set(s, await deps.listRaw(s).catch(() => new Map()))
  const results: FixAllResult[] = []
  const blank = new Map<string, FixAllPlan['blankBefore']>()
  let errors = 0
  const itinCtx = fixAllItinCtx(deps.listCities ? await deps.listCities().catch(() => []) : undefined)
  for (const ref of refs) {
    if (!isS7(ref.originSource)) continue
    try {
      const p = await deps.loadProduct(ref.id)
      if (!p || p.travelScope !== 'overseas') continue
      let raw: RawContent | null = null
      if (deps.hasAdapter(ref.originSource)) {
        const keys = rawIndex.get(ref.originSource)?.get(p.originCode) ?? []
        for (const k of [...keys].reverse().slice(0, 3)) {
          const j = await deps.readRaw(k).catch(() => null)
          raw = j == null ? null : deps.normalizeRaw(ref.originSource, p.originCode, j)
          if (raw) break
        }
      }
      const plan = planFixAll(p, raw, itinCtx)
      blank.set(p.id, plan.blankBefore)
      const base = { id: p.id, src: p.originSource, code: p.originCode, fields: plan.fields, notInRaw: plan.notInRaw, ...(plan.evidence ? { evidence: plan.evidence } : {}) }
      if (!plan.fields.length) {
        results.push({ ...base, status: 'nothing' })
        continue
      }
      if (opts.dryRun) {
        results.push({ ...base, status: 'dry_run', values: plan.data, ...(plan.tags ? { tags: plan.tags } : {}) })
        continue
      }
      if (plan.deleteProduct) {
        try {
          await deps.backup(p.id, await deps.loadForDelete(p.id))
        } catch (e) {
          results.push({ ...base, status: 'backup_failed', error: String(e instanceof Error ? e.message : e).slice(0, 200) })
          continue
        }
        const n = await deps.deleteOne(p.id, FIX_ALL_1212_DELETE.originSource, FIX_ALL_1212_DELETE.originCode)
        results.push({ ...base, status: n === 1 ? 'deleted' : 'delete_refused' })
        continue
      }
      try {
        await deps.backup(p.id, {
          id: p.id, originSource: p.originSource, originCode: p.originCode, registrationStatus: p.registrationStatus,
          tripNights: p.tripNights ?? null, tripDays: p.tripDays ?? null, optionalToursStructured: p.optionalToursStructured ?? null,
          highlightPointsRaw: p.highlightPointsRaw ?? null, sportsThemeTag: p.sportsThemeTag ?? null, departureAirportLabel: p.departureAirportLabel ?? null, localDepartureTag: p.localDepartureTag ?? [],
          country: p.country ?? null, countryKey: p.countryKey ?? null, destination: p.destination ?? null, primaryDestination: p.primaryDestination ?? null, cityKey: p.cityKey ?? null,
          ...(plan.tags ? { countryTags: plan.tags.before.countryTags, cityTags: plan.tags.before.cityTags } : {}), backedUpAt: deps.now().toISOString(),
        })
      } catch (e) {
        results.push({ ...base, status: 'backup_failed', error: String(e instanceof Error ? e.message : e).slice(0, 200) })
        continue
      }
      const n = await deps.write(p, plan)
      results.push({ ...base, status: n === 1 ? 'written' : 'write_skipped', values: plan.data, ...(plan.tags ? { tags: plan.tags } : {}) })
    } catch (e) {
      errors++
      results.push({ id: ref.id, src: ref.originSource, code: ref.originCode, status: 'error', fields: [], notInRaw: {}, error: String(e instanceof Error ? e.message : e).slice(0, 200) })
    }
    if (opts.onProgress && results.length % 50 === 0) await opts.onProgress(results.length, refs.length).catch(() => undefined)
  }
  return { results, table: buildFixAllTable(results, blank, !!opts.dryRun), errors }
}
