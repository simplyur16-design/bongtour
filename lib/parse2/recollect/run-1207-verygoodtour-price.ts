/**
 * 참좋은여행 출발일별 가격 확인(1207-verygoodtour-price) — 1상품, 미래 출발 최대 3개. 사장님 00:17 「그중 하나만 출발일별 가격」.
 * 내용 칸은 저장 원문(rawMeta.structuredSignals.flightStructured.rawFlightLines[1])에 전체 페이지가 있어 다시 받지 않는다(이 러너는 가격만).
 * 요청: 상세 1회(MenuCode) + 달력(ProductCalendarSearch) 출발 달마다 1회 + 출발별 PackageDetail?ProCode= 최대 3회 = 최대 7회.
 * - 막힘 신호(403·429·5xx·빈 응답·연결 실패)는 가드(guard.ts)가 던지는 RecollectHardStopError 로 그 자리에서 정지, 재시도 없음.
 * - 상품·출발·가격 DB 칸 쓰기 0. 결과는 NCloud 비공개 저장소의 보고서·원문(JSON)뿐. 보고서의 달력 행은 파싱한 값만 두고 HTML 은 저장하지 않는다.
 */
import { RecollectHardStopError, type RecollectStopDetail, type RecollectStopInfo } from '@/lib/parse2/recollect/guard'
import { rawObjectKey } from '@/lib/parse2/recollect/run-1206'
import { parseVerygoodCalendarProductListJson, parseVerygoodProCodeMasterCode, verygoodProCodeSuffix } from '@/lib/verygoodtour-calendar-hxr'
import { htmlToVerygoodPlainText, parseVerygoodTierPricesFromText, type VerygoodTierPrices } from '@/lib/verygoodtour-tier-prices-text'

export type VerygoodPriceTarget = { code: string; productId: string; originUrl: string }

export type VerygoodPriceOps = {
  now: () => Date
  /** 등록 상태(registered 이면 가격 확인도 하지 않는다). 없는 상품이면 null */
  productState: (productId: string) => Promise<string | null>
  /** 미래 출발일(YYYY-MM-DD) 최대 3개 — 첫·가운데·마지막. DB 읽기 */
  pickDates: (productId: string) => Promise<string[]>
  /** 같은 날짜의 저장 가격(읽기) — 원문과 비교용 */
  storedPrices: (productId: string, dates: string[]) => Promise<Record<string, VerygoodTierPrices>>
  fetchDetailHtml: (url: string) => Promise<string>
  fetchCalendarHtml: (args: { masterCode: string; menuCode: string; year: number; month: number; referer: string }) => Promise<string>
  putPrivateJson: (objectKey: string, value: unknown) => Promise<void>
  httpCalls: () => number
}

export type VerygoodPriceRow = {
  date: string
  proCode: string | null
  status: 'saved' | 'no_calendar_row' | 'stopped' | 'error' | 'not_run'
  calendarAdult: number | null
  calendarStatus: string | null
  detail: VerygoodTierPrices | null
  stored: VerygoodTierPrices | null
  /** 상세 표 성인가와 달력 성인가가 다르면 true (둘 다 값이 있을 때만) */
  calendarVsDetailAdultDiff: boolean | null
  /** 상세 표 값과 저장 값이 다른 구분(adult·child·infant) */
  storedDiff: string[]
  note?: string
}

export type VerygoodPriceReport = {
  runId: string
  startedAt: string
  finishedAt: string | null
  state: 'done' | 'skipped_registered' | 'skipped_missing' | 'skipped_no_future_departure' | 'stopped' | 'error'
  code: string
  httpCalls: number
  dbProductWrites: 0
  stop: { reason: string; url: string; detail?: RecollectStopDetail; /** 첫 실패 요청의 순번·경로(쿼리 값 없음)·시각 */ info?: RecollectStopInfo } | null
  rawKey: string | null
  rows: VerygoodPriceRow[]
  detail?: string
}

const ymd = (d: string) => ({ year: Number(d.slice(0, 4)), month: Number(d.slice(5, 7)) })
const stripUrls = (t: string) => t.replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim()

