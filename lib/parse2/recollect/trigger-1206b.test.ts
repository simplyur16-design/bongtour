import { describe, expect, it } from 'vitest'
import { createRecollectGuard, recollectSupplierOfUrl } from '@/lib/parse2/recollect/guard'
import { runRecollect1206, type RecollectOps } from '@/lib/parse2/recollect/run-1206'
import type { RecollectTarget } from '@/lib/parse2/recollect/targets-1206'
import { isRecollect1206Active, RECOLLECT_1206B_RUN_STATE_KEY } from '@/lib/parse2/recollect/active-1206'
import {
  RECOLLECT_1206B_GAP_BY_SUPPLIER,
  RECOLLECT_1206B_HOURLY_CAP_BY_SUPPLIER,
  RECOLLECT_1206B_REPORT_KEY,
  RECOLLECT_1206B_REQUEST_KEY,
  RECOLLECT_1206B_RUN_KEY,
  RECOLLECT_1206B_TARGETS,
  tickRecollect1206b,
} from '@/lib/parse2/recollect/trigger-1206b'

// 공급사 실서버 호출 0 — 가짜 fetch·가짜 DB·가짜 저장소만.
const HOST: Record<string, string> = {
  hanatour: 'https://gw.hanatour.com/',
  modetour: 'https://b2c-api.modetour.com/',
  verygoodtour: 'https://www.verygoodtour.com/',
  ybtour: 'https://papi.ybtour.co.kr/',
  hanjintour: 'https://www.hanjintravel.com/',
}

function harness(statusFor: (url: string) => number) {
  const sent: string[] = []
  const puts = new Map<string, unknown>()
  const writes: string[] = []
  const f: typeof fetch = async (input) => {
    const url = String(input)
    sent.push(url)
    const s = statusFor(url)
    return new Response(s === 200 ? `{"u":"${url}"}` : 'x', { status: s })
  }
  const guard = createRecollectGuard({
    fetchImpl: f,
    sleep: async () => {},
    stopScope: 'supplier',
    httpCap: Number.POSITIVE_INFINITY,
    gapBySupplier: RECOLLECT_1206B_GAP_BY_SUPPLIER,
    hourlyCapBySupplier: RECOLLECT_1206B_HOURLY_CAP_BY_SUPPLIER,
  })
  const ops: RecollectOps = {
    now: () => new Date('2026-12-06T14:00:00Z'),
    productExists: async () => true,
    snapshotTargetFields: async (t) => ({ snap: t.productId }),
    putPrivateJson: async (key, v) => void puts.set(key, v),
    collectHanjinFlight: async () => {
      throw new Error('한진은 1206b 대상이 아님')
    },
    collectDepartures: async (t) => {
      try {
        await guard.fetch(`${HOST[t.supplier]}${t.code}`)
      } catch {
        return { inputs: [], futureEvCd: null }
      }
      return { inputs: [{ d: 1 }], futureEvCd: t.kind === 'ybtour-schedule' ? 'EV1' : null }
    },
    writeDepartures: async (t) => (writes.push(t.productId), 1),
    collectYbtourSchedule: async (_t, ev, fx) => {
      await fx(`https://papi.ybtour.co.kr/pkg/event-schedule/${ev}`)
      return { dayCount: 5 }
    },
  }
  return { guard, ops, sent, puts, writes }
}

