import { describe, expect, it } from 'vitest'
import { createRecollectGuard } from '@/lib/parse2/recollect/guard'
import {
  RECOLLECT_1206_REPORT_KEY,
  RECOLLECT_PRODUCT_JOB_CAP,
  rawObjectKey,
  runRecollect1206,
  type RecollectOps,
} from '@/lib/parse2/recollect/run-1206'
import { RECOLLECT_1206_TARGETS, type RecollectTarget } from '@/lib/parse2/recollect/targets-1206'
import {
  RECOLLECT_1206_REQUEST_KEY,
  RECOLLECT_1206_RUN_KEY,
  tickRecollect1206,
} from '@/lib/parse2/recollect/trigger-1206'

// 공급사 실서버 호출 0 — 가짜 fetch·가짜 DB·가짜 저장소만 쓴다.
type Event = string

function harness(statusFor: (url: string) => number, opts?: { depsEmpty?: boolean; backupFails?: boolean }) {
  const events: Event[] = []
  const puts = new Map<string, unknown>()
  const f: typeof fetch = async (input) => {
    const url = String(input)
    const s = statusFor(url)
    return new Response(s === 200 ? `{"u":"${url}"}` : 'x', { status: s })
  }
  const guard = createRecollectGuard({ fetchImpl: f, sleep: async () => {} })
  const ops: RecollectOps = {
    now: () => new Date('2026-12-07T01:00:00Z'),
    productExists: async (id) => id !== 'missing',
    snapshotTargetFields: async (t) => ({ snap: t.productId }),
    putPrivateJson: async (key, v) => {
      if (opts?.backupFails && key.includes('/backup/')) throw new Error('ncloud down')
      events.push(`put:${key.split('/')[0]}${key.includes('/backup/') ? ':backup' : ''}`)
      puts.set(key, v)
    },
    collectHanjinFlight: async (t, fx) => {
      await fx(`https://www.hanjintravel.com/event/${t.evtNo}`)
      return { flight: { outbound: { flightNo: 'KE1' }, inbound: { flightNo: 'KE2' } } }
    },
    collectDepartures: async (t) => {
      // 수집 함수는 전역 fetch 를 쓴다 → 여기서는 guard.fetch 로 흉내. 오류를 안에서 삼키는 경우도 흉내.
      try {
        await guard.fetch(`https://gw.hanatour.com/${t.code}`)
      } catch {
        return { inputs: [], futureEvCd: null }
      }
      return opts?.depsEmpty ? { inputs: [], futureEvCd: null } : { inputs: [{ d: 1 }], futureEvCd: t.kind === 'ybtour-schedule' ? 'EV1' : null }
    },
    writeDepartures: async (t) => (events.push(`writeDeps:${t.productId}`), 1),
    collectYbtourSchedule: async (_t, ev, fx) => {
      await fx(`https://papi.ybtour.co.kr/pkg/event-schedule/${ev}`)
      return { dayCount: 5 }
    },
  }
  return { guard, ops, events, puts }
}

const T = (n: number): RecollectTarget[] => [
  { kind: 'hanjin-flight', supplier: 'hanjintour', code: 'H1', productId: 'p1', evtNo: 'E1', departureDate: '2026-12-09' },
  { kind: 'departure-price', supplier: 'hanatour', code: 'A1', productId: 'p2' },
  { kind: 'ybtour-schedule', supplier: 'ybtour', code: 'Y1', productId: 'p3' },
  { kind: 'departure-price', supplier: 'verygoodtour', code: 'V1', productId: 'p4' },
].slice(0, n) as RecollectTarget[]

