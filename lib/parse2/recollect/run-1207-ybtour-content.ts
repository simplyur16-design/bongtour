/**
 * 노랑풍선 내용 원문 수집(1207-ybtour-content) — 사장님 00:17 「한 공급사의 내용을 다 가져오는 것 확인」, 02:21 「앞 공급사 끝나면 바로 다음」.
 * 상품마다 papi 상세 4종(notice·event-schedule·tour-detail·optional-tour-detail)만 받아 NCloud 비공개(ybtour/<코드>/<해시>.json)에 상품 하나 끝날 때마다 저장한다.
 * 가격 확인은 1상품의 미래 출발 최대 3개만 evCd /price 1회씩(저장된 가격과 대조는 보고서의 priceCheck).
 * - DB 쓰기 0(이 파일은 DB 를 받지 않는다). 공급사 사진 주소는 저장 직전에 지운다(strip).
 * - 막힘 신호(403·429·5xx·빈 응답·연결 실패)는 가드(lib/parse2/recollect/guard.ts)가 던지는 RecollectHardStopError 로 그 자리에서 정지, 재시도 없음.
 * - 횟수 상한으로 멈추지 않는다(가드의 동시 1·4~7초·고정 UA 가 요청을 늦출 뿐). 코드 오류 3상품 연속이면 실행기 고장으로 멈춘다.
 */
import { RecollectHardStopError } from '@/lib/parse2/recollect/guard'
import { rawObjectKey } from '@/lib/parse2/recollect/run-1206'

export type YbtourContentTarget = { code: string; productId: string; /** 미래 출발 evCd(상세 URL 에 쓴다) */ evCd: string }

export type YbtourContentRaw = {
  evCd: string
  notice: unknown | null
  schedule: unknown | null
  tourDetail: unknown | null
  optionalTourDetail: unknown | null
}

export type YbtourPriceRaw = { evCd: string; price: unknown | null }

export type YbtourContentOps = {
  now(): Date
  /** DB 읽기만: 상품의 등록 상태(없으면 null). 등록 상품은 원문을 새로 받지 않는다(사장님 01:04) */
  productState(productId: string): Promise<string | null>
  collectContent(target: YbtourContentTarget): Promise<YbtourContentRaw | null>
  /** DB 읽기만: 가격 확인 상품의 미래 출발 evCd 중 앞·가운데·끝 최대 3개 */
  pickPriceEvCds(productId: string): Promise<string[]>
  fetchPrice(evCd: string, referer: string): Promise<unknown | null>
  putPrivateJson(objectKey: string, value: unknown): Promise<void>
  httpCalls(): number
}

export type YbtourContentStatus = 'saved' | 'saved_partial' | 'skipped' | 'product_missing' | 'registered_skipped' | 'stopped' | 'error' | 'not_run'

export type YbtourContentRow = {
  code: string
  productId: string
  status: YbtourContentStatus
  rawKey: string | null
  apis: { notice: boolean; schedule: boolean; tourDetail: boolean; optionalTourDetail: boolean }
  imageFieldsStripped?: number
  detail?: string
}

export type YbtourPriceCheck = { code: string; evCds: string[]; rawKey: string | null; status: 'saved' | 'skipped' | 'stopped' | 'error' | 'not_run'; detail?: string }

export type YbtourContentReport = {
  runId: string
  startedAt: string
  finishedAt: string | null
  jobsPlanned: number
  jobsRun: number
  counts: Record<YbtourContentStatus, number>
  stop: { reason: string; url: string } | null
  httpCalls: number
  dbProductWrites: 0
  rows: YbtourContentRow[]
  priceCheck: YbtourPriceCheck | null
}

export const YBTOUR_CONTENT_MAX_CONSECUTIVE_ERRORS = 3

const IMG_TAG_RE = /<img\b[^>]*>/gi
const IMG_KEY_RE = /(img|image|thumb|photo|pic)/i
const IMG_URL_RE = /\.(?:jpe?g|png|gif|webp|bmp)(?:\?|$)/i

/** 공급사 사진 주소 제거: <img> 태그, 사진 이름 키의 URL 값, 사진 확장자 URL 문자열 — 지운 수를 센다 */
export function stripYbtourImages(value: unknown): { raw: unknown; count: number } {
  let count = 0
  const walk = (v: unknown, key: string): unknown => {
    if (typeof v === 'string') {
      const t = v.replace(IMG_TAG_RE, () => ((count += 1), ''))
      if ((IMG_KEY_RE.test(key) && /^(https?:)?\/\//i.test(t.trim())) || (IMG_URL_RE.test(t.trim()) && /^(https?:)?\/\//i.test(t.trim()))) {
        count += 1
        return null
      }
      return t
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, key))
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x, k)]))
    return v
  }
  const raw = walk(value, '')
  return { raw, count }
}

