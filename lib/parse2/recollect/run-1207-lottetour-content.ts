/**
 * 롯데관광 내용 원문 수집(1207-lottetour-content) — 봉실장 08:55 지시.
 * 등록 대기가 0이라 저장 원문이 없는 공급사라서, 공급사 목록(Playwright 목록 찾기, 슬롯 1개씩 순차)에서 아직 등록 안 된 상품 5개를 고른다
 * (지역·유형이 겹치지 않게 슬롯 5개, 1개는 자유여행 메뉴). 이미 등록·반려된 godId 와 겹치면 건너뛴다.
 * 상품마다 등록 코드가 쓰던 원문 5갈래(evtDetailBasicAjax·evtDetailCoreInfo·evtListAjax 행·evtDetailScheduleAjax·evtSpotListAjax)만 받아
 * NCloud 비공개(lottetour/<코드>/<해시>.json)에 상품 하나 끝날 때마다 저장한다.
 * 가격 확인은 1상품: 월별 evtListAjax 를 한 달씩(최대 4개월) 받아 미래 출발 최대 3개를 저장.
 * - DB 쓰기 0(이 파일은 DB 를 받지 않는다). 공급사 사진 주소는 저장 직전에 지운다(strip).
 * - 막힘 신호(403·429·5xx·빈 응답·연결 실패)는 가드(guard.ts)가 던지는 RecollectHardStopError 로 그 자리에서 정지, 재시도 없음.
 *   목록 찾기가 비거나 실패해도 그 자리에서 정지, 재시도 없음(진단 listingDiag 를 stop.info 에 남김).
 * - 코드 오류 3상품 연속이면 실행기 고장으로 멈춘다.
 */
import { RecollectHardStopError, recollectEndpointPath, type RecollectStopDetail, type RecollectStopInfo } from '@/lib/parse2/recollect/guard'
import type { ListingDiag } from '@/lib/parse2/recollect/listing-diag'
import { rawObjectKey } from '@/lib/parse2/recollect/run-1206'
import { stripKyowonImages } from '@/lib/parse2/recollect/run-1207-kyowontour-content'

export type LotteSlot = { id: string; searchWord: string; kind: 'package' | 'air_hotel_free' }

/** 목록 찾기(Playwright)가 비었거나 실패 — 막힘 신호와 같은 취급(재시도 없이 정지) */
export class LotteListingStopError extends Error {
  constructor(readonly reason: 'listing_empty' | 'listing_error', readonly slotId: string, readonly detail?: RecollectStopDetail, readonly diag?: ListingDiag) {
    super(`lotte_listing_stop reason=${reason}`)
    this.name = 'LotteListingStopError'
  }
}

export type LotteCandidate = { url: string; godId: string; menuNos: [string, string, string, string] }

export type LotteContentRaw = {
  /** 쿼리 값 없는 경로(호스트+경로) */
  detailPath: string
  godId: string | null
  evtCd: string | null
  godScheId: string | null
  basicAjaxHtml: string | null
  coreInfoHtml: string | null
  scheduleAjaxHtml: string | null
  spotListAjaxHtml: string | null
  evtListRow: unknown | null
}

export type LottePriceRaw = {
  months: Array<{ depDt: string; status: number; rowCount: number }>
  departures: Array<{ evtCd: string; ymd: string; row: unknown }>
}

export type LotteKnown = { godIds: Set<string>; evtCds: Set<string> }

export type LotteContentOps = {
  now(): Date
  /** DB 읽기만: 이미 있는 롯데 상품(등록·반려 전부)의 godId·행사 코드 */
  known(): Promise<LotteKnown>
  /** 목록 찾기(Playwright 슬롯 1개) → 상세·목록 URL. 비면 LotteListingStopError 를 던진다 */
  discover(slot: LotteSlot): Promise<string[]>
  /** 원문 5갈래 요청(가드 간격). 못 읽으면 null */
  collectContent(c: LotteCandidate): Promise<LotteContentRaw | null>
  /** 가격 확인: 월별 달력 1회씩(최대 4개월) → 미래 출발 최대 3개. 없으면 null */
  collectPrice(c: LotteCandidate): Promise<LottePriceRaw | null>
  putPrivateJson(objectKey: string, value: unknown): Promise<void>
  httpCalls(): number
}

export type LotteContentStatus = 'saved' | 'saved_partial' | 'no_candidate' | 'stopped' | 'error' | 'not_run'

