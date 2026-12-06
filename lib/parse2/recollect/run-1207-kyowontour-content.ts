/**
 * 교원이지(kyowontour) 내용 원문 수집(1207-kyowontour-content) — 봉실장 05:13 지시.
 * 등록 대기가 0이라 저장 원문이 없는 공급사라서, 공급사 목록(Playwright 목록 찾기, 슬롯 1개씩 순차)에서 아직 등록 안 된 상품 5개를 고른다
 * (지역·유형이 겹치지 않게 슬롯 5개, 1개는 자유일정=에어텔). 등록된 33개와 겹치는 상품코드는 건너뛴다.
 * 상품마다 상세 HTML 1회 + 탭 원문(goodsEvtTab_1·2·3·7) 1회만 받아 NCloud 비공개(kyowontour/<코드>/<해시>.json)에 상품 하나 끝날 때마다 저장한다.
 * 가격 확인은 1상품: differentDepartDate 시드 1회 + 미래 출발 최대 3개의 날짜별 1회씩(성인·아동·유아).
 * - DB 쓰기 0(이 파일은 DB 를 받지 않는다). 공급사 사진 주소는 저장 직전에 지운다(strip).
 * - 막힘 신호(403·429·5xx·빈 응답·연결 실패)는 가드(guard.ts)가 던지는 RecollectHardStopError 로 그 자리에서 정지, 재시도 없음.
 *   목록 찾기가 비거나 실패해도(Playwright) 그 자리에서 정지, 재시도 없음. 첫 실패 요청의 이름·코드·단계·순번·경로·시각을 보고서 stop 에 남긴다.
 * - 횟수 상한으로 멈추지 않는다(트리거의 안전 상한은 코드 오류 폭주 방지용). 코드 오류 3상품 연속이면 실행기 고장으로 멈춘다.
 */
import { RecollectHardStopError, recollectEndpointPath, type RecollectStopDetail, type RecollectStopInfo } from '@/lib/parse2/recollect/guard'
import type { ListingDiag } from '@/lib/parse2/recollect/listing-diag'
import { rawObjectKey } from '@/lib/parse2/recollect/run-1206'
import { stripModetourImages } from '@/lib/parse2/recollect/run-1207-modetour-content'

export type KyowonSlot = { id: string; searchWord: string; kind: 'package' | 'air_hotel_free' }

/** 목록 찾기(Playwright)가 비었거나 실패 — 막힘 신호와 같은 취급(재시도 없이 정지) */
export class KyowonListingStopError extends Error {
  constructor(readonly reason: 'listing_empty' | 'listing_error', readonly slotId: string, readonly detail?: RecollectStopDetail, readonly diag?: ListingDiag) {
    super(`kyowon_listing_stop reason=${reason}`)
    this.name = 'KyowonListingStopError'
  }
}

export type KyowonHidden = { tourCode: string; menuCode: string; tourId: string; masterCode: string; masterId: string }

export type KyowonContentRaw = {
  /** 쿼리 값 없는 상세 경로(호스트+경로) — 보고서용 */
  detailPath: string
  detailHtml: string
  hidden: KyowonHidden | null
  /** goodsEvtTab_1·2·3·7 의 detail 객체(없으면 null) */
  tabs: { core: unknown | null; schedule: unknown | null; reservation: unknown | null; optShop: unknown | null }
}

export type KyowonPriceRaw = { seed: unknown | null; departures: Array<{ ymd: string; dayAirList: unknown[] }> }

export type KyowonContentOps = {
  now(): Date
  /** DB 읽기만: 이미 있는 교원 상품코드(등록·대기 전부, 대문자) */
  knownTourCodes(): Promise<Set<string>>
  /** 목록 찾기(Playwright 슬롯 1개) → 상세 URL 목록. 비면 KyowonListingStopError 를 던진다 */
  discover(slot: KyowonSlot): Promise<string[]>
  /** 상세 HTML 1회 + 탭 원문 1회(요청 2회). 공급사 요청은 전역 fetch(가드)로만 */
  collectContent(originUrl: string): Promise<KyowonContentRaw | null>
  /** 가격 확인: 시드 1회 + 미래 출발 최대 3개 날짜별 1회 */
  collectPrice(hidden: KyowonHidden, originUrl: string): Promise<KyowonPriceRaw | null>
  putPrivateJson(objectKey: string, value: unknown): Promise<void>
  httpCalls(): number
}

export type KyowonContentStatus = 'saved' | 'saved_partial' | 'no_candidate' | 'stopped' | 'error' | 'not_run'

