/**
 * modetour 가격 수집 — B2C API 우선, SD1·0건 시 E2E(6개월) 폴백.
 *
 * REGRESSION-FREEZE[modetour-sweep-e2e-recheck]: API→E2E 폴백·stale 미래출발 검증 — manifest
 * REGRESSION-FREEZE[single-departure-modetour-collect]: 단일출발 GetProductDetailInfo 우선 — manifest
 * REGRESSION-FREEZE[supplier-sweep-pending-same-event]: SD1·과거만 → 동일 상품 현재 행사 — manifest
 */
import {
  mapScrapedRowsToInputs,
  scrapeLiveCalendar,
} from '@/lib/admin-departure-rescrape'
import {
  collectModetourDepartureInputsForDateRange,
  fetchModetourGroupDetailInfo,
  modetourGroupDetailToDepartureInput,
  normalizeModetourPackageDetailUrl,
  parseModetourPackageProductNoFromUrl,
} from '@/lib/modetour-departures'
import { resolveModetourDetailByOriginCode } from '@/lib/modetour-origin-code-resolve'
import {
  lookupModetourSameProductFutureDepartures,
  modetourCalendarNeedsSameProductLookup,
} from '@/lib/modetour-same-product-event'
import {
  isModetourSd1NotFoundError,
  ModetourB2cApiError,
} from '@/lib/modetour-sd1-policy'
import { departureInputToYmd, filterDepartureInputsOnOrAfterCalendarToday } from '@/lib/scrape-date-bounds'
import type { DepartureInput } from '@/lib/upsert-product-departures-modetour'

const MODETOUR_API_BASE = process.env.MODETOUR_API_BASE_URL ?? 'https://b2c-api.modetour.com'
const MODETOUR_WEB_API_REQ_HEADER =
  process.env.MODETOUR_WEB_API_REQ_HEADER ??
  '{"WebSiteNo":2,"CompanyNo":81202,"DeviceType":"DVTPC","ApiKey":"jm9i5RUzKPMPdklHzDKqNzwZYy0IGV5hTyKkCcpxO0IGIgVS+8Z7NnbzbARv5w7Bn90KT13Gq79XZMow6TYvwQ=="}'

type ModetourDepartureRow = {
  pId?: number
  minPrice?: number
  departureDate?: string
}

type ModetourDepartureResponse = {
  result?: ModetourDepartureRow[]
  errorMessages?: Array<{ errorCode?: string; errorMessage?: string } | string> | null
  isOK?: boolean
}

export type ModetourPriceCollectSource = 'api' | 'e2e'

export type ModetourPriceCollectOptions = {
  /** 자유여행(air_hotel_free) — 풀 API(baseline 생략)·URL 정규화·E2E 다중 URL */
  airHotel?: boolean
  /** 관리자 등록 단일 출발 — 달력 API 생략, GetProductDetailInfo 단건 우선 */
  singleDeparture?: boolean
  /** modetour 상품코드 — 단체번호 URL보다 우선 resolve */
  originCode?: string | null
}

function sourceDatesFromInputs(inputs: DepartureInput[], fromYmd: string, toYmd: string): string[] {
  const lo = fromYmd <= toYmd ? fromYmd : toYmd
  const hi = fromYmd <= toYmd ? toYmd : fromYmd
  const dates: string[] = []
  for (const x of inputs) {
    const dk = departureInputToYmd(x.departureDate)
    if (dk != null && dk >= lo && dk <= hi) dates.push(dk)
  }
  return [...new Set(dates)]
}

/** Python stderr: 출발일 모달 오픈 실패 — 0건이어도 단종으로 보지 않음. */
export const MODETOUR_E2E_MODAL_OPEN_FAILED_MARKER = 'phase=modetour-open failed'

