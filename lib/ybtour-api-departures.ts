/**
 * ybtour papi — evCd·goodsCd 가격·출발 메타 (브라우저가 호출하는 공개 JSON).
 *
 * REGRESSION-FREEZE[ybtour-api-departure-collect]: papi.ybtour.co.kr pkg/event — manifest
 * REGRESSION-FREEZE[ybtour-by-goods-departure-list]: by-goods 월별 다출발 — manifest
 * REGRESSION-FREEZE[ybtour-register-ssot-freeze]: goodsCd-only URL → resolveYbtourEvCdForRegisterUrl — manifest
 */
import { seqGap } from '@/lib/supplier-sequential'
import { isDepartureOnSaleForImport } from '@/lib/departure-booking-status'
import { departureInputToYmd } from '@/lib/scrape-date-bounds'
import type { DepartureInput } from '@/lib/upsert-product-departures-ybtour'
import {
  filterRowsBySupplierTripDuration,
  formatSupplierTripDuration,
  parseSupplierTripDurationLabel,
  supplierTripDurationEquals,
  type SupplierTripDuration,
  type SupplierTripDurationFilterStats,
} from '@/lib/supplier-trip-duration'

const YBTOUR_PAPI_BASE = process.env.YBTOUR_PAPI_BASE_URL ?? 'https://papi.ybtour.co.kr'

type YbtourPapiEnvelope<T> = {
  code?: string
  message?: string
  body?: T
}

export type YbtourEventPriceBody = {
  adtPrice?: number
  chdPrice?: number
  infPrice?: number
  bafAdtCost?: number
  bafChdCost?: number
  bafInfCost?: number
  airTaxAdtCost?: number
  airTaxChdCost?: number
  airTaxInfCost?: number
}

export type YbtourEventFirstDisplayBody = {
  evCd?: string
  evNm?: string
  evStartDt?: string
  dspSid1?: string
  dspSid2?: string
  dspSid3?: string
  dspSid4?: string
}

export type YbtourGoodsAvailableDateDayBody = {
  evCd?: string
  evStartDt?: string
  eventMonthList?: {
    minOutStartDt?: string
    maxOutStartDt?: string
  }
}

/** `/pkg/event/by-goods/{goodsCd}/{dspSid}/{YYYYMM}` 행 */
export type YbtourByGoodsEventRow = {
  outStartDt?: string
  outStartMonth?: string
  adtPrice?: number
  bafAdtPrice?: number
  airTaxAdtPrice?: number
  evCd?: string
  evNm?: string
  trCompanyNm?: string | null
  trCompanySnm?: string | null
  evProgDiviNm?: string | null
  avlilBlockQty?: number | null
  startFixOpenYn?: string | null
  /** 출발별 박·일 ('2박4일'·'3박4일') — 같은 goodsCd 에 기간이 섞여 옴 */
  dayStayInfo?: string | null
  /** 출발별 일수 ('4') — 박 수는 없음(2박4일·3박4일 구분 불가) */
  evDayCntList?: string | null
  inArriveDt?: string | null
}

export type YbtourGoodsJoinEventBody = {
  goodsCd?: string
  goodsFeaturesList?: string | null
}

function ybtourPapiHeaders(referer: string): HeadersInit {
  return {
    accept: 'application/json, text/plain, */*',
    'accept-language': 'ko-KR',
    referer,
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  }
}

async function fetchYbtourPapiJson<T>(path: string, referer: string): Promise<T | null> {
  const url = `${YBTOUR_PAPI_BASE.replace(/\/$/, '')}${path}`
  const res = await fetch(url, { method: 'GET', headers: ybtourPapiHeaders(referer) })
  if (!res.ok) return null
  const json = (await res.json()) as YbtourPapiEnvelope<T>
  if (json?.code !== '0000') return null
  return json.body ?? null
}

/** prdt/ybtour 상세 URL의 evCd 쿼리 */
export function parseYbtourEvCdFromUrl(url: string | null | undefined): string | null {
  const m = String(url ?? '').match(/[?&]evCd=([^&]+)/i)
  return m?.[1]?.trim() || null
}

/** prdt/ybtour 상세 URL의 goodsCd 쿼리 */
export function parseYbtourGoodsCdFromUrl(url: string | null | undefined): string | null {
  const m = String(url ?? '').match(/[?&]goodsCd=([^&]+)/i)
  return m?.[1]?.trim() || null
}

const YBTOUR_EVCD_SHAPE = /^([A-Z0-9]+)-(\d{6})/i

/** goodsCd가 evCd 형태(시리즈-YYMMDD…)인지 — by-goods에는 베이스 코드만 통함. */
export function ybtourGoodsCdLooksLikeEvCd(code: string | null | undefined): boolean {
  return YBTOUR_EVCD_SHAPE.test(String(code ?? '').trim())
}

/** evCd형 문자열 → 시리즈 베이스 (EEP1284-260703LO01 → EEP1284). */
export function parseYbtourBaseSeriesFromEvCdShape(code: string | null | undefined): string | null {
  const m = String(code ?? '').trim().match(YBTOUR_EVCD_SHAPE)
  return m?.[1]?.trim() || null
}

