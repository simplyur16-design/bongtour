import { describe, expect, it } from 'vitest'
import { RecollectHardStopError, createRecollectGuard } from '@/lib/parse2/recollect/guard'
import { LotteListingStopError, lotteCandidateFromUrl, runLotteContent, type LotteContentOps } from '@/lib/parse2/recollect/run-1207-lottetour-content'
import { LOTTETOUR_CONTENT_GAP, LOTTETOUR_CONTENT_SLOTS, RECOLLECT_1207_LOTTETOUR_CONTENT, tickRecollect1207LottetourContent } from '@/lib/parse2/recollect/trigger-1207-lottetour-content'

// 공급사 호출 0 — 가짜 DB·가짜 수집기·가짜 저장소만.
type Row = { supplierKey: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }
function fakeDb(preset: string[] = []) {
  const rows = new Map<string, Row>()
  for (const k of preset) rows.set(k, { supplierKey: k, lastStartedAt: new Date(), lastFinishedAt: null })
  const db = {
    scraperSupplierState: {
      findUnique: async ({ where }: { where: { supplierKey: string } }) => rows.get(where.supplierKey) ?? null,
      create: async ({ data }: { data: { supplierKey: string; lastStartedAt: Date } }) => {
        if (rows.has(data.supplierKey)) throw Object.assign(new Error('dup'), { code: 'P2002' })
        rows.set(data.supplierKey, { supplierKey: data.supplierKey, lastStartedAt: data.lastStartedAt, lastFinishedAt: null })
        return rows.get(data.supplierKey)
      },
      update: async ({ where, data }: { where: { supplierKey: string }; data: { lastFinishedAt: Date } }) => {
        rows.get(where.supplierKey)!.lastFinishedAt = data.lastFinishedAt
      },
    },
  }
  return { rows, db: db as never }
}

const url = (god: string) => `https://www.lottetour.com/evtList/10/20/30/40?godId=${god}`
// 슬롯별 후보: 첫 후보는 이미 등록된 godId, 둘째가 새 godId. 주소 형식이 맞지 않는 후보도 섞는다.
const CANDIDATES: Record<string, string[]> = {
  'lotte-1207-eu-spain': ['https://www.lottetour.com/evtDetail/x', url('1001'), url('1002')],
  'lotte-1207-sea-vietnam': [url('1003')],
  'lotte-1207-jp': [url('1004')],
  'lotte-1207-oceania-aus': [url('1005')],
  'lotte-1207-free-thailand': [url('1003'), url('1006')],
}
const godOf = (u: string) => new URL(u).searchParams.get('godId')!

function makeOps(o: { listingEmptyAt?: string; netErrAt?: string; throwAt?: Set<string>; noFuture?: boolean } = {}) {
  const puts = new Map<string, unknown>()
  const opened: string[] = []
  const discovered: string[] = []
  const priced: string[] = []
  const ops: LotteContentOps = {
    now: () => new Date('2026-12-06T23:30:00Z'),
    known: async () => ({ godIds: new Set(['1001']), evtCds: new Set(['OLDEVT']) }),
    discover: async (slot) => {
      discovered.push(slot.id)
      if (slot.id === o.listingEmptyAt) throw new LotteListingStopError('listing_empty', slot.id)
      return CANDIDATES[slot.id] ?? []
    },
    collectContent: async (c) => {
      const g = c.godId
      opened.push(g)
      if (o.throwAt?.has(g)) throw new Error('boom')
      if (g === o.netErrAt) throw new RecollectHardStopError('network_error', c.url, { name: 'TypeError', stage: 'response_wait', cause: { code: 'ECONNRESET' } }, { seq: 3, path: 'www.lottetour.com/evtDetailBasicAjax', at: '2026-12-06T23:31:00.000Z' })
      return {
        detailPath: 'www.lottetour.com/evtList/10/20/30/40',
        godId: g,
        evtCd: `EVT${g}`,
        godScheId: 'S1',
        basicAjaxHtml: '<div>x<img src="https://img.lottetour.com/a.jpg"></div>',
        coreInfoHtml: '<div>core</div>',
        scheduleAjaxHtml: '<div>sch</div>',
        spotListAjaxHtml: '<div>spot</div>',
        evtListRow: { evtCd: `EVT${g}`, adultPrice: 1000 },
      }
    },
    collectPrice: async (c) => {
      priced.push(c.godId)
      return o.noFuture ? null : { months: [{ depDt: '202612', status: 200, rowCount: 3 }], departures: [{ evtCd: 'A', ymd: '2026-12-20', row: { p: 1 } }, { evtCd: 'B', ymd: '2026-12-27', row: {} }, { evtCd: 'C', ymd: '2027-01-03', row: {} }] }
    },
    putPrivateJson: async (k, v) => void puts.set(k, v),
    httpCalls: () => 0,
  }
  return { ops, puts, opened, discovered, priced }
}
const opts = { runId: 'r', reportKey: 'r/report.json' }