export function extractVerygoodMenuCode(html: string): string | null {
  return html.match(/MenuCode['"]?\s*[:=]\s*['"]?(\d+)/i)?.[1]?.trim() ?? null
}

export async function runVerygoodPriceCheck(ops: VerygoodPriceOps, target: VerygoodPriceTarget, opts: { runId: string; reportKey: string }): Promise<VerygoodPriceReport> {
  const startedAt = ops.now().toISOString()
  let stop: VerygoodPriceReport['stop'] = null
  let rawKey: string | null = null
  let state: VerygoodPriceReport['state'] = 'done'
  let detailMsg: string | undefined
  const rows: VerygoodPriceRow[] = []
  const report = (fin: boolean): VerygoodPriceReport => ({ runId: opts.runId, startedAt, finishedAt: fin ? ops.now().toISOString() : null, state, code: target.code, httpCalls: ops.httpCalls(), dbProductWrites: 0, stop, rawKey, rows, ...(detailMsg ? { detail: detailMsg } : {}) })

  try {
    const st = await ops.productState(target.productId)
    if (st == null) state = 'skipped_missing'
    else if (st === 'registered') state = 'skipped_registered'
    if (state === 'done') {
      const dates = (await ops.pickDates(target.productId)).slice(0, 3)
      if (dates.length === 0) state = 'skipped_no_future_departure'
      else {
        const stored = await ops.storedPrices(target.productId, dates)
        const masterCode = parseVerygoodProCodeMasterCode(new URL(target.originUrl).searchParams.get('ProCode') ?? '')
        const suffix = verygoodProCodeSuffix(new URL(target.originUrl).searchParams.get('ProCode'))
        for (const d of dates) rows.push({ date: d, proCode: null, status: 'not_run', calendarAdult: null, calendarStatus: null, detail: null, stored: stored[d] ?? null, calendarVsDetailAdultDiff: null, storedDiff: [] })
        const menuCode = extractVerygoodMenuCode(await ops.fetchDetailHtml(target.originUrl)) ?? ''
        const calendarRows: Array<{ date: string; proCode: string | null; adultPrice: number; statusRaw: string | null; tourDays: number | null }> = []
        for (const ym of [...new Set(dates.map((d) => d.slice(0, 7)))]) {
          const { year, month } = ymd(`${ym}-01`)
          const html = await ops.fetchCalendarHtml({ masterCode, menuCode, year, month, referer: target.originUrl })
          for (const r of parseVerygoodCalendarProductListJson(html) ?? []) calendarRows.push({ date: r.date, proCode: r.proCode, adultPrice: r.adultPrice, statusRaw: r.statusRaw, tourDays: r.tourDays })
        }
        const details: Array<{ date: string; proCode: string; text: string }> = []
        for (const row of rows) {
          try {
            const cand = calendarRows.filter((c) => c.date === row.date && c.proCode && (!suffix || verygoodProCodeSuffix(c.proCode) === suffix))
            const pick = cand[0]
            if (!pick?.proCode) {
              row.status = 'no_calendar_row'
              continue
            }
            row.proCode = pick.proCode
            row.calendarAdult = pick.adultPrice > 0 ? pick.adultPrice : null
            row.calendarStatus = pick.statusRaw
            const url = `https://www.verygoodtour.com/Product/PackageDetail?ProCode=${encodeURIComponent(pick.proCode)}`
            const text = stripUrls(htmlToVerygoodPlainText(await ops.fetchDetailHtml(url)))
            details.push({ date: row.date, proCode: pick.proCode, text })
            row.detail = parseVerygoodTierPricesFromText(text)
            row.calendarVsDetailAdultDiff = row.detail?.adult != null && row.calendarAdult != null ? row.detail.adult !== row.calendarAdult : null
            if (row.detail && row.stored) row.storedDiff = (['adult', 'child', 'infant'] as const).filter((k) => row.stored![k] != null && row.detail![k] != null && row.stored![k] !== row.detail![k])
            row.status = 'saved'
          } catch (e) {
            if (e instanceof RecollectHardStopError) {
              row.status = 'stopped'
              throw e
            }
            row.status = 'error'
            row.note = (e instanceof Error ? e.message : String(e)).slice(0, 120)
          }
        }
        const body = JSON.stringify({ calendarRows: calendarRows.filter((c) => dates.includes(c.date)), details })
        rawKey = rawObjectKey('verygoodtour-price', target.code, body)
        await ops.putPrivateJson(rawKey, JSON.parse(body))
      }
    }
  } catch (e) {
    if (e instanceof RecollectHardStopError) {
      state = 'stopped'
      stop = { reason: e.reason, url: e.url, ...(e.detail ? { detail: e.detail } : {}), ...(e.info ? { info: e.info } : {}) }
    } else {
      state = 'error'
      detailMsg = (e instanceof Error ? e.message : String(e)).slice(0, 300)
    }
  }
  const final = report(true)
  try {
    await ops.putPrivateJson(opts.reportKey, final)
  } catch {
    /* 보고서 저장 실패는 실행 결과를 바꾸지 않는다 */
  }
  return final
}