/** URL·DB originCode의 goodsCd를 by-goods·available-date용 베이스 코드로 정규화. */
export function normalizeYbtourGoodsCdForApi(
  rawGoodsCd: string | null | undefined,
  originCode?: string | null,
): string | null {
  const urlCd = String(rawGoodsCd ?? '').trim() || null
  const origin = String(originCode ?? '').trim() || null

  const toBase = (code: string): string => {
    if (ybtourGoodsCdLooksLikeEvCd(code)) {
      return parseYbtourBaseSeriesFromEvCdShape(code) ?? code
    }
    return code
  }

  if (urlCd) {
    if (ybtourGoodsCdLooksLikeEvCd(urlCd)) {
      if (origin && !ybtourGoodsCdLooksLikeEvCd(origin)) return origin
      return toBase(urlCd)
    }
    return urlCd
  }

  if (origin) return toBase(origin)
  return null
}

/** 상세 URL + originCode → papi by-goods용 goodsCd. */
export function resolveYbtourGoodsCdForApi(
  detailUrl: string,
  originCode?: string | null,
): string | null {
  const fromUrl = parseYbtourGoodsCdFromUrl(detailUrl)
  const normalized = normalizeYbtourGoodsCdForApi(fromUrl, originCode)
  if (normalized) return normalized

  const evCd = parseYbtourEvCdFromUrl(detailUrl)
  if (evCd) {
    const base = parseYbtourBaseSeriesFromEvCdShape(evCd)
    if (base) return base
  }

  return normalizeYbtourGoodsCdForApi(null, originCode)
}

/** YYYY-MM-DD 구간에 걸치는 YYYYMM 키 (by-goods 월 API용). */
export function ybtourMonthKeysForYmdWindow(fromYmd: string, toYmd: string): string[] {
  const lo = fromYmd <= toYmd ? fromYmd : toYmd
  const hi = fromYmd <= toYmd ? toYmd : fromYmd
  const keys = new Set<string>()
  let cur = lo
  for (let guard = 0; guard < 400 && cur <= hi; guard += 1) {
    keys.add(cur.slice(0, 7).replace('-', ''))
    const [y, m, d] = cur.split('-').map(Number)
    const dt = new Date(Date.UTC(y, m - 1, d))
    dt.setUTCDate(dt.getUTCDate() + 1)
    cur = dt.toISOString().slice(0, 10)
  }
  return [...keys].sort()
}

/** evCd 접미 `-YYMMDD` → 20YY-MM-DD (예: EEP1284-260703LO01 → 2026-07-03) */
export function parseYbtourDepartureYmdFromEvCd(evCd: string | null | undefined): string | null {
  const m = String(evCd ?? '').match(/-(\d{2})(\d{2})(\d{2})/)
  if (!m) return null
  const ymd = `20${m[1]}-${m[2]}-${m[3]}`
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : null
}

export function ybtourYmdFromEvStartDt(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim()
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  return null
}

export function resolveYbtourDepartureYmdForEvCd(
  evCd: string,
  display?: YbtourEventFirstDisplayBody | null,
): string | null {
  return ybtourYmdFromEvStartDt(display?.evStartDt) ?? parseYbtourDepartureYmdFromEvCd(evCd)
}

export async function fetchYbtourEventPrice(
  evCd: string,
  referer: string,
): Promise<YbtourEventPriceBody | null> {
  return fetchYbtourPapiJson<YbtourEventPriceBody>(
    `/pkg/event/${encodeURIComponent(evCd)}/price`,
    referer,
  )
}

export async function fetchYbtourEventFirstDisplay(
  evCd: string,
  referer: string,
): Promise<YbtourEventFirstDisplayBody | null> {
  return fetchYbtourPapiJson<YbtourEventFirstDisplayBody>(
    `/pkg/event/${encodeURIComponent(evCd)}/first-display`,
    referer,
  )
}

/**
 * first-display.evNm이 비어도 by-goods 행 evNm으로 등록 상품명 복구.
 * REGRESSION-FREEZE[ybtour-register-listing-title-fallback]: by-goods evNm 제목 복구 — manifest
 */
export function pickYbtourListingTitleFromPapiSources(args: {
  firstDisplayEvNm?: string | null
  byGoodsEvNmForSeed?: string | null
  byGoodsAnyEvNm?: string | null
}): string | null {
  for (const raw of [args.firstDisplayEvNm, args.byGoodsEvNmForSeed, args.byGoodsAnyEvNm]) {
    const t = String(raw ?? '')
      .replace(/\s+/g, ' ')
      .trim()
    if (t.length < 4) continue
    if (t === '미지정' || t === '미입력' || t === '상품명 없음') continue
    return t
  }
  return null
}

export async function fetchYbtourGoodsAvailableDateDay(
  goodsCd: string,
  referer: string,
): Promise<YbtourGoodsAvailableDateDayBody | null> {
  return fetchYbtourPapiJson<YbtourGoodsAvailableDateDayBody>(
    `/pkg/goods/${encodeURIComponent(goodsCd)}/available-date/day`,
    referer,
  )
}