export type KyowonContentRow = {
  slotId: string
  searchWord: string
  kind: KyowonSlot['kind']
  status: KyowonContentStatus
  tourCode: string | null
  detailPath: string | null
  rawKey: string | null
  tabs: { detailHtml: boolean; core: boolean; schedule: boolean; reservation: boolean; optShop: boolean }
  imageFieldsStripped?: number
  /** 목록에서 걸러진 후보 수(이미 있는 코드·유형 불일치) */
  skippedCandidates?: number
  detail?: string
}

export type KyowonPriceCheck = { tourCode: string; ymds: string[]; rawKey: string | null; status: 'saved' | 'skipped' | 'stopped' | 'error' | 'not_run'; detail?: string }

export type KyowonStop = { reason: string; url: string; detail?: RecollectStopDetail; info?: RecollectStopInfo & { /** 목록 찾기 실패 때만: 단계별 시각·마지막 stderr 한 줄(걸러짐) */ listingDiag?: ListingDiag }; stage?: string }

export type KyowonContentReport = {
  runId: string
  startedAt: string
  finishedAt: string | null
  jobsPlanned: number
  jobsRun: number
  counts: Record<KyowonContentStatus, number>
  /** 첫 실패: reason + detail(name·code·단계) + info(순번·경로·시각). 헤더·키·쿠키·쿼리 값 없음 */
  stop: KyowonStop | null
  httpCalls: number
  dbProductWrites: 0
  rows: KyowonContentRow[]
  priceCheck: KyowonPriceCheck | null
}

export const KYOWON_CONTENT_MAX_CONSECUTIVE_ERRORS = 3

/** 상품코드 3번째 글자 A = 에어텔(자유), P = 패키지 (lib/register-facts/product-kind.ts) */
export function kyowonKindOfTourCode(tourCode: string): 'package' | 'air_hotel_free' | null {
  const t = tourCode.trim().toUpperCase()[2]
  return t === 'A' ? 'air_hotel_free' : t === 'P' ? 'package' : null
}

export function kyowonTourCodeOfUrl(url: string): string {
  try {
    return (new URL(url).searchParams.get('tourCode') ?? '').trim()
  } catch {
    return ''
  }
}

const IMG_URL_IN_TEXT_RE = /https?:\/\/[^\s"'<>)]+\.(?:jpe?g|png|gif|webp|bmp)(?:\?[^\s"'<>)]*)?/gi

/** 공급사 사진 주소 제거(상세 HTML 문자열 포함) — 지운 수를 센다 */
export function stripKyowonImages(value: unknown): { raw: unknown; count: number } {
  const first = stripModetourImages(value)
  let count = first.count
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.replace(IMG_URL_IN_TEXT_RE, () => ((count += 1), ''))
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]))
    return v
  }
  return { raw: walk(first.raw), count }
}

