/**
 * 교원이지(kyowontour) 출발일 캘린더 — 사이트 내부 AJAX `POST /goods/differentDepartDate` (공개 HTTP, 인증 없음).
 * monthEvtList 날짜별 2차 호출로 dayAirList·가격 확정(API-only, E2E 보조).
 * REGRESSION-FREEZE[kyowontour-sweep-e2e-recheck]: departDateYmd·monthEvtList·E2E 폴백 메타 — manifest
 * REGRESSION-FREEZE[register-facts-fetch-resilience]: skipPerDateDayAirFetch — manifest
 */
import { assertSupplierSpawnAllowed } from '@/lib/supplier-request-gate'
import { execFile } from 'child_process'
import fs from 'fs'
import path from 'path'
import { promisify } from 'util'
import type { PrismaClient } from '@prisma/client'
import { canonicalizePublicAirlineKo } from '@/lib/airline-iata-public-display-ssot'
import { isDepartureOnSaleForImport } from '@/lib/departure-booking-status'
import { buildCommonMatchingTrace, buildDepartureTitleLayers, type DepartureTitleLayers } from '@/lib/departure-option-kyowontour'
import { kyowontourCalendarRowToFactPriceRow } from '@/lib/register-fact-price-row'
import {
  classifyKyowontourRowTripDuration,
  formatKyowontourTripDuration,
  kyowontourRowTripDuration,
  shouldReplaceKyowontourSameDateRow,
  type KyowontourTripDuration,
} from '@/lib/kyowontour-trip-duration-filter'
import { resolvePythonExecutable } from '@/lib/resolve-python-executable'
import { priceWindowMaxRetries, runPythonInPriceWindow } from '@/lib/price-window-humanlike'
import type { DepartureInput } from '@/lib/upsert-product-departures-kyowontour'
import { upsertProductDepartures } from '@/lib/upsert-product-departures-kyowontour'

const execFileAsync = promisify(execFile)
const KYOWONTOUR_CALENDAR_PY_MODULE = 'scripts.calendar_e2e_scraper_kyowontour.calendar_price_scraper'

export type KyowontourCalendarCollectMeta = {
  /** 상품 기간을 아는데 응답 출발이 전부 다른 기간(dN)이라 0건 — 상품 기간값 의심. 판매종료로 보지 말 것 */
  durationAllMismatch?: boolean
  e2eAttempted: boolean
  collectSource: 'ajax' | 'e2e' | null
}

export type KyowontourCalendarRangeResult = {
  rows: KyowontourCalendarRow[]
  warnings: string[]
  meta: KyowontourCalendarCollectMeta
}

export type KyowontourCalendarRow = {
  departDate: string
  returnDate: string
  tourCode: string
  airline: string
  adultPriceFromCalendar: number
  status: 'available' | 'soldout' | 'closed' | 'unknown'
  rawJson: object
}

export type KyowontourCalendarRangeOptions = {
  timeoutMs?: number
  maxRetries?: number
  signal?: AbortSignal
  headers?: Record<string, string>
  /** goodsEventDetail URL — differentDepartDate Referer·세션 정합 */
  refererUrl?: string | null
  log?: boolean
  logLabel?: string
  monthCount?: number
  startMonth?: Date
  tourCodeForE2EFallback?: string
  disableE2EFallback?: boolean
  e2eMasterCodeHint?: string | null
  /** true면 monthEvtList 날짜별 dayAirList 추가 조회 생략(등록 사실 등 경량 수집). */
  skipPerDateDayAirFetch?: boolean
  /**
   * 상품 기간(박·일). 주면 응답 행 `dN` 이 다른 출발(같은 masterCode 의 다른 기간)은 버리고,
   * 같은 날짜에서 다른 기간 행이 맞는 행을 덮어쓰지 못하게 한다. null/생략이면 지금 동작 + 섞임 경고.
   */
  expectedTripDuration?: KyowontourTripDuration | null
}

export type KyowontourDepartureUpsertResult = {
  created: number
  updated: number
  skipped: number
  errors: Array<{ departDate: string; error: string }>
  warnings: string[]
}

