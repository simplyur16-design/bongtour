import { describe, expect, it } from 'vitest'
import { RecollectHardStopError } from '@/lib/parse2/recollect/guard'
import { runModetourContent, stripModetourImages, type ModetourContentOps } from '@/lib/parse2/recollect/run-1207-modetour-content'
import { RECOLLECT_1207_MODETOUR_CONTENT, RECOLLECT_1207_MODETOUR_PIDCHECK, tickRecollect1207ModetourContent, MODETOUR_CONTENT_TARGETS, MODETOUR_PRICE_CHECK_CODE } from '@/lib/parse2/recollect/trigger-1207-modetour-content'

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

function makeOps(o: { netErrAt?: string; stopAt?: string; throwAt?: Set<string>; registered?: Set<string>; partial?: string } = {}) {
  const puts = new Map<string, unknown>()
  const opened: string[] = []
  const prices: string[] = []
  const ops: ModetourContentOps = {
    now: () => new Date('2026-12-06T18:00:00Z'),
    productState: async (id) => (o.registered?.has(id) ? 'registered' : 'pending'),
    collectContent: async (t) => {
      opened.push(t.code)
      if (o.throwAt?.has(t.code)) throw new Error('boom')
      if (t.code === o.netErrAt) throw new RecollectHardStopError('network_error', 'https://b2c-api.modetour.com/x', { name: 'TypeError', stage: 'response_wait', cause: { code: 'ECONNRESET' } })
      if (t.code === o.stopAt) throw new RecollectHardStopError('http_403', 'https://b2c-api.modetour.com/x')
      return { originUrl: t.originUrl, detail: { inclInfo: 'a<img src="https://cdn.modetour.com/a.jpg">b' }, schedule: { scheduleItemList: [] }, packageInfo: {}, keyPoint: t.code === o.partial ? null : {}, optionalTours: [], shopping: [], flightRoutes: [] }
    },
    pickPricePids: async () => ['1', '2', '3', '4'],
    fetchCalendar: async () => (prices.push('calendar'), { result: [] }),
    fetchPidDetail: async (_u, pId) => (prices.push(pId), { adult: 1 }),
    putPrivateJson: async (k, v) => void puts.set(k, v),
    httpCalls: () => 0,
  }
  return { ops, puts, opened, prices }
}
const opts = { runId: 'r', reportKey: 'r/report.json', priceCheckCode: MODETOUR_PRICE_CHECK_CODE }

