/**
 * REGRESSION-FREEZE[public-place-label-geo-consistent]: 공개 상세 목적지 나라 ↔ 상품 국가 대조 — manifest
 *
 * 사장님 2026-12-01 18:21 「https://bongtour.com/products/pkg-lt-0076 왜 이게 프랑스 7박 10일일까?」
 * 상세 큰 제목(히어로 짧은 제목)·정보 줄 목적지·사진 위 문구는 viewProduct.primaryDestination / destination /
 * heroImageSeoKeywordOverlay 에서 나온다. DB 목적지가 상품 국가(태그·countryKey)와 모순인 나라(프랑스)면
 * 화면 출력 직전에 국가 데이터로 교정한다(단일 국가=국가명, 다국가=좁은 권역 — PR204 기준).
 * 목적지가 넓은 권역(유럽 등)뿐이면 같은 PR204 규칙으로 교정한다(pkg-yb-0175 정보 줄 「EEP1260 · 유럽 · 9일」, 봉실장 12/01 18:41 추가).
 *
 * - 저장 payload(publicDetailPayloadJson) 캐시에도 같은 교정이 걸리도록 get-or-build 반환 직전에 적용한다.
 * - DB 값·Product.title·가격·스키마는 바꾸지 않는다. 국가 데이터가 없으면 아무것도 바꾸지 않는다.
 */
import type { ProductPublicDetailRenderModel } from '@/lib/product-public-detail/types'
import {
  resolveGeoContradictedPlaceLabel,
  resolvePublicRegionPlaceLabel,
  type PublicRegionPlaceGeo,
} from '@/lib/public-region-place-label'

type AnyRec = Record<string, unknown>

/** 상세 로드 행(slim/full)에서 국가 대조용 값만 */
export function detailPlaceGeoFromRow(row: unknown): PublicRegionPlaceGeo | null {
  if (!row || typeof row !== 'object') return null
  const r = row as AnyRec
  const tags = Array.isArray(r.countryTags)
    ? (r.countryTags as AnyRec[]).map((t) => (typeof t?.countryKey === 'string' ? t.countryKey : null))
    : null
  const countryKey = typeof r.countryKey === 'string' ? r.countryKey : null
  if (!countryKey && !(tags && tags.some(Boolean))) return null
  return {
    title: typeof r.title === 'string' ? r.title : null,
    country: typeof r.country === 'string' ? r.country : null,
    countryKey,
    countryTagKeys: tags,
  }
}

/** 「프랑스 · 비즈니스 · …」 첫 토큰이 모순 라벨이면 교정 라벨로 (나머지 토큰은 그대로) */
function fixOverlayHead(overlay: string, from: string, to: string): string {
  const parts = overlay.split(' · ')
  if (parts[0]?.trim() !== from) return overlay
  parts[0] = to
  const seen = new Set<string>()
  return parts.filter((p) => {
    const t = p.trim()
    if (!t || seen.has(t)) return false
    seen.add(t)
    return true
  }).join(' · ')
}

export function applyGeoConsistentPlaceLabelsToDetailModel(
  model: ProductPublicDetailRenderModel,
  geo: PublicRegionPlaceGeo | null,
): ProductPublicDetailRenderModel {
  if (!model || typeof model !== 'object' || !geo) return model
  const vp0 = model.viewProduct as unknown as AnyRec
  if (!vp0 || typeof vp0 !== 'object') return model
  const g: PublicRegionPlaceGeo = {
    ...geo,
    title: geo.title ?? (typeof vp0.title === 'string' ? vp0.title : null),
  }
  let vp: AnyRec | null = null
  const replaced: Array<[string, string]> = []
  for (const k of ['primaryDestination', 'destination'] as const) {
    const v = vp0[k]
    if (typeof v !== 'string' || !v.trim()) continue
    // (1) 나라 모순 교정 → (2) 권역 라벨(유럽 등)은 PR204 규칙(단일 국가=국가, 다국가=좁은 권역)
    const fixed = resolveGeoContradictedPlaceLabel(v, g) || resolvePublicRegionPlaceLabel(v, g)
    // 공백만 다른 결과(줄바꿈 정리 등)는 교정으로 보지 않는다 — 원값 유지
    if (fixed && fixed.replace(/\s+/g, ' ').trim() !== v.replace(/\s+/g, ' ').trim()) {
      vp ??= { ...vp0 }
      vp[k] = fixed
      replaced.push([v.trim(), fixed])
    }
  }
  if (!vp) return model
  const overlay = vp0.heroImageSeoKeywordOverlay
  if (typeof overlay === 'string' && overlay.trim()) {
    let o = overlay
    for (const [from, to] of replaced) o = fixOverlayHead(o, from, to)
    if (o !== overlay) vp.heroImageSeoKeywordOverlay = o
  }
  let next: AnyRec = { ...(model as unknown as AnyRec), viewProduct: vp }
  // JSON-LD 설명 「… (프랑스)의 일정·출발 정보…」(buildPublicProductDescription 형식)
  const seo0 = (model as unknown as AnyRec).seo as AnyRec | undefined
  const desc = seo0?.productDescription
  if (seo0 && typeof desc === 'string') {
    let d = desc
    for (const [from, to] of replaced) d = d.split(` (${from})의 일정`).join(` (${to})의 일정`)
    if (d !== desc) next = { ...next, seo: { ...seo0, productDescription: d } }
  }
  return next as unknown as ProductPublicDetailRenderModel
}
