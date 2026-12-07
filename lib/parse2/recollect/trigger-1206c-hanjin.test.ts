import { describe, expect, it } from 'vitest'
import { isRecollect1206Active, RECOLLECT_1206C_HANJIN_RUN_STATE_KEYS } from '@/lib/parse2/recollect/active-1206'
import type { RecollectOps } from '@/lib/parse2/recollect/run-1206'
import {
  RECOLLECT_1206C_HANJIN1,
  RECOLLECT_1206C_HANJIN1B,
  RECOLLECT_1206C_HANJIN_REST,
  RECOLLECT_1206C_HANJIN_TARGETS,
  tickRecollect1206c,
  type HanjinScreenScope,
} from '@/lib/parse2/recollect/trigger-1206c-hanjin'

// 공급사 호출 0 — 가짜 DB·가짜 화면 수집·가짜 저장소만.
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
const request = (rows: Map<string, Row>, key: string) => rows.set(key, { supplierKey: key, lastStartedAt: new Date(), lastFinishedAt: null })

function ops(stopAt: string | null) {
  const puts = new Map<string, unknown>()
  const opened: string[] = []
  const scopes: HanjinScreenScope[] = []
  const factory = (screen: HanjinScreenScope): RecollectOps => {
    scopes.push(screen)
    return {
      now: () => new Date('2026-12-06T15:00:00Z'),
      productExists: async () => true,
      snapshotTargetFields: async (t) => ({ snap: t.productId }),
      putPrivateJson: async (k, v) => void puts.set(k, v),
      collectHanjinFlight: async (t) => {
        opened.push(t.code)
        if (t.code === stopAt) {
          return {
            flight: null,
            screenRaw: { kind: 'hanjintour-screen', gdsNo: t.code, stop: { reason: 'detail_not_rendered' } },
            screenStop: 'detail_not_rendered',
            screenStopUrl: `https://www.hanjintravel.com/dp/display/displayDetail?gdsNo=${t.code}`,
            screenBlockKeys: [`hanjintour-screen-block/${t.code}/2026-12-06T15-00-00-000Z.html`, `hanjintour-screen-block/${t.code}/2026-12-06T15-00-00-000Z.png`],
          }
        }
        return { flight: { out: 'KE1' }, screenRaw: { kind: 'hanjintour-screen', gdsNo: t.code, stop: null }, screenStop: null }
      },
      collectDepartures: async () => {
        throw new Error('한진만')
      },
      writeDepartures: async () => 0,
      collectYbtourSchedule: async () => ({ dayCount: null }),
    }
  }
  return { puts, opened, scopes, factory }
}

