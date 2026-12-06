import { describe, expect, it, vi } from 'vitest'
import { RecollectHardStopError, createRecollectGuard } from '@/lib/parse2/recollect/guard'
import { KyowonListingStopError, kyowonKindOfTourCode, runKyowonContent, stripKyowonImages, type KyowonContentOps } from '@/lib/parse2/recollect/run-1207-kyowontour-content'
import { KYOWONTOUR_CONTENT_SLOTS, RECOLLECT_1207_KYOWONTOUR_CONTENT, tickRecollect1207KyowontourContent } from '@/lib/parse2/recollect/trigger-1207-kyowontour-content'

// 공급사 호출 0 — 가짜 DB·가짜 수집기·가짜 저장소만.
type Row = { supplierKey: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }
function fakeDb() {
  const rows = new Map<string, Row>()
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

const url = (code: string) => `https://www.kyowontour.com/goods/goodsEventDetail?tourCode=${code}&menuCode=M01&brandId=3`
// 슬롯별 후보: 첫 후보는 이미 등록된 코드, 둘째가 새 코드. 자유일정 슬롯은 에어텔(A) 코드만 받는다.
const CANDIDATES: Record<string, string[]> = {
  'kyowon-1207-eu-spain': [url('CSP111260101KE01'), url('CSP222260102KE01')],
  'kyowon-1207-sea-vietnam': [url('CVP333260103KE01')],
  'kyowon-1207-jp': [url('CJP444260104KE01')],
  'kyowon-1207-oceania-aus': [url('CAP555260105KE01')],
  'kyowon-1207-free-thailand': [url('CTP666260106KE01'), url('CTA777260107KE01')],
}

function makeOps(o: { listingEmptyAt?: string; netErrAt?: string; throwAt?: Set<string>; noFuture?: boolean } = {}) {
  const puts = new Map<string, unknown>()
  const opened: string[] = []
  const discovered: string[] = []
  const priced: string[] = []
  const ops: KyowonContentOps = {
    now: () => new Date('2026-12-06T20:30:00Z'),
    knownTourCodes: async () => new Set(['CSP111260101KE01']),
    discover: async (slot) => {
      discovered.push(slot.id)
      if (slot.id === o.listingEmptyAt) throw new KyowonListingStopError('listing_empty', slot.id)
      return CANDIDATES[slot.id] ?? []
    },
    collectContent: async (u) => {
      const code = new URL(u).searchParams.get('tourCode')!
      opened.push(code)
      if (o.throwAt?.has(code)) throw new Error('boom')
      if (code === o.netErrAt) throw new RecollectHardStopError('network_error', u, { name: 'TypeError', stage: 'response_wait', cause: { code: 'ECONNRESET' } }, { seq: 3, path: 'www.kyowontour.com/goods/tourEventTabData', at: '2026-12-06T20:31:00.000Z' })
      return {
        detailPath: 'www.kyowontour.com/goods/goodsEventDetail',
        detailHtml: '<div>x<img src="https://cdn.kyowontour.com/a.jpg"></div>',
        hidden: { tourCode: code, menuCode: 'M01', tourId: '1', masterCode: 'CSP222', masterId: '2' },
        tabs: { core: { evtType: [] }, schedule: { schedule: [] }, reservation: { reservation: {} }, optShop: { evtType: [] } },
      }
    },
    collectPrice: async (h) => {
      priced.push(h.tourCode)
      return o.noFuture ? null : { seed: { ym: '202612' }, departures: [{ ymd: '20261220', dayAirList: [{ x: 1 }] }, { ymd: '20261227', dayAirList: [] }, { ymd: '20270103', dayAirList: [] }] }
    },
    putPrivateJson: async (k, v) => void puts.set(k, v),
    httpCalls: () => 0,
  }
  return { ops, puts, opened, discovered, priced }
}
const opts = { runId: 'r', reportKey: 'r/report.json' }

describe('교원 내용 원문 수집', () => {
  it('슬롯 5개에서 등록 안 된 상품 5개를 받고(자유일정은 A 코드만), 사진 주소는 지우고, 가격은 1상품만', async () => {
    const { ops, puts, opened, discovered, priced } = makeOps()
    const r = await runKyowonContent(ops, KYOWONTOUR_CONTENT_SLOTS, opts)
    expect(discovered).toEqual(KYOWONTOUR_CONTENT_SLOTS.map((s) => s.id))
    expect(opened).toEqual(['CSP222260102KE01', 'CVP333260103KE01', 'CJP444260104KE01', 'CAP555260105KE01', 'CTA777260107KE01'])
    expect(r.counts.saved).toBe(5)
    expect(r.rows.map((x) => x.kind).filter((k) => k === 'air_hotel_free')).toHaveLength(1)
    expect(r.dbProductWrites).toBe(0)
    expect(priced).toEqual(['CSP222260102KE01'])
    expect(r.priceCheck?.status).toBe('saved')
    expect(r.priceCheck?.ymds).toHaveLength(3)
    const saved = [...puts.entries()].filter(([k]) => k.startsWith('kyowontour/'))
    expect(saved).toHaveLength(5)
    expect(JSON.stringify(saved)).not.toMatch(/<img|\.jpg/)
    expect(r.rows[0]!.imageFieldsStripped).toBeGreaterThan(0)
  })
  it('목록이 비면 그 자리에서 멈추고 순번·경로·시각을 남기며 남은 슬롯·가격은 보내지 않는다', async () => {
    const { ops, opened, priced } = makeOps({ listingEmptyAt: 'kyowon-1207-jp' })
    const r = await runKyowonContent(ops, KYOWONTOUR_CONTENT_SLOTS, opts)
    expect(r.stop?.reason).toBe('listing_empty')
    expect(r.stop?.info?.path).toBe('playwright:listing:kyowon-1207-jp')
    expect(opened).toEqual(['CSP222260102KE01', 'CVP333260103KE01'])
    expect(r.counts.not_run).toBe(2)
    expect(priced).toHaveLength(0)
    expect(r.priceCheck?.status).toBe('not_run')
  })
  it('연결 실패면 첫 실패의 이름·코드·단계와 요청 순번·경로가 보고서 stop 에 들어간다', async () => {
    const { ops, opened } = makeOps({ netErrAt: 'CVP333260103KE01' })
    const r = await runKyowonContent(ops, KYOWONTOUR_CONTENT_SLOTS, opts)
    expect(r.stop?.reason).toBe('network_error')
    expect(r.stop?.detail).toEqual({ name: 'TypeError', stage: 'response_wait', cause: { code: 'ECONNRESET' } })
    expect(r.stop?.info).toEqual({ seq: 3, path: 'www.kyowontour.com/goods/tourEventTabData', at: '2026-12-06T20:31:00.000Z' })
    expect(opened).toEqual(['CSP222260102KE01', 'CVP333260103KE01'])
  })
  it('코드 오류 3상품 연속이면 멈춘다', async () => {
    const { ops, opened } = makeOps({ throwAt: new Set(['CSP222260102KE01', 'CVP333260103KE01', 'CJP444260104KE01', 'CAP555260105KE01']) })
    const r = await runKyowonContent(ops, KYOWONTOUR_CONTENT_SLOTS, opts)
    expect(opened).toEqual(['CSP222260102KE01', 'CVP333260103KE01', 'CJP444260104KE01'])
    expect(r.counts.error).toBe(3)
  })
  it('미래 출발이 없으면 가격은 skipped', async () => {
    const { ops } = makeOps({ noFuture: true })
    const r = await runKyowonContent(ops, KYOWONTOUR_CONTENT_SLOTS, opts)
    expect(r.priceCheck?.status).toBe('skipped')
  })
  it('상품코드 3번째 글자로 유형을 가른다 / 사진 주소 제거', () => {
    expect(kyowonKindOfTourCode('CSP302260621KE01')).toBe('package')
    expect(kyowonKindOfTourCode('CTA777260107KE01')).toBe('air_hotel_free')
    expect(kyowonKindOfTourCode('CTX777')).toBeNull()
    const s = stripKyowonImages({ h: '<a style="background:url(https://c/x.png)">t</a><img src="https://c/y.jpg">', n: 1 })
    expect(JSON.stringify(s.raw)).not.toMatch(/img|https/)
  })
})

describe('가드 안에서 동시 1개·정지 즉시', () => {
  it('가드를 거친 교원 요청은 한 번에 1개만 진행되고, 첫 403 뒤에는 네트워크로 나가지 않는다', async () => {
    let inFlight = 0
    let max = 0
    let sent = 0
    const fetchImpl = (async () => {
      sent += 1
      inFlight += 1
      max = Math.max(max, inFlight)
      await new Promise((r) => setTimeout(r, 3))
      inFlight -= 1
      return new Response(sent >= 4 ? 'no' : '{"a":1}', { status: sent >= 4 ? 403 : 200 })
    }) as typeof fetch
    const g = createRecollectGuard({ fetchImpl, sleep: async () => undefined, random: () => 0, gapBySupplier: { kyowontour: { minMs: 5000, maxMs: 8000 } } })
    const results = await Promise.allSettled([1, 2, 3, 4, 5, 6].map((n) => g.fetch(`https://www.kyowontour.com/goods/x${n}?a=1`)))
    expect(max).toBe(1)
    expect(sent).toBe(4)
    expect(results.filter((x) => x.status === 'rejected')).toHaveLength(3)
    const info = g.stopped()?.info
    expect(info?.seq).toBe(4)
    expect(info?.path).toBe('www.kyowontour.com/goods/x4')
  })
})

describe('트리거', () => {
  it('일회용 키 3종', () => {
    expect(RECOLLECT_1207_KYOWONTOUR_CONTENT.requestKey).toBe('parse2-recollect-1207-kyowontour-content2:request')
    expect(RECOLLECT_1207_KYOWONTOUR_CONTENT.runKey).toBe('parse2-recollect-1207-kyowontour-content2:run')
    expect(RECOLLECT_1207_KYOWONTOUR_CONTENT.reportKey).toBe('parse2-recollect-1207-kyowontour-content2/report.json')
  })
  it('요청 행이 없으면 아무것도 하지 않고, 있으면 평생 1번만 돈다', async () => {
    const { rows, db } = fakeDb()
    const { ops } = makeOps()
    const spy = vi.spyOn(ops, 'discover')
    expect((await tickRecollect1207KyowontourContent(db, () => ops, { swapGlobalFetch: false })).ran).toBe(false)
    expect(spy).not.toHaveBeenCalled()
    rows.set(RECOLLECT_1207_KYOWONTOUR_CONTENT.requestKey, { supplierKey: RECOLLECT_1207_KYOWONTOUR_CONTENT.requestKey, lastStartedAt: new Date(), lastFinishedAt: null })
    const a = await tickRecollect1207KyowontourContent(db, () => ops, { swapGlobalFetch: false })
    expect(a.ran).toBe(true)
    expect(rows.get(RECOLLECT_1207_KYOWONTOUR_CONTENT.runKey)?.lastFinishedAt).not.toBeNull()
    const b = await tickRecollect1207KyowontourContent(db, () => ops, { swapGlobalFetch: false })
    expect(b).toEqual({ ran: false, why: 'already_claimed' })
  })
})