export async function runKyowonContent(
  ops: KyowonContentOps,
  slots: readonly KyowonSlot[],
  opts: { runId: string; reportKey: string },
): Promise<KyowonContentReport> {
  const rows: KyowonContentRow[] = []
  let stop: KyowonStop | null = null
  let priceCheck: KyowonPriceCheck | null = null
  let consecutiveErrors = 0
  const startedAt = ops.now().toISOString()
  const counts = (): KyowonContentReport['counts'] => {
    const c: KyowonContentReport['counts'] = { saved: 0, saved_partial: 0, no_candidate: 0, stopped: 0, error: 0, not_run: 0 }
    for (const r of rows) c[r.status] += 1
    return c
  }
  const report = (finished: boolean): KyowonContentReport => ({
    runId: opts.runId,
    startedAt,
    finishedAt: finished ? ops.now().toISOString() : null,
    jobsPlanned: slots.length,
    jobsRun: rows.filter((r) => r.status !== 'not_run').length,
    counts: counts(),
    stop,
    httpCalls: ops.httpCalls(),
    dbProductWrites: 0,
    rows,
    priceCheck,
  })
  const noTabs = { detailHtml: false, core: false, schedule: false, reservation: false, optShop: false }
  const stopFromError = (e: unknown, where: string): KyowonStop | null => {
    if (e instanceof RecollectHardStopError) return { reason: e.reason, url: e.url, ...(e.detail ? { detail: e.detail } : {}), ...(e.info ? { info: e.info } : {}), stage: where }
    if (e instanceof KyowonListingStopError)
      return { reason: e.reason, url: '', ...(e.detail ? { detail: e.detail } : {}), info: { seq: ops.httpCalls(), path: `playwright:listing:${e.slotId}`, at: ops.now().toISOString(), ...(e.diag ? { listingDiag: e.diag } : {}) }, stage: where }
    return null
  }

  for (const s of slots) rows.push({ slotId: s.id, searchWord: s.searchWord, kind: s.kind, status: 'not_run', tourCode: null, detailPath: null, rawKey: null, tabs: noTabs })
  const known = await ops.knownTourCodes()
  const picked = new Set<string>()
  let priceTarget: { hidden: KyowonHidden; originUrl: string; tourCode: string } | null = null

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i]!
    const row = rows[i]!
    if (stop || consecutiveErrors >= KYOWON_CONTENT_MAX_CONSECUTIVE_ERRORS) continue
    try {
      const urls = await ops.discover(slot)
      let skipped = 0
      let chosen: string | null = null
      for (const u of urls) {
        const code = kyowonTourCodeOfUrl(u).toUpperCase()
        if (!code || known.has(code) || picked.has(code)) {
          skipped += 1
          continue
        }
        if (kyowonKindOfTourCode(code) !== slot.kind) {
          skipped += 1
          continue
        }
        chosen = u
        picked.add(code)
        break
      }
      row.skippedCandidates = skipped
      if (!chosen) {
        row.status = 'no_candidate'
        row.detail = `urls=${urls.length}`
        continue
      }
      row.tourCode = kyowonTourCodeOfUrl(chosen)
      row.detailPath = recollectEndpointPath(chosen)
      const got = await ops.collectContent(chosen)
      if (!got) {
        row.status = 'error'
        row.detail = 'no_raw'
        consecutiveErrors += 1
        continue
      }
      const stripped = stripKyowonImages({ detailHtml: got.detailHtml, hidden: got.hidden, tabs: got.tabs })
      row.tabs = { detailHtml: got.detailHtml.length > 0, core: got.tabs.core != null, schedule: got.tabs.schedule != null, reservation: got.tabs.reservation != null, optShop: got.tabs.optShop != null }
      row.imageFieldsStripped = stripped.count
      const body = JSON.stringify({ tourCode: row.tourCode, slot: slot.id, ...(stripped.raw as object) })
      row.rawKey = rawObjectKey('kyowontour', row.tourCode, body)
      await ops.putPrivateJson(row.rawKey, JSON.parse(body))
      row.status = got.hidden && row.tabs.core && row.tabs.schedule && row.tabs.optShop ? 'saved' : 'saved_partial'
      consecutiveErrors = 0
      if (!priceTarget && got.hidden && slot.kind === 'package') priceTarget = { hidden: got.hidden, originUrl: chosen, tourCode: row.tourCode }
      await ops.putPrivateJson(opts.reportKey, report(false))
    } catch (e) {
      const st = stopFromError(e, `slot:${slot.id}`)
      if (st) {
        row.status = 'stopped'
        row.detail = `kyowontour_${st.reason}`
        stop = st
      } else {
        row.status = 'error'
        row.detail = (e instanceof Error ? e.message : String(e)).slice(0, 300)
        consecutiveErrors += 1
        if (consecutiveErrors >= KYOWON_CONTENT_MAX_CONSECUTIVE_ERRORS) stop = { reason: `consecutive_errors:${row.detail}`.slice(0, 200), url: '' }
      }
      try {
        await ops.putPrivateJson(opts.reportKey, report(false))
      } catch {
        /* 보고서 중간 저장 실패는 실행 결과를 바꾸지 않는다 */
      }
    }
  }

  if (!stop && priceTarget) {
    priceCheck = { tourCode: priceTarget.tourCode, ymds: [], rawKey: null, status: 'not_run' }
    try {
      const prices = await ops.collectPrice(priceTarget.hidden, priceTarget.originUrl)
      if (!prices || prices.departures.length === 0) {
        priceCheck.status = 'skipped'
        priceCheck.detail = 'no_future_departure'
      } else {
        priceCheck.ymds = prices.departures.map((d) => d.ymd)
        const body = JSON.stringify({ tourCode: priceTarget.tourCode, ...(stripKyowonImages(prices).raw as object) })
        priceCheck.rawKey = rawObjectKey('kyowontour-price', priceTarget.tourCode, body)
        await ops.putPrivateJson(priceCheck.rawKey, JSON.parse(body))
        priceCheck.status = 'saved'
      }
    } catch (e) {
      const st = stopFromError(e, 'price')
      if (st) {
        priceCheck.status = 'stopped'
        priceCheck.detail = `kyowontour_${st.reason}`
        stop = st
      } else {
        priceCheck.status = 'error'
        priceCheck.detail = (e instanceof Error ? e.message : String(e)).slice(0, 300)
      }
    }
  } else if (stop) {
    priceCheck = { tourCode: '', ymds: [], rawKey: null, status: 'not_run', detail: 'stopped_before_price' }
  } else {
    priceCheck = { tourCode: '', ymds: [], rawKey: null, status: 'skipped', detail: 'no_saved_package_product' }
  }

  const final = report(true)
  try {
    await ops.putPrivateJson(opts.reportKey, final)
  } catch {
    /* 보고서 저장 실패는 실행 결과를 바꾸지 않는다 */
  }
  return final
}