/** goodsCd 상품 특성(최소 출발 인원 등) — `/pkg/goods/join-event/{goodsCd}`. */
export async function fetchYbtourGoodsJoinEvent(
  goodsCd: string,
  referer: string,
): Promise<YbtourGoodsJoinEventBody | null> {
  return fetchYbtourPapiJson<YbtourGoodsJoinEventBody>(
    `/pkg/goods/join-event/${encodeURIComponent(goodsCd)}`,
    referer,
  )
}

export function parseYbtourMinPaxFromGoodsFeaturesList(features: string | null | undefined): number | null {
  const m = String(features ?? '').match(/(\d+)\s*명\s*이상\s*출발/)
  if (!m?.[1]) return null
  const n = Number(m[1])
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null
}

function ybtourStatusRawFromByGoodsRow(row: YbtourByGoodsEventRow): string | null {
  const nm = String(row.evProgDiviNm ?? '').trim()
  if (nm) return nm
  if (String(row.startFixOpenYn ?? '').toUpperCase() === 'Y') return '출발확정'
  return null
}

function ybtourSeatFieldsFromByGoodsRow(row: YbtourByGoodsEventRow): {
  seatCount: number | null
  seatsStatusRaw: string | null
} {
  const qty = Number(row.avlilBlockQty ?? NaN)
  if (!Number.isFinite(qty) || qty <= 0) return { seatCount: null, seatsStatusRaw: null }
  const seatCount = Math.trunc(qty)
  return { seatCount, seatsStatusRaw: `잔여${seatCount}석` }
}

export async function fetchYbtourEventByGoodsMonth(
  goodsCd: string,
  dspSid: string,
  monthKey: string,
  referer: string,
): Promise<YbtourByGoodsEventRow[]> {
  if (!/^\d{6}$/.test(monthKey)) return []
  const body = await fetchYbtourPapiJson<YbtourByGoodsEventRow[]>(
    `/pkg/event/by-goods/${encodeURIComponent(goodsCd)}/${encodeURIComponent(dspSid)}/${monthKey}`,
    referer,
  )
  return Array.isArray(body) ? body : []
}

/** first-display dspSid4 → dspSid3 (URL dspSid는 by-goods에 통하지 않음). */
export function resolveYbtourByGoodsDspSid(display: YbtourEventFirstDisplayBody | null): string | null {
  const s4 = String(display?.dspSid4 ?? '').trim()
  if (s4) return s4
  const s3 = String(display?.dspSid3 ?? '').trim()
  return s3 || null
}

export function ybtourByGoodsRowToAdultPrice(row: YbtourByGoodsEventRow | null | undefined): number | null {
  if (!row) return null
  const base = Number(row.adtPrice ?? 0)
  const baf = Number(row.bafAdtPrice ?? 0)
  const tax = Number(row.airTaxAdtPrice ?? 0)
  const total = base + (Number.isFinite(baf) ? baf : 0) + (Number.isFinite(tax) ? tax : 0)
  return Number.isFinite(total) && total > 0 ? total : null
}

export function ybtourByGoodsRowToDepartureInput(row: YbtourByGoodsEventRow | null | undefined): DepartureInput | null {
  if (!row) return null
  const evCd = String(row.evCd ?? '').trim()
  const departureDate = ybtourYmdFromEvStartDt(row.outStartDt)
  const adultPrice = ybtourByGoodsRowToAdultPrice(row)
  if (!evCd || !departureDate || adultPrice == null) return null
  const { seatCount, seatsStatusRaw } = ybtourSeatFieldsFromByGoodsRow(row)
  const carrier =
    String(row.trCompanyNm ?? '').trim() || String(row.trCompanySnm ?? '').trim() || null
  const statusRaw = ybtourStatusRawFromByGoodsRow(row)
  // REGRESSION-FREEZE[departure-onsale-import-filter]: drop 마감 only — keep 대기예약 — manifest
  if (!isDepartureOnSaleForImport(statusRaw)) return null
  return {
    departureDate,
    adultPrice,
    childBedPrice: null,
    infantPrice: null,
    statusRaw,
    seatsStatusRaw,
    seatCount,
    carrierName: carrier,
    supplierDepartureCodeCandidate: `ybtour:${evCd}`,
    localPriceText: `ybtour:by-goods evCd=${evCd}`.slice(0, 200),
  }
}

/** by-goods 행 기간(박·일) — dayStayInfo 만 읽음. 없거나 못 읽으면 null(추정하지 않음). */
export function ybtourByGoodsRowTripDuration(
  row: YbtourByGoodsEventRow | null | undefined,
): SupplierTripDuration | null {
  return parseSupplierTripDurationLabel(String(row?.dayStayInfo ?? '').trim() || null)
}

export type YbtourByGoodsDurationFilterResult = {
  inputs: DepartureInput[]
  warnings: string[]
  stats: SupplierTripDurationFilterStats
  /** 상품 기간을 아는데 응답 출발이 전부 다른 기간 — 상품 기간값 의심(판매종료로 보지 않음) */
  allMismatch: boolean
}