export type KyowontourUpsertOptions = {
  dryRun?: boolean
  abortOnFirstError?: boolean
  priceSpikeWarnRatio?: number
}

const DEFAULT_BASE = 'https://www.kyowontour.com'
const DEFAULT_MONTHS = 12
const DEFAULT_TIMEOUT_MS = 25_000
/** monthEvtList 날짜별 dayAirList 조회 간격 — kyowontour 전용 */
const KYOWONTOUR_DEPART_DATE_PACE_MS = 140

function apiBase(): string {
  return (process.env.KYOWONTOUR_API_BASE_URL ?? DEFAULT_BASE).replace(/\/$/, '')
}

function extractDataRoot(payload: Record<string, unknown>): Record<string, unknown> | null {
  const d = payload.data
  if (d && typeof d === 'object' && !Array.isArray(d)) return d as Record<string, unknown>
  const r = payload.result
  if (r && typeof r === 'object' && !Array.isArray(r)) {
    const rObj = r as Record<string, unknown>
    const d2 = rObj.data
    if (d2 && typeof d2 === 'object' && !Array.isArray(d2)) return d2 as Record<string, unknown>
    return rObj
  }
  return null
}

function parsePrice(v: unknown): number {
  if (v == null) return 0
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v)
  const s = String(v).replace(/[^\d]/g, '')
  return s ? parseInt(s, 10) : 0
}

function mapStatus(raw: string): KyowontourCalendarRow['status'] {
  const s = raw.trim()
  if (!s) return 'unknown'
  if (/마감|매진|sold\s*out|불가|취소|종료/i.test(s)) return 'soldout'
  if (/대기|접수|예약\s*가능|가능|진행|모집|확정/i.test(s)) return 'available'
  if (/미운영|휴무|없음|준비중/i.test(s)) return 'closed'
  return 'unknown'
}

