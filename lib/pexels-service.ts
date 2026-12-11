import { isPexelsPaused } from '@/lib/pexels-pause'
import { LUXURY_FALLBACK_IMAGE_URL } from '@/lib/image-fallback'
import { withPexelsRealisticQuery } from '@/lib/image-style'
import { pickPexelsCoverIngestUrl } from '@/lib/cover-image-quality'
import { sharedPexelsCallGuard, type PexelsCallGuard } from '@/lib/register-photo-stock-rate-guard'

export { pickPexelsCoverIngestUrl } from '@/lib/cover-image-quality'

/** 같은 검색어 결과 보관 시간(옛 값 유지 — 호출이 없으므로 쓰이지 않음) */
export const PEXELS_RESULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000
export const PEXELS_RESULT_CACHE_MAX = 2000

type PexelsSearchParams = { query: string; per_page: number; orientation?: 'landscape' }
export type PexelsSearchResult = { photos: PexelsApiPhoto[]; cached?: boolean } | { error: string }

/** 테스트용(호환): 보관할 것이 없다 */
export function resetPexelsSearchCacheForTest(): void {}

/**
 * Pexels 검색 — 영구 끔 스텁 (사장님 2026-12-11 15:00 "Pexels는 계속 꺼 두고").
 * REGRESSION-FREEZE[pexels-off-1211]: 네트워크 요청 없음·키 읽지 않음·항상 { error: 'pexels_disabled' } — manifest
 * 예전 단일 관문(24시간 보관·3.5초·403/429 멈춤, pexels-quota-1128·pexels-stop-persist-1128)은 호출 자체가 없어져 지웠다.
 * 부르는 쪽(자동 채움·관리자 사진넣기·일차 히어로·갤러리 등)은 실패 경로(기본 사진·다음 출처·빈칸)로 간다.
 */
export async function pexelsSearch(
  _params: PexelsSearchParams,
  _deps: { spaced?: boolean; guard?: PexelsCallGuard; fetchImpl?: typeof fetch; now?: () => number; apiKey?: string } = {},
): Promise<PexelsSearchResult | null> {
  return { error: 'pexels_disabled' }
}

/** 검색 실패 시 null 대신 럭셔리 파노라마 fallback 반환. 빈 칸/깨진 이미지 금지 */
function withFallback(url: string | null): string {
  return url ?? LUXURY_FALLBACK_IMAGE_URL
}

/** Phase 2: 비창조적 실사 출처 객체. orientation=landscape 적용 */
export type PexelsPhotoObject = {
  url: string
  source: 'Pexels'
  photographer: string
  originalLink: string
  /** Pexels photo id — 중복 제거용 */
  externalId?: string
}

const FALLBACK_OBJECT: PexelsPhotoObject = {
  url: LUXURY_FALLBACK_IMAGE_URL,
  source: 'Pexels',
  photographer: 'Pexels',
  originalLink: 'https://www.pexels.com',
}

/** Pexels가 fallback URL을 반환했는지 (검색 실패). 이 경우 제미나이 fallback 시도 */
export function isPexelsFallbackUrl(url: string): boolean {
  return !url || url === LUXURY_FALLBACK_IMAGE_URL
}

type PexelsApiPhoto = {
  id: number
  width?: number
  height?: number
  src?: { original?: string; large2x?: string; large?: string; medium?: string }
  photographer?: string
  photographer_url?: string
  url?: string
  alt?: string
}

/** 일차 히어로용: 한 쿼리에서 여러 장(메타 포함). 실패 시 빈 배열 */
export type PexelsHeroCandidateMeta = {
  pexelsId: number
  imageUrl: string
  photographer: string
  width: number
  height: number
  originalLink: string
  queryUsed: string
  /** Pexels alt — 동물 거북이 등 오매칭 거절용 */
  altText?: string
  /** Pexels avg_color(#rrggbb) — 흑백 힌트 */
  avgColor?: string | null
}

/** 오류 문구에서 403·429 를 읽는다(키·본문은 남기지 않음) */
export function pexelsErrorStopStatus(err: unknown): 403 | 429 | null {
  const msg = String(err instanceof Error ? err.message : err ?? '')
  if (/\b429\b|too many requests|rate\s*limit/i.test(msg)) return 429
  if (/\b403\b|forbidden/i.test(msg)) return 403
  return null
}

