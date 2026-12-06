/**
 * 화면 방식 한진 클라이언트 — 기존 HanjintourClient(lib/hanjintour-http.ts) 와 같은 모양이라
 * scripts/hanjintour-ingest-pending.ts·lib/parse2/recollect 의 흐름·freeze 가드를 그대로 두고 공급사 접근만 화면으로 바꾼다.
 * API 를 직접 부르지 않는다. 대신 사람처럼 화면을 열고 누르면 화면이 스스로 받는 공개 JSON 을 그대로 돌려준다.
 *  - gnb      → 메인 화면(/) 열기 → 화면이 받은 /api/v1/main/gnb-menu/{siteNo}
 *  - list     → 목록 화면(/dp/display/displayList?dspCtgNo=) 열기 → 화면이 받은 POST /api/v1/dp/display (첫 쪽만, 다음 쪽은 '목록 끝' 오류로 넘김)
 *  - calendar → 상세 화면 열기 → '출발일 변경' → 달력 칸·카드 (화면 원문은 rawSink 로 저장) → 화면이 받은 /dp/display/calendar
 *  - event    → 위 상세 화면에서 날짜 칸을 누를 때 화면이 받은 /dp/display/event (그 날짜)
 *  - schedule·event-detail → 위 상세 화면이 받은 /dp/display/schedule · /event-detail
 * 화면이 해당 JSON 을 받지 않았으면 그 상품만 실패로 넘긴다(가짜 응답을 만들지 않음).
 * 막힘(403·429·차단 페이지·빈 화면·상세 미표시)이면 HanjintourBlockedError 로 바꿔 던져 기존 '멈춤 사유'(hanjinWalkStopReason) 가 그대로 멈추게 한다.
 */
