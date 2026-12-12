import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { HANJIN_PRICE_SWEEP_BUDGET_MS, hanjinCalendarRowsFromScreen, sweepDueHanjintourProducts, type HanjinPriceSession } from '@/lib/hanjintour-price-sweep'
import { computeDepartureSlotKeyFromDate } from '@/lib/departure-slot-key'
import { RECOLLECT_1206_ACTIVE_STALE_MS } from '@/lib/parse2/recollect/active-1206'
import type { HanjintourScreenNetworkRow, HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

// 브라우저·공급사 호출 0 — 가짜 화면 세션·가짜 DB 만 쓴다.
const FUTURE = '2099-01-10'
const FUTURE2 = '2099-02-14'

function calRow(gdsNo: string, list: unknown[], status = 200): HanjintourScreenNetworkRow {
  return {
    method: 'POST',
    status,
    path: '/api/v1/dp/display/calendar',
    query: '',
    requestBody: JSON.stringify({ gdsNo, startDate: '20990101' }),
    json: { eventCalendarList: list },
    at: '2099-01-01T00:00:00.000Z',
  } as unknown as HanjintourScreenNetworkRow
}

function raw(gdsNo: string, network: HanjintourScreenNetworkRow[], stop: HanjintourScreenRaw['stop'] = null): HanjintourScreenRaw {
  return { kind: 'hanjintour-screen', version: 1, gdsNo, evtNo: null, url: '', finalUrl: null, mainStatus: 200, collectedAt: '', userAgent: '', pageHtml: null, pageText: null, modalText: null, modalHtml: null, months: [], scheduleText: null, network, log: [], failures: [], stop }
}

function fakeDb(products: { id: string; originCode: string }[]) {
  const upsert = vi.fn(async () => ({}))
  const update = vi.fn(async () => ({}))
  const del = vi.fn()
  const db = {
    product: {
      findMany: vi.fn(async () => products.map((p) => ({ ...p, title: '파리 7일', destination: null, primaryDestination: null, country: '프랑스', city: '파리' }))),
      update,
      updateMany: del,
    },
    productDeparture: {
      findFirst: vi.fn(async () => ({ supplierDepartureCodeCandidate: 'EVT0' })),
      upsert,
      delete: del,
      deleteMany: del,
      updateMany: del,
    },
  }
  return { db: db as never, upsert, update, del }
}

function fakeSession(byGds: Record<string, HanjintourScreenRaw>) {
  const calls: unknown[] = []
  const s: HanjinPriceSession & { calls: unknown[] } = {
    calls,
    collect: vi.fn(async (o: { gdsNo: string }) => (calls.push(o), byGds[o.gdsNo]!)) as never,
    visit: vi.fn() as never,
    stopped: vi.fn(() => null) as never,
    close: vi.fn(async () => {}) as never,
  }
  return s
}

const okCat = async () => ({ ok: true as const, source: { dspCtgNo: '99', listUrl: '', at: '', leafPath: [] } })

describe('한진 02시 가격 sweep(화면 방식)', () => {
  it('달력 JSON 의 출발일별 성인가·상태를 원문 그대로, 등록과 같은 출발 키로 upsert — 내용 칸·아동/유아·항공사는 안 쓴다', async () => {
    const { db, upsert, update, del } = fakeDb([{ id: 'p1', originCode: 'KW1' }])
    const session = fakeSession({
      KW1: raw('KW1', [
        calRow('KW1', [
          { evtNo: 'E1', tofDe: FUTURE.replace(/-/g, ''), tktrrDstgNm: '예약가능', adltFare: 1_990_000 },
          { evtNo: 'E2', tofDe: FUTURE2.replace(/-/g, ''), tktrrDstgNm: '마감', adltFare: '2,190,000' },
          { evtNo: 'OLD', tofDe: '20200101', tktrrDstgNm: '예약가능', adltFare: 1 },
        ]),
      ]),
    })
    const recompute = vi.fn(async () => null)
    const r = await sweepDueHanjintourProducts(db, { limit: 200 }, { session, resolveCategory: okCat, recompute })
    expect(r).toMatchObject({ selected: 1, written: 1, collectFailures: 0, stoppedReason: null })
    expect(session.calls[0]).toMatchObject({ gdsNo: 'KW1', evtNo: 'EVT0', dspCtgNo: '99', maxDateClicks: 0, schedule: false })
    expect(upsert).toHaveBeenCalledTimes(2)
    const a = (upsert.mock.calls[0] as never as [{ where: never; create: Record<string, unknown>; update: Record<string, unknown> }])[0]
    const key = computeDepartureSlotKeyFromDate(new Date(`${FUTURE}T00:00:00.000Z`), null, 'E1')
    expect(a.where).toEqual({ productId_departureSlotKey: { productId: 'p1', departureSlotKey: key } })
    expect(a.update).toEqual({ adultPrice: 1_990_000, statusRaw: '예약가능', supplierDepartureCodeCandidate: 'E1' })
    expect(Object.keys(a.create).sort()).toEqual(['adultPrice', 'departureDate', 'departureSlotKey', 'productId', 'statusRaw', 'supplierDepartureCodeCandidate'])
    const b = (upsert.mock.calls[1] as never as [{ update: Record<string, unknown> }])[0]
    expect(b.update.adultPrice).toBe(2_190_000)
    expect(recompute).toHaveBeenCalledWith('p1')
    expect(update).toHaveBeenCalledTimes(1)
    expect(Object.keys((update.mock.calls[0] as never as [{ data: object }])[0].data)).toEqual(['lastPriceObservedAt'])
    expect(del).not.toHaveBeenCalled()
  })

  it('수집 실패(달력 JSON 없음·분류 못 찾음·상세 넘어감)는 빈 목록이 아니다 — 쓰기·삭제·비공개 0, 다음 상품은 계속', async () => {
    const { db, upsert, update, del } = fakeDb([
      { id: 'a', originCode: 'NOCAL' },
      { id: 'b', originCode: 'NOCAT' },
      { id: 'c', originCode: 'GONE' },
      { id: 'd', originCode: 'EMPTY' },
    ])
    const session = fakeSession({
      NOCAL: raw('NOCAL', [calRow('OTHER', [{ evtNo: 'X', tofDe: '20990101', adltFare: 1 }]), calRow('NOCAL', [], 500)]),
      GONE: raw('GONE', [], { reason: 'detail_not_rendered', url: '', at: '' }),
      EMPTY: raw('EMPTY', [calRow('EMPTY', [])]),
    })
    const resolveCategory = async (_s: unknown, g: string) =>
      g === 'NOCAT' ? { ok: false as const, reason: 'dsp_ctg_not_found' as const, tried: ['1'] } : okCat()
    const r = await sweepDueHanjintourProducts(db, { limit: 200 }, { session, resolveCategory, recompute: async () => null })
    expect(r.products.map((p) => [p.originCode, p.status, p.reason])).toEqual([
      ['NOCAL', 'collect_failure', 'calendar_missing'],
      ['NOCAT', 'collect_failure', 'dsp_ctg_not_found'],
      ['GONE', 'collect_failure', 'detail_not_rendered'],
      ['EMPTY', 'empty', null],
    ])
    expect(r.stoppedReason).toBeNull()
    expect(upsert).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(del).not.toHaveBeenCalled()
  })

  it('403·429·5xx·빈 화면·연결 실패 등 화면 멈춤이면 즉시 멈추고(재시도 0) 남은 상품은 열지 않는다', async () => {
    for (const reason of ['http_403', 'http_429', 'http_5xx', 'empty_screen', 'nav_error', 'block_page']) {
      const { db, upsert, del } = fakeDb([
        { id: 'a', originCode: 'A' },
        { id: 'b', originCode: 'B' },
      ])
      const session = fakeSession({ A: raw('A', [], { reason, url: '', at: '' }), B: raw('B', [calRow('B', [{ evtNo: 'E', tofDe: '20990101', adltFare: 5 }])]) })
      const r = await sweepDueHanjintourProducts(db, { limit: 200 }, { session, resolveCategory: okCat, recompute: async () => null })
      expect(r.stoppedReason, reason).toBe(reason)
      expect(session.collect, reason).toHaveBeenCalledTimes(1)
      expect(upsert).not.toHaveBeenCalled()
      expect(del).not.toHaveBeenCalled()
    }
  })

  it('분류 찾는 목록 화면에서 막혀도 즉시 멈춘다', async () => {
    const { db } = fakeDb([
      { id: 'a', originCode: 'A' },
      { id: 'b', originCode: 'B' },
    ])
    const session = fakeSession({})
    const resolveCategory = vi.fn(async () => ({ ok: false as const, reason: 'screen_stop' as const, tried: [], stop: 'http_429' }))
    const r = await sweepDueHanjintourProducts(db, { limit: 200 }, { session, resolveCategory, recompute: async () => null })
    expect(r.stoppedReason).toBe('http_429')
    expect(resolveCategory).toHaveBeenCalledTimes(1)
    expect(session.collect).not.toHaveBeenCalled()
  })

  it('시간 예산(2시간 30분 < 다른 작업이 창을 끝난 것으로 보는 3시간)을 넘기면 새 상품을 시작하지 않는다', async () => {
    expect(HANJIN_PRICE_SWEEP_BUDGET_MS).toBeLessThan(RECOLLECT_1206_ACTIVE_STALE_MS)
    const { db } = fakeDb([
      { id: 'a', originCode: 'A' },
      { id: 'b', originCode: 'B' },
    ])
    let t = 0
    const session = fakeSession({ A: raw('A', [calRow('A', [])]), B: raw('B', [calRow('B', [])]) })
    ;(session.collect as unknown as { mockImplementation: (f: unknown) => void }).mockImplementation(async (o: { gdsNo: string }) => {
      t += 1000
      return raw(o.gdsNo, [calRow(o.gdsNo, [])])
    })
    const r = await sweepDueHanjintourProducts(db, { limit: 200 }, { session, resolveCategory: okCat, recompute: async () => null, now: () => new Date(t), budgetMs: 1000 })
    expect(r.budgetExhausted).toBe(true)
    expect(session.collect).toHaveBeenCalledTimes(1)
  })

  it('달력 파싱: 다른 상품 요청·실패 응답은 수집 실패(null), 0·빈 금액은 버리고 가격은 원문 값', () => {
    expect(hanjinCalendarRowsFromScreen([calRow('X', [])], 'Y', '2026-12-07')).toBeNull()
    expect(
      hanjinCalendarRowsFromScreen([calRow('Y', [{ evtNo: 'E', tofDe: '20990101', adltFare: 0 }, { evtNo: 'F', tofDe: '20990102', adltFare: '1,234,000', tktrrDstgNm: '예약가능' }])], 'Y', '2026-12-07'),
    ).toEqual([{ evtNo: 'F', date: '2099-01-02', adultPrice: 1_234_000, statusRaw: '예약가능' }])
  })

  it('브라우저: 한진 화면 신규 수집은 02시 창 추가 단계(같은 worker 프로세스)에서 돌고, 이미지에 Chromium 이 설치된다', () => {
    const crontab = readFileSync('lib/instrumentation-supplier-sweep-crontab.ts', 'utf8')
    expect(crontab).toContain('startInstrumentationPriceWindowCron()')
    expect(crontab).not.toContain('startInstrumentationHanjintourSweepCron()')
    expect(readFileSync('lib/price-window-0200-extras.ts', 'utf8')).toContain('runHanjintourDailyIngestInPriceWindow()')
    expect(readFileSync('nixpacks.toml', 'utf8')).toContain('npx playwright install chromium')
  })

  it('코드: 등록 공개 상품만·브라우저 화면 방식만(fetch 직접 호출 없음)·삭제/비공개 호출 없음·LLM 없음', () => {
    const src = readFileSync('lib/hanjintour-price-sweep.ts', 'utf8')
    expect(src).toContain("registrationStatus: 'registered'")
    expect(src).not.toMatch(/\bfetch\(/)
    expect(src).not.toMatch(/delete(Many)?\(|registrationStatus:\s*'(hidden|pending|unpublished)'/)
    expect(src).not.toMatch(/openai|gemini|anthropic|llm/i)
  })
})
