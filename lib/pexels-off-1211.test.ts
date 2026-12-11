/**
 * REGRESSION-FREEZE[pexels-off-1211]: 사장님 2026-12-11 15:00 원문 "Pexels는 계속 꺼 두고, 남은 사진 호출은 한 관문에 모아
 * 간격·하루 상한 걸고 페이지 열 때는 안 부르게 고쳐" — 코드 전체 정적 검사 + 끔 스텁 동작. 실제 네트워크 0.
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isPexelsPaused, PEXELS_DISABLED } from '@/lib/pexels-pause'
import { pexelsSearch, fetchPexelsPhotoObject, getPexelsImage, searchPexelsHeroCandidates } from '@/lib/pexels-service'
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

afterEach(() => vi.restoreAllMocks())

describe('pexels-off-1211: 끔은 영구(자동 해제 없음)', () => {
  it('어느 시각이든 꺼져 있다(옛 12/21 해제 시각 이후도)', () => {
    expect(PEXELS_DISABLED).toBe(true)
    for (const t of [Date.parse('2026-12-21T00:00:01+09:00'), Date.parse('2030-01-01T00:00:00Z'), Date.now()]) expect(isPexelsPaused(t)).toBe(true)
    const src = fs.readFileSync(path.join(ROOT, 'lib/pexels-pause.ts'), 'utf8')
    expect(src).not.toMatch(/2026-12-21/)
    expect(src).not.toMatch(/Date\.parse|process\.env/)
  })
  it('검색 함수들은 키가 있어도 fetch 를 부르지 않는다', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'))
    vi.stubEnv('PEXELS_API_KEY', 'test-key-not-real')
    expect(await pexelsSearch({ query: 'Eiffel Tower', per_page: 5 })).toEqual({ error: 'pexels_disabled' })
    expect(await pexelsSearch({ query: 'x', per_page: 5 }, { fetchImpl: f as never, apiKey: 'k' })).toEqual({ error: 'pexels_disabled' })
    await fetchPexelsPhotoObject('Eiffel Tower')
    await getPexelsImage('Eiffel Tower')
    await searchPexelsHeroCandidates('Eiffel Tower' as never, 3 as never).catch(() => null)
    expect(await fetchOnePhotoUrl('Eiffel Tower', 'k')).toBeNull()
    expect(f).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
})

describe('pexels-off-1211: 코드 어디에도 Pexels API 호출 경로가 없다', () => {
  it('api.pexels.com 주소·pexels 패키지 import/require 0', () => {
    const hits: string[] = []
    for (const { rel, text } of ALL) {
      const code = stripComments(text)
      if (/api\.pexels\.com/i.test(code)) hits.push(`${rel}: api.pexels.com`)
      if (/^\s*(import|export)\b[^\n]*\bfrom\s+['"]pexels['"]|(^|[^'"\w])require\(\s*['"]pexels['"]\s*\)|(^|[^'"\w])import\(\s*['"]pexels['"]\s*\)/m.test(code)) hits.push(`${rel}: pexels package`)
      if (/Authorization['"]?\s*:\s*[^,}\n]*PEXELS_API_KEY/.test(code)) hits.push(`${rel}: PEXELS key header`)
    }
    expect(hits).toEqual([])
  })
  it('관리자 수동 검색 라우트는 외부 요청 없이 disabled', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/api/admin/pexels/search/route.ts'), 'utf8')
    expect(src).toContain('PEXELS_ADMIN_SEARCH_DISABLED_MESSAGE')
    expect(src).toContain('status: 503')
    expect(stripComments(src)).not.toMatch(/fetch\(|createClient\(|pexelsSearch\(|PEXELS_API_KEY/)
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
