import { describe, expect, it } from 'vitest'
import fixture from '@/lib/parse2/hanjintour/__fixtures__/screen-raw-KW41B17-trim.json'
import { runHanjinContent, type HanjinContentOps, type HanjinContentTarget } from '@/lib/parse2/recollect/run-1206c-hanjin-content'
import { RECOLLECT_1206C_HANJIN1, RECOLLECT_1206C_HANJIN_REST } from '@/lib/parse2/recollect/trigger-1206c-hanjin'
import { RECOLLECT_1206C_HANJIN_CONTENT, tickRecollect1206cContent } from '@/lib/parse2/recollect/trigger-1206c-hanjin-content'
import { RECOLLECT_1206C_HANJIN_CONTENT_RUN_STATE_KEY } from '@/lib/parse2/recollect/active-1206'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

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
        const r = rows.get(where.supplierKey)!
        r.lastFinishedAt = data.lastFinishedAt
        return r
      },
    },
  }
  return { rows, db: db as never }
}
const mark = (rows: Map<string, Row>, key: string, finished: boolean) =>
  rows.set(key, { supplierKey: key, lastStartedAt: new Date(), lastFinishedAt: finished ? new Date() : null })

const rawFor = (code: string, over: Partial<HanjintourScreenRaw> = {}): HanjintourScreenRaw => ({
  ...(fixture as unknown as HanjintourScreenRaw),
  gdsNo: code,
  network: [
    ...(fixture as unknown as HanjintourScreenRaw).network,
    ...['schedule-detail', 'need-item-and-caution'].map((p) => ({ at: 't', method: 'GET', status: 200, path: `/api/v1/dp/display/${p}`, query: null, requestBody: null, json: { ok: true } })),
  ],
  stop: null,
  failures: [],
  tabs: ['일정표', '호텔&관광정보', '선택관광', '쇼핑정보', '준비물 & 유의사항'].map((label) => ({ label, clicked: true, at: 't', text: '글자', html: '<img src="https://cdn.x.com/a.jpg"><p>내용</p>' })),
  ...over,
})

function makeOps(opts: { stopAt?: string; stopReason?: string; throwAt?: Set<string>; registered?: Set<string> } = {}) {
  const puts = new Map<string, unknown>()
  const opened: string[] = []
  const ops: HanjinContentOps = {
    now: () => new Date('2026-12-06T16:00:00Z'),
    productState: async (id) => (opts.registered?.has(id) ? 'registered' : 'pending'),
    collect: async (t) => {
      opened.push(t.code)
      if (opts.throwAt?.has(t.code)) throw new Error('boom')
      if (t.code === opts.stopAt) {
        const reason = opts.stopReason ?? 'http_403'
        return { raw: rawFor(t.code, { stop: { reason: reason as never, url: 'u', at: 't' } }), stop: { reason, url: 'u', blockKeys: ['hanjintour-screen-block/x.html'] } }
      }
      return { raw: rawFor(t.code) }
    },
    putPrivateJson: async (k, v) => void puts.set(k, v),
  }
  return { ops, puts, opened }
}

