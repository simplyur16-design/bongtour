/**
 * REGRESSION-FREEZE[pexels-off-1211]: Pexels 는 2026-12-21 00:00 KST 까지 일시중지, 그 뒤 자동 해제(사장님 12/03 19:53 일시중지,
 * 12/11 18:33 정정 "픽셀을 왜 영구로 꺼? 21일부터 다시 사용할수있는데?") — 날짜 일시중지 동작 + Pexels API 호출 위치 정적 검사.
 * 사진 검색 공통 관문(Pixabay·Openverse·Wikimedia) 정적 검사는 사장님 2026-12-11 15:00 원문 그대로. 실제 네트워크 0.
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { testPhotoApiGate } from '@/lib/photo-api-gate-testing'
import { isPexelsPaused, PEXELS_PAUSED_UNTIL_MS } from '@/lib/pexels-pause'
import { pexelsSearch, resetPexelsSearchCacheForTest } from '@/lib/pexels-service'
import { PexelsCallGuard } from '@/lib/register-photo-stock-rate-guard'
import { fetchOnePhotoUrl } from '@/lib/pexels'
import { PHOTO_API_HOSTS } from '@/lib/photo-api-gate'

const ROOT = path.resolve(__dirname, '..')
const SCAN_DIRS = ['app', 'lib', 'scripts', 'components', 'hooks', 'prisma', 'deploy', 'src']
const SCAN_FILES = ['middleware.ts', 'instrumentation.ts', 'instrumentation-node.ts', 'next.config.js', 'next.config.mjs', 'next.config.ts']
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/

function walk(dir: string, out: string[]): void {
  if (!fs.existsSync(dir)) return
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (CODE.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) && !/\.spec\.(ts|tsx)$/.test(e.name)) out.push(p)
  }
}
function codeFiles(): Array<{ rel: string; text: string }> {
  const files: string[] = []
  for (const d of SCAN_DIRS) walk(path.join(ROOT, d), files)
  for (const f of SCAN_FILES) if (fs.existsSync(path.join(ROOT, f))) files.push(path.join(ROOT, f))
  return files.map((f) => ({ rel: path.relative(ROOT, f).split(path.sep).join('/'), text: fs.readFileSync(f, 'utf8') }))
}
/** 주석을 뺀 코드(문자열은 그대로) — 설명 주석의 주소는 호출이 아니다 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
}

const ALL = codeFiles()

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  resetPexelsSearchCacheForTest()
})

const BEFORE = Date.parse('2026-12-20T23:59:59+09:00')
const AFTER = Date.parse('2026-12-21T00:00:01+09:00')
const okPexels = () => new Response(JSON.stringify({ photos: [] }), { status: 200, headers: { 'content-type': 'application/json' } })

describe('pexels-off-1211: 2026-12-21 00:00 KST 까지 일시중지, 그 뒤 자동 해제(영구 끔 아님)', () => {
  it('해제 시각은 2026-12-21 00:00 KST', () => {
    expect(PEXELS_PAUSED_UNTIL_MS).toBe(Date.parse('2026-12-21T00:00:00+09:00'))
    expect(isPexelsPaused(Date.parse('2026-12-11T18:00:00+09:00'))).toBe(true)
    expect(isPexelsPaused(BEFORE)).toBe(true)
    expect(isPexelsPaused(PEXELS_PAUSED_UNTIL_MS)).toBe(false)
    expect(isPexelsPaused(AFTER)).toBe(false)
    expect(isPexelsPaused(Date.parse('2030-01-01T00:00:00+09:00'))).toBe(false)
  })
  it('운영 시계로 12/21 전에는 키가 있어도 검색이 fetch 를 부르지 않는다', async () => {
    vi.stubEnv('VITEST', '')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(BEFORE)
    const f = vi.fn(async () => okPexels())
    expect(isPexelsPaused()).toBe(true)
    expect(await pexelsSearch({ query: 'Eiffel Tower', per_page: 5 }, { capGate: testPhotoApiGate(), fetchImpl: f as never, apiKey: 'test-key-not-real', guard: new PexelsCallGuard() })).toEqual({ error: 'pexels_stopped' })
    expect(await fetchOnePhotoUrl('Eiffel Tower', 'test-key-not-real')).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })
  it('운영 시계로 12/21 00:00 KST 뒤에는 자동으로 다시 검색한다(목 fetch 1번)', async () => {
    vi.stubEnv('VITEST', '')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(AFTER)
    const f = vi.fn(async () => okPexels())
    expect(isPexelsPaused()).toBe(false)
    const r = await pexelsSearch({ query: 'Eiffel Tower', per_page: 5 }, { capGate: testPhotoApiGate(), fetchImpl: f as never, apiKey: 'test-key-not-real', guard: new PexelsCallGuard() })
    expect(r).toEqual({ photos: [] })
    expect(f).toHaveBeenCalledTimes(1)
    expect(String((f.mock.calls[0] as unknown[])[0])).toContain('api.pexels.com/v1/search')
  })
  it('자동 해제가 코드에 남아 있다(영구 끔 상수 없음)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'lib/pexels-pause.ts'), 'utf8')
    expect(src).toContain("Date.parse('2026-12-21T00:00:00+09:00')")
    expect(src).not.toMatch(/PEXELS_DISABLED/)
  })
})

describe('pexels-off-1211: Pexels API 호출은 정해진 파일에만 있다', () => {
  /** 12/11 전과 같은 Pexels 호출 위치 — 모두 isPexelsPaused 날짜 일시중지를 먼저 본다 */
  const PEXELS_CALLERS = new Set(['lib/pexels-service.ts', 'lib/pexels.ts', 'app/api/admin/pexels/search/route.ts', 'scripts/image-batch-city-research.ts'])
  it('api.pexels.com 주소·pexels 패키지 import 는 이 파일들 밖에 없다', () => {
    const hits: string[] = []
    for (const { rel, text } of ALL) {
      if (PEXELS_CALLERS.has(rel)) continue
      const code = stripComments(text)
      if (/api\.pexels\.com/i.test(code)) hits.push(`${rel}: api.pexels.com`)
      if (/^\s*(import|export)\b[^\n]*\bfrom\s+['"]pexels['"]|(^|[^'"\w])require\(\s*['"]pexels['"]\s*\)|(^|[^'"\w])import\(\s*['"]pexels['"]\s*\)/m.test(code)) hits.push(`${rel}: pexels package`)
    }
    expect(hits).toEqual([])
  })
  it('호출 파일은 모두 12/21 일시중지를 먼저 본다', () => {
    for (const rel of PEXELS_CALLERS) {
      const code = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
      expect(code, rel).toMatch(/isPexelsPaused\(\)|Date\.parse\('2026-12-21T00:00:00\+09:00'\)/)
    }
  })
})