/**
 * 달력·확인이 '못 한 것'(실패)과 '진짜 0건'을 가르는 표시. sweep 이 실패일 때 출발 삭제·비공개를 건너뛴다.
 * - no_product_no: 주소에서 productNo 를 못 읽음(요청 못 함)
 * - result_not_array: 2xx 인데 본문이 null 이거나 result 가 배열이 아님(진짜 빈 목록 `result: []` 은 해당 없음)
 * - no_url: E2E 로 확인할 주소가 하나도 없음
 * - e2e_error: E2E 가 예외로 끝나 확인하지 못함
 * 비2xx·예외는 fetchModetourJson 이 던져 sweep 의 catch 로 가므로 여기에 오지 않는다(SD1 400 은 기존대로 '단종' 판정).
 */
export type ModetourCollectFailure = {
  reason: 'no_product_no' | 'result_not_array' | 'no_url' | 'e2e_error'
  productNo: string | null
  httpStatus?: number
}

export type ModetourPriceCollectResult = {
  /** 못 확인한 경우에만 있음(없으면 0건은 확인된 0건) */
  collectFailure?: ModetourCollectFailure
  inputs: DepartureInput[]
  sourceDates: string[]
  source: ModetourPriceCollectSource | null
  apiFailedSd1: boolean
  e2eAttempted: boolean
  e2eModalOpenFailed: boolean
  e2eError: string | null
  /** 상품코드 resolve 결과 — DB originUrl 갱신용 */
  resolvedDetailUrl: string | null
  resolvedProductNo: string | null
  detailResolveSource: 'origin-code-redirect' | 'stored-origin-url' | 'unresolved' | null
}

function modetourApiHeaders(referer: string, productNo: string): HeadersInit {
  return {
    accept: 'application/json, text/plain, */*',
    'accept-language': 'ko-KR',
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36',
    referer,
    'x-platform': 'ModeEcommerce',
    'x-salespartner': '2',
    'x-userdepartment': 'ModeEcommerce',
    'x-incomming-pathname': `/package/${productNo}`,
    modewebapireqheader: MODETOUR_WEB_API_REQ_HEADER,
  }
}

async function fetchModetourJson<T>(url: string, headers: HeadersInit): Promise<T> {
  const res = await fetch(url, { method: 'GET', headers })
  if (!res.ok) {
    const bodyText = await res.text()
    let bodyJson: unknown = null
    try {
      bodyJson = JSON.parse(bodyText) as unknown
    } catch {
      bodyJson = null
    }
    throw new ModetourB2cApiError(res.status, url, bodyText, bodyJson)
  }
  return (await res.json()) as T
}

function filterInputsInYmdWindow(
  inputs: DepartureInput[],
  fromYmd: string,
  toYmd: string,
): DepartureInput[] {
  const lo = fromYmd <= toYmd ? fromYmd : toYmd
  const hi = fromYmd <= toYmd ? toYmd : fromYmd
  return inputs.filter((x) => {
    const dk = departureInputToYmd(x.departureDate)
    return dk != null && dk >= lo && dk <= hi
  })
}

function pricedInputsInWindow(
  inputs: DepartureInput[],
  fromYmd: string,
  toYmd: string,
): DepartureInput[] {
  return filterInputsInYmdWindow(inputs, fromYmd, toYmd).filter((x) => {
    const p = x.adultPrice
    return p != null && Number.isFinite(p) && p > 0
  })
}