describe('모두투어 내용 원문 수집', () => {
  it('5상품을 받아 저장하고 가격은 1상품 최대 3개만, 사진 주소는 지운다', async () => {
    const { ops, puts, prices } = makeOps()
    const r = await runModetourContent(ops, MODETOUR_CONTENT_TARGETS, opts)
    expect(r.counts.saved).toBe(5)
    expect(r.dbProductWrites).toBe(0)
    expect(prices).toEqual(['calendar', '1', '2', '3'])
    expect(r.priceCheck?.status).toBe('saved')
    const saved = [...puts.entries()].filter(([k]) => k.startsWith('modetour/'))
    expect(saved).toHaveLength(5)
    expect(JSON.stringify(saved)).not.toMatch(/<img|\.jpg/)
    expect(saved.every(([, v]) => !JSON.stringify(v).includes('modetour.com/a.jpg'))).toBe(true)
    expect(r.rows[0]!.imageFieldsStripped).toBeGreaterThan(0)
  })
  it('등록 상품은 받지 않는다', async () => {
    const reg = new Set([MODETOUR_CONTENT_TARGETS[0]!.productId])
    const { ops, opened } = makeOps({ registered: reg })
    const r = await runModetourContent(ops, MODETOUR_CONTENT_TARGETS, opts)
    expect(r.counts.registered_skipped).toBe(1)
    expect(opened).not.toContain('EEP333KEPPP0SV')
  })
  it('막힘 신호가 나면 그 자리에서 멈추고 남은 상품·가격은 보내지 않는다', async () => {
    const { ops, opened, prices } = makeOps({ stopAt: 'AIA803GAG6P0SI' })
    const r = await runModetourContent(ops, MODETOUR_CONTENT_TARGETS, opts)
    expect(r.stop?.reason).toBe('http_403')
    expect(opened).toEqual(['EEP333KEPPP0SV', 'BJP4017CCAP0S6', 'AIA803GAG6P0SI'])
    expect(prices).toHaveLength(0)
    expect(r.counts.not_run).toBe(2)
    expect(r.priceCheck?.status).toBe('not_run')
  })
  it('연결 실패면 보고서 stop 에 원인(이름·코드)이 들어가고 다음 상품은 보내지 않는다', async () => {
    const { ops, opened } = makeOps({ netErrAt: 'BJP4017CCAP0S6' })
    const r = await runModetourContent(ops, MODETOUR_CONTENT_TARGETS, opts)
    expect(r.stop).toEqual({ reason: 'network_error', url: 'https://b2c-api.modetour.com/x', detail: { name: 'TypeError', stage: 'response_wait', cause: { code: 'ECONNRESET' } } })
    expect(opened).toEqual(['EEP333KEPPP0SV', 'BJP4017CCAP0S6'])
  })
  it('일회용 키는 content3 — content2 는 05시 전 network_error 로 닫혀 못 씀(순차 발송·실패 상세 저장 후 새 키)', () => {
    expect(RECOLLECT_1207_MODETOUR_CONTENT.requestKey).toBe('parse2-recollect-1207-modetour-content3:request')
    expect(RECOLLECT_1207_MODETOUR_CONTENT.runKey).toBe('parse2-recollect-1207-modetour-content3:run')
    expect(RECOLLECT_1207_MODETOUR_CONTENT.reportKey).toBe('parse2-recollect-1207-modetour-content3/report.json')
  })
  it('코드 오류 3상품 연속이면 멈춘다', async () => {
    const { ops, opened } = makeOps({ throwAt: new Set(['EEP333KEPPP0SV', 'BJP4017CCAP0S6', 'AIA803GAG6P0SI', 'AHP4017CDDP0SQ']) })
    const r = await runModetourContent(ops, MODETOUR_CONTENT_TARGETS, opts)
    expect(opened).toEqual(['EEP333KEPPP0SV', 'BJP4017CCAP0S6', 'AIA803GAG6P0SI'])
    expect(r.counts.error).toBe(3)
  })
  it('일부 API 가 비면 saved_partial', async () => {
    const { ops } = makeOps({ partial: 'BJP4017CCAP0S6' })
    const r = await runModetourContent(ops, MODETOUR_CONTENT_TARGETS, opts)
    expect(r.counts.saved_partial).toBe(1)
  })
  it('stripModetourImages: img 태그·사진 키 URL 제거', () => {
    const s = stripModetourImages({ a: '<p>x<img src="https://a/b.png"></p>', thumbUrl: 'https://a/t', n: 1 })
    expect(JSON.stringify(s.raw)).not.toMatch(/img|https/)
    expect(s.count).toBe(2)
  })
})

describe('트리거', () => {
  it('요청 행이 없으면 아무것도 하지 않고, 있으면 평생 1번만 돈다', async () => {
    const { rows, db } = fakeDb()
    const { ops } = makeOps()
    expect((await tickRecollect1207ModetourContent(db, () => ops, { swapGlobalFetch: false })).ran).toBe(false)
    rows.set(RECOLLECT_1207_MODETOUR_CONTENT.requestKey, { supplierKey: RECOLLECT_1207_MODETOUR_CONTENT.requestKey, lastStartedAt: new Date(), lastFinishedAt: null })
    const a = await tickRecollect1207ModetourContent(db, () => ops, { swapGlobalFetch: false })
    expect(a.ran).toBe(true)
    expect(rows.get(RECOLLECT_1207_MODETOUR_CONTENT.runKey)?.lastFinishedAt).not.toBeNull()
    const b = await tickRecollect1207ModetourContent(db, () => ops, { swapGlobalFetch: false })
    expect(b).toEqual({ ran: false, why: 'already_claimed' })
  })
})

