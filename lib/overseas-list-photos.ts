/**
 * 목록 대표사진 후보 — 상품에 이미 저장된 사진(대표 bgImageUrl + 일차 사진)과 저장된 장소 메타(봉실장 12/12 20:57).
 * 외부·공급사 요청 0, 새 사진 0. #313(전체 검사)·#314(목록 서버)가 같은 내용으로 쓴다.
 */
/** source: 사진을 받아 온 원본 페이지 주소(Pixabay·Pexels 페이지 이름 = 그 사진 자체의 제목·꼬리표, 위키 파일 이름). 사진 내용 증거로 쓴다. */
export type StoredListPhoto = { url: string; meta: string | null; hash?: string | null; source?: string | null; /** 저장 출처 기록에 AI 생성 표시(Gemini 등)가 있음 — 목록 대표사진으로 쓰지 않는다 */ ai?: boolean }
import { isAiMarkerText, isAiPhotoUrl } from '@/lib/overseas-list-card-checks'

/** 우리 저장소(NCloud bongtour 버킷) 사진만 후보 — 공급사 주소 사진은 쓰지 않는다(PHOTO-RULES) */
export const STORED_PHOTO_PREFIX = 'https://kr.object.ncloudstorage.com/bongtour/'
const ours = (u: string) => u.startsWith(STORED_PHOTO_PREFIX)

export function storedPhotosOfProduct(p: { bgImageUrl?: string | null; bgImageSourceUrl?: string | null; bgImageSource?: string | null; bgImageSourceType?: string | null; bgImagePhotographer?: string | null; schedule?: string | null }): StoredListPhoto[] {
  const out: StoredListPhoto[] = []
  const bg = String(p.bgImageUrl ?? '').trim()
  if (bg && ours(bg)) out.push({ url: bg, meta: null, source: String(p.bgImageSourceUrl ?? '').trim() || null, ...([p.bgImageSource, p.bgImageSourceType, p.bgImagePhotographer].some(isAiMarkerText) || isAiPhotoUrl(bg) ? { ai: true } : {}) })
  let days: unknown = null
  try { days = p.schedule ? JSON.parse(p.schedule) : null } catch { days = null }
  if (Array.isArray(days)) {
    for (const d of days as Record<string, unknown>[]) {
      const str = (k: string) => (typeof d?.[k] === 'string' ? (d[k] as string).trim() : '')
      const m1 = [str('imageKeyword'), str('imageCityName'), str('imagePlaceName'), str('imageDisplayName')].filter(Boolean).join(' · ') || null
      const m2 = [str('imageKeyword2'), str('imageDisplayName2')].filter(Boolean).join(' · ') || null
      const src = d?.imageSource && typeof d.imageSource === 'object' ? (d.imageSource as Record<string, unknown>) : null
      const s1 = str('imageSourcePageUrl') || (typeof src?.originalLink === 'string' ? src.originalLink.trim() : '') || null
      // 저장 출처 기록(imageSource.source·photographer·provider, imagePhotographer, imageSourceType, imageCandidateOrigin)에 AI 표시가 있으면 ai
      const rec = [src?.source, src?.photographer, src?.provider, src?.license, d?.imagePhotographer, d?.imageSourceType, d?.imageCandidateOrigin, d?.imageSelectionMode]
      const ai1 = rec.some(isAiMarkerText) || isAiPhotoUrl(str('imageUrl'))
      const ai2 = rec.some(isAiMarkerText) || isAiPhotoUrl(str('imageUrl2'))
      if (ours(str('imageUrl'))) out.push({ url: str('imageUrl'), meta: m1, source: s1, ...(ai1 ? { ai: true } : {}) })
      if (ours(str('imageUrl2'))) out.push({ url: str('imageUrl2'), meta: m2, source: str('imageSourcePageUrl2') || null, ...(ai2 ? { ai: true } : {}) })
    }
  }
  return out
}
