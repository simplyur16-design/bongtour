/**
 * REGRESSION-FREEZE[public-no-external-photo-1211]: 페이지 열 때(공개 page·route) 외부 사진 API 호출 0 —
 * 사장님 2026-12-11 15:00 원문 "페이지 열 때는 안 부르게 고쳐". 실제 네트워크 0.
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LUXURY_FALLBACK_IMAGE_URL } from '@/lib/image-fallback'

const ROOT = path.resolve(__dirname, '..')
/** 외부 사진 검색을 하는 모듈(공개 화면에서 닿으면 안 됨) */
const PHOTO_SEARCH_MODULES = new Set([
  'lib/pixabay-service.ts',
  'lib/pixabay-product-photo.ts',
  'lib/photo-autofill-openverse.ts',
  'lib/photo-autofill-cc0.ts',
  'lib/photo-api-gate.ts',
])
const IMPORT_RE = /(?:from\s+|import\(\s*|require\(\s*)['"]([^'"]+)['"]/g
const EXT = ['.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.tsx']

function resolveSpec(from: string, spec: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = spec.slice(2)
  else if (spec.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec))
  else return null
  for (const c of [...EXT.map((e) => base + e), base]) {
    const abs = path.join(ROOT, c)
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return c
  }
  return null
}
const depCache = new Map<string, string[]>()
function deps(rel: string): string[] {
  const have = depCache.get(rel)
  if (have) return have
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const out: string[] = []
  for (const m of src.matchAll(IMPORT_RE)) {
    const r = resolveSpec(rel, m[1]!)
    if (r) out.push(r)
  }
  depCache.set(rel, out)
  return out
}
function publicEntries(): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`
      if (e.isDirectory()) walk(rel)
      else if (/(^|\/)(page|layout|route|loading|error|not-found|template)\.(tsx?|js)$/.test(rel)) out.push(rel)
    }
  }
  walk('app')
  return out.filter((f) => !/^app\/(admin|api\/admin|api\/cron|api\/internal)\//.test(f))
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
  vi.doUnmock('@/lib/prisma')
})

describe('public-no-external-photo-1211: 공개 page·route 는 사진 검색 모듈에 닿지 않는다', () => {
  it('관리자 인증 라우트 말고는 import 그래프에 사진 검색 모듈 0', () => {
    const entries = publicEntries()
    expect(entries.length).toBeGreaterThan(50)
    const reach: string[] = []
    for (const entry of entries) {
      const seen = new Set([entry])
      const stack: Array<{ f: string; via: string[] }> = [{ f: entry, via: [entry] }]
      while (stack.length) {
        const { f, via } = stack.pop()!
        if (PHOTO_SEARCH_MODULES.has(f)) {
          reach.push(via.join(' -> '))
          break
        }
        for (const d of deps(f)) if (!seen.has(d)) (seen.add(d), stack.push({ f: d, via: [...via, d] }))
      }
    }
    // 관리자 인증(requireAdmin)을 먼저 하는 라우트만 허용 — 그마저 web 프로세스라 관문이 not_worker 로 거절한다
    const nonAdmin = reach.filter((r) => !fs.readFileSync(path.join(ROOT, r.split(' -> ')[0]!), 'utf8').includes('await requireAdmin('))
    expect(nonAdmin).toEqual([])
  })
  it('gallery·featured 라우트는 Pexels·사진 검색을 불러오지 않는다', () => {
    for (const rel of ['app/api/gallery/route.ts', 'app/api/featured/route.ts']) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8')
      expect(src, rel).toContain('REGRESSION-FREEZE[public-no-external-photo-1211]')
      expect(src, rel).not.toMatch(/pexels-service|getPexelsImage|pixabay|openverse|photo-autofill|photo-api-gate/i)
    }
  })
})

describe('public-no-external-photo-1211: 사진 없는 상품도 fetch 0·기본 이미지', () => {
  const noPhotoProduct = {
    id: 'p1',
    slug: 'p1',
    title: '테스트 상품',
    localDepartureTag: null,
    departureAirportLabel: null,
    originSource: 'test',
    bgImageSource: null,
    bgImageIsGenerated: false,
    primaryDestination: '파리',
    destinationRaw: '파리',
    destination: '파리',
    country: '프랑스',
    countryKey: 'FR',
    cityKey: null,
    countryTags: [],
    primaryRegion: null,
    themeTags: null,
    displayCategory: null,
    includedText: null,
    publicImageHeroSeoLine: null,
    publicImageHeroSeoKeywordsJson: null,
    bgImageUrl: null,
    schedule: null,
    counselingNotes: null,
    prices: [{ date: new Date('2099-01-10T00:00:00Z'), adult: 1000000 }],
    itineraries: [],
  }
  function mockPrisma() {
    vi.doMock('@/lib/prisma', () => ({
      prisma: {
        product: {
          findMany: vi.fn(async () => [noPhotoProduct]),
          findFirst: vi.fn(async () => noPhotoProduct),
          count: vi.fn(async () => 1),
        },
      },
    }))
  }

  it('GET /api/featured', async () => {
    mockPrisma()
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'))
    const { GET } = await import('@/app/api/featured/route')
    const res = await GET()
    const body = (await res.json()) as { coverImageUrl?: string }
    expect(body.coverImageUrl).toBe(LUXURY_FALLBACK_IMAGE_URL)
    expect(f).not.toHaveBeenCalled()
  })
  it('GET /api/gallery', async () => {
    mockPrisma()
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'))
    const { GET } = await import('@/app/api/gallery/route')
    const res = await GET(new Request('http://localhost/api/gallery?page=1&limit=6'))
    const body = (await res.json()) as { items?: Array<{ coverImageUrl: string }>; products?: Array<{ coverImageUrl: string }> }
    const rows = body.items ?? []
    expect(rows.length).toBe(1)
    expect(f).not.toHaveBeenCalled()
    for (const r of rows) expect(r.coverImageUrl).toBe(LUXURY_FALLBACK_IMAGE_URL)
  })
})