describe('롯데 내용 원문 수집', () => {
  it('슬롯 5개에서 등록 안 된 상품 5개를 받고(이미 있는 godId·형식 불일치는 건너뜀), 사진 주소는 지우고, 가격은 1상품만', async () => {
    const { ops, puts, opened, discovered, priced } = makeOps()
    const r = await runLotteContent(ops, LOTTETOUR_CONTENT_SLOTS, opts)
    expect(discovered).toEqual(LOTTETOUR_CONTENT_SLOTS.map((s) => s.id))
    // 마지막 슬롯의 1003 은 앞 슬롯에서 이미 골랐으므로 1006
    expect(opened).toEqual(['1002', '1003', '1004', '1005', '1006'])
    expect(r.counts.saved).toBe(5)
    expect(r.rows[0]!.skippedCandidates).toBe(2)
    expect(r.rows.filter((x) => x.kind === 'air_hotel_free')).toHaveLength(1)
    expect(r.dbProductWrites).toBe(0)
    expect(priced).toEqual(['1002'])
    expect(r.priceCheck?.status).toBe('saved')
    expect(r.priceCheck?.ymds).toHaveLength(3)
    const saved = [...puts.entries()].filter(([k]) => k.startsWith('lottetour/'))
    expect(saved).toHaveLength(5)
    expect(JSON.stringify(saved)).not.toMatch(/<img|\.jpg/)
    expect(r.rows[0]!.imageFieldsStripped).toBeGreaterThan(0)
  })
  it('목록이 비면 그 자리에서 멈추고 순번·경로·시각을 남기며 남은 슬롯·가격은 보내지 않는다', async () => {
    const { ops, opened, priced } = makeOps({ listingEmptyAt: 'lotte-1207-jp' })
    const r = await runLotteContent(ops, LOTTETOUR_CONTENT_SLOTS, opts)
    expect(r.stop?.reason).toBe('listing_empty')
    expect(r.stop?.info?.path).toBe('playwright:listing:lotte-1207-jp')
    expect(opened).toEqual(['1002', '1003'])
    expect(r.counts.not_run).toBe(2)
    expect(priced).toHaveLength(0)
    expect(r.priceCheck?.status).toBe('not_run')
  })
  it('연결 실패면 첫 실패의 이름·코드·단계와 요청 순번·경로가 보고서 stop 에 들어간다', async () => {
    const { ops, opened } = makeOps({ netErrAt: '1003' })
    const r = await runLotteContent(ops, LOTTETOUR_CONTENT_SLOTS, opts)
    expect(r.stop?.reason).toBe('network_error')
    expect(r.stop?.detail).toEqual({ name: 'TypeError', stage: 'response_wait', cause: { code: 'ECONNRESET' } })
    expect(r.stop?.info).toEqual({ seq: 3, path: 'www.lottetour.com/evtDetailBasicAjax', at: '2026-12-06T23:31:00.000Z' })
    expect(opened).toEqual(['1002', '1003'])
  })
  it('코드 오류 3상품 연속이면 멈춘다', async () => {
    const { ops, opened } = makeOps({ throwAt: new Set(['1002', '1003', '1004', '1005']) })
    const r = await runLotteContent(ops, LOTTETOUR_CONTENT_SLOTS, opts)
    expect(opened).toEqual(['1002', '1003', '1004'])
    expect(r.counts.error).toBe(3)
  })
  it('미래 출발이 없으면 가격은 skipped', async () => {
    const { ops } = makeOps({ noFuture: true })
    const r = await runLotteContent(ops, LOTTETOUR_CONTENT_SLOTS, opts)
    expect(r.priceCheck?.status).toBe('skipped')
  })
  it('주소에서 godId·메뉴 번호 4개를 읽고, 없으면 후보로 쓰지 않는다', () => {
    expect(lotteCandidateFromUrl(url('77'))).toEqual({ url: url('77'), godId: '77', menuNos: ['10', '20', '30', '40'] })
    expect(lotteCandidateFromUrl('https://www.lottetour.com/evtList/10/20/30/40')).toBeNull()
    expect(lotteCandidateFromUrl('https://example.com/evtList/10/20/30/40?godId=1')).toBeNull()
    expect(lotteCandidateFromUrl(godOf(url('5')))).toBeNull()
  })
  it('슬롯은 5개(지역·검색어 겹침 없음, 자유여행 1개)이고 간격은 롯데 5~8초', () => {
    expect(LOTTETOUR_CONTENT_SLOTS).toHaveLength(5)
    expect(new Set(LOTTETOUR_CONTENT_SLOTS.map((s) => s.searchWord)).size).toBe(5)
    expect(LOTTETOUR_CONTENT_SLOTS.filter((s) => s.kind === 'air_hotel_free')).toHaveLength(1)
    expect(LOTTETOUR_CONTENT_GAP.lottetour).toEqual({ minMs: 5000, maxMs: 8000 })
  })
})

