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
  runInSupplierRegularJob,
} from '@/lib/supplier-request-gate'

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

  it('승인 안 된 작업 이름으로 문맥을 열 수 없음(1회성 허용 목록은 비어 있음)', () => {
    expect(SUPPLIER_APPROVED_ONE_OFF_JOBS).toEqual([])
    expect(() => runInSupplierRegularJob('trigger-1207-modetour-content', async () => 1)).toThrow(/supplier job not allowed/)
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