describe('한진 내용 전용 수집 실행기 (공급사 요청·DB 상품 쓰기 0)', () => {
  const targets = RECOLLECT_1206C_HANJIN_CONTENT.targets as readonly HanjinContentTarget[]
  const three = targets.slice(0, 3)
  it('대상은 등록 대기 5개 샘플(지역·유형 겹치지 않음), 1건 시험 KW41B17 제외, 38건 전부 받지 않음', () => {
    expect(targets.map((t) => t.code)).toEqual(['KW41285', 'KW41C10', 'KW41B02', 'KW42678', 'KW42693'].sort((a, b) => RECOLLECT_1206C_HANJIN_REST.targets.findIndex((t) => t.code === a) - RECOLLECT_1206C_HANJIN_REST.targets.findIndex((t) => t.code === b)))
    expect(targets.map((t) => t.code)).not.toContain('KW41B17')
    expect(targets.length).toBe(5)
  })
  it('일회용 키는 content5(content2 03:25 empty_screen·content3 03:55 detail_not_rendered 로 닫혀 못 씀), 대상 5개는 그대로, 정기 수집 미루기 표시 키도 같은 이름', () => {
    expect(RECOLLECT_1206C_HANJIN_CONTENT.requestKey).toBe('parse2-recollect-1206c-hanjin-content5:request')
    expect(RECOLLECT_1206C_HANJIN_CONTENT.runKey).toBe('parse2-recollect-1206c-hanjin-content5:run')
    expect(RECOLLECT_1206C_HANJIN_CONTENT.runKey).toBe(RECOLLECT_1206C_HANJIN_CONTENT_RUN_STATE_KEY)
    expect(targets.map((t) => t.code).sort()).toEqual(['KW41285', 'KW41B02', 'KW41C10', 'KW42678', 'KW42693'])
  })
  it('상품마다 원문을 바로 저장하고 사진 주소는 지운 채 저장, DB 상품 쓰기 0', async () => {
    const { ops, puts } = makeOps()
    const rep = await runHanjinContent(ops, three, { runId: 'r', reportKey: 'r/report.json' })
    expect(rep.dbProductWrites).toBe(0)
    expect(rep.counts.saved).toBe(3)
    const rawKeys = [...puts.keys()].filter((k) => k.startsWith('hanjintour/'))
    expect(rawKeys.length).toBe(3)
    for (const k of rawKeys) expect(JSON.stringify(puts.get(k))).not.toMatch(/cdn\.x\.com|<img/)
    expect(rep.rows.every((r) => (r.imageFieldsStripped ?? 0) > 0)).toBe(true)
    expect((puts.get('r/report.json') as { finishedAt: string | null }).finishedAt).not.toBeNull()
  })
  it('막힘 신호에서 즉시 정지(다음 상품 열지 않음), 받은 원문은 저장', async () => {
    const { ops, puts, opened } = makeOps({ stopAt: three[1]!.code })
    const rep = await runHanjinContent(ops, three, { runId: 'r', reportKey: 'r/report.json' })
    expect(opened).toEqual([three[0]!.code, three[1]!.code])
    expect(rep.rows.map((r) => r.status)).toEqual(['saved', 'stopped', 'not_run'])
    expect(rep.stop?.reason).toBe('http_403')
    expect(rep.rows[1]!.blockKeys.length).toBe(1)
    expect([...puts.keys()].filter((k) => k.startsWith('hanjintour/')).length).toBe(2)
  })
  it.each(['empty_screen', 'block_page', 'http_429', 'http_500'])('차단 신호 %s 는 전체 정지', async (reason) => {
    const { ops, opened } = makeOps({ stopAt: three[0]!.code, stopReason: reason })
    const rep = await runHanjinContent(ops, three, { runId: 'r', reportKey: 'r/report.json' })
    expect(opened).toEqual([three[0]!.code])
    expect(rep.rows.map((r) => r.status)).toEqual(['stopped', 'not_run', 'not_run'])
    expect(rep.stop?.reason).toBe(reason)
  })
  it('상세가 안 열린 상품(detail_not_rendered·마감)은 그 상품만 사유 기록(skipped)하고 다음 상품으로 계속, 같은 상품 재시도 없음, 전체 정지 아님', async () => {
    const { ops, opened, puts } = makeOps({ stopAt: three[0]!.code, stopReason: 'detail_not_rendered' })
    const rep = await runHanjinContent(ops, three, { runId: 'r', reportKey: 'r/report.json' })
    expect(opened).toEqual(three.map((t) => t.code))
    expect(rep.rows.map((r) => r.status)).toEqual(['skipped', 'saved', 'saved'])
    expect(rep.rows[0]!.detail).toContain('detail_not_rendered')
    expect(rep.rows[0]!.blockKeys.length).toBe(1)
    expect(rep.stop).toBeNull()
    expect(rep.dbProductWrites).toBe(0)
    expect([...puts.keys()].filter((k) => k.startsWith('hanjintour/')).length).toBe(3)
  })
  it('오류는 재시도 없이 다음 상품으로, 3연속이면 멈춘다', async () => {
    const { ops, opened } = makeOps({ throwAt: new Set(targets.slice(0, 4).map((t) => t.code)) })
    const rep = await runHanjinContent(ops, targets.slice(0, 6), { runId: 'r', reportKey: 'r/report.json' })
    expect(opened.length).toBe(3)
    expect(rep.counts.error).toBe(3)
    expect(rep.rows.slice(3).every((r) => r.status === 'not_run')).toBe(true)
  })
  it('이미 등록된 상품은 화면을 열지 않고 건너뜀(등록 대기만 수집)', async () => {
    const { ops, opened } = makeOps({ registered: new Set([three[1]!.productId]) })
    const rep = await runHanjinContent(ops, three, { runId: 'r', reportKey: 'r/report.json' })
    expect(opened).toEqual([three[0]!.code, three[2]!.code])
    expect(rep.rows.map((r) => r.status)).toEqual(['saved', 'registered_skipped', 'saved'])
  })
  it('탭을 못 눌렀거나 API 가 빠지면 saved_partial', async () => {
    const { ops } = makeOps()
    const o2: HanjinContentOps = { ...ops, collect: async (t) => ({ raw: rawFor(t.code, { tabs: [{ label: '선택관광', clicked: false, at: 't', text: null, html: null }] }) }) }
    const rep = await runHanjinContent(o2, three.slice(0, 1), { runId: 'r', reportKey: 'r/report.json' })
    expect(rep.rows[0]!.status).toBe('saved_partial')
  })
})

