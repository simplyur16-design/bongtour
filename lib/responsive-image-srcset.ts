/**
 * Pexels `w=` 쿼리는 그 CDN이 리사이즈한다. 작성된 w보다 큰 후보는 만들지 않는다.
 * Ncloud·로컬 경로는 여기서 srcset을 만들지 않는다(가드·호스트 정책 유지).
 * REGRESSION-FREEZE[speed-home-responsive-images]: pexels widths only — manifest
 */
export function pexelsResponsiveSrcSet(src: string): string | null {
  let url: URL
  try {
    url = new URL(src.trim())
  } catch {
    return null
  }
  if (url.hostname !== 'images.pexels.com') return null
  const authored = Number(url.searchParams.get('w') || '')
  if (!Number.isFinite(authored) || authored < 640) return null
  const widths = [480, 768, 1200].filter((n) => n < authored)
  widths.push(authored)
  const unique = [...new Set(widths)].sort((a, b) => a - b)
  if (unique.length < 2) return null
  return unique
    .map((n) => {
      const next = new URL(url.toString())
      next.searchParams.set('w', String(n))
      return `${next.toString()} ${n}w`
    })
    .join(', ')
}

/**
 * 상품 상세 속도(사장님 2026-12-08 00:19 「사진올라오는 시간이 너무 느리고」) — Ncloud 저장 사진은 그대로 두고,
 * 보여 주는 크기만 Next 이미지 최적화 경로(/_next/image: avif·webp 협상, 원본보다 크게 늘리지 않음, 30일 캐시)로 맞춘다.
 * 화질은 q=90(원본 화질 유지 목적). 폭은 next.config images.deviceSizes·imageSizes 안의 값만.
 * REGRESSION-FREEZE[detail-speed-images-1208]: Ncloud 원본 불변·q90·허용 폭만 — manifest
 */
export const NCLOUD_DETAIL_SRCSET_WIDTHS = [256, 640, 828, 1200, 1920] as const
export const NCLOUD_DETAIL_SRCSET_QUALITY = 90

export function ncloudOptimizedSrcSet(src: string, widths: readonly number[] = NCLOUD_DETAIL_SRCSET_WIDTHS): string | null {
  let url: URL
  try {
    url = new URL(String(src ?? '').trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  const h = url.hostname.toLowerCase()
  if (!(h.endsWith('ncloudstorage.com') || h.endsWith('ncloud.com'))) return null
  const enc = encodeURIComponent(url.toString())
  return widths.map((w) => `/_next/image?url=${enc}&w=${w}&q=${NCLOUD_DETAIL_SRCSET_QUALITY} ${w}w`).join(', ')
}