describe('재수집 대상·상한', () => {
  it('하드코딩 62건: 한진 항공 41·가격 19(참좋은14·하나3·모두1·노랑1)·노랑 일정 2, 상품 중복 없음', () => {
    expect(RECOLLECT_PRODUCT_JOB_CAP).toBe(62)
    expect(RECOLLECT_1206_TARGETS).toHaveLength(62)
    const c = (k: string, s?: string) => RECOLLECT_1206_TARGETS.filter((t) => t.kind === k && (!s || t.supplier === s)).length
    expect(c('hanjin-flight')).toBe(41)
    expect(c('departure-price', 'verygoodtour')).toBe(14)
    expect(c('departure-price', 'hanatour')).toBe(3)
    expect(c('departure-price', 'modetour')).toBe(1)
    expect(c('departure-price', 'ybtour')).toBe(1)
    expect(c('ybtour-schedule')).toBe(2)
    expect(new Set(RECOLLECT_1206_TARGETS.map((t) => `${t.kind}:${t.productId}`)).size).toBe(62)
  })

  it('62건을 넘는 목록은 실행 자체를 거부', async () => {
    const h = harness(() => 200)
    const many = Array.from({ length: 63 }, (_, i) => ({ ...T(2)[1], productId: `p${i}` })) as RecollectTarget[]
    await expect(runRecollect1206(h.ops, h.guard, many)).rejects.toThrow('over_cap')
  })

  it('원문 키는 공급사/코드/해시.json', () => {
    expect(rawObjectKey('hanjintour', 'KW41B10', '{}')).toMatch(/^hanjintour\/KW41B10\/[0-9a-f]{16}\.json$/)
  })
})

describe('재수집 실행', () => {
  it('정상: 한진은 원문 저장만(상품 칸 쓰기 0·백업 없음), 나머지는 원문 저장 → 백업 → 쓰기 순서, 노랑 일정은 원문만(schedule 쓰기 0)', async () => {
    const h = harness(() => 200)
    const r = await runRecollect1206(h.ops, h.guard, T(4))
    expect(r.counts.written).toBe(3)
    expect(r.counts.raw_saved).toBe(1)
    expect(r.rows[0]!.status).toBe('raw_saved')
    expect(r.rows[0]!.written).toEqual({})
    expect(r.rows[0]!.backupKey).toBeNull()
    expect(r.httpCalls).toBe(5)
    expect(h.events).toEqual([
      'put:hanjintour',
      'put:hanatour', 'put:parse2-recollect-1206:backup', 'writeDeps:p2',
      'put:ybtour', 'put:parse2-recollect-1206:backup', 'writeDeps:p3', 'put:ybtour',
      'put:verygoodtour', 'put:parse2-recollect-1206:backup', 'writeDeps:p4',
      'put:parse2-recollect-1206',
    ])
    const y = r.rows[2]
    expect(y.written['Product.schedule']).toBe(0)
    expect(y.written.scheduleDayCountInRaw).toBe(5)
    expect(h.puts.has(RECOLLECT_1206_REPORT_KEY)).toBe(true)
  })

  it('403 한 번이면 그 작업은 정지, 남은 작업은 공급사에 안 가고 not_run, 쓰기 0', async () => {
    const h = harness((u) => (u.includes('hanatour') ? 403 : 200))
    const r = await runRecollect1206(h.ops, h.guard, T(4))
    expect(r.rows.map((x) => x.status)).toEqual(['raw_saved', 'stopped', 'not_run', 'not_run'])
    expect(r.stop?.reason).toBe('http_403')
    expect(r.httpCalls).toBe(2)
    expect(h.events.filter((e) => e.startsWith('writeDeps'))).toEqual([])
  })

  it('429·빈 응답도 같다', async () => {
    for (const s of [429, 204]) {
      const h = harness((u) => (u.includes('hanjintravel') ? s : 200))
      const r = await runRecollect1206(h.ops, h.guard, T(3))
      expect(r.rows.map((x) => x.status)).toEqual(['stopped', 'not_run', 'not_run'])
      expect(h.events.some((e) => e.startsWith('write'))).toBe(false)
    }
  })

  it('백업 저장이 실패하면 쓰지 않고 멈춘다', async () => {
    const h = harness(() => 200, { backupFails: true })
    const r = await runRecollect1206(h.ops, h.guard, T(3))
    // 한진(첫 작업)은 이제 백업·쓰기 없이 원문 저장만이라 성공, 백업이 필요한 하나투어에서 실패해 멈춘다
    expect(r.rows.map((x) => x.status)).toEqual(['raw_saved', 'error', 'not_run'])
    expect(h.events.some((e) => e.startsWith('write'))).toBe(false)
  })

  it('출발 0건이면 쓰지도 지우지도 않는다(no_value)', async () => {
    const h = harness(() => 200, { depsEmpty: true })
    const r = await runRecollect1206(h.ops, h.guard, [T(2)[1]])
    expect(r.rows[0].status).toBe('no_value')
    expect(h.events.some((e) => e.startsWith('writeDeps'))).toBe(false)
  })

  it('대상 상품이 없으면 건너뛴다(공급사 요청 0)', async () => {
    const h = harness(() => 200)
    const r = await runRecollect1206(h.ops, h.guard, [{ ...T(2)[1], productId: 'missing' }])
    expect(r.rows[0].status).toBe('product_missing')
    expect(r.httpCalls).toBe(0)
  })
})