/** GetOtherDepartureDates 1회 — sweep·배치 공통 경량 API. */
export async function collectModetourApiDepartureInputs(
  originUrl: string | null | undefined,
  fromYmd: string,
  toYmd: string,
): Promise<{ inputs: DepartureInput[]; sourceDates: string[]; calendarFailure?: ModetourCollectFailure }> {
  const productNo = parseModetourPackageProductNoFromUrl(originUrl)
  if (!productNo || productNo === '0') {
    return { inputs: [], sourceDates: [], calendarFailure: { reason: 'no_product_no', productNo: null } }
  }

  const lo = fromYmd <= toYmd ? fromYmd : toYmd
  const hi = fromYmd <= toYmd ? toYmd : fromYmd
  const referer = originUrl?.trim() || `https://www.modetour.com/package/${productNo}`
  const headers = modetourApiHeaders(referer, productNo)
  const apiUrl = `${MODETOUR_API_BASE.replace(/\/$/, '')}/Package/GetOtherDepartureDates?productNo=${encodeURIComponent(productNo)}&searchFrom=${lo}&searchTo=${hi}`

  const json = await fetchModetourJson<ModetourDepartureResponse>(apiUrl, headers)
  // 2xx 인데 본문이 null/배열 아님이면 '빈 목록'이 아니라 읽지 못한 것 — 호출부에 알린다(진짜 빈 목록은 result: [])
  const calendarFailure: ModetourCollectFailure | undefined = Array.isArray(json?.result)
    ? undefined
    : { reason: 'result_not_array', productNo, httpStatus: 200 }
  const rows = Array.isArray(json?.result) ? json.result : []

  const sourceDates: string[] = []
  const inputs: DepartureInput[] = []
  for (const r of rows) {
    const departureDate = String(r.departureDate ?? '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(departureDate)) continue
    if (departureDate >= lo && departureDate <= hi) {
      sourceDates.push(departureDate)
    }

    const price = Number(r.minPrice ?? 0)
    if (!Number.isFinite(price) || price <= 0) continue

    const pid = String(r.pId ?? '').trim()
    inputs.push({
      departureDate,
      adultPrice: price,
      supplierDepartureCodeCandidate: pid ? `modetour:${pid}` : null,
      localPriceText: pid ? `modetour:pId=${pid}`.slice(0, 200) : null,
    })
  }
  return { inputs, sourceDates, ...(calendarFailure ? { calendarFailure } : {}) }
}

function modetourE2eStderrIndicatesModalOpenFailed(stderr: string): boolean {
  return stderr.includes(MODETOUR_E2E_MODAL_OPEN_FAILED_MARKER)
}

async function collectModetourE2eDepartureInputs(
  originUrl: string | null | undefined,
  fromYmd: string,
  toYmd: string,
): Promise<{
  inputs: DepartureInput[]
  sourceDates: string[]
  error: string | null
  modalOpenFailed: boolean
}> {
  const detailUrl = originUrl?.trim()
  if (!detailUrl) {
    return { inputs: [], sourceDates: [], error: 'missing originUrl', modalOpenFailed: false }
  }

  const lo = fromYmd <= toYmd ? fromYmd : toYmd
  const hi = fromYmd <= toYmd ? toYmd : fromYmd

  try {
    const cal = await scrapeLiveCalendar(detailUrl, 'modetour')
    const modalOpenFailed = modetourE2eStderrIndicatesModalOpenFailed(cal.stderr)
    const statusByDate = new Map<
      string,
      { statusRaw: string | null; seatsStatusRaw: string | null }
    >()
    const mapped = filterDepartureInputsOnOrAfterCalendarToday(
      mapScrapedRowsToInputs(cal.rows, statusByDate),
    )
    const inputs = pricedInputsInWindow(mapped, lo, hi)

    const sourceDates: string[] = []
    for (const r of cal.rows) {
      const date = String(r.date ?? '').trim()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
      if (date >= lo && date <= hi) sourceDates.push(date)
    }

    return {
      inputs,
      sourceDates: [...new Set(sourceDates)],
      error: null,
      modalOpenFailed,
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { inputs: [], sourceDates: [], error: msg.slice(0, 400), modalOpenFailed: false }
  }
}

/**
 * API 우선 수집. SD1 또는 지평 내 성인가 출발 0건이면 E2E(6개월 스크래퍼)로 검증.
 * 자유여행(`airHotel`): 풀 API(baseline 생략)·www URL 정규화 후 E2E.
 * API 비-SD1 오류는 그대로 throw — sweep이 skip 처리.
 */
export async function collectModetourPriceInputsWithE2eFallback(
  originUrl: string | null | undefined,
  fromYmd: string,
  toYmd: string,
  options?: ModetourPriceCollectOptions,
): Promise<ModetourPriceCollectResult> {
  let apiFailedSd1 = false
  const resolved = await resolveModetourDetailByOriginCode(options?.originCode, {
    storedOriginUrl: originUrl,
  })
  const storedProductNo = parseModetourPackageProductNoFromUrl(originUrl)
  const resolvedProductNo =
    resolved.productNo && resolved.productNo !== '0' ? resolved.productNo : null
  const collectOriginUrl =
    (resolvedProductNo ? `https://www.modetour.com/package/${resolvedProductNo}` : null) ||
    normalizeModetourPackageDetailUrl(originUrl) ||
    originUrl?.trim() ||
    null
  const canonicalUrl = normalizeModetourPackageDetailUrl(collectOriginUrl)
  const apiOriginUrl = options?.airHotel && canonicalUrl ? canonicalUrl : collectOriginUrl
  const resolveMeta = {
    resolvedDetailUrl: canonicalUrl ?? collectOriginUrl,
    resolvedProductNo: resolvedProductNo ?? storedProductNo,
    detailResolveSource:
      resolvedProductNo && resolved.source === 'origin-code-redirect'
        ? resolved.source
        : storedProductNo
          ? 'stored-origin-url'
          : resolved.source,
  }

  const tryGroupDetailSingle = async (): Promise<ModetourPriceCollectResult | null> => {
    if (!collectOriginUrl) return null
    try {
      const groupDetail = await fetchModetourGroupDetailInfo(collectOriginUrl)
      const single = modetourGroupDetailToDepartureInput(groupDetail)
      const priced = single ? pricedInputsInWindow([single], fromYmd, toYmd) : []
      if (priced.length > 0) {
        return {
          inputs: priced,
          sourceDates: priced.map((x) => departureInputToYmd(x.departureDate)).filter((d): d is string => d != null),
          source: 'api',
          apiFailedSd1,
          e2eAttempted: false,
          e2eModalOpenFailed: false,
          e2eError: null,
          ...resolveMeta,
        }
      }
    } catch (err) {
      if (!isModetourSd1NotFoundError(err)) {
        throw err
      }
      apiFailedSd1 = true
    }
    return null
  }

  if (options?.singleDeparture) {
    const singleHit = await tryGroupDetailSingle()
    if (singleHit) return singleHit
  }

  let onlyPastCalendar = false
  let calendarFailure: ModetourCollectFailure | undefined
  if (!options?.singleDeparture) {
    try {
      const api = await collectModetourApiDepartureInputs(apiOriginUrl, fromYmd, toYmd)
      calendarFailure = api.calendarFailure
      const priced = pricedInputsInWindow(api.inputs, fromYmd, toYmd)
      if (priced.length > 0) {
        return {
          inputs: priced,
          sourceDates: [...new Set(api.sourceDates)],
          source: 'api',
          apiFailedSd1: false,
          e2eAttempted: false,
          e2eModalOpenFailed: false,
          e2eError: null,
          ...resolveMeta,
        }
      }
      const departureDates = api.inputs
        .map((row) => departureInputToYmd(row.departureDate))
        .filter((d): d is string => d != null)
      const windowStart = fromYmd <= toYmd ? fromYmd : toYmd
      onlyPastCalendar = modetourCalendarNeedsSameProductLookup({
        singleDeparture: false,
        sd1: false,
        departureDates,
        windowStartYmd: windowStart,
      })
    } catch (err) {
      if (isModetourSd1NotFoundError(err)) {
        apiFailedSd1 = true
      } else {
        throw err
      }
    }
  }

  if (options?.airHotel && collectOriginUrl) {
    const singleHit = await tryGroupDetailSingle()
    if (singleHit) return singleHit
  }

  if (options?.airHotel && canonicalUrl) {
    try {
      const full = await collectModetourDepartureInputsForDateRange(canonicalUrl, fromYmd, toYmd, {
        skipBaselineMatch: true,
      })
      const priced = pricedInputsInWindow(full, fromYmd, toYmd)
      if (priced.length > 0) {
        return {
          inputs: priced,
          sourceDates: sourceDatesFromInputs(priced, fromYmd, toYmd),
          source: 'api',
          apiFailedSd1,
          e2eAttempted: false,
          e2eModalOpenFailed: false,
          e2eError: null,
          ...resolveMeta,
        }
      }
    } catch (err) {
      if (isModetourSd1NotFoundError(err)) {
        apiFailedSd1 = true
      } else {
        throw err
      }
    }
  }

  // 자유여행 SD1은 기존 GetProductDetailInfo 단건·풀 API가 먼저다.
  // 그 전에 같은 상품 조회를 하면 단건 응답을 소비해 가격이 비고, 이어서 풀 수집 결과가 없으면 filter가 깨진다.
  // 기존 경로가 비었을 때만 현재 행사 조회.
  // REGRESSION-FREEZE[supplier-sweep-pending-same-event]: 기존 경로가 비었을 때만 현재 행사 — manifest
  const storedNoForSibling = resolvedProductNo ?? storedProductNo
  const lookupSameProduct =
    !options?.singleDeparture && Boolean(storedNoForSibling) && (apiFailedSd1 || onlyPastCalendar)
  if (lookupSameProduct && storedNoForSibling) {
    const sibling = await lookupModetourSameProductFutureDepartures({
      storedProductNo: storedNoForSibling,
      fromYmd,
      toYmd,
      deps: {
        fetchCalendar: async (productNo) => {
          try {
            const api = await collectModetourApiDepartureInputs(
              `https://www.modetour.com/package/${productNo}`,
              fromYmd,
              toYmd,
            )
            return { inputs: api.inputs, sd1: false }
          } catch (err) {
            if (isModetourSd1NotFoundError(err)) return { inputs: [], sd1: true }
            throw err
          }
        },
      },
    })
    if (sibling) {
      return {
        inputs: sibling.inputs,
        sourceDates: sibling.sourceDates,
        source: 'api',
        apiFailedSd1: false,
        e2eAttempted: false,
        e2eModalOpenFailed: false,
        e2eError: null,
        resolvedDetailUrl: sibling.detailUrl,
        resolvedProductNo: sibling.productNo,
        detailResolveSource: 'origin-code-redirect',
      }
    }
  }

  const e2eUrls = [
    ...new Set(
      [canonicalUrl, collectOriginUrl, originUrl?.trim()].filter((u): u is string => Boolean(u)),
    ),
  ]

  let lastE2eError: string | null = null
  let e2eModalOpenFailed = false
  for (const url of e2eUrls) {
    const e2e = await collectModetourE2eDepartureInputs(url, fromYmd, toYmd)
    lastE2eError = e2e.error
    if (e2e.modalOpenFailed) e2eModalOpenFailed = true
    if (e2e.inputs.length > 0) {
      return {
        inputs: e2e.inputs,
        sourceDates: e2e.sourceDates,
        source: 'e2e',
        apiFailedSd1,
        e2eAttempted: true,
        e2eModalOpenFailed: false,
        e2eError: null,
        ...resolveMeta,
      }
    }
  }

  // 확인하지 못한 0건이면 표시(단종 판정·삭제 금지). 달력이 못 읽혔고 E2E 도 못 채웠거나, E2E 가 예외·주소 없음이면 실패.
  const collectFailure: ModetourCollectFailure | undefined =
    e2eUrls.length === 0
      ? { reason: 'no_url', productNo: resolveMeta.resolvedProductNo ?? null }
      : lastE2eError
        ? { reason: 'e2e_error', productNo: resolveMeta.resolvedProductNo ?? null }
        : calendarFailure

  return {
    inputs: [],
    sourceDates: [],
    source: null,
    apiFailedSd1,
    e2eAttempted: true,
    e2eModalOpenFailed,
    e2eError: lastE2eError,
    ...(collectFailure ? { collectFailure } : {}),
    ...resolveMeta,
  }
}
