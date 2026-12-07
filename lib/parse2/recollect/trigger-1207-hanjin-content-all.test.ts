import { describe, expect, it } from 'vitest'
import type { HanjinContentOps, HanjinContentReport, HanjinContentTarget } from '@/lib/parse2/recollect/run-1206c-hanjin-content'
import { inNoStartWindowKst, nextDeadline0145Kst, RECOLLECT_1207_HANJIN_ALL, tickRecollect1207HanjinAll } from '@/lib/parse2/recollect/trigger-1207-hanjin-content-all'

// 공급사 호출 0 — 가짜 DB·가짜 수집기만
type Row = { supplierKey: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }
const T = (code: string): HanjinContentTarget => ({ kind: 'hanjin-flight', supplier: 'hanjintour', code, productId: `id-${code}`, evtNo: 'OP1', departureDate: '2027-01-01' })

function harness(opts: { targets: string[]; clock: Date[]; prevReport?: HanjinContentReport | null }) {
  const rows = new Map<string, Row>()
  let i = 0
  const now = () => opts.clock[Math.min(i, opts.clock.length - 1)]
  const opened: string[] = []
  const deps = {
    findState: async (k: string) => rows.get(k) ?? null,
    claimRun: async (k: string, req: Date, n: Date) => {
      const r = rows.get(k)
      if (!r) return rows.set(k, { supplierKey: k, lastStartedAt: n, lastFinishedAt: null }), true
      if (!r.lastFinishedAt || !r.lastStartedAt || r.lastStartedAt >= req) return false
      r.lastStartedAt = n
      r.lastFinishedAt = null
      return true
    },
    finishRun: async (k: string, n: Date) => void (rows.get(k)!.lastFinishedAt = n),
    loadTargets: async () => opts.targets.map(T),
    readPrevReport: async () => opts.prevReport ?? null,
  }
  const ops: HanjinContentOps = {
    now: () => {
      const n = now()
      i++
      return n
    },
    productState: async () => 'registered',
    collect: async (t) => {
      opened.push(t.code)
      return { raw: { gdsNo: t.code, network: [], tabs: [], failures: [], stop: null } as never }
    },
    putPrivateJson: async () => undefined,
  }
  return { rows, deps, ops, opened, now }
}

describe('한진 내용 전체 수집 1207 — 등록 상품 포함·01:45 정지·다시 요청 가능', () => {
  it('01:45 KST 계산과 시작 금지 창', () => {
    expect(nextDeadline0145Kst(new Date('2026-12-07T14:50:00Z')).toISOString()).toBe('2026-12-07T16:45:00.000Z')
    expect(inNoStartWindowKst(new Date('2026-12-07T16:50:00Z'))).toBe(true) // 01:50 KST
    expect(inNoStartWindowKst(new Date('2026-12-07T14:50:00Z'))).toBe(false) // 23:50 KST
  })

  it('요청 없으면 안 돈다; 등록 상품도 받고, 원문 있는 3개는 뺀다', async () => {
    const h = harness({ targets: ['KW1', 'KW41B17', 'KW2'], clock: [new Date('2026-12-07T14:50:00Z')] })
    expect(await tickRecollect1207HanjinAll(h.deps, () => h.ops, h.now)).toEqual({ ran: false, why: 'not_requested' })
    h.rows.set(RECOLLECT_1207_HANJIN_ALL.requestKey, { supplierKey: 'r', lastStartedAt: new Date('2026-12-07T14:49:00Z'), lastFinishedAt: null })
    const r = await tickRecollect1207HanjinAll(h.deps, () => h.ops, h.now)
    expect(r.ran).toBe(true)
    expect(h.opened).toEqual(['KW1', 'KW2'])
    if (r.ran) expect(r.report.counts.registered_skipped).toBe(0)
    // 같은 요청으로는 다시 안 돈다
    expect(await tickRecollect1207HanjinAll(h.deps, () => h.ops, h.now)).toEqual({ ran: false, why: 'already_claimed' })
  })

  it('01:45 KST 가 되면 새 상품을 열지 않는다', async () => {
    const h = harness({ targets: ['KW1', 'KW2', 'KW3'], clock: [new Date('2026-12-07T16:40:00Z'), new Date('2026-12-07T16:40:00Z'), new Date('2026-12-07T16:40:00Z'), new Date('2026-12-07T16:46:00Z')] })
    h.rows.set(RECOLLECT_1207_HANJIN_ALL.requestKey, { supplierKey: 'r', lastStartedAt: new Date('2026-12-07T16:39:00Z'), lastFinishedAt: null })
    const r = await tickRecollect1207HanjinAll(h.deps, () => h.ops, h.now)
    expect(r.ran && r.report.stop?.reason).toBe('deadline_0145_kst')
    expect(h.opened.length).toBeLessThan(3)
  })

  it('새 요청이면 다시 돌고, 이전 보고서에서 저장된 상품은 건너뛴다', async () => {
    const prev = { rows: [{ code: 'KW1', status: 'saved' }] } as unknown as HanjinContentReport
    const h = harness({ targets: ['KW1', 'KW2'], clock: [new Date('2026-12-07T15:00:00Z')], prevReport: prev })
    h.rows.set(RECOLLECT_1207_HANJIN_ALL.runKey, { supplierKey: 'x', lastStartedAt: new Date('2026-12-07T14:00:00Z'), lastFinishedAt: new Date('2026-12-07T14:30:00Z') })
    h.rows.set(RECOLLECT_1207_HANJIN_ALL.requestKey, { supplierKey: 'r', lastStartedAt: new Date('2026-12-07T14:55:00Z'), lastFinishedAt: null })
    const r = await tickRecollect1207HanjinAll(h.deps, () => h.ops, h.now)
    expect(r.ran).toBe(true)
    expect(h.opened).toEqual(['KW2'])
  })
})