/**
 * by-goods (행, 매핑된 출발) 쌍을 상품 기간으로 거른다.
 * - expected 없음: 거르지 않음(지금 동작), 응답 기간이 둘 이상이면 경고만.
 * - expected 있음: 다른 기간 출발 제외, 기간 못 읽는 출발은 남김. 같은 날짜에서는 기간 일치 출발이 앞에 오게(날짜 첫 행 고르는 곳에서 이기도록).
 */
export function filterYbtourByGoodsInputsByTripDuration(
  pairs: readonly { row: YbtourByGoodsEventRow; input: DepartureInput }[],
  expected: SupplierTripDuration | null | undefined,
  label = '[ybtour] by-goods',
): YbtourByGoodsDurationFilterResult {
  const filtered = filterRowsBySupplierTripDuration(
    pairs,
    (p) => ybtourByGoodsRowTripDuration(p.row),
    expected ?? null,
    label,
  )
  let kept = filtered.rows
  if (expected) {
    const rank = (p: { row: YbtourByGoodsEventRow }) =>
      supplierTripDurationEquals(ybtourByGoodsRowTripDuration(p.row), expected) ? 0 : 1
    const dateKey = (p: { input: DepartureInput }) => departureInputToYmd(p.input.departureDate) ?? ''
    // 날짜 묶음 순서·묶음 안 원래 순서는 유지하고, 같은 날짜 안에서만 기간 일치 출발을 앞으로
    const firstIndexByDate = new Map<string, number>()
    kept.forEach((p, i) => {
      const d = dateKey(p)
      if (!firstIndexByDate.has(d)) firstIndexByDate.set(d, i)
    })
    kept = kept
      .map((p, i) => ({ p, i }))
      .sort(
        (a, b) =>
          (firstIndexByDate.get(dateKey(a.p)) ?? 0) - (firstIndexByDate.get(dateKey(b.p)) ?? 0) ||
          rank(a.p) - rank(b.p) ||
          a.i - b.i,
      )
      .map((x) => x.p)
  }
  const allMismatch =
    !!expected && filtered.stats.droppedMismatch > 0 && filtered.stats.kept === 0
  const warnings = [...filtered.warnings]
  if (allMismatch) {
    warnings.push(
      `${label}: 응답 출발이 전부 상품 기간 ${formatSupplierTripDuration(expected)}과 다름 — 상품 기간값 의심, E2E 폴백·판매종료 처리 생략`,
    )
  }
  return { inputs: kept.map((p) => p.input), warnings, stats: filtered.stats, allMismatch }
}

