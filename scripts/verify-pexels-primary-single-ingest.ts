/**
 * REGRESSION-FREEZE[pexels-primary-single-ingest]:
 * 대표 이미지 PATCH는 PhotoPool internalize 1회만 — 같은 CDN으로 rehostPexelsProductHeroIfNeeded 재호출 금지.
 */
import fs from 'fs'
import path from 'path'

const ROOT = process.cwd()
const patchRoute = path.join(ROOT, 'app/api/admin/products/[id]/route.ts')
const photoPool = path.join(ROOT, 'lib/photo-pool.ts')
const searchRoute = path.join(ROOT, 'app/api/admin/pexels/search/route.ts')
const pending = path.join(ROOT, 'app/admin/pending/components/AdminPendingDetailPanel.tsx')

function mustInclude(file: string, needles: string[]) {
  const text = fs.readFileSync(file, 'utf8')
  for (const n of needles) {
    if (!text.includes(n)) {
      console.error(`[fail] ${path.relative(ROOT, file)} missing: ${n}`)
      process.exit(1)
    }
  }
}

function mustNotInclude(file: string, needles: string[]) {
  const text = fs.readFileSync(file, 'utf8')
  for (const n of needles) {
    if (text.includes(n)) {
      console.error(`[fail] ${path.relative(ROOT, file)} must not include: ${n}`)
      process.exit(1)
    }
  }
}

mustInclude(patchRoute, [
  'REGRESSION-FREEZE[pexels-primary-single-ingest]',
  'internalizeProductCoverImageUrl',
  'PhotoPool internalize only',
])
mustNotInclude(patchRoute, ['rehostPexelsProductHeroIfNeeded'])

mustInclude(photoPool, [
  'REGRESSION-FREEZE[pexels-primary-single-ingest]',
  'findPhotoPoolBySourcePhotoId',
])

// 사장님 2026-12-11 15:00 "Pexels는 계속 꺼 두고": 검색 라우트는 외부 요청 없는 disabled 응답만(보관 규칙은 호출이 없어져 삭제)
mustInclude(searchRoute, [
  'REGRESSION-FREEZE[pexels-off-1211]',
  'PEXELS_ADMIN_SEARCH_DISABLED_MESSAGE',
  'status: 503',
])
mustNotInclude(searchRoute, ["from 'pexels'", 'createClient(', 'fetch(', 'PEXELS_API_KEY'])

mustInclude(pending, [
  'REGRESSION-FREEZE[pexels-primary-single-ingest]',
  'firstPoiNamesFromItinerary',
  'use loaded itinerary',
])

console.log('[ok] verify-pexels-primary-single-ingest')
