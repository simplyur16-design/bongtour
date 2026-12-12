/**
 * 공급사 요청 관문 — 사장님 2026-12-12 08:42 「코드로 같은실수 안나오게해야지」「교정하라고」.
 * 네트워크는 쓰지 않는다: 막힘은 소켓·fetch 전에 던지는지, 허용은 가짜 연결(createConnection)로만 본다.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import {
  SUPPLIER_APPROVED_ONE_OFF_JOBS,
  SUPPLIER_HOST_SUFFIXES,
  SupplierRequestBlockedError,
  assertSupplierRequestAllowed,
  hostOfHttpArgs,
  insideSupplierRegularJob,
  isSupplierHost,
  findApprovedOneOffJob,
  runInApprovedOneOffSupplierJob,
  runInSupplierRegularJob,
} from '@/lib/supplier-request-gate'
import {
  RECOLLECT_1207_MODETOUR_CONTENT,
  RECOLLECT_1207_MODETOUR_PIDCHECK,
  RECOLLECT_1212_MODETOUR_CMX6,
  tickRecollect1207ModetourContent,
} from '@/lib/parse2/recollect/trigger-1207-modetour-content'
import type { ModetourContentOps } from '@/lib/parse2/recollect/run-1207-modetour-content'

const SUPPLIER_URLS = [
  'https://www.modetour.com/package/103887821',
  'https://b2c-api.modetour.com/Package/GetScheduleList',
  'https://www.hanatour.com/trp/pkg/x',
  'https://gw.hanatour.com/api',
  'https://prdt.ybtour.co.kr/product/detailPackage',
  'https://www.verygoodtour.com/Product/x',
  'https://www.lottetour.com/evtDetail/x',
  'https://www.kyowontour.com/goods/x',
  'https://www.naeiltour.co.kr/x',
  'https://www.hanjintravel.com/x',
  'https://img.lottetour.com/a.jpg',
]

describe('공급사 호스트 판정', () => {
  it.each(SUPPLIER_URLS)('%s → 공급사', (u) => expect(isSupplierHost(new URL(u).hostname)).toBe(true))
  it('공급사가 아닌 호스트·흉내 도메인은 아님', () => {
    for (const h of ['bongtour.com', 'pixabay.com', 'evilhanatour.com.example.org', 'modetour.com.evil.net', 'notmodetour.com', '']) expect(isSupplierHost(h)).toBe(false)
    expect(isSupplierHost('WWW.MODETOUR.COM.')).toBe(true)
    expect(isSupplierHost('www.modetour.com:443')).toBe(true)
  })
  it('공급사 9곳 도메인', () => expect(SUPPLIER_HOST_SUFFIXES).toHaveLength(9))
  it('node:http 인자에서 호스트', () => {
    expect(hostOfHttpArgs(['https://www.hanatour.com/x'])).toBe('www.hanatour.com')
    expect(hostOfHttpArgs([{ hostname: 'gw.hanatour.com', path: '/' }])).toBe('gw.hanatour.com')
    expect(hostOfHttpArgs([new URL('https://a.example/x'), { host: 'www.modetour.com' }])).toBe('www.modetour.com')
  })
})

describe('02:00 정기 창 밖 — 요청 전에 막힘', () => {
  it('문맥 없음', () => expect(insideSupplierRegularJob()).toBe(false))

  it.each(SUPPLIER_URLS)('fetch %s → SupplierRequestBlockedError(네트워크 오류가 아님)', async (u) => {
    const p = fetch(u)
    await expect(p).rejects.toBeInstanceOf(SupplierRequestBlockedError)
    await expect(p).rejects.toThrow(/^supplier request blocked: outside 02:00 regular job \(fetch → /)
  })

  it('https.request·https.get·http.request 는 ClientRequest(소켓)를 만들기 전에 던짐', () => {
    expect(() => https.request('https://www.modetour.com/')).toThrow(SupplierRequestBlockedError)
    expect(() => https.get({ hostname: 'gw.hanatour.com', path: '/' })).toThrow(SupplierRequestBlockedError)
    expect(() => http.request({ host: 'www.naeiltour.co.kr', path: '/', createConnection: () => new PassThrough() as never })).toThrow(
      /outside 02:00 regular job \(http\.request → www\.naeiltour\.co\.kr\)/,
    )
  })

  it('이름 import(`import { request } from "node:https"`)에도 걸림', async () => {
    const { request } = await import('node:https')
    expect(() => request('https://www.kyowontour.com/')).toThrow(SupplierRequestBlockedError)
  })

  it('공급사가 아닌 호스트는 막지 않음', () => {
    expect(() => assertSupplierRequestAllowed('https://pixabay.com/api/', 'fetch')).not.toThrow()
    const req = http.request({ host: 'localhost.invalid', path: '/', createConnection: () => new PassThrough() as never })
    req.on('error', () => undefined)
    req.destroy()
  })

  it('승인 안 된 작업 이름으로 정기 창 문맥을 열 수 없음(1회성 작업 이름으로도 안 됨)', () => {
    expect(() => runInSupplierRegularJob('trigger-1207-modetour-content', async () => 1)).toThrow(/supplier job not allowed/)
    expect(() => runInSupplierRegularJob('parse2-recollect-1212-modetour-cmx6', async () => 1)).toThrow(/supplier job not allowed/)
  })
})

describe('02:00 정기 창 안 — 허용(가짜 연결, 네트워크 0)', () => {
  it('문맥 안에서는 관문을 통과하고, await·타이머를 지나도 문맥이 이어짐', async () => {
    await runInSupplierRegularJob('price-window-0200', async () => {
      expect(insideSupplierRegularJob()).toBe(true)
      await new Promise((r) => setTimeout(r, 5))
      expect(() => assertSupplierRequestAllowed('https://www.modetour.com/x', 'fetch')).not.toThrow()
      const req = https.request({ hostname: 'www.modetour.com', path: '/', createConnection: () => new PassThrough() as never })
      req.on('error', () => undefined)
      expect(req).toBeInstanceOf(http.ClientRequest)
      req.destroy()
    })
    expect(insideSupplierRegularJob()).toBe(false)
    expect(() => assertSupplierRequestAllowed('https://www.modetour.com/x', 'fetch')).toThrow(SupplierRequestBlockedError)
  })
})

// ── 1회성 예외: cmx6 1건 다시 읽기(사장님 2026-12-12 08:55) ──
const CMX6_TARGET = { code: 'SWZQ18KE77', productId: 'cmx6ohrka1ynkrparrsb2kecs', originUrl: 'https://www.modetour.com/package/111108842' }
const CMX6_URL = 'https://b2c-api.modetour.com/Package/GetScheduleList?productNo=111108842'

describe('1회성 예외 — cmx6 재수집 키·대상 1건만', () => {
  it('새 키는 대상 정확히 1건, 가격 단계 끔', () => {
    expect(RECOLLECT_1212_MODETOUR_CMX6.runId).toBe('parse2-recollect-1212-modetour-cmx6')
    expect(RECOLLECT_1212_MODETOUR_CMX6.requestKey).toBe('parse2-recollect-1212-modetour-cmx6:request')
    expect(RECOLLECT_1212_MODETOUR_CMX6.targets).toEqual([CMX6_TARGET])
    expect(RECOLLECT_1212_MODETOUR_CMX6.priceCheckCode).toBe('')
    expect('priceTarget' in RECOLLECT_1212_MODETOUR_CMX6).toBe(false)
    expect(RECOLLECT_1212_MODETOUR_CMX6.targets.some((t) => t.code === RECOLLECT_1212_MODETOUR_CMX6.priceCheckCode)).toBe(false)
  })

  it('허용 목록은 이 1건뿐이고, 이 키·이 대상·가격 끔일 때만 맞음', () => {
    expect(SUPPLIER_APPROVED_ONE_OFF_JOBS).toHaveLength(1)
    expect(SUPPLIER_APPROVED_ONE_OFF_JOBS[0]).toMatchObject({ job: 'parse2-recollect-1212-modetour-cmx6', requestKey: 'parse2-recollect-1212-modetour-cmx6:request', targets: [CMX6_TARGET], priceStepOff: true, hosts: ['b2c-api.modetour.com'], urlMustIncludeAny: ['productNo=111108842'] })
    expect(findApprovedOneOffJob(RECOLLECT_1212_MODETOUR_CMX6)).toBe(SUPPLIER_APPROVED_ONE_OFF_JOBS[0])
    // 다른 재수집 키
    expect(findApprovedOneOffJob(RECOLLECT_1207_MODETOUR_CONTENT)).toBeNull()
    expect(findApprovedOneOffJob(RECOLLECT_1207_MODETOUR_PIDCHECK)).toBeNull()
    // 같은 키라도 대상·가격 단계가 다르면
    const c = RECOLLECT_1212_MODETOUR_CMX6
    expect(findApprovedOneOffJob({ ...c, targets: [...c.targets, RECOLLECT_1207_MODETOUR_CONTENT.targets[0]!] })).toBeNull()
    expect(findApprovedOneOffJob({ ...c, targets: [{ ...CMX6_TARGET, originUrl: 'https://www.modetour.com/package/114825777' }] })).toBeNull()
    expect(findApprovedOneOffJob({ ...c, targets: [{ ...CMX6_TARGET, productId: 'other' }] })).toBeNull()
    expect(findApprovedOneOffJob({ ...c, priceCheckCode: 'SWZQ18KE77' })).toBeNull()
    expect(findApprovedOneOffJob({ ...c, priceTarget: CMX6_TARGET })).toBeNull()
    expect(findApprovedOneOffJob({ ...c, requestKey: 'parse2-recollect-1207-modetour-content3:request' })).toBeNull()
    expect(() => runInApprovedOneOffSupplierJob(RECOLLECT_1207_MODETOUR_CONTENT, async () => 1)).toThrow(/supplier job not allowed/)
  })

  it('예외 문맥 안에서도 이 상품 번호가 든 b2c-api URL 만 통과(다른 상품·다른 공급사·다른 호스트는 막힘), 정기 창으로 취급하지 않음', async () => {
    await runInApprovedOneOffSupplierJob(RECOLLECT_1212_MODETOUR_CMX6, async () => {
      expect(insideSupplierRegularJob()).toBe(false)
      await new Promise((r) => setTimeout(r, 2))
      expect(() => assertSupplierRequestAllowed(CMX6_URL, 'fetch')).not.toThrow()
      expect(() => assertSupplierRequestAllowed('https://b2c-api.modetour.com/Package/GetPackageInfo?productNo=111108842', 'fetch')).not.toThrow()
      expect(() => assertSupplierRequestAllowed('https://b2c-api.modetour.com/Package/GetScheduleList?productNo=114825777', 'fetch')).toThrow(SupplierRequestBlockedError)
      expect(() => assertSupplierRequestAllowed('https://www.modetour.com/package/111108842', 'fetch')).toThrow(SupplierRequestBlockedError)
      expect(() => assertSupplierRequestAllowed('https://gw.hanatour.com/x?productNo=111108842', 'fetch')).toThrow(SupplierRequestBlockedError)
      expect(() => assertSupplierRequestAllowed('b2c-api.modetour.com', 'fetch')).toThrow(SupplierRequestBlockedError)
      await expect(fetch('https://b2c-api.modetour.com/Package/GetScheduleList?productNo=114825777')).rejects.toBeInstanceOf(SupplierRequestBlockedError)
      // node:https 도 같은 판정(가짜 연결, 네트워크 0)
      const req = https.request({ hostname: 'b2c-api.modetour.com', path: '/Package/GetScheduleList?productNo=111108842', createConnection: () => new PassThrough() as never })
      req.on('error', () => undefined)
      req.destroy()
      expect(() => https.request({ hostname: 'b2c-api.modetour.com', path: '/Package/GetScheduleList?productNo=1', createConnection: () => new PassThrough() as never })).toThrow(SupplierRequestBlockedError)
    })
    expect(() => assertSupplierRequestAllowed(CMX6_URL, 'fetch')).toThrow(SupplierRequestBlockedError)
  })
})

describe('1회성 예외 — 재수집 틱 연결(가짜 DB·가짜 네트워크, 공급사 요청 0)', () => {
  type Row = { supplierKey: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }
  function fakeDb(requestKeys: string[]) {
    const rows = new Map<string, Row>(requestKeys.map((k) => [k, { supplierKey: k, lastStartedAt: new Date(), lastFinishedAt: null }]))
    return {
      rows,
      db: {
        scraperSupplierState: {
          findUnique: async ({ where }: { where: { supplierKey: string } }) => rows.get(where.supplierKey) ?? null,
          create: async ({ data }: { data: { supplierKey: string; lastStartedAt: Date } }) => {
            rows.set(data.supplierKey, { supplierKey: data.supplierKey, lastStartedAt: data.lastStartedAt, lastFinishedAt: null })
          },
          update: async ({ where, data }: { where: { supplierKey: string }; data: { lastFinishedAt: Date } }) => {
            rows.get(where.supplierKey)!.lastFinishedAt = data.lastFinishedAt
          },
        },
      } as never,
    }
  }
  /** 관문을 거친 뒤 가짜 응답(실제 소켓 없음) — 운영에서 전역 fetch(관문)가 하는 일과 같은 순서 */
  function gatedMockFetch(sent: string[]) {
    return (async (input: Parameters<typeof fetch>[0]) => {
      const u = String(input instanceof Request ? input.url : input)
      assertSupplierRequestAllowed(u, 'fetch')
      sent.push(u)
      return new Response('{"result":{}}', { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
  }
  function ops(puts: string[], prices: string[]): (n: () => number) => ModetourContentOps {
    return (httpCalls) => ({
      now: () => new Date('2026-12-12T16:52:00Z'),
      productState: async () => 'pending',
      collectContent: async (t) => {
        const no = t.originUrl.split('/').pop()
        const r = await globalThis.fetch(`https://b2c-api.modetour.com/Package/GetScheduleList?productNo=${no}`)
        return { originUrl: t.originUrl, detail: {}, schedule: await r.json(), packageInfo: {}, keyPoint: {}, optionalTours: [], shopping: [], flightRoutes: [] }
      },
      pickPricePids: async () => (prices.push('pids'), ['1']),
      fetchCalendar: async () => (prices.push('calendar'), {}),
      fetchPidDetail: async () => (prices.push('detail'), {}),
      putPrivateJson: async (k) => void puts.push(k),
      httpCalls,
    })
  }

  it('cmx6 키: 예외 문맥에서 1건만 받아 비공개 저장, 가격 단계 0, DB 는 실행 행만', async () => {
    const sent: string[] = []
    const puts: string[] = []
    const prices: string[] = []
    const { db, rows } = fakeDb([RECOLLECT_1212_MODETOUR_CMX6.requestKey])
    const r = await tickRecollect1207ModetourContent(db, ops(puts, prices), { fetchImpl: gatedMockFetch(sent), sleep: async () => undefined, random: () => 0 }, RECOLLECT_1212_MODETOUR_CMX6)
    expect(r.ran).toBe(true)
    if (!r.ran) return
    expect(r.report.counts.saved).toBe(1)
    expect(r.report.jobsPlanned).toBe(1)
    expect(r.report.dbProductWrites).toBe(0)
    expect(r.report.priceCheck).toBeNull()
    expect(prices).toEqual([])
    expect(sent).toEqual([CMX6_URL])
    expect(puts.some((k) => k.startsWith('modetour/SWZQ18KE77'))).toBe(true)
    expect([...rows.keys()].sort()).toEqual([RECOLLECT_1212_MODETOUR_CMX6.requestKey, RECOLLECT_1212_MODETOUR_CMX6.runKey].sort())
    expect(rows.get(RECOLLECT_1212_MODETOUR_CMX6.runKey)?.lastFinishedAt).toBeInstanceOf(Date)
  })

  it('다른 재수집 키(1207 content3): 문맥이 없어 요청 전에 막힘 — 보낸 요청 0', async () => {
    const sent: string[] = []
    const { db } = fakeDb([RECOLLECT_1207_MODETOUR_CONTENT.requestKey])
    const r = await tickRecollect1207ModetourContent(db, ops([], []), { fetchImpl: gatedMockFetch(sent), sleep: async () => undefined, random: () => 0 }, RECOLLECT_1207_MODETOUR_CONTENT)
    expect(r.ran).toBe(true)
    if (!r.ran) return
    expect(sent).toEqual([])
    expect(r.report.counts.saved).toBe(0)
    // 첫 요청에서 관문 오류 → 재수집 가드가 즉시 정지(나머지 4건·가격 단계는 보내지 않음)
    expect(r.report.counts).toMatchObject({ stopped: 1, not_run: 4 })
    expect(r.report.stop?.detail).toMatchObject({ name: 'SupplierRequestBlockedError' })
    expect(r.report.priceCheck?.status).toBe('not_run')
  })
})

// ── freeze: 관문을 거치지 않는 길이 생기지 않게 ──
const ROOT = process.cwd()
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const rel = join(dir, name)
    const st = statSync(join(ROOT, rel))
    if (st.isDirectory()) walk(rel, out)
    else if (/\.(ts|tsx|mts|cts|mjs|cjs|js)$/.test(name)) out.push(rel)
  }
  return out
}
const SRC = [...walk('lib'), ...walk('app'), ...walk('scripts'), 'instrumentation.ts'].filter((f) => !/\.test\.|__fixtures__/.test(f))
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8')
const HOST_RE = /modetour\.(?:com|co\.kr)|hanatour\.com|ybtour\.co\.kr|verygoodtour\.com|lottetour\.com|kyowontour\.com|naeiltour\.co\.kr|hanjintravel\.com/
const SUPPLIER_LIB_RE =
  /from ['"](?:@\/lib\/|(?:\.\.\/)+lib\/)(?:register|modetour|hanatour|ybtour|verygoodtour|lottetour|kyowontour|hanjintour|naeiltour|parse2|register-facts|price-window|supplier|scraper|[\w-]*collect|[\w-]*sweep)/

describe('freeze — 관문 우회 금지', () => {
  it('02:00 정기 창 문맥은 02:00 cron 진입점에서만 연다', () => {
    const callers = SRC.filter((f) => f !== 'lib/supplier-request-gate.ts' && read(f).includes('runInSupplierRegularJob('))
    expect(callers).toEqual(['lib/instrumentation-price-window-0200-cron.ts'])
    expect(read('lib/instrumentation-price-window-0200-cron.ts')).toContain(
      "runInSupplierRegularJob('price-window-0200', () => runPriceWindow(prisma))",
    )
  })

  it('1회성 예외 문맥은 모두투어 재수집 트리거 한 곳에서, cmx6 키일 때만 연다', () => {
    const callers = SRC.filter((f) => f !== 'lib/supplier-request-gate.ts' && read(f).includes('runInApprovedOneOffSupplierJob('))
    expect(callers).toEqual(['lib/parse2/recollect/trigger-1207-modetour-content.ts'])
    expect(read(callers[0]!)).toContain('run.runId === RECOLLECT_1212_MODETOUR_CMX6_ID ? await runInApprovedOneOffSupplierJob(run, go) : await go()')
  })

  it('관문 설치: instrumentation(서버·worker 맨 앞)·스크립트 공통 env 로더·vitest setup', () => {
    const inst = read('instrumentation.ts')
    const nodeBlock = inst.indexOf("if (process.env.NEXT_RUNTIME === 'nodejs') {")
    const gateAt = inst.indexOf('installSupplierRequestGate()')
    expect(nodeBlock).toBeGreaterThan(-1)
    expect(gateAt).toBeGreaterThan(nodeBlock)
    expect(inst.indexOf('await import(', inst.indexOf("import('@/lib/supplier-request-gate')") + 1)).toBeGreaterThan(gateAt)
    const loader = read('scripts/load-env-for-scripts.ts')
    expect(loader.indexOf("import '../lib/supplier-request-gate'")).toBeGreaterThan(-1)
    expect(loader.indexOf("import '../lib/supplier-request-gate'")).toBeLessThan(loader.indexOf("from 'fs'"))
    expect(read('vitest.config.ts')).toContain("setupFiles: ['lib/supplier-request-gate.vitest-setup.ts']")
  })

  it('공급사 코드를 쓰는 스크립트는 모두 관문을 먼저 불러온다(직접 또는 load-env-for-scripts)', () => {
    const missing = SRC.filter((f) => f.startsWith('scripts/') && /\.(ts|mts|cts)$/.test(f))
      .filter((f) => {
        const s = read(f)
        return (HOST_RE.test(s) || SUPPLIER_LIB_RE.test(s)) && !s.includes('load-env-for-scripts') && !s.includes('supplier-request-gate')
      })
    expect(missing).toEqual([])
  })

  it('전역 fetch·node:http(s) 를 거치지 않는 저수준 길(undici 직접·net/tls 소켓·curl/wget)로 공급사를 부르지 않는다', () => {
    const bypass = SRC.filter((f) => {
      const s = read(f)
      const lowLevel = /from ['"](?:undici|node:net|net|node:tls|tls)['"]|require\(['"](?:undici|net|tls)['"]\)/.test(s)
      const shellHttp = /\b(?:curl|wget)\b[^\n]*(?:modetour|hanatour|ybtour|verygoodtour|lottetour|kyowontour|naeiltour|hanjintravel)/.test(s)
      return (lowLevel && HOST_RE.test(s)) || shellHttp
    })
    expect(bypass).toEqual([])
  })

  it('실제 브라우저를 여는 곳은 관문 확인을 먼저 한다', () => {
    const launches = SRC.filter((f) => /chromium\.launch\(|firefox\.launch\(|webkit\.launch\(|puppeteer\.launch\(|launchPersistentContext\(/.test(read(f)))
    expect(launches.length).toBeGreaterThan(0)
    for (const f of launches) expect(read(f), f).toContain('assertSupplierRequestAllowed(')
  })
})