describe('모두투어 출발별 상세 요청 확인(pidcheck) — 평생 1회 새 키, 내용 수집 없이 가격 확인만', () => {
  it('키·대상: AHP4017CDDP0SQ 1상품, 내용 수집 대상 0', () => {
    expect(RECOLLECT_1207_MODETOUR_PIDCHECK.requestKey).toBe('parse2-recollect-1207-modetour-pidcheck:request')
    expect(RECOLLECT_1207_MODETOUR_PIDCHECK.runKey).toBe('parse2-recollect-1207-modetour-pidcheck:run')
    expect(RECOLLECT_1207_MODETOUR_PIDCHECK.reportKey).toBe('parse2-recollect-1207-modetour-pidcheck/report.json')
    expect(RECOLLECT_1207_MODETOUR_PIDCHECK.targets).toHaveLength(0)
    expect(RECOLLECT_1207_MODETOUR_PIDCHECK.priceTarget.code).toBe('AHP4017CDDP0SQ')
  })
  it('요청은 달력 1회 + pId 상세 최대 3회뿐이고 내용 수집·원문 저장(modetour/)은 없다', async () => {
    const { ops, puts, opened, prices } = makeOps()
    const run = RECOLLECT_1207_MODETOUR_PIDCHECK
    const r = await runModetourContent(ops, run.targets, { runId: run.runId, reportKey: run.reportKey, priceCheckCode: run.priceCheckCode, priceTarget: run.priceTarget })
    expect(opened).toHaveLength(0)
    expect(prices).toEqual(['calendar', '1', '2', '3'])
    expect(r.priceCheck).toMatchObject({ code: 'AHP4017CDDP0SQ', status: 'saved', pIds: ['1', '2', '3'] })
    expect(r.jobsPlanned).toBe(0)
    expect(r.dbProductWrites).toBe(0)
    expect([...puts.keys()].filter((k) => k.startsWith('modetour/'))).toHaveLength(0)
    expect([...puts.keys()].some((k) => k.startsWith('modetour-price/AHP4017CDDP0SQ/'))).toBe(true)
  })
  it('막힘 신호가 나면 그 자리에서 멈추고 다음 pId 는 요청하지 않는다', async () => {
    const { ops, prices } = makeOps()
    ops.fetchPidDetail = async (_u, pId) => {
      prices.push(pId)
      if (pId === '2') throw new RecollectHardStopError('http_429', 'https://b2c-api.modetour.com/x')
      return { adult: 1 }
    }
    const run = RECOLLECT_1207_MODETOUR_PIDCHECK
    const r = await runModetourContent(ops, run.targets, { runId: run.runId, reportKey: run.reportKey, priceCheckCode: run.priceCheckCode, priceTarget: run.priceTarget })
    expect(r.stop?.reason).toBe('http_429')
    expect(prices).toEqual(['calendar', '1', '2'])
    expect(r.priceCheck?.status).toBe('stopped')
  })
  it('트리거: 새 키 요청 행이 있을 때만 평생 1번, 내용 수집 키와 섞이지 않는다', async () => {
    const { rows, db } = fakeDb()
    const { ops } = makeOps()
    const run = RECOLLECT_1207_MODETOUR_PIDCHECK
    expect((await tickRecollect1207ModetourContent(db, () => ops, { swapGlobalFetch: false }, run)).ran).toBe(false)
    rows.set(RECOLLECT_1207_MODETOUR_CONTENT.requestKey, { supplierKey: RECOLLECT_1207_MODETOUR_CONTENT.requestKey, lastStartedAt: new Date(), lastFinishedAt: null })
    expect((await tickRecollect1207ModetourContent(db, () => ops, { swapGlobalFetch: false }, run)).ran).toBe(false)
    rows.set(run.requestKey, { supplierKey: run.requestKey, lastStartedAt: new Date(), lastFinishedAt: null })
    expect((await tickRecollect1207ModetourContent(db, () => ops, { swapGlobalFetch: false }, run)).ran).toBe(true)
    expect(rows.get(run.runKey)?.lastFinishedAt).not.toBeNull()
    expect(await tickRecollect1207ModetourContent(db, () => ops, { swapGlobalFetch: false }, run)).toEqual({ ran: false, why: 'already_claimed' })
  })
})