function normalizeYmd(raw: unknown): string {
  const s = String(raw ?? '')
    .trim()
    .replace(/\./g, '-')
    .replace(/\//g, '-')
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  const digits = s.replace(/\D/g, '')
  if (digits.length >= 8) return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  return ''
}

function resolveKyowontourPythonRepoRoot(): string {
  const fromEnv = (process.env.BONGTOUR_REPO_ROOT ?? '').trim()
  if (fromEnv) return path.resolve(fromEnv)
  const markerRel = path.join('scripts', 'calendar_e2e_scraper_kyowontour', 'calendar_price_scraper.py')
  let dir = path.resolve(process.cwd())
  for (let i = 0; i < 12; i++) {
    try {
      if (fs.existsSync(path.join(dir, markerRel))) return dir
    } catch {
      /* ignore */
    }
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return path.resolve(process.cwd())
}

function kyowontourE2eFallbackEnabled(): boolean {
  const v = (process.env.KYOWONTOUR_E2E_FALLBACK ?? '1').trim().toLowerCase()
  return v !== '0' && v !== 'false' && v !== 'off'
}

function parseKyowontourPythonStdoutJson(stdout: string): Record<string, unknown> | null {
  const s = stdout.trim()
  if (!s) return null
  const lines = s.split(/\r?\n/).filter((l) => l.trim().startsWith('{'))
  const last = lines[lines.length - 1] ?? s
  try {
    const o = JSON.parse(last) as Record<string, unknown>
    return o && typeof o === 'object' ? o : null
  } catch {
    return null
  }
}

function normalizeCalendarStatusFromPython(raw: string): KyowontourCalendarRow['status'] {
  const s = raw.trim()
  if (s === 'available' || s === 'soldout' || s === 'closed' || s === 'unknown') return s
  return mapStatus(s)
}

function calendarRowFromPythonE2eDict(r: Record<string, unknown>): KyowontourCalendarRow | null {
  const dep = normalizeYmd(r.departDate ?? '')
  if (!dep) return null
  const ret = normalizeYmd(r.returnDate ?? '') || ''
  const tc = String(r.tourCode ?? '').trim()
  const airline = String(r.airline ?? '').trim()
  const adultPriceFromCalendar = parsePrice(r.adultPriceFromCalendar ?? r.adultPrice ?? r.price)
  const status = normalizeCalendarStatusFromPython(String(r.status ?? 'unknown'))
  const rawJson =
    r.rawJson && typeof r.rawJson === 'object' && !Array.isArray(r.rawJson) ? (r.rawJson as object) : r
  return {
    departDate: dep,
    returnDate: ret,
    tourCode: tc,
    airline,
    adultPriceFromCalendar,
    status,
    rawJson,
  }
}

async function collectKyowontourCalendarViaPythonE2eOnce(args: {
  tourCode: string
  monthCount: number
  timeoutMs: number
}): Promise<{ rows: KyowontourCalendarRow[]; stderr: string; phase?: string; message?: string }> {
  const py = (process.env.KYOWONTOUR_PYTHON ?? '').trim() || resolvePythonExecutable()
  const cwd = resolveKyowontourPythonRepoRoot()
  const months = Math.max(1, Math.min(36, args.monthCount))
  const argv = [
    '-m',
    KYOWONTOUR_CALENDAR_PY_MODULE,
    '--tour-code',
    args.tourCode.trim(),
    '--months',
    String(months),
  ]
  const envForChild: Record<string, string | undefined> = {
    ...process.env,
    PYTHONPATH: cwd,
  }
  let stdout = ''
  let stderr = ''
  try {
    // 02시 가격 창 안: 브라우저·파이썬 수집을 막지 않고 runPythonInPriceWindow 로 띄운다(간격·403/429 즉시 멈춤·재시도 0, 사장님 2026-12-12 11:19)
    // 공급사 요청 파이썬은 02:00 정기 창 안에서만 띄운다(lib/supplier-request-gate.ts, 사장님 2026-12-12)
    assertSupplierSpawnAllowed('python:kyowontour-departures')
    const r = await runPythonInPriceWindow('kyowontour', argv, envForChild as NodeJS.ProcessEnv, (runArgv, runEnv) =>
      execFileAsync(py, runArgv, {
        cwd,
        timeout: args.timeoutMs,
        maxBuffer: 12 * 1024 * 1024,
        env: runEnv,
      }),
    )
    stdout = r.stdout == null ? '' : Buffer.isBuffer(r.stdout) ? r.stdout.toString('utf8') : String(r.stdout)
    stderr = r.stderr == null ? '' : Buffer.isBuffer(r.stderr) ? r.stderr.toString('utf8') : String(r.stderr)
  } catch (e: unknown) {
    const err = e as { stdout?: unknown; stderr?: unknown; message?: string }
    stdout = err.stdout == null ? '' : Buffer.isBuffer(err.stdout) ? err.stdout.toString('utf8') : String(err.stdout)
    stderr = err.stderr == null ? '' : Buffer.isBuffer(err.stderr) ? err.stderr.toString('utf8') : String(err.stderr)
    return {
      rows: [],
      stderr,
      phase: 'error',
      message: err.message ?? String(e),
    }
  }
  const payload = parseKyowontourPythonStdoutJson(stdout)
  if (!payload) {
    return { rows: [], stderr, phase: 'error', message: 'stdout JSON 파싱 실패' }
  }
  if (String(payload.phase) === 'error') {
    return {
      rows: [],
      stderr,
      phase: 'error',
      message: String(payload.message ?? 'python phase=error'),
    }
  }
  const rawRows = payload.rows
  if (!Array.isArray(rawRows)) {
    return { rows: [], stderr, phase: 'error', message: 'rows 배열 없음' }
  }
  const rows: KyowontourCalendarRow[] = []
  for (const item of rawRows) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = calendarRowFromPythonE2eDict(item as Record<string, unknown>)
    if (row) rows.push(row)
  }
  rows.sort((a, b) => a.departDate.localeCompare(b.departDate))
  return { rows, stderr }
}

/** dayAirList 행 → 캘린더 행 (vitest·회귀 검증용 export) */
export function parseKyowontourCalendarDayAirRow(
  item: Record<string, unknown>,
  tourCodeFallback: string,
  warnings: string[] = [],
): KyowontourCalendarRow | null {
  return dayAirToRow(item, tourCodeFallback, warnings)
}

function dayAirToRow(
  item: Record<string, unknown>,
  tourCodeFallback: string,
  warnings: string[]
): KyowontourCalendarRow | null {
  const dep = normalizeYmd(
    item.departDateYmd ??
      item.departDate ??
      item.depDate ??
      item.startDate ??
      item.goDate ??
      item.START_DATE ??
      ''
  )
  if (!dep) {
    warnings.push(`행 스킵: 출발일 없음 keys=${Object.keys(item).slice(0, 8).join(',')}`)
    return null
  }
  const ret =
    normalizeYmd(
      item.returnDate ?? item.arrDate ?? item.endDate ?? item.comeDate ?? item.RETURN_DATE ?? ''
    ) || ''
  const tc = String(
    item.tourCode ?? item.goodsCode ?? item.pkgCode ?? item.TOUR_CD ?? tourCodeFallback ?? ''
  ).trim()
  const airlineRaw = String(
    item.preferredAirlineNm ??
      item.airline ??
      item.korAirline ??
      item.airLineName ??
      item.carrierName ??
      item.AIRLINE ??
      ''
  ).trim()
  // REGRESSION-FREEZE[airline-tway-to-trinity]: kyowon carrier canonical — manifest
  const airline = canonicalizePublicAirlineKo(airlineRaw)
  const adultPriceFromCalendar = parsePrice(
    item.adultPrice ?? item.price ?? item.salePrice ?? item.ADULT_PRICE ?? item.adtAmt
  )
  if (adultPriceFromCalendar <= 0) {
    warnings.push(`adultPrice 0/누락: ${dep} tourCode=${tc}`)
  }
  const stRaw = String(
    item.statusName ??
      item.status ??
      item.reserveStatus ??
      item.statCd ??
      item.rsvStatNm ??
      item.goodsStat ??
      ''
  )
  return {
    departDate: dep,
    returnDate: ret,
    tourCode: tc || tourCodeFallback,
    airline,
    adultPriceFromCalendar,
    status: mapStatus(stRaw),
    rawJson: item,
  }
}

function ymList(start: Date, count: number): string[] {
  const y = start.getFullYear()
  const mo = start.getMonth() + 1
  const out: string[] = []
  let yy = y
  let mm = mo
  for (let i = 0; i < count; i++) {
    out.push(`${yy}${String(mm).padStart(2, '0')}`)
    mm++
    if (mm > 12) {
      mm = 1
      yy++
    }
  }
  return out
}

function toKyowontourDepartDateApiParam(raw: string, departMonthYm: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '')
  if (digits.length >= 8) return digits.slice(0, 8)
  if (digits.length === 6) return `${digits}01`
  return `${departMonthYm}01`
}