/**
 * 일차 히어로 전용: 검색어는 `buildHeroPexelsQuerySet`에서 이미 장소·도시·국가로 조합함.
 * `travel landscape photorealistic` 접미사는 오히려 무관한 스톡을 끌어와 넣지 않는다.
 */

/**
 * 등록 일정 imageKeyword — Pexels에 실제 사진이 1장 이상 있는지 (fallback URL 금지).
 * REGRESSION-FREEZE[register-pre-photo-pexels-keyword-must-hit]: 0건이면 false — manifest
 */
// REGRESSION-FREEZE[register-pre-photo-pexels-keyword-must-hit]: place-photo samples not mere count — manifest
export async function pexelsKeywordHasPhotos(keyword: string): Promise<boolean> {
  const {
    resolvePexelsImageKeywordForSearch,
    evaluatePexelsKeywordPlacePhotoSamples,
    imageKeywordHasPlaceIdentity,
  } = await import('@/lib/pexels-keyword-place-photo-hit')
  const query = resolvePexelsImageKeywordForSearch(keyword)
  if (!query) return false
  if (!imageKeywordHasPlaceIdentity(query)) return false
  // Pexels 영구 끔(12/11): 확인할 수 없을 뿐 '사진 없음'이 아니다 — 키워드를 지우지 않게 true(호출 0)
  if (isPexelsPaused()) return true
  if (!process.env.PEXELS_API_KEY?.trim()) return false
  try {
    const result = await pexelsSearch({ query, per_page: 5, orientation: 'landscape' }, { spaced: true })
    if (!result) return false
    if ('error' in result) {
      // 연타·쿼터·멈춤 — miss로 비우면 정상 장소 키워드가 통째로 증발함
      if (result.error === 'pexels_stopped' || pexelsErrorStopStatus(result.error)) {
        console.warn('[pexelsKeywordHasPhotos] rate-limited — keep keyword', query.slice(0, 80))
        return true
      }
      return false
    }
    if (result.photos.length < 1) {
      return evaluatePexelsKeywordPlacePhotoSamples(query, []).ok
    }
    const samples = result.photos
      .map((p) => {
        const url = pickPexelsCoverIngestUrl(p.src)
        if (!url || isPexelsFallbackUrl(url)) return null
        return { alt: p.alt ?? '', url: p.url ?? url }
      })
      .filter((x): x is { alt: string; url: string } => Boolean(x))
    return evaluatePexelsKeywordPlacePhotoSamples(query, samples).ok
  } catch (err) {
    const msg = String(err ?? '')
    // 연타·쿼터 — miss로 비우면 정상 장소 키워드가 통째로 증발함
    if (/too many requests|429|rate\s*limit/i.test(msg)) {
      console.warn('[pexelsKeywordHasPhotos] rate-limited — keep keyword', query.slice(0, 80))
      return true
    }
    console.error('[pexelsKeywordHasPhotos]', query.slice(0, 80), err)
    return false
  }
}

export async function searchPexelsHeroCandidates(
  keyword: string,
  perPage: number,
  queryUsed: string,
  deps: { guard?: PexelsCallGuard } = {}
): Promise<PexelsHeroCandidateMeta[]> {
  const query = keyword.trim()
  const take = Math.min(Math.max(perPage, 1), 15)
  // 사장님 11/01: Pexels 호출 사이 3.5초 이상, 403·429 면 멈춤(재시도 없음)
  const guard = deps.guard ?? sharedPexelsCallGuard()
  try {
    const result = await pexelsSearch({ query, per_page: take, orientation: 'landscape' }, { spaced: true, guard })
    if (!result) return []
    if ('error' in result) {
      if (result.error === 'pexels_stopped') console.warn('[pexels] hero search skipped (stopped after 403/429/quota 0)')
      const st = pexelsErrorStopStatus(result.error)
      if (st) guard.onStatus(st)
      return []
    }
    if (result.photos.length === 0) return []
    const out: PexelsHeroCandidateMeta[] = []
    for (const p of result.photos) {
      const url = pickPexelsCoverIngestUrl(p.src)
      if (!url || isPexelsFallbackUrl(url)) continue
      out.push({
        pexelsId: p.id,
        imageUrl: url,
        photographer: p.photographer?.trim() || 'Pexels',
        width: typeof p.width === 'number' ? p.width : 0,
        height: typeof p.height === 'number' ? p.height : 0,
        originalLink: p.url?.trim() || 'https://www.pexels.com',
        queryUsed,
        altText: typeof p.alt === 'string' ? p.alt : undefined,
        avgColor: (() => {
          const v = (p as unknown as { avg_color?: unknown }).avg_color
          return typeof v === 'string' ? v : null
        })(),
      })
    }
    return out
  } catch (err) {
    const st = pexelsErrorStopStatus(err)
    if (st) guard.onStatus(st)
    console.error('Pexels hero search error:', err)
    return []
  }
}