export async function runYbtourContent(
  ops: YbtourContentOps,
  targets: readonly YbtourContentTarget[],
  opts: { runId: string; reportKey: string; priceCheckCode: string },
): Promise<YbtourContentReport> {
  const rows: YbtourContentRow[] = []
  let stop: YbtourContentReport['stop'] = null
  let priceCheck: YbtourPriceCheck | null = null
  let consecutiveErrors = 0
  const startedAt = ops.now().toISOString()
  const counts = (): YbtourContentReport['counts'] => {
    const c: YbtourContentReport['counts'] = { saved: 0, saved_partial: 0, skipped: 0, product_missing: 0, registered_skipped: 0, stopped: 0, error: 0, not_run: 0 }
    for (const r of rows) c[r.status] += 1
    return c
  }
  const report = (finished: boolean): YbtourContentReport => ({
    runId: opts.runId,
    startedAt,
    finishedAt: finished ? ops.now().toISOString() : null,
    jobsPlanned: targets.length,
    jobsRun: rows.filter((r) => r.status !== 'not_run').length,
    counts: counts(),
    stop,
    httpCalls: ops.httpCalls(),
    dbProductWrites: 0,
    rows,
    priceCheck,
  })
  const emptyApis = { notice: false, schedule: false, tourDetail: false, optionalTourDetail: false }
  const referer = (t: YbtourContentTarget) => `https://prdt.ybtour.co.kr/product/detailPackage?menu=PKG&evCd=${encodeURIComponent(t.evCd)}&goodsCd=${encodeURIComponent(t.code)}`

  for (const target of targets) {
    const row: YbtourContentRow = { code: target.code, productId: target.productId, status: 'not_run', rawKey: null, apis: { ...emptyApis } }
    rows.push(row)
    if (stop || consecutiveErrors >= YBTOUR_CONTENT_MAX_CONSECUTIVE_ERRORS) continue
    try {
      const state = await ops.productState(target.productId)
      if (state === null) {
        row.status = 'product_missing'
        continue
      }
      if (state === 'registered') {
        row.status = 'registered_skipped'
        continue
      }
      const got = await ops.collectContent(target)
      consecutiveErrors = 0
      if (!got) {
        row.status = 'skipped'
        row.detail = 'no_raw'
        continue
      }
      const stripped = stripYbtourImages(got)
      const body = JSON.stringify(stripped.raw)
      const key = rawObjectKey('ybtour', target.code, body)
      await ops.putPrivateJson(key, stripped.raw)
      row.rawKey = key
      row.imageFieldsStripped = stripped.count
      row.apis = { notice: got.notice != null, schedule: got.schedule != null, tourDetail: got.tourDetail != null, optionalTourDetail: got.optionalTourDetail != null }
      row.status = Object.values(row.apis).every(Boolean) ? 'saved' : 'saved_partial'
    } catch (e) {
      if (e instanceof RecollectHardStopError) {
        row.status = 'stopped'
        row.detail = `ybtour_${e.reason}`
        stop = { reason: e.reason, url: e.url }
      } else {
        row.status = 'error'
        row.detail = (e instanceof Error ? e.message : String(e)).slice(0, 300)
        consecutiveErrors += 1
        if (consecutiveErrors >= YBTOUR_CONTENT_MAX_CONSECUTIVE_ERRORS) stop = { reason: `consecutive_errors:${row.detail}`.slice(0, 200), url: '' }
      }
    }
    try {
      await ops.putPrivateJson(opts.reportKey, report(false))
    } catch {
      /* 최종 보고서 저장에서 다시 시도 */
    }
  }

  // 출발일별 가격 확인: 1상품, 미래 출발 최대 3개(evCd /price 1회씩). 앞 단계에서 막혔으면 보내지 않는다.
  const pt = targets.find((t) => t.code === opts.priceCheckCode)
  if (pt) {
    priceCheck = { code: pt.code, evCds: [], rawKey: null, status: 'not_run' }
    if (!stop) {
      try {
        const evCds = (await ops.pickPriceEvCds(pt.productId)).slice(0, 3)
        priceCheck.evCds = evCds
        const prices: YbtourPriceRaw[] = []
        for (const evCd of evCds) prices.push({ evCd, price: await ops.fetchPrice(evCd, referer({ ...pt, evCd })) })
        if (prices.length === 0) {
          priceCheck.status = 'skipped'
          priceCheck.detail = 'no_future_departure'
        } else {
          const body = JSON.stringify(prices)
          const key = rawObjectKey('ybtour-price', pt.code, body)
          await ops.putPrivateJson(key, prices)
          priceCheck.rawKey = key
          priceCheck.status = 'saved'
        }
      } catch (e) {
        if (e instanceof RecollectHardStopError) {
          priceCheck.status = 'stopped'
          priceCheck.detail = `ybtour_${e.reason}`
          stop = { reason: e.reason, url: e.url }
        } else {
          priceCheck.status = 'error'
          priceCheck.detail = (e instanceof Error ? e.message : String(e)).slice(0, 300)
        }
      }
    }
  }
  const final = report(true)
  await ops.putPrivateJson(opts.reportKey, final)
  return final
}
