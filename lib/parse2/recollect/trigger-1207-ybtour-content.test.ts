import { describe, expect, it } from 'vitest'
import { RecollectHardStopError } from '@/lib/parse2/recollect/guard'
import { runYbtourContent, stripYbtourImages, type YbtourContentOps } from '@/lib/parse2/recollect/run-1207-ybtour-content'
import { RECOLLECT_1207_YBTOUR_CONTENT, tickRecollect1207YbtourContent, YBTOUR_CONTENT_TARGETS, YBTOUR_PRICE_CHECK_CODE } from '@/lib/parse2/recollect/trigger-1207-ybtour-content'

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

function makeOps(o: { stopAt?: string; throwAt?: Set<string>; registered?: Set<string>; partial?: string } = {}) {
  const puts = new Map<string, unknown>()
  const opened: string[] = []
  const prices: string[] = []
  const ops: YbtourContentOps = {
    now: () => new Date('2026-12-06T18:00:00Z'),
    productState: async (id) => (o.registered?.has(id) ? 'registered' : 'pending'),
    collectContent: async (t) => {
      opened.push(t.code)
      if (o.throwAt?.has(t.code)) throw new Error('boom')
      if (t.code === o.stopAt) throw new RecollectHardStopError('http_403', 'https://papi.ybtour.co.kr/x')
      return { evCd: t.evCd, notice: { inclInfo: 'a<img src="https://cdn.ybtour.co.kr/a.jpg">b' }, schedule: { scheduleDetail: [] }, tourDetail: t.code === o.partial ? null : [], optionalTourDetail: {} }
    },
    pickPriceEvCds: async () => ['PAP1316-270109KE00', 'PAP1316-270205KE00', 'PAP1316-270310KE00', 'PAP1316-270311KE00'],
    fetchPrice: async (evCd) => (prices.push(evCd), { adult: 1 }),
    putPrivateJson: async (k, v) => void puts.set(k, v),
    httpCalls: () => 0,
  }
  return { ops, puts, opened, prices }
}
const opts = { runId: 'r', reportKey: 'r/report.json', priceCheckCode: YBTOUR_PRICE_CHECK_CODE }

describe('노랑풍선 내용 원문 수집', () => {
  it('6상품을 받아 저장하고 가격은 1상품 최대 3개만, 사진 주소는 지운다', async () => {
    const { ops, puts, prices } = makeOps()
    const r = await runYbtourContent(ops, YBTOUR_CONTENT_TARGETS, opts)
    expect(r.counts.saved).toBe(6)
    expect(r.dbProductWrites).toBe(0)
    expect(prices).toHaveLength(3)
    expect(r.priceCheck?.status).toBe('saved')
    const saved = [...puts.entries()].filter(([k]) => k.startsWith('ybtour/'))
    expect(saved).toHaveLength(6)
    expect(JSON.stringify(saved)).not.toMatch(/<img|\.jpg/)
    expect(r.rows[0]!.imageFieldsStripped).toBeGreaterThan(0)
  })
  it('등록 상품은 받지 않는다', async () => {
    const reg = new Set([YBTOUR_CONTENT_TARGETS[0]!.productId])
    const { ops, opened } = makeOps({ registered: reg })
    const r = await runYbtourContent(ops, YBTOUR_CONTENT_TARGETS, opts)
    expect(r.counts.registered_skipped).toBe(1)
    expect(opened).not.toContain('EEP1316')
  })
  it('막힘 신호가 나면 그 자리에서 멈추고 남은 상품·가격은 보내지 않는다', async () => {
    const { ops, opened, prices } = makeOps({ stopAt: 'AVP7103' })
    const r = await runYbtourContent(ops, YBTOUR_CONTENT_TARGETS, opts)
    expect(r.stop?.reason).toBe('http_403')
    expect(opened).toEqual(['EEP1316', 'JKP1434', 'AVP7103'])
    expect(prices).toHaveLength(0)
    expect(r.counts.not_run).toBe(3)
    expect(r.priceCheck?.status).toBe('not_run')
  })
  it('코드 오류 3상품 연속이면 멈춘다', async () => {
    const { ops, opened } = makeOps({ throwAt: new Set(['EEP1316', 'JKP1434', 'AVP7103', 'PAP1316']) })
    const r = await runYbtourContent(ops, YBTOUR_CONTENT_TARGETS, opts)
    expect(opened).toEqual(['EEP1316', 'JKP1434', 'AVP7103'])
    expect(r.counts.error).toBe(3)
  })
  it('일부 API 가 비면 saved_partial', async () => {
    const { ops } = makeOps({ partial: 'JKP1434' })
    const r = await runYbtourContent(ops, YBTOUR_CONTENT_TARGETS, opts)
    expect(r.counts.saved_partial).toBe(1)
  })
  it('stripYbtourImages: img 태그·사진 키 URL 제거', () => {
    const s = stripYbtourImages({ a: '<p>x<img src="https://a/b.png"></p>', thumbUrl: 'https://a/t', n: 1 })
    expect(JSON.stringify(s.raw)).not.toMatch(/img|https/)
    expect(s.count).toBe(2)
  })
})

describe('트리거', () => {
  it('요청 행이 없으면 아무것도 하지 않고, 있으면 평생 1번만 돈다', async () => {
    const { rows, db } = fakeDb()
    const { ops } = makeOps()
    expect((await tickRecollect1207YbtourContent(db, () => ops, { swapGlobalFetch: false })).ran).toBe(false)
    rows.set(RECOLLECT_1207_YBTOUR_CONTENT.requestKey, { supplierKey: RECOLLECT_1207_YBTOUR_CONTENT.requestKey, lastStartedAt: new Date(), lastFinishedAt: null })
    const a = await tickRecollect1207YbtourContent(db, () => ops, { swapGlobalFetch: false })
    expect(a.ran).toBe(true)
    expect(rows.get(RECOLLECT_1207_YBTOUR_CONTENT.runKey)?.lastFinishedAt).not.toBeNull()
    const b = await tickRecollect1207YbtourContent(db, () => ops, { swapGlobalFetch: false })
    expect(b).toEqual({ ran: false, why: 'already_claimed' })
  })
})