export type LotteContentRow = {
  slotId: string
  searchWord: string
  kind: LotteSlot['kind']
  status: LotteContentStatus
  godId: string | null
  evtCd: string | null
  detailPath: string | null
  rawKey: string | null
  parts: { basicAjax: boolean; coreInfo: boolean; evtListRow: boolean; scheduleAjax: boolean; spotList: boolean }
  imageFieldsStripped?: number
  /** 목록에서 걸러진 후보 수(이미 있는 godId·같은 실행에서 이미 고른 godId·주소 형식 불일치) */
  skippedCandidates?: number
  detail?: string
}

export type LottePriceCheck = { godId: string; evtCd: string | null; ymds: string[]; rawKey: string | null; status: 'saved' | 'skipped' | 'stopped' | 'error' | 'not_run'; detail?: string }

export type LotteStop = { reason: string; url: string; detail?: RecollectStopDetail; info?: RecollectStopInfo & { listingDiag?: ListingDiag }; stage?: string }

export type LotteContentReport = {
  runId: string
  startedAt: string
  finishedAt: string | null
  jobsPlanned: number
  jobsRun: number
  counts: Record<LotteContentStatus, number>
  stop: LotteStop | null
  httpCalls: number
  dbProductWrites: 0
  rows: LotteContentRow[]
  priceCheck: LottePriceCheck | null
}

export const LOTTE_CONTENT_MAX_CONSECUTIVE_ERRORS = 3

/**
 * 목록 주소 → 후보. godId 와 메뉴 번호 4개가 주소에 다 있는 evtList·evtDetail 주소만(없는 값은 지어내지 않음 —
 * evtDetail 에 godId 가 없으면 상세 페이지를 더 읽어야 하는데 그 경로는 재시도가 들어 있어 이 러너에서는 쓰지 않는다).
 */
export function lotteCandidateFromUrl(url: string): LotteCandidate | null {
  try {
    const u = new URL(url)
    if (!/(^|\.)lottetour\.com$/i.test(u.hostname)) return null
    const m = u.pathname.match(/\/(?:evtList|evtDetail)\/(\d+)\/(\d+)\/(\d+)\/(\d+)/i)
    const godId = (u.searchParams.get('godId') ?? '').trim()
    if (!m || !/^\d+$/.test(godId)) return null
    return { url, godId, menuNos: [m[1]!, m[2]!, m[3]!, m[4]!] }
  } catch {
    return null
  }
}