describe('한진 내용 수집 트리거', () => {
  it('요청 행이 없으면 시작 안 함, 1건 실행이 안 끝났으면 기다림, 요청+1건 완료면 한 번 시작 후 already_claimed', async () => {
    const { rows, db } = fakeDb()
    const { ops, opened } = makeOps()
    const make = () => ops
    expect(await tickRecollect1206cContent(db, make)).toEqual({ ran: false, why: 'not_requested' })
    mark(rows, RECOLLECT_1206C_HANJIN_CONTENT.requestKey, false)
    expect(await tickRecollect1206cContent(db, make)).toEqual({ ran: false, why: 'waiting_previous_run' })
    mark(rows, RECOLLECT_1206C_HANJIN1.runKey, true)
    const small = { ...RECOLLECT_1206C_HANJIN_CONTENT, targets: RECOLLECT_1206C_HANJIN_CONTENT.targets.slice(0, 2) }
    const r = await tickRecollect1206cContent(db, make, small)
    expect(r.ran).toBe(true)
    expect(opened.length).toBe(2)
    expect(rows.get(small.runKey)?.lastFinishedAt).not.toBeNull()
    expect(await tickRecollect1206cContent(db, make, small)).toEqual({ ran: false, why: 'already_claimed' })
    expect(opened.length).toBe(2)
  })
  it('실행 중 오류가 나도 끝 표시를 남긴다(다시 돌지 않음)', async () => {
    const { rows, db } = fakeDb()
    mark(rows, RECOLLECT_1206C_HANJIN_CONTENT.requestKey, false)
    mark(rows, RECOLLECT_1206C_HANJIN1.runKey, true)
    const bad: HanjinContentOps = { ...makeOps().ops, putPrivateJson: async () => { throw new Error('nc down') } }
    await expect(tickRecollect1206cContent(db, () => bad)).rejects.toThrow()
    expect(rows.get(RECOLLECT_1206C_HANJIN_CONTENT.runKey)?.lastFinishedAt).not.toBeNull()
  })
})