describe('재수집 2차(1206b): 한진 제외 21건, 막힌 공급사만 정지', () => {
  it('대상은 1차 62건 중 한진을 뺀 21건(하나 3·모두 1·참좋은 14·노랑 3)', () => {
    expect(RECOLLECT_1206B_TARGETS).toHaveLength(21)
    expect(RECOLLECT_1206B_TARGETS.some((t) => t.supplier === 'hanjintour')).toBe(false)
    const by: Record<string, number> = {}
    for (const t of RECOLLECT_1206B_TARGETS) by[t.supplier] = (by[t.supplier] ?? 0) + 1
    expect(by).toEqual({ hanatour: 3, modetour: 1, verygoodtour: 14, ybtour: 3 })
  })

  it('하나 403 이면 하나 남은 작업만 건너뛰고(재요청 0) 모두·참좋은·노랑은 끝까지 간다', async () => {
    const h = harness((u) => (u.includes('hanatour') ? 403 : 200))
    const r = await runRecollect1206(h.ops, h.guard, RECOLLECT_1206B_TARGETS, {
      runId: 'parse2-recollect-1206b',
      reportKey: RECOLLECT_1206B_REPORT_KEY,
      perSupplierStop: true,
    })
    expect(h.sent.filter((u) => u.includes('hanatour'))).toHaveLength(1)
    const hana = r.rows.filter((x) => x.supplier === 'hanatour').map((x) => x.status)
    expect(hana).toEqual(['stopped', 'not_run', 'not_run'])
    expect(r.rows.filter((x) => x.supplier !== 'hanatour').every((x) => x.status === (x.supplier === 'hanjintour' ? 'raw_saved' : 'written'))).toBe(true)
    expect(r.stopsBySupplier?.hanatour?.reason).toBe('http_403')
    expect(Object.keys(r.stopsBySupplier ?? {})).toEqual(['hanatour'])
    expect(h.puts.has(RECOLLECT_1206B_REPORT_KEY)).toBe(true)
    expect([...h.puts.keys()].filter((k) => k.includes('/backup/')).every((k) => k.startsWith('parse2-recollect-1206b/backup/'))).toBe(true)
  })

  it('1차(기본 stopScope all)는 그대로 — 한 공급사 막힘이면 전체 정지', async () => {
    const sent: string[] = []
    const g = createRecollectGuard({
      fetchImpl: async (i) => (sent.push(String(i)), new Response('x', { status: String(i).includes('hanatour') ? 403 : 200 })),
      sleep: async () => {},
    })
    await expect(g.fetch('https://gw.hanatour.com/a')).rejects.toThrow('http_403')
    await expect(g.fetch('https://www.verygoodtour.com/b')).rejects.toThrow('http_403')
    expect(sent).toHaveLength(1)
  })

  it('HTTP 상한으로 멈추지 않고, 시간당 상한에 닿으면 정지가 아니라 대기한다', async () => {
    let t = 1_000
    const waits: number[] = []
    const g = createRecollectGuard({
      fetchImpl: async () => new Response('{"ok":1}', { status: 200 }),
      sleep: async (ms) => {
        waits.push(ms)
        t += ms
      },
      now: () => new Date(t),
      stopScope: 'supplier',
      httpCap: Number.POSITIVE_INFINITY,
      gapBySupplier: { modetour: { minMs: 5_000, maxMs: 8_000 } },
      hourlyCapBySupplier: { modetour: 2 },
      random: () => 0,
    })
    for (let i = 0; i < 3; i++) await g.fetch(`https://b2c-api.modetour.com/${i}`)
    expect(g.callCount()).toBe(3)
    expect(g.stopped()).toBeNull()
    expect(waits.some((ms) => ms > 3_000_000)).toBe(true) // 3번째는 1시간 창이 빌 때까지 기다림
    expect(waits.filter((ms) => ms === 5_000).length).toBeGreaterThanOrEqual(2) // 모두 승인 간격 5초 이상
  })

  it('공급사 호스트 → 코드', () => {
    expect(recollectSupplierOfUrl('https://papi.ybtour.co.kr/x')).toBe('ybtour')
    expect(recollectSupplierOfUrl('https://www.hanjintravel.com/x')).toBe('hanjintour')
    expect(recollectSupplierOfUrl('https://example.com/x')).toBeNull()
  })

  it('1회 플래그: 요청 행 없으면 안 돌고, 실행 행이 있으면 다시 안 돈다. 실행 중엔 정기 수집 미루기 판정 true', async () => {
    const rows = new Map<string, { supplierKey: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }>()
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
    } as never
    const h = harness(() => 200)
    expect((await tickRecollect1206b(db, () => h.ops, { swapGlobalFetch: false })).ran).toBe(false)
    rows.set(RECOLLECT_1206B_REQUEST_KEY, { supplierKey: RECOLLECT_1206B_REQUEST_KEY, lastStartedAt: new Date(), lastFinishedAt: null })
    rows.set(RECOLLECT_1206B_RUN_KEY, { supplierKey: RECOLLECT_1206B_RUN_KEY, lastStartedAt: new Date(), lastFinishedAt: null })
    expect(await isRecollect1206Active(db, new Date())).toBe(true)
    expect(RECOLLECT_1206B_RUN_STATE_KEY).toBe(RECOLLECT_1206B_RUN_KEY)
    const again = await tickRecollect1206b(db, () => h.ops, { swapGlobalFetch: false })
    expect(again).toEqual({ ran: false, why: 'already_claimed' })
  })
})