describe('photo-api-gate-1211: Pixabay·Openverse·Wikimedia 검색 API 는 관문 밖에서 직접 부르지 않는다', () => {
  const API_URL: Record<string, RegExp> = {
    pixabay: /pixabay\.com\/api\/(?!docs)/,
    openverse: /api\.openverse\.org\/v1\//,
    wikimedia: /commons\.wikimedia\.org\/w\/api\.php/,
  }
  /** 관문을 쓰는 출처 파일(이 밖에서는 검색 API 주소가 나오면 실패) */
  const GATED = new Set(['lib/pixabay-service.ts', 'lib/pixabay-product-photo.ts', 'lib/photo-autofill-openverse.ts', 'lib/photo-autofill-cc0.ts'])

  it('관문 호스트 목록이 세 API 를 다 덮는다', () => {
    expect(Object.keys(PHOTO_API_HOSTS).sort()).toEqual(['openverse', 'pixabay', 'wikimedia'])
  })
  it('검색 API 주소는 관문 출처 파일에만 있다', () => {
    const hits: string[] = []
    for (const { rel, text } of ALL) {
      const code = stripComments(text)
      for (const [api, re] of Object.entries(API_URL)) if (re.test(code) && !GATED.has(rel)) hits.push(`${rel}: ${api}`)
    }
    expect(hits).toEqual([])
  })
  it('관문 출처 파일은 fetch 를 직접 부르지 않고 gate.fetchJson 만 쓴다(재시도 루프 없음)', () => {
    for (const rel of GATED) {
      const code = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
      expect(code, rel).toContain('gate.fetchJson(')
      expect(code.replace(/typeof fetch/g, '').replace(/fetchImpl: typeof fetch = fetch/g, ''), rel).not.toMatch(/(^|[^.\w])fetch\(|fetchImpl\(|\bf\(/)
      expect(code, rel).not.toMatch(/for\s*\(\s*let\s+attempt|retry\s*<|retries\s*[<>]=?|maxRetries/i)
    }
  })
})