function dedupeYbtourInputsByEvCd(inputs: DepartureInput[]): DepartureInput[] {
  const seen = new Set<string>()
  const out: DepartureInput[] = []
  for (const x of inputs) {
    const code = String(x.supplierDepartureCodeCandidate ?? '')
    const key = code.startsWith('ybtour:') ? code : `${x.departureDate}:${x.adultPrice}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(x)
  }
  return out
}

/** URL evCd 출발 행 우선 — productPriceTable·히어로 앵커 SSOT */
export function pickYbtourAnchorDepartureInput(
  inputs: DepartureInput[],
  urlEvCd: string | null | undefined,
): DepartureInput | null {
  const ev = String(urlEvCd ?? '').trim()
  if (ev) {
    const hit = inputs.find((x) => String(x.supplierDepartureCodeCandidate ?? '').includes(ev))
    if (hit) return hit
  }
  return inputs[0] ?? null
}

/** URL evCd first-display 실패(9991 등) 시 available-date/day evCd로 by-goods dspSid seed. */
export function pickYbtourSeedEvCdForByGoods(params: {
  urlEvCd: string | null
  dayEvCd: string | null
  urlEvCdDspSid: string | null
}): string | null {
  const urlEvCd = String(params.urlEvCd ?? '').trim() || null
  const dayEvCd = String(params.dayEvCd ?? '').trim() || null
  const urlEvCdDspSid = String(params.urlEvCdDspSid ?? '').trim() || null
  if (urlEvCd && urlEvCdDspSid) return urlEvCd
  return dayEvCd || urlEvCd
}

async function resolveYbtourSeedEvCd(detailUrl: string, goodsCd: string, referer: string): Promise<string | null> {
  const fromUrl = parseYbtourEvCdFromUrl(detailUrl)
  const day = await fetchYbtourGoodsAvailableDateDay(goodsCd, referer)
  const fromDay = String(day?.evCd ?? '').trim() || null

  let urlEvCdDspSid: string | null = null
  if (fromUrl) {
    const display = await fetchYbtourEventFirstDisplay(fromUrl, referer)
    urlEvCdDspSid = resolveYbtourByGoodsDspSid(display)
  }

  return pickYbtourSeedEvCdForByGoods({
    urlEvCd: fromUrl,
    dayEvCd: fromDay,
    urlEvCdDspSid,
  })
}

export type YbtourRegisterUrlResolved = {
  evCd: string
  goodsCd: string
  referer: string
}

/**
 * remat·라이브 패리티 수집 URL.
 * URL에 evCd가 있으면 유지(편명·시즌 바인딩). goodsCd-only일 때만 seed용 goodsCd URL.
 * REGRESSION-FREEZE[ybtour-register-collect-url-prefer-evcd]: evCd 유지 — manifest
 */
export function resolveYbtourRegisterCollectUrl(
  originUrl: string,
  originCode?: string | null,
): string {
  const trimmed = String(originUrl ?? '').trim()
  if (!trimmed) return trimmed
  if (parseYbtourEvCdFromUrl(trimmed)) return trimmed
  const goodsCd =
    resolveYbtourGoodsCdForApi(trimmed, originCode) ||
    parseYbtourBaseSeriesFromEvCdShape(originCode) ||
    parseYbtourBaseSeriesFromEvCdShape(parseYbtourEvCdFromUrl(trimmed))
  if (!goodsCd) return trimmed
  return `https://prdt.ybtour.co.kr/product/detailPackage?goodsCd=${encodeURIComponent(goodsCd)}`
}

/** 등록·register-facts — URL evCd 또는 goodsCd(+available-date seed) → papi evCd. */
export async function resolveYbtourEvCdForRegisterUrl(
  detailUrl: string,
  originCode?: string | null,
): Promise<YbtourRegisterUrlResolved | null> {
  const trimmed = String(detailUrl ?? '').trim()
  const urlEvCd = parseYbtourEvCdFromUrl(trimmed)

  if (urlEvCd) {
    const goodsCd =
      resolveYbtourGoodsCdForApi(trimmed, originCode) ??
      parseYbtourBaseSeriesFromEvCdShape(urlEvCd) ??
      urlEvCd.split('-')[0] ??
      urlEvCd
    const referer =
      trimmed || `https://prdt.ybtour.co.kr/product/detailPackage?evCd=${encodeURIComponent(urlEvCd)}`
    return { evCd: urlEvCd, goodsCd, referer }
  }

  const goodsCd = resolveYbtourGoodsCdForApi(trimmed, originCode)
  if (!goodsCd) return null

  const referer =
    trimmed || `https://prdt.ybtour.co.kr/product/detailPackage?goodsCd=${encodeURIComponent(goodsCd)}`
  const seedEvCd = await resolveYbtourSeedEvCd(trimmed, goodsCd, referer)
  if (!seedEvCd) return null

  return { evCd: seedEvCd, goodsCd, referer }
}

function ybtourEvCdFromDepartureInput(input: DepartureInput): string | null {
  const code = String(input.supplierDepartureCodeCandidate ?? '')
  if (!code.startsWith('ybtour:')) return null
  const evCd = code.slice('ybtour:'.length).trim()
  return evCd || null
}

function mergeYbtourEvCdPriceIntoDepartureInput(
  base: DepartureInput,
  evCd: string,
  price: YbtourEventPriceBody,
): DepartureInput {
  const departureYmd = departureInputToYmd(base.departureDate)
  if (!departureYmd) return base
  const fromPrice = ybtourEventPriceToDepartureInput(evCd, price, departureYmd)
  if (!fromPrice) return base
  return {
    ...base,
    adultPrice: fromPrice.adultPrice ?? base.adultPrice,
    childBedPrice: fromPrice.childBedPrice ?? base.childBedPrice,
    infantPrice: fromPrice.infantPrice ?? base.infantPrice,
    localPriceText: `ybtour:by-goods+price evCd=${evCd}`.slice(0, 200),
  }
}

/** DB 에 이미 저장된 출발일별 아동·유아가(evCd 기준). 저장 쪽(upsert)은 들어온 값이 비면 이 값을 그대로 유지한다. */
export type YbtourStoredTier = { childBedPrice: number | null; infantPrice: number | null }

/**
 * 아동·유아가 변동 재확인 주기(일). 저장값이 있는 출발일도 이 주기마다 한 번씩은 /price 를 다시 본다.
 * null = 주기 재확인 꺼짐(저장값이 없는 출발일만 요청). 값은 12/8 02:00 실측 후 봉실장 결정 — 지금은 자리만 둔다.
 */
export const YBTOUR_EVCD_TIER_RECHECK_DAYS: number | null = null

function positiveTier(v: number | null | undefined): boolean {
  return v != null && Number.isFinite(v) && v > 0
}

/** 저장값이 아동·유아 둘 다 있으면(> 0) 요청 없이 저장값을 쓴다(upsert 가 유지). 하나라도 없으면 요청 */
export function ybtourStoredTierComplete(t: YbtourStoredTier | null | undefined): boolean {
  return !!t && positiveTier(t.childBedPrice) && positiveTier(t.infantPrice)
}

/**
 * 출발일별 재확인 차례인지: evCd 해시를 주기로 나눈 나머지가 오늘(일 번호)의 나머지와 같으면 오늘 다시 본다.
 * 상태를 저장하지 않아도 출발일마다 주기당 1번씩 고르게 돈다(스키마 변경 없음).
 */
export function ybtourEvCdTierRecheckDue(evCd: string, todayYmd: string, recheckDays: number | null | undefined): boolean {
  if (recheckDays == null || !Number.isFinite(recheckDays) || recheckDays < 1) return false
  const days = Math.floor(recheckDays)
  const dayNo = Math.floor(Date.parse(`${todayYmd}T00:00:00.000Z`) / 86_400_000)
  if (!Number.isFinite(dayNo)) return false
  let h = 0
  for (const ch of evCd) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h % days === ((dayNo % days) + days) % days
}

export type YbtourEvCdPriceEnrichOptions = {
  concurrency?: number
  pauseMs?: number
  /** evCd → 저장된 아동·유아가. 있으면 저장값이 빈 출발일만 요청한다(봉실장 06:24 결정) */
  storedTierByEvCd?: ReadonlyMap<string, YbtourStoredTier>
  /** 재확인 주기(일). 기본 YBTOUR_EVCD_TIER_RECHECK_DAYS */
  tierRecheckDays?: number | null
  /** 재확인 차례 계산용 오늘(YYYY-MM-DD, KST). 기본 오늘 */
  todayYmd?: string
}

function ybtourEvCdPriceEnrichPauseMs(): number {
  // 공급사 요청 간격 규칙(노랑 4~7초, lib/supplier-sequential.ts): 환경값으로 줄일 수 없다. 옵션 pauseMs 를 명시한 호출만 그 값을 쓴다.
  return -1
}

function ybtourEvCdPriceEnrichConcurrency(): number {
  const raw = Number(process.env.YBTOUR_EVCD_PRICE_ENRICH_CONCURRENCY ?? '1')
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 1
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** by-goods 행에 evCd별 /price로 아동·유아가(및 성인가 교차) 보강. */
export async function enrichYbtourDepartureInputsWithEvCdPrice(
  inputs: DepartureInput[],
  referer: string,
  options?: YbtourEvCdPriceEnrichOptions,
): Promise<DepartureInput[]> {
  if (inputs.length === 0) return inputs

  const concurrency = Math.max(1, options?.concurrency ?? ybtourEvCdPriceEnrichConcurrency())
  const pauseMs = options?.pauseMs != null ? Math.max(0, options.pauseMs) : ybtourEvCdPriceEnrichPauseMs()
  const out = [...inputs]

  // 사장님 규칙 '동시 1개'(봉실장 05:13): concurrency 옵션·환경값이 2 이상이어도 하나씩 보낸다(concurrency 는 읽기만 하고 무시)
  void concurrency
  const stored = options?.storedTierByEvCd
  const recheckDays = options?.tierRecheckDays !== undefined ? options.tierRecheckDays : YBTOUR_EVCD_TIER_RECHECK_DAYS
  const todayYmd = options?.todayYmd ?? new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
  let sent = false
  for (let start = 0; start < out.length; start += 1) {
    const input = out[start]!
    const evCd = ybtourEvCdFromDepartureInput(input)
    if (!evCd) continue
    if (input.childBedPrice != null && input.infantPrice != null) continue
    // 저장값이 있는 출발일은 요청하지 않는다 — 아동·유아가는 비워 두고 upsert 가 저장값을 유지(upsert-product-departures-ybtour.ts resolveYbtourChildSlotPrice·pickPreservedInfantPriceYbtour)
    if (stored && ybtourStoredTierComplete(stored.get(evCd)) && !ybtourEvCdTierRecheckDue(evCd, todayYmd, recheckDays)) continue
    // 간격은 실제로 보낸 요청 사이에만 둔다
    if (sent) {
      if (pauseMs >= 0) await sleepMs(pauseMs)
      else await seqGap('ybtour')
    }
    sent = true
    const price = await fetchYbtourEventPrice(evCd, referer)
    if (price) out[start] = mergeYbtourEvCdPriceIntoDepartureInput(input, evCd, price)
  }

  return out
}

export function ybtourEventPriceToDepartureInput(
  evCd: string,
  price: YbtourEventPriceBody,
  departureYmd: string,
): DepartureInput | null {
  const adultBase = Number(price.adtPrice ?? 0)
  const baf = Number(price.bafAdtCost ?? 0)
  const airTax = Number(price.airTaxAdtCost ?? 0)
  const adultPrice =
    adultBase +
    (Number.isFinite(baf) ? baf : 0) +
    (Number.isFinite(airTax) ? airTax : 0)
  if (!Number.isFinite(adultPrice) || adultPrice <= 0) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(departureYmd)) return null

  const childBase = Number(price.chdPrice ?? 0)
  const childBaf = Number(price.bafChdCost ?? 0)
  const childTax = Number(price.airTaxChdCost ?? 0)
  const childBedPrice =
    Number.isFinite(childBase) && childBase > 0
      ? childBase +
        (Number.isFinite(childBaf) ? childBaf : 0) +
        (Number.isFinite(childTax) ? childTax : 0)
      : null

  const infBase = Number(price.infPrice ?? 0)
  const infBaf = Number(price.bafInfCost ?? 0)
  const infTax = Number(price.airTaxInfCost ?? 0)
  const infantPrice =
    Number.isFinite(infBase) && infBase > 0
      ? infBase + (Number.isFinite(infBaf) ? infBaf : 0) + (Number.isFinite(infTax) ? infTax : 0)
      : null

  return {
    departureDate: departureYmd,
    adultPrice,
    childBedPrice: childBedPrice,
    infantPrice,
    supplierDepartureCodeCandidate: `ybtour:${evCd}`,
    localPriceText: `ybtour:evCd=${evCd}`.slice(0, 200),
  }
}

/** URL evCd 1건 — 달력 전체가 아닌 현재 이벤트 행 API 수집. */
export async function collectYbtourApiDepartureInputsForUrl(
  detailUrl: string,
): Promise<{ inputs: DepartureInput[]; evCd: string | null; title: string | null }> {
  const evCd = parseYbtourEvCdFromUrl(detailUrl)
  if (!evCd) return { inputs: [], evCd: null, title: null }

  const referer = detailUrl.trim() || `https://prdt.ybtour.co.kr/product/detailPackage?evCd=${evCd}`
  // 가격·display 동시 발사 금지. 기존 sleepMs로 280ms+지터 간격.
  const price = await fetchYbtourEventPrice(evCd, referer)
  await sleepMs(280 + Math.floor(Math.random() * 81))
  const display = await fetchYbtourEventFirstDisplay(evCd, referer)
  if (!price) return { inputs: [], evCd, title: display?.evNm?.trim() || null }

  const departureYmd = resolveYbtourDepartureYmdForEvCd(evCd, display)
  if (!departureYmd) return { inputs: [], evCd, title: display?.evNm?.trim() || null }

  const input = ybtourEventPriceToDepartureInput(evCd, price, departureYmd)
  return {
    inputs: input ? [input] : [],
    evCd,
    title: display?.evNm?.trim() || null,
  }
}

export type YbtourByGoodsCollectOptions = {
  originCode?: string | null
  /** false면 by-goods 성인가만 (커버리지·교차검증용). 기본 true. */
  enrichEvCdPrice?: boolean
  /** 상품 기간(박·일) — 있으면 다른 기간(dayStayInfo) 출발 제외, 없으면 지금 동작 + 섞임 경고 */
  expectedTripDuration?: SupplierTripDuration | null
  /**
   * 등록 경로용: expectedTripDuration 이 없을 때 상세 URL evCd 출발 행의 dayStayInfo 를 상품 기간으로 씀.
   * URL evCd 가 없거나 응답에 그 행이 없으면 거르지 않음(지금 동작 + 섞임 경고).
   */
  expectedTripDurationFromUrlEvCd?: boolean
  /** evCd → 저장된 아동·유아가(정기 sweep 이 DB 에서 읽어 넘김). 저장값이 빈 출발일만 /price 요청 */
  storedTierByEvCd?: ReadonlyMap<string, YbtourStoredTier>
  tierRecheckDays?: number | null
}

/** goodsCd + by-goods 월 API — 180일 다출발 수집 (+ 선택 evCd /price 아동·유아). */
export async function collectYbtourByGoodsApiDepartureInputsForUrl(
  detailUrl: string,
  fromYmd: string,
  toYmd: string,
  options?: YbtourByGoodsCollectOptions,
): Promise<{
  inputs: DepartureInput[]
  goodsCd: string | null
  goodsCdFromUrl: string | null
  dspSid: string | null
  seedEvCd: string | null
  monthKeys: string[]
  rawRowCount: number
  evCdPriceEnriched: boolean
  /** first-display·by-goods evNm 중 등록용 상품명 */
  listingTitle: string | null
  /** 기간 섞임 거르기 경고 (없으면 빈 배열) */
  durationWarnings: string[]
  durationStats: SupplierTripDurationFilterStats | null
  /** 상품 기간을 아는데 응답 출발이 전부 다른 기간 — 판매종료(horizonSoldOut)·E2E 폴백으로 넘기지 말 것 */
  durationAllMismatch: boolean
}> {
  const empty = {
    inputs: [] as DepartureInput[],
    goodsCd: null as string | null,
    goodsCdFromUrl: null as string | null,
    dspSid: null as string | null,
    seedEvCd: null as string | null,
    monthKeys: [] as string[],
    rawRowCount: 0,
    evCdPriceEnriched: false,
    listingTitle: null as string | null,
    durationWarnings: [] as string[],
    durationStats: null as SupplierTripDurationFilterStats | null,
    durationAllMismatch: false,
  }

  const goodsCdFromUrl = parseYbtourGoodsCdFromUrl(detailUrl)
  const goodsCd = resolveYbtourGoodsCdForApi(detailUrl, options?.originCode)
  if (!goodsCd) {
    return { ...empty, goodsCdFromUrl }
  }

  const referer =
    detailUrl.trim() ||
    `https://prdt.ybtour.co.kr/product/detailPackage?goodsCd=${encodeURIComponent(goodsCd)}`
  const seedEvCd = await resolveYbtourSeedEvCd(detailUrl, goodsCd, referer)
  if (!seedEvCd) {
    return { ...empty, goodsCd, goodsCdFromUrl }
  }

  const display = await fetchYbtourEventFirstDisplay(seedEvCd, referer)
  const dspSid = resolveYbtourByGoodsDspSid(display)
  if (!dspSid) {
    return {
      ...empty,
      goodsCd,
      goodsCdFromUrl,
      seedEvCd,
      listingTitle: pickYbtourListingTitleFromPapiSources({ firstDisplayEvNm: display?.evNm }),
    }
  }

  const monthKeys = ybtourMonthKeysForYmdWindow(fromYmd, toYmd)
  const merged: { row: YbtourByGoodsEventRow; input: DepartureInput }[] = []
  let rawRowCount = 0
  let byGoodsEvNmForSeed: string | null = null
  let byGoodsAnyEvNm: string | null = null
  const urlEvCd = parseYbtourEvCdFromUrl(detailUrl)
  const seedBase = parseYbtourBaseSeriesFromEvCdShape(seedEvCd) ?? seedEvCd

  for (const monthKey of monthKeys) {
    const rows = await fetchYbtourEventByGoodsMonth(goodsCd, dspSid, monthKey, referer)
    rawRowCount += rows.length
    for (const row of rows) {
      const nm = String(row.evNm ?? '')
        .replace(/\s+/g, ' ')
        .trim()
      if (nm.length >= 4 && nm !== '미지정' && nm !== '미입력') {
        if (!byGoodsAnyEvNm) byGoodsAnyEvNm = nm
        const rowEv = String(row.evCd ?? '').trim()
        if (
          !byGoodsEvNmForSeed &&
          (rowEv === seedEvCd ||
            rowEv === urlEvCd ||
            (seedBase && rowEv.startsWith(`${seedBase}-`)))
        ) {
          byGoodsEvNmForSeed = nm
        }
      }
      const mapped = ybtourByGoodsRowToDepartureInput(row)
      if (mapped) merged.push({ row, input: mapped })
    }
  }

  // 같은 goodsCd 에 다른 기간(2박4일·3박4일·2박3일) 출발이 섞임 — 상품 기간으로 거름(모르면 거르지 않음)
  let expectedTripDuration = options?.expectedTripDuration ?? null
  if (!expectedTripDuration && options?.expectedTripDurationFromUrlEvCd && urlEvCd) {
    const urlRow = merged.find((p) => String(p.row.evCd ?? '').trim() === urlEvCd)
    expectedTripDuration = urlRow ? ybtourByGoodsRowTripDuration(urlRow.row) : null
  }
  const durationFiltered = filterYbtourByGoodsInputsByTripDuration(
    merged,
    expectedTripDuration,
    `[ybtour] by-goods ${goodsCd}`,
  )
  for (const w of durationFiltered.warnings) console.warn(w)
  let inputs = filterYbtourInputsInYmdWindow(
    dedupeYbtourInputsByEvCd(durationFiltered.inputs),
    fromYmd,
    toYmd,
  )
  const enrichEvCdPrice = options?.enrichEvCdPrice !== false
  let evCdPriceEnriched = false
  if (inputs.length > 0) {
    const joinEvent = await fetchYbtourGoodsJoinEvent(goodsCd, referer)
    const goodsMinPax = parseYbtourMinPaxFromGoodsFeaturesList(joinEvent?.goodsFeaturesList)
    if (goodsMinPax != null) {
      inputs = inputs.map((row) => ({
        ...row,
        minPax: row.minPax ?? goodsMinPax,
      }))
    }
  }
  if (enrichEvCdPrice && inputs.length > 0) {
    inputs = await enrichYbtourDepartureInputsWithEvCdPrice(inputs, referer, {
      ...(options?.storedTierByEvCd ? { storedTierByEvCd: options.storedTierByEvCd } : {}),
      ...(options?.tierRecheckDays !== undefined ? { tierRecheckDays: options.tierRecheckDays } : {}),
    })
    evCdPriceEnriched = true
  }

  const listingTitle = pickYbtourListingTitleFromPapiSources({
    firstDisplayEvNm: display?.evNm,
    byGoodsEvNmForSeed,
    byGoodsAnyEvNm,
  })

  return {
    inputs,
    goodsCd,
    goodsCdFromUrl,
    dspSid,
    seedEvCd,
    monthKeys,
    rawRowCount,
    evCdPriceEnriched,
    listingTitle,
    durationWarnings: durationFiltered.warnings,
    durationStats: durationFiltered.stats,
    durationAllMismatch: durationFiltered.allMismatch,
  }
}

export function filterYbtourInputsInYmdWindow(
  inputs: DepartureInput[],
  fromYmd: string,
  toYmd: string,
): DepartureInput[] {
  const lo = fromYmd <= toYmd ? fromYmd : toYmd
  const hi = fromYmd <= toYmd ? toYmd : fromYmd
  return inputs.filter((x) => {
    const d = departureInputToYmd(x.departureDate)
    return d != null && d >= lo && d <= hi && (x.adultPrice ?? 0) > 0
  })
}
