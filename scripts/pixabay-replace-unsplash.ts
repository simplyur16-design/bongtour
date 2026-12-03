/**
 * Unsplash·다른 나라 사진 칸을 Pixabay 사진으로 바꿀 후보를 만든다 — DRY-RUN 전용(상품·DB 쓰기 없음).
 *
 * 켜는 법(기본 꺼짐): BONGTOUR_PIXABAY_REPLACE=1 필요. 없으면 아무것도 안 하고 종료(코드 0).
 * 실행(bongtour-worker, Railway 일회성 명령):
 *   BONGTOUR_PIXABAY_REPLACE=1 npx tsx scripts/pixabay-replace-unsplash.ts [--out /tmp/pixabay-replace-report.json] [--no-api] [--max-api 150]
 * 순서: 1) PhotoPool 의 Pixabay 사진(우리 저장소에 이미 있음) 2) 없으면 Pixabay API(PIXABAY_API_KEY, 로그·파일에 키 출력 안 함).
 * API 는 lib/pixabay-product-photo.ts 의 단일 호출 지점만 쓴다: 1.5초 간격(분당 ≤40), 429·Retry-After 존중, 24시간 캐시(파일).
 * 출력: 칸마다 {product, slot, old URL, new URL(풀 저장본 또는 Pixabay 다운로드 주소), pixabay id, tags, tier}. 로그에도 한 줄 JSON 으로 남긴다.
 * 적용은 이 스크립트가 하지 않는다 — 문과장 검수 후 별도 SQL/단계(풀 업로드 후)로.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import {
  PIXABAY_CACHE_TTL_MS,
  findPixabayPhotosForProduct,
  placeTerms,
  type PixabayRawHit,
  type PixabaySearchCache,
} from '@/lib/pixabay-product-photo'
import { matchPoolForSlot, type PoolRow } from '@/lib/pixabay-pool-match'

type Target = { product_id: string; slug: string | null; destination: string | null; country: string | null; field: string; day: number | null; reason: string; keyword: string | null; old_url: string | null }
type Result = {
  product_id: string; slug: string | null; slot: string; reason: string; old_url: string | null
  new_url: string | null; pixabay_id: string | null; pixabay_page: string | null; tags: string | null
  tier: 'A_keyword' | 'B_city' | 'API' | 'NONE'; note?: string
}

function arg(n: string): string | null { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] ?? null : null }

class FileCache implements PixabaySearchCache {
  private m: Record<string, { at: number; hits: PixabayRawHit[] }> = {}
  constructor(private file: string) { if (existsSync(file)) { try { this.m = JSON.parse(readFileSync(file, 'utf8')) } catch { this.m = {} } } }
  async get(k: string, now: number) { const e = this.m[k]; return e && now - e.at < PIXABAY_CACHE_TTL_MS ? e.hits : null }
  async set(k: string, hits: PixabayRawHit[], now: number) { this.m[k] = { at: now, hits }; writeFileSync(this.file, JSON.stringify(this.m)) }
}

async function main() {
  if (process.env.BONGTOUR_PIXABAY_REPLACE !== '1') {
    console.log('pixabay-replace-unsplash: BONGTOUR_PIXABAY_REPLACE!=1 → 아무것도 하지 않음')
    return
  }
  const out = arg('--out') ?? path.join(tmpdir(), 'pixabay-replace-report.json')
  const useApi = !process.argv.includes('--no-api')
  const maxApi = Number(arg('--max-api') ?? 150)
  const targets: Target[] = JSON.parse(readFileSync(path.join(process.cwd(), 'scripts/data/pixabay-replace-targets-1203.json'), 'utf8'))
  const prisma = new PrismaClient()
  try {
    // 읽기 전용
    const pool = (await prisma.photoPool.findMany({
      where: { OR: [{ source: { contains: 'ixabay', mode: 'insensitive' } }, { filePath: { contains: 'Pixabay' } }] },
      select: { id: true, cityName: true, attractionName: true, source: true, filePath: true, photographer: true, sourceUrl: true },
    })) as PoolRow[]
    console.log(JSON.stringify({ kind: 'pixabay-replace', poolRows: pool.length, targets: targets.length, useApi }))
    const cache = new FileCache(path.join(tmpdir(), 'pixabay-replace-cache.json'))
    const usedByProduct = new Map<string, Set<string>>()
    const results: Result[] = []
    let apiCalls = 0
    for (const t of targets) {
      const slot = t.field === 'bgImageUrl' ? 'bg' : `day${t.day}`
      const countryKey = placeTerms({ cityKo: t.destination, countryKo: t.country }).country
      const used = usedByProduct.get(t.product_id) ?? new Set<string>()
      usedByProduct.set(t.product_id, used)
      const base = { product_id: t.product_id, slug: t.slug, slot, reason: t.reason, old_url: t.old_url }
      const m = matchPoolForSlot(pool, { keyword: t.keyword, destination: t.destination, countryKey, excludePoolIds: used })
      let r: Result
      if (m && m.tier === 'A_keyword') {
        used.add(m.row.id)
        r = { ...base, new_url: m.row.filePath, pixabay_id: m.pixabayId, pixabay_page: m.row.sourceUrl, tags: m.tags, tier: 'A_keyword' }
      } else if (useApi && apiCalls < maxApi && (t.keyword || t.destination)) {
        // API 폴백: 장소 일치 규칙을 통과한 것만. 통과 0개면 NONE → 기본 이미지.
        const en = t.keyword && /[A-Za-z]{4}/.test(t.keyword) ? t.keyword : null
        apiCalls++
        const got = await findPixabayPhotosForProduct(
          { cityKo: t.destination, countryKo: t.country, queryEn: en ? `${en}` : null, landmarksEn: en ? [en] : [] },
          1,
          { cache },
        )
        const g = got[0]
        r = g
          ? { ...base, new_url: g.downloadUrl, pixabay_id: g.record.providerPhotoId, pixabay_page: g.record.pageUrl, tags: g.record.tags.join(', '), tier: 'API', note: '풀에 내려받아 저장해야 함(핫링크 금지)' }
          : { ...base, new_url: null, pixabay_id: null, pixabay_page: null, tags: null, tier: 'NONE', note: m ? `도시만 일치(B_city) 검토용: ${m.row.filePath}` : 'API 통과 0 → 기본 이미지' }
      } else {
        r = { ...base, new_url: null, pixabay_id: null, pixabay_page: null, tags: null, tier: 'NONE', note: m ? `도시만 일치(B_city) 검토용: ${m.row.filePath}` : useApi ? 'API 상한 또는 검색어 없음' : 'no-api' }
      }
      results.push(r)
      console.log(JSON.stringify({ kind: 'pixabay-replace-slot', ...r }))
    }
    writeFileSync(out, JSON.stringify(results, null, 1))
    const tally = results.reduce<Record<string, number>>((a, r) => ((a[r.tier] = (a[r.tier] ?? 0) + 1), a), {})
    console.log(JSON.stringify({ kind: 'pixabay-replace-done', out, tally, apiCalls, wrote: 'report-file-only' }))
  } finally {
    await prisma.$disconnect()
  }
}
main().catch((e) => { console.error('pixabay-replace-unsplash failed:', e instanceof Error ? e.name : 'Error'); process.exit(1) })