import { HanjintourBlockedError, HANJINTOUR_SITE_NO, type HanjintourCallLog, type HanjintourClient } from '@/lib/hanjintour-http'
import { createHanjintourScreenSession, HANJINTOUR_SCREEN_BASE, type HanjintourScreenSession, type ScreenSessionDeps } from '@/lib/hanjintour-screen/collect'
import type { HanjintourScreenNetworkRow, HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

export class HanjintourScreenMissingError extends Error {
  constructor(readonly part: string, detail: string) {
    super(`hanjintour_screen_missing part=${part} ${detail}`)
    this.name = 'HanjintourScreenMissingError'
  }
}

export type ScreenClientOptions = {
  session?: HanjintourScreenSession
  /** 상세 화면에서 달력을 몇 달 넘길지(처음 달 포함). 기본 1 — 달력 JSON 은 화면이 한 번에 받는다고 보고 카드 대조는 첫 달만 */
  months?: number
  /** 상품 화면 원문을 받을 곳(NCloud 저장 등) */
  rawSink?: (raw: HanjintourScreenRaw) => Promise<void>
  /** 막힘 화면 HTML·스크린샷 저장(세션을 직접 넘기지 않을 때만 씀) */
  blockSink?: ScreenSessionDeps['blockSink']
}

function stopToBlocked(reason: string, part: string): HanjintourBlockedError {
  return new HanjintourBlockedError(reason === 'http_429' ? 429 : 403, `${part}:screen_${reason}`)
}

function pick(rows: HanjintourScreenNetworkRow[], path: string, ok?: (r: HanjintourScreenNetworkRow) => boolean): unknown {
  const hit = [...rows].reverse().find((r) => r.status === 200 && r.path === path && r.json != null && (!ok || ok(r)))
  return hit ? hit.json : undefined
}

export function createHanjintourScreenClient(
  opts: ScreenClientOptions = {},
): HanjintourClient & { close: () => Promise<void>; blockArtifacts: () => string[] } {
  const session = opts.session ?? createHanjintourScreenSession(opts.blockSink ? { blockSink: opts.blockSink } : {})
  const log: HanjintourCallLog[] = []
  let calls = 0
  let current: { gdsNo: string; raw: HanjintourScreenRaw } | null = null
  let chain: Promise<unknown> = Promise.resolve()

  const record = (part: string, path: string, ok: boolean, errorKind?: string) =>
    log.push({ part, path, status: ok ? 200 : null, ok, errorKind, at: new Date().toISOString() })

  async function product(gdsNo: string, evtNo: string | null): Promise<HanjintourScreenRaw> {
    if (current && current.gdsNo === gdsNo) return current.raw
    calls++
    const raw = await session.collect({ gdsNo, evtNo, months: opts.months ?? 1, schedule: true })
    if (opts.rawSink) await opts.rawSink(raw)
    current = { gdsNo, raw }
    if (raw.stop) throw stopToBlocked(raw.stop.reason, 'detail')
    return raw
  }

  async function run<T>(part: string, method: 'GET' | 'POST', path: string, data: Record<string, unknown> | null): Promise<T> {
    const s = session.stopped()
    if (s) throw stopToBlocked(s.reason, part)
    try {
      if (part === 'gnb') {
        calls++
        const v = await session.visit(`${HANJINTOUR_SCREEN_BASE}/`)
        if (v.stop) throw stopToBlocked(v.stop.reason, part)
        const j = pick(v.network, `/api/v1/main/gnb-menu/${HANJINTOUR_SITE_NO}`)
        if (j === undefined) throw new HanjintourScreenMissingError(part, '메인 화면이 gnb-menu 를 받지 않음')
        record(part, path, true)
        return j as T
      }
      if (part === 'list') {
        const start = Number(data?.start ?? 0)
        if (start > 0) throw new HanjintourScreenMissingError(part, `목록 끝(화면 첫 쪽만 읽음, start=${start})`)
        calls++
        const dsp = String(data?.dspCtgNo ?? '')
        const v = await session.visit(`${HANJINTOUR_SCREEN_BASE}/dp/display/displayList?dspCtgNo=${encodeURIComponent(dsp)}`)
        if (v.stop) throw stopToBlocked(v.stop.reason, part)
        const j = pick(v.network, '/api/v1/dp/display', (r) => r.method === 'POST' && (r.requestBody ?? '').includes(dsp))
        if (j === undefined) throw new HanjintourScreenMissingError(part, `목록 화면이 목록 JSON 을 받지 않음 dspCtgNo=${dsp}`)
        record(part, path, true)
        return j as T
      }
      const gdsNo = String(data?.gdsNo ?? current?.gdsNo ?? '')
      if (part === 'calendar') {
        const raw = await product(gdsNo, null)
        const j = pick(raw.network, '/api/v1/dp/display/calendar')
        if (j === undefined) throw new HanjintourScreenMissingError(part, `상세 화면이 달력 JSON 을 받지 않음 gdsNo=${gdsNo}`)
        record(part, path, true)
        return j as T
      }
      if (!current) throw new HanjintourScreenMissingError(part, '상세 화면을 먼저 열지 않음')
      const rows = current.raw.network
      if (part === 'event') {
        const date = String(data?.date ?? '')
        const j = pick(rows, '/api/v1/dp/display/event', (r) => (r.requestBody ?? '').includes(date))
        if (j === undefined) throw new HanjintourScreenMissingError(part, `화면이 ${date} 행사 목록을 받지 않음`)
        record(part, path, true)
        return j as T
      }
      if (part === 'schedule' || part === 'event-detail') {
        const evt = String(data?.evtNo ?? '')
        const j = pick(rows, `/api/v1/dp/display/${part}`, (r) => !evt || (r.query ?? '').includes(evt))
        if (j === undefined) throw new HanjintourScreenMissingError(part, `화면이 ${part} evtNo=${evt} 를 받지 않음`)
        record(part, path, true)
        return j as T
      }
      throw new HanjintourScreenMissingError(part, `지원하지 않는 부분 ${method} ${path}`)
    } catch (e) {
      record(part, path, false, e instanceof HanjintourBlockedError ? `blocked_${e.status}` : e instanceof Error ? e.name : 'error')
      throw e
    }
  }

  return {
    call<T>(part: string, method: 'GET' | 'POST', path: string, data: Record<string, unknown> | null = null): Promise<T> {
      const p = chain.then(() => run<T>(part, method, path, data))
      chain = p.catch(() => undefined)
      return p
    },
    log,
    isBlocked: () => session.stopped() !== null,
    callCount: () => calls,
    /** 상세 화면 하나를 evtNo 와 함께 연다(재수집 항공용) */
    async openDetail(gdsNo: string, evtNo: string | null) {
      current = null
      return product(gdsNo, evtNo)
    },
    close: () => session.close(),
    /** 막힘 화면 저장 키(hanjintour-screen-block/…) */
    blockArtifacts: (): string[] => (typeof session.blockArtifacts === 'function' ? session.blockArtifacts() : []),
  } as HanjintourClient & { close: () => Promise<void>; blockArtifacts: () => string[]; openDetail: (g: string, e: string | null) => Promise<HanjintourScreenRaw> }
}