describe('트리거: 요청 행·평생 1회', () => {
  it('요청 행이 없으면 아무것도 하지 않고, 있으면 실행 행을 선점해 한 번만 돈다', async () => {
    const none = fakeDb()
    expect((await tickRecollect1207LottetourContent(none.db, () => makeOps().ops, { swapGlobalFetch: false })).ran).toBe(false)
    const { rows, db } = fakeDb([RECOLLECT_1207_LOTTETOUR_CONTENT.requestKey])
    const a = makeOps()
    const r1 = await tickRecollect1207LottetourContent(db, () => a.ops, { swapGlobalFetch: false })
    expect(r1.ran).toBe(true)
    expect(rows.get(RECOLLECT_1207_LOTTETOUR_CONTENT.runKey)?.lastFinishedAt).not.toBeNull()
    const r2 = await tickRecollect1207LottetourContent(db, () => makeOps().ops, { swapGlobalFetch: false })
    expect(r2).toEqual({ ran: false, why: 'already_claimed' })
  })
})

describe('가드 안에서 동시 1개·정지 즉시', () => {
  it('가드를 거친 롯데 요청은 한 번에 1개만 진행되고, 첫 403 뒤에는 네트워크로 나가지 않는다', async () => {
    let inFlight = 0
    let max = 0
    let sent = 0
    const fetchImpl = (async () => {
      sent += 1
      inFlight += 1
      max = Math.max(max, inFlight)
      await new Promise((r) => setTimeout(r, 3))
      inFlight -= 1
      return new Response(sent >= 4 ? 'no' : '<div>a</div>', { status: sent >= 4 ? 403 : 200 })
    }) as typeof fetch
    const g = createRecollectGuard({ fetchImpl, sleep: async () => undefined, random: () => 0, gapBySupplier: LOTTETOUR_CONTENT_GAP })
    const results = await Promise.allSettled([1, 2, 3, 4, 5, 6].map((n) => g.fetch(`https://www.lottetour.com/evtDetailBasicAjax?x=${n}`)))
    expect(max).toBe(1)
    expect(sent).toBe(4)
    expect(results.filter((x) => x.status === 'rejected')).toHaveLength(3)
    expect(g.stopped()?.info?.seq).toBe(4)
  })
})