/** monthEvtList → 출발일 YYYYMMDD (API departDate 파라미터용) */
export function extractKyowontourMonthEvtDepartYmds(root: Record<string, unknown>): string[] {
  const lst = root.monthEvtList ?? root.monthevtList
  if (!Array.isArray(lst)) return []
  const out: string[] = []
  for (const item of lst) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const ymd = toKyowontourDepartDateApiParam(
      String((item as Record<string, unknown>).departDateYmd ?? ''),
      '',
    )
    if (ymd.length === 8) out.push(ymd)
  }
  return [...new Set(out)]
}

export function buildKyowontourDepartDateHeaders(
  options?: KyowontourCalendarRangeOptions,
): Record<string, string> {
  const referer = (options?.refererUrl ?? '').trim()
  return {
    Accept: 'application/json, text/javascript, */*; q=0.01',
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'X-Requested-With': 'XMLHttpRequest',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept-Language': 'ko-KR,ko;q=0.9',
    ...(referer ? { Referer: referer } : {}),
    ...(options?.headers ?? {}),
  }
}

export async function postDifferentDepartDateMonth(args: {
  masterCode: string
  departMonth: string
  departDate: string
  timeoutMs: number
  signal?: AbortSignal
  headers?: Record<string, string>
  maxRetries: number
}): Promise<{ dayAirList: Record<string, unknown>[]; monthEvtYmds: string[]; httpStatus: number }> {
  const url = `${apiBase()}/goods/differentDepartDate`
  const departDateParam = toKyowontourDepartDateApiParam(args.departDate, args.departMonth)
  const body = new URLSearchParams({
    masterCode: args.masterCode,
    departMonth: args.departMonth,
    departDate: departDateParam,
  })
  let lastStatus = 0
  for (let attempt = 1; attempt <= args.maxRetries; attempt++) {
    const signal = args.signal ?? AbortSignal.timeout(args.timeoutMs)
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: args.headers ?? buildKyowontourDepartDateHeaders(),
        body: body.toString(),
        signal,
      })
      lastStatus = res.status
      if (res.status >= 500 && attempt < args.maxRetries) {
        await new Promise((r) => setTimeout(r, 450 * attempt))
        continue
      }
      if (!res.ok) {
        const txt = await res.text().catch(() => '')
        throw new Error(`HTTP ${res.status} ${txt.slice(0, 200)}`)
      }
      const payload = (await res.json()) as Record<string, unknown>
      const root = extractDataRoot(payload) ?? {}
      const lst = root.dayAirList ?? root.dayairList
      const dayAirList = Array.isArray(lst) ? (lst as Record<string, unknown>[]) : []
      const monthEvtYmds = extractKyowontourMonthEvtDepartYmds(root)
      return { dayAirList, monthEvtYmds, httpStatus: res.status }
    } catch (e) {
      if (attempt >= args.maxRetries) throw e
      await new Promise((r) => setTimeout(r, 450 * attempt))
    }
  }
  return { dayAirList: [], monthEvtYmds: [], httpStatus: lastStatus }
}