export async function runLotteContent(
  ops: LotteContentOps,
  slots: readonly LotteSlot[],
  opts: { runId: string; reportKey: string },
): Promise<LotteContentReport> {
  const rows: LotteContentRow[] = []
  let stop: LotteStop | null = null
  let priceCheck: LottePriceCheck | null = null
  let consecutiveErrors = 0
  const startedAt = ops.now().toISOString()
  const counts = (): LotteContentReport['counts'] => {
    const c: LotteContentReport['counts'] = { saved: 0, saved_partial: 0, no_candidate: 0, stopped: 0, error: 0, not_run: 0 }
    for (const r of rows) c[r.status] += 1
    return c
  }
  const report = (finished: boolean): LotteContentReport => ({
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
  const noParts = { basicAjax: false, coreInfo: false, evtListRow: false, scheduleAjax: false, spotList: false }
  const stopFromError = (e: unknown, where: string): LotteStop | null => {
    if (e instanceof RecollectHardStopError) return { reason: e.reason, url: e.url, ...(e.detail ? { detail: e.detail } : {}), ...(e.info ? { info: e.info } : {}), stage: where }
    if (e instanceof LotteListingStopError)
      return { reason: e.reason, url: '', ...(e.detail ? { detail: e.detail } : {}), info: { seq: ops.httpCalls(), path: `playwright:listing:${e.slotId}`, at: ops.now().toISOString(), ...(e.diag ? { listingDiag: e.diag } : {}) }, stage: where }
    return null
  }

  for (const s of slots) rows.push({ slotId: s.id, searchWord: s.searchWord, kind: s.kind, status: 'not_run', godId: null, evtCd: null, detailPath: null, rawKey: null, parts: noParts })
  const known = await ops.known()
  const picked = new Set<string>()
  let priceTarget: LotteCandidate | null = null

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i]!
    const row = rows[i]!
    if (stop || consecutiveErrors >= LOTTE_CONTENT_MAX_CONSECUTIVE_ERRORS) continue
    try {
      const urls = await ops.discover(slot)
      let skipped = 0
      let chosen: LotteCandidate | null = null
      for (const u of urls) {
        const c = lotteCandidateFromUrl(u)
        if (!c || known.godIds.has(c.godId) || picked.has(c.godId)) {
          skipped += 1
          continue
        }
        chosen = c
        picked.add(c.godId)
        break
      }
      row.skippedCandidates = skipped
      if (!chosen) {
        row.status = 'no_candidate'
        row.detail = `urls=${urls.length}`
        continue
      }
      row.godId = chosen.godId
      row.detailPath = recollectEndpointPath(chosen.url)
      const got = await ops.collectContent(chosen)
      if (!got) {
        row.status = 'error'
        row.detail = 'no_raw'
        consecutiveErrors += 1
        continue
      }
      row.evtCd = got.evtCd
      if (got.evtCd && known.evtCds.has(got.evtCd.toUpperCase())) {
        row.status = 'error'
        row.detail = 'already_known_evtCd'
        continue
      }
      const stripped = stripKyowonImages({ basicAjaxHtml: got.basicAjaxHtml, coreInfoHtml: got.coreInfoHtml, scheduleAjaxHtml: got.scheduleAjaxHtml, spotListAjaxHtml: got.spotListAjaxHtml, evtListRow: got.evtListRow })
      row.parts = { basicAjax: !!got.basicAjaxHtml, coreInfo: !!got.coreInfoHtml, evtListRow: got.evtListRow != null, scheduleAjax: !!got.scheduleAjaxHtml, spotList: !!got.spotListAjaxHtml }
      row.imageFieldsStripped = stripped.count
      const code = got.evtCd ?? `god${chosen.godId}`
      const body = JSON.stringify({ godId: chosen.godId, evtCd: got.evtCd, godScheId: got.godScheId, slot: slot.id, ...(stripped.raw as object) })
      row.rawKey = rawObjectKey('lottetour', code, body)
      await ops.putPrivateJson(row.rawKey, JSON.parse(body))
      row.status = Object.values(row.parts).every(Boolean) ? 'saved' : 'saved_partial'
      consecutiveErrors = 0
      if (!priceTarget && slot.kind === 'package') priceTarget = chosen
      await ops.putPrivateJson(opts.reportKey, report(false))
    } catch (e) {
      const st = stopFromError(e, `slot:${slot.id}`)
      if (st) {
        row.status = 'stopped'
        row.detail = `lottetour_${st.reason}`
        stop = st
      } else {
        row.status = 'error'
        row.detail = (e instanceof Error ? e.message : String(e)).slice(0, 300)
        consecutiveErrors += 1
        if (consecutiveErrors >= LOTTE_CONTENT_MAX_CONSECUTIVE_ERRORS) stop = { reason: `consecutive_errors:${row.detail}`.slice(0, 200), url: '' }
      }
      try {
        await ops.putPrivateJson(opts.reportKey, report(false))
      } catch {
        /* 보고서 중간 저장 실패는 실행 결과를 바꾸지 않는다 */
      }
    }
  }

  if (!stop && priceTarget) {
    priceCheck = { godId: priceTarget.godId, evtCd: rows.find((r) => r.godId === priceTarget!.godId)?.evtCd ?? null, ymds: [], rawKey: null, status: 'not_run' }
    try {
      const prices = await ops.collectPrice(priceTarget)
      if (!prices || prices.departures.length === 0) {
        priceCheck.status = 'skipped'
        priceCheck.detail = 'no_future_departure'
      } else {
        priceCheck.ymds = prices.departures.map((d) => d.ymd)
        const body = JSON.stringify({ godId: priceTarget.godId, ...(stripKyowonImages(prices).raw as object) })
        priceCheck.rawKey = rawObjectKey('lottetour-price', priceTarget.godId, body)
        await ops.putPrivateJson(priceCheck.rawKey, JSON.parse(body))
        priceCheck.status = 'saved'
      }
    } catch (e) {
      const st = stopFromError(e, 'price')
      if (st) {
        priceCheck.status = 'stopped'
        priceCheck.detail = `lottetour_${st.reason}`
        stop = st
      } else {
        priceCheck.status = 'error'
        priceCheck.detail = (e instanceof Error ? e.message : String(e)).slice(0, 300)
      }
    }
  } else if (stop) {
    priceCheck = { godId: '', evtCd: null, ymds: [], rawKey: null, status: 'not_run', detail: 'stopped_before_price' }
  } else {
    priceCheck = { godId: '', evtCd: null, ymds: [], rawKey: null, status: 'skipped', detail: 'no_saved_package_product' }
  }

  const final = report(true)
  try {
    await ops.putPrivateJson(opts.reportKey, final)
  } catch {
    /* 보고서 저장 실패는 실행 결과를 바꾸지 않는다 */
  }
  return final
}