function photoToObject(photo: PexelsApiPhoto): PexelsPhotoObject {
  const url = pickPexelsCoverIngestUrl(photo.src) || null
  const pageUrl = photo.url?.trim() || 'https://www.pexels.com'
  return {
    url: withFallback(url),
    source: 'Pexels',
    photographer: photo.photographer?.trim() || 'Pexels',
    originalLink: pageUrl,
    externalId: String(photo.id),
  }
}

/** 검색어로 Pexels 호출 후 출처 포함 객체 반환. landscape + 실사 톤(image-style 공통) 적용. 실패 시 fallback 객체 반환 */
export async function fetchPexelsPhotoObject(keyword: string): Promise<PexelsPhotoObject> {
  const query = withPexelsRealisticQuery(keyword)
  try {
    const result = await pexelsSearch({ query, per_page: 1, orientation: 'landscape' }, { spaced: true })
    if (!result) return FALLBACK_OBJECT
    if ('photos' in result && result.photos.length > 0) {
      return photoToObject(result.photos[0]!)
    }
    return FALLBACK_OBJECT
  } catch (err) {
    console.error('Pexels Search Error:', err)
    return FALLBACK_OBJECT
  }
}

/**
 * 동일 검색어 결과 여러 장 중, isUsed 가 false 인 첫 사진.
 * 일정 슬롯 간·메인과 URL·출처 페이지·Pexels id 중복 완화.
 */
export async function fetchPexelsFirstUnusedPhoto(
  baseKeyword: string,
  isUsed: (p: PexelsPhotoObject) => boolean
): Promise<PexelsPhotoObject> {
  const query = withPexelsRealisticQuery(baseKeyword.trim())
  try {
    const result = await pexelsSearch({ query, per_page: 15, orientation: 'landscape' }, { spaced: true })
    if (!result) return FALLBACK_OBJECT
    if ('photos' in result && result.photos.length > 0) {
      for (const photo of result.photos) {
        const obj = photoToObject(photo)
        if (!isUsed(obj)) return obj
      }
    }
    return FALLBACK_OBJECT
  } catch (err) {
    console.error('Pexels Search Error:', err)
    return FALLBACK_OBJECT
  }
}

export async function fetchPexelsImage(keyword: string): Promise<string> {
  try {
    const response = await pexelsSearch({ query: keyword, per_page: 1, orientation: 'landscape' })
    if (!response) return LUXURY_FALLBACK_IMAGE_URL
    if ('photos' in response && response.photos.length > 0) {
      const photo = response.photos[0]!
      return withFallback(pickPexelsCoverIngestUrl(photo.src) || null)
    }
    return LUXURY_FALLBACK_IMAGE_URL
  } catch (error) {
    console.error('Pexels API Error:', error)
    return LUXURY_FALLBACK_IMAGE_URL
  }
}

/** 가로형(landscape) 고화질 1장. 실패 시 럭셔리 fallback 반환 (null 없음) */
export async function getPexelsImage(keyword: string): Promise<string> {
  try {
    // 공개 화면(갤러리·추천)용 — 같은 검색어는 보관 결과, 멈춤 중이면 바로 기본 사진
    const result = await pexelsSearch({ query: keyword, per_page: 1, orientation: 'landscape' })
    if (!result) return LUXURY_FALLBACK_IMAGE_URL
    if ('photos' in result && result.photos.length > 0) {
      return withFallback(pickPexelsCoverIngestUrl(result.photos[0]!.src) || null)
    }
    return LUXURY_FALLBACK_IMAGE_URL
  } catch (err) {
    console.error('Pexels Search Error:', err)
    return LUXURY_FALLBACK_IMAGE_URL
  }
}
