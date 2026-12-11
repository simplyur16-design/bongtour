import { isPexelsPaused } from '@/lib/pexels-pause'
import { sharedPhotoApiGate, type PhotoApiGate } from '@/lib/photo-api-gate'
const PEXELS_API = 'https://api.pexels.com/v1/search'

/**
 * Pexels API로 검색해 고화질 이미지 1장 URL 반환. API 키 없으면 null.
 */
export async function fetchOnePhotoUrl(
  keyword: string,
  apiKey: string | undefined,
  deps: { capGate?: PhotoApiGate } = {},
): Promise<string | null> {
  if (isPexelsPaused()) return null
  if (!apiKey?.trim() || !keyword?.trim()) return null
  // REGRESSION-FREEZE[pexels-cap-1211]: Pexels 시간 100·하루 500 횟수 상한 — manifest
  if (!(await (deps.capGate ?? sharedPhotoApiGate()).countCall('pexels')).ok) return null
  try {
    const res = await fetch(
      `${PEXELS_API}?query=${encodeURIComponent(keyword)}&per_page=1&orientation=landscape`,
      {
        headers: { Authorization: apiKey },
        /** Next 15 기본 비캐시 대응 — 동일 검색어 Rate limit·비용 완화 */
        next: { revalidate: 86400 },
      }
    )
    if (!res.ok) return null
    const data = (await res.json()) as {
      photos?: Array<{ src?: { large?: string; original?: string } }>
    }
    const photo = data.photos?.[0]
    return photo?.src?.original ?? photo?.src?.large ?? null
  } catch {
    return null
  }
}