describe('1회 플래그', () => {
  function fakeDb(rows: Record<string, { lastStartedAt: Date | null }>) {
    const store = new Map(Object.entries(rows))
    const db = {
      scraperSupplierState: {
        findUnique: async ({ where }: { where: { supplierKey: string } }) => store.get(where.supplierKey) ?? null,
        create: async ({ data }: { data: { supplierKey: string; lastStartedAt: Date } }) => {
          if (store.has(data.supplierKey)) throw Object.assign(new Error('dup'), { code: 'P2002' })
          store.set(data.supplierKey, { lastStartedAt: data.lastStartedAt })
        },
        update: async ({ where, data }: { where: { supplierKey: string }; data: Record<string, unknown> }) => {
          store.set(where.supplierKey, { ...store.get(where.supplierKey)!, ...data })
        },
      },
    }
    return { db: db as never, store }
  }

  it('요청 행이 없으면 아무것도 안 한다', async () => {
    const { db } = fakeDb({})
    const r = await tickRecollect1206(db, () => harness(() => 200).ops, { swapGlobalFetch: false })
    expect(r).toEqual({ ran: false, why: 'not_requested' })
  })

  it('요청 행이 있으면 1번만 돈다(두 번째 틱은 already_claimed)', async () => {
    const { db, store } = fakeDb({ [RECOLLECT_1206_REQUEST_KEY]: { lastStartedAt: new Date() } })
    const h = harness(() => 200)
    const neverFetch: typeof fetch = async () => {
      throw new Error('no network in test')
    }
    const first = await tickRecollect1206(db, () => ({ ...h.ops, collectHanjinFlight: async () => ({ flight: null }), collectDepartures: async () => ({ inputs: [], futureEvCd: null }) }), {
      fetchImpl: neverFetch,
      swapGlobalFetch: false,
    })
    expect(first.ran).toBe(true)
    expect((store.get(RECOLLECT_1206_RUN_KEY) as { lastFinishedAt?: Date }).lastFinishedAt).toBeInstanceOf(Date)
    const second = await tickRecollect1206(db, () => h.ops, { swapGlobalFetch: false })
    expect(second).toEqual({ ran: false, why: 'already_claimed' })
  })
})

describe('한진 화면 실행은 상품 칸을 쓰지 않는다(코드로 보장)', () => {
  it('실행 인터페이스·운영 구현에 한진 상품 칸 쓰기 함수가 없다', async () => {
    const { createLiveRecollectOps } = await import('@/lib/parse2/recollect/ops-live-1206')
    const ops = createLiveRecollectOps({} as never)
    expect('writeHanjinFlight' in ops).toBe(false)
  })
  it('한진 실행 소스(run-1206·ops-live-1206·ops-live-1206c-content)에 상품 칸 쓰기 호출이 없다', async () => {
    const { readFileSync } = await import('node:fs')
    for (const f of ['lib/parse2/recollect/run-1206.ts', 'lib/parse2/recollect/ops-live-1206.ts', 'lib/parse2/recollect/ops-live-1206c-content.ts']) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).not.toMatch(/writeHanjinFlight/)
      expect(src, f).not.toMatch(/\.product\.(update|updateMany|upsert|create|createMany|delete|deleteMany)\s*\(/)
      expect(src, f).not.toMatch(/\$executeRaw|\$queryRawUnsafe/)
    }
  })
})