function paceKyowontourDepartDateFetch(): Promise<void> {
  return new Promise((r) => setTimeout(r, KYOWONTOUR_DEPART_DATE_PACE_MS))
}

/**
 * `masterCode` 기준으로 월별 사이트 내부 AJAX를 호출해 출발 행을 모은다.
 * 최종 0건이면 `tourCodeForE2EFallback`·`KYOWONTOUR_E2E_FALLBACK` 조건에서 Python E2E를 한 번 시도한다.
 */
export async function collectKyowontourCalendarRange(
  masterCode: string,
  options?: KyowontourCalendarRangeOptions
): Promise<KyowontourCalendarRangeResult> {
  const code = (masterCode ?? '').trim()
  const warnings: string[] = []
  if (!code) {
    return {
      rows: [],
      warnings: ['masterCode 비어 있음'],
      meta: { e2eAttempted: false, collectSource: null },
    }
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  // 02시 가격 창 안에서는 재시도 없음(1회)
  const maxRetries = priceWindowMaxRetries(Math.max(1, Math.min(6, options?.maxRetries ?? 3)))
  const monthCount = Math.max(1, Math.min(36, options?.monthCount ?? DEFAULT_MONTHS))
  const start = options?.startMonth ?? new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  const months = ymList(start, monthCount)
  const tourHint = (options?.tourCodeForE2EFallback ?? options?.e2eMasterCodeHint ?? code).trim()
  const reqHeaders = buildKyowontourDepartDateHeaders(options)

  const expected = options?.expectedTripDuration ?? null
  const seenDurations = new Set<string>()
  let droppedOtherDuration = 0
  let unknownDurationRows = 0
  const mergeRow = (row: KyowontourCalendarRow, raw: unknown) => {
    const got = kyowontourRowTripDuration(raw)
    if (got) seenDurations.add(formatKyowontourTripDuration(got))
    if (expected) {
      const cls = classifyKyowontourRowTripDuration(raw, expected)
      if (cls === 'mismatch') {
        droppedOtherDuration++
        return
      }
      if (cls === 'unknown') unknownDurationRows++
    }
    const prev = byDate.get(row.departDate)
    if (shouldReplaceKyowontourSameDateRow(prev ? prev.rawJson : null, raw, expected)) {
      byDate.set(row.departDate, row)
    }
  }

  const mergeDayAirList = (list: Record<string, unknown>[], ym: string, httpStatus: number) => {
    if (options?.log) {
      console.log(
        `[kyowontour-departures] ${options.logLabel ?? 'collect'} month=${ym} http=${httpStatus} dayAir=${list.length}`,
      )
    }
    if (!list.length) return
    for (const it of list) {
      const row = dayAirToRow(it, tourHint, warnings)
      if (row) mergeRow(row, it)
    }
  }

  const byDate = new Map<string, KyowontourCalendarRow>()
  for (const ym of months) {
    try {
      const seedDepartDate = `${ym}01`
      const seed = await postDifferentDepartDateMonth({
        masterCode: code,
        departMonth: ym,
        departDate: seedDepartDate,
        timeoutMs,
        signal: options?.signal,
        headers: reqHeaders,
        maxRetries,
      })
      mergeDayAirList(seed.dayAirList, ym, seed.httpStatus)

      const datesToFetch =
        options?.skipPerDateDayAirFetch
          ? []
          : seed.monthEvtYmds.length > 0
            ? seed.monthEvtYmds
            : seed.dayAirList.length === 0
              ? []
              : []

      if (seed.dayAirList.length === 0 && datesToFetch.length === 0) {
        warnings.push(`${ym}: dayAirList·monthEvtList 모두 비어 있음(masterCode·응답 구조 확인)`)
      } else if (seed.dayAirList.length === 0 && datesToFetch.length > 0) {
        warnings.push(`${ym}: monthEvtList ${datesToFetch.length}건 → 날짜별 dayAirList 조회`)
      }

      for (const depYmd of datesToFetch) {
        if (depYmd === seedDepartDate && seed.dayAirList.length > 0) continue
        await paceKyowontourDepartDateFetch()
        const detail = await postDifferentDepartDateMonth({
          masterCode: code,
          departMonth: ym,
          departDate: depYmd,
          timeoutMs,
          signal: options?.signal,
          headers: reqHeaders,
          maxRetries,
        })
        mergeDayAirList(detail.dayAirList, ym, detail.httpStatus)
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      warnings.push(`${ym}: ${msg.slice(0, 240)}`)
    }
  }

  let rows = [...byDate.values()].sort((a, b) => a.departDate.localeCompare(b.departDate))
  const durationNote = () => {
    const label = options?.logLabel ?? 'collect'
    if (expected) {
      if (droppedOtherDuration > 0) {
        warnings.push(
          `기간 거름: masterCode=${code} 상품 기간 ${formatKyowontourTripDuration(expected)} 과 다른 dN 출발 ${droppedOtherDuration}행 제외(응답 기간: ${[...seenDurations].join('/') || '?'})`,
        )
      }
      if (unknownDurationRows > 0) {
        warnings.push(`기간 확인 불가: dN 없는 출발 ${unknownDurationRows}행은 그대로 둠(masterCode=${code})`)
      }
    } else if (seenDurations.size > 1) {
      const msg = `기간 섞임 경고: masterCode=${code} 응답에 기간 ${[...seenDurations].join('/')} 이 섞였는데 상품 기간을 몰라 거르지 않음(같은 날짜는 나중 행이 덮어씀)`
      warnings.push(msg)
      console.warn(`[kyowontour-departures] ${label} ${msg}`)
    }
  }
  let collectSource: 'ajax' | 'e2e' | null = rows.length > 0 ? 'ajax' : null
  let e2eAttempted = false

  const e2eTour = (options?.tourCodeForE2EFallback ?? '').trim()
  // 응답 출발이 전부 상품 기간과 다름(dN 불일치) — E2E 도 같은 masterCode 라 결과가 같으므로 생략
  const ajaxAllMismatch = !!expected && rows.length === 0 && droppedOtherDuration > 0
  if (ajaxAllMismatch) {
    warnings.push(
      `상품 기간값 의심: masterCode=${code} 응답 출발이 전부 상품 기간 ${formatKyowontourTripDuration(expected)} 과 다름 — E2E 폴백 생략(판매종료로 보지 않음)`,
    )
  }
  if (
    rows.length === 0 &&
    !ajaxAllMismatch &&
    e2eTour &&
    !options?.disableE2EFallback &&
    kyowontourE2eFallbackEnabled()
  ) {
    e2eAttempted = true
    const e2eMs = Math.max(
      30_000,
      Math.min(600_000, Number(process.env.KYOWONTOUR_E2E_TIMEOUT_MS ?? '120000') || 120_000)
    )
    if (options?.log) {
      console.log(
        `[kyowontour-departures] ${options.logLabel ?? 'collect'} e2e_fallback tour=${e2eTour.slice(0, 48)} timeoutMs=${e2eMs}`
      )
    }
    const py = await collectKyowontourCalendarViaPythonE2eOnce({
      tourCode: e2eTour,
      monthCount,
      timeoutMs: e2eMs,
    })
    if (py.rows.length > 0) {
      byDate.clear()
      for (const r of py.rows) mergeRow(r, r.rawJson)
      rows = [...byDate.values()].sort((a, b) => a.departDate.localeCompare(b.departDate))
      collectSource = 'e2e'
      warnings.push(
        `Python E2E(Selenium+requests) 폴백으로 ${rows.length}건 수집(서버 fetch만으로는 0건)`
      )
    } else {
      const tail = py.message ? ` · ${py.message.slice(0, 200)}` : ''
      warnings.push(`E2E 폴백 실패 또는 0건${tail}`)
      const stderrTail = py.stderr?.trim()
        ? py.stderr
            .trim()
            .split(/\r?\n/)
            .slice(-3)
            .join(' ')
        : ''
      if (stderrTail) warnings.push(`E2E stderr tail: ${stderrTail.slice(0, 240)}`)
    }
  } else if (rows.length === 0 && e2eTour && options?.disableE2EFallback) {
    warnings.push('E2E 폴백 생략: disableE2EFallback')
  }

  durationNote()
  return {
    rows,
    warnings,
    meta: {
      e2eAttempted,
      collectSource: rows.length > 0 ? collectSource : null,
      durationAllMismatch: !!expected && rows.length === 0 && droppedOtherDuration > 0,
    },
  }
}

function titleLayersFromTourCode(tourCode: string): DepartureTitleLayers {
  return buildDepartureTitleLayers(tourCode || null)
}

/** 캘린더 행 → `upsert-product-departures-kyowontour` 입력 */
export function mapKyowontourCalendarToDepartureInputs(
  rows: KyowontourCalendarRow[],
  productId: string
): DepartureInput[] {
  const out: DepartureInput[] = []
  for (const r of rows) {
    const fact = kyowontourCalendarRowToFactPriceRow(r)
    if (!fact?.departureDate) continue
    // REGRESSION-FREEZE[departure-onsale-import-filter]: drop 마감 only — keep 대기예약 — manifest
    if (!isDepartureOnSaleForImport(fact.statusRaw)) continue
    const layers = titleLayersFromTourCode(r.tourCode)
    const trace = buildCommonMatchingTrace({
      source: 'kyowontour_differentDepartDate',
      supplier: 'kyowontour',
      baseline: layers,
      notes: [`productId=${productId}`, `tourCode=${r.tourCode}`, `status=${r.status}`],
    })
    out.push({
      departureDate: fact.departureDate,
      adultPrice: fact.adultPrice,
      childBedPrice: fact.childPrice,
      infantPrice: fact.infantPrice,
      carrierName: fact.carrierName,
      statusRaw: fact.statusRaw,
      seatsStatusRaw: fact.seatsStatusRaw,
      seatCount: fact.seatCount,
      minPax: fact.minPax,
      supplierDepartureCodeCandidate: r.tourCode || null,
      matchingTraceRaw: trace,
    })
  }
  return out
}

/** `upsertProductDepartures` 래퍼 — 관리자 재수집·stub 호환 반환 형태 */
export async function upsertKyowontourDepartures(
  prisma: PrismaClient,
  productId: string,
  inputs: DepartureInput[],
  _options?: KyowontourUpsertOptions
): Promise<KyowontourDepartureUpsertResult> {
  const warnings: string[] = []
  const errors: Array<{ departDate: string; error: string }> = []
  if (_options?.dryRun) {
    return { created: 0, updated: 0, skipped: inputs.length, errors, warnings }
  }
  try {
    const n = await upsertProductDepartures(prisma, productId, inputs)
    return { created: n, updated: 0, skipped: 0, errors, warnings }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    errors.push({ departDate: '*', error: msg.slice(0, 500) })
    return { created: 0, updated: 0, skipped: inputs.length, errors, warnings }
  }
}