describe('재수집 3차(1206c) 한진 화면: 1건 시험 → 나머지 38건', () => {
  it('대상: 1차 not_run 한진 39건 = 1(KW41B17, 달력·일정 포함) + 38(상세만). KW41B10·KW41B71 제외', () => {
    expect(RECOLLECT_1206C_HANJIN_TARGETS).toHaveLength(39)
    expect(RECOLLECT_1206C_HANJIN1.targets.map((t) => t.code)).toEqual(['KW41B17'])
    expect(RECOLLECT_1206C_HANJIN_REST.targets).toHaveLength(38)
    expect(RECOLLECT_1206C_HANJIN_TARGETS.some((t) => t.code === 'KW41B10' || t.code === 'KW41B71')).toBe(false)
    expect(RECOLLECT_1206C_HANJIN1.screen).toEqual({ months: 1, schedule: true, maxDateClicks: 3 })
    expect(RECOLLECT_1206C_HANJIN_REST.screen).toEqual({ months: 0, schedule: false })
    expect(RECOLLECT_1206C_HANJIN1.requestKey).toBe('parse2-recollect-1206c-hanjin1:request')
    expect(RECOLLECT_1206C_HANJIN_REST.requestKey).toBe('parse2-recollect-1206c-hanjin-rest:request')
    expect(RECOLLECT_1206C_HANJIN_RUN_STATE_KEYS).toEqual([RECOLLECT_1206C_HANJIN1.runKey, RECOLLECT_1206C_HANJIN1B.runKey, RECOLLECT_1206C_HANJIN_REST.runKey])
    // 재시험 키: 같은 1건·같은 범위(출발일 최대 3), 다른 키(평생 1번 행 재사용 불가)
    expect(RECOLLECT_1206C_HANJIN1B.targets.map((t) => t.code)).toEqual(['KW41B17'])
    expect(RECOLLECT_1206C_HANJIN1B.screen).toEqual(RECOLLECT_1206C_HANJIN1.screen)
    expect(RECOLLECT_1206C_HANJIN1B.requestKey).toBe('parse2-recollect-1206c-hanjin1b:request')
  })

  it('요청 행 없으면 안 돎. 나머지 38건은 1건 실행이 끝나기 전엔 안 돎. 각각 평생 1번', async () => {
    const { rows, db } = fakeDb()
    const o = ops(null)
    expect(await tickRecollect1206c(RECOLLECT_1206C_HANJIN1, db, o.factory, { swapGlobalFetch: false })).toEqual({ ran: false, why: 'not_requested' })
    request(rows, RECOLLECT_1206C_HANJIN_REST.requestKey)
    expect(await tickRecollect1206c(RECOLLECT_1206C_HANJIN_REST, db, o.factory, { swapGlobalFetch: false })).toEqual({ ran: false, why: 'waiting_previous_run' })
    request(rows, RECOLLECT_1206C_HANJIN1.requestKey)
    const r1 = await tickRecollect1206c(RECOLLECT_1206C_HANJIN1, db, o.factory, { swapGlobalFetch: false })
    expect(r1.ran && r1.report.counts.raw_saved).toBe(1)
    expect(r1.ran && r1.report.counts.written).toBe(0)
    expect(o.scopes[0]).toEqual({ months: 1, schedule: true, maxDateClicks: 3 })
    expect(o.puts.has('parse2-recollect-1206c-hanjin1/report.json')).toBe(true)
    expect(rows.get(RECOLLECT_1206C_HANJIN1.runKey)!.lastFinishedAt).not.toBeNull()
    expect(await tickRecollect1206c(RECOLLECT_1206C_HANJIN1, db, o.factory, { swapGlobalFetch: false })).toEqual({ ran: false, why: 'already_claimed' })
    const r2 = await tickRecollect1206c(RECOLLECT_1206C_HANJIN_REST, db, o.factory, { swapGlobalFetch: false })
    expect(r2.ran && r2.report.counts.raw_saved).toBe(38)
    expect(r2.ran && r2.report.counts.written).toBe(0)
    expect(o.opened).toHaveLength(39)
  })

  it('화면 막힘이면 그 자리에서 정지(남은 한진 not_run), 막힘 화면 HTML·스크린샷 경로가 보고서 rawKeys 에 남음', async () => {
    const { rows, db } = fakeDb()
    rows.set(RECOLLECT_1206C_HANJIN1.runKey, { supplierKey: RECOLLECT_1206C_HANJIN1.runKey, lastStartedAt: new Date(), lastFinishedAt: new Date() })
    request(rows, RECOLLECT_1206C_HANJIN_REST.requestKey)
    const second = RECOLLECT_1206C_HANJIN_REST.targets[1]!.code
    const o = ops(second)
    const r = await tickRecollect1206c(RECOLLECT_1206C_HANJIN_REST, db, o.factory, { swapGlobalFetch: false })
    if (!r.ran) throw new Error('should run')
    expect(r.report.rows.map((x) => x.status).slice(0, 3)).toEqual(['raw_saved', 'stopped', 'not_run'])
    expect(r.report.counts).toMatchObject({ raw_saved: 1, written: 0, stopped: 1, not_run: 36 })
    const stopped = r.report.rows[1]!
    expect(stopped.detail).toBe('hanjintour_screen_detail_not_rendered')
    expect(stopped.rawKeys.filter((k) => k.startsWith(`hanjintour-screen-block/${second}/`))).toHaveLength(2)
    expect(stopped.rawKeys.some((k) => k.startsWith(`hanjintour/${second}/`))).toBe(true)
    expect(o.opened).toHaveLength(2)
  })

  it('실행 중엔 정기 수집 미루기 판정 true(10:30 한진 정기 수집 포함)', async () => {
    const { rows, db } = fakeDb()
    rows.set(RECOLLECT_1206C_HANJIN1.runKey, { supplierKey: RECOLLECT_1206C_HANJIN1.runKey, lastStartedAt: new Date(), lastFinishedAt: null })
    expect(await isRecollect1206Active(db, new Date())).toBe(true)
  })
})
