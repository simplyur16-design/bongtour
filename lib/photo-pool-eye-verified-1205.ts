/**
 * 이미 가진 풀 사진 중 원본 페이지 주소(sourceUrl)·사진 id 가 비어 있는 행(PhotoPool pexels 3,135행 등).
 * 사장님 2026-12-05 22:47 "누가 원본페이지가 없는 사진을 쓰지않는다고 누가정했니?" — 가진 사진은 원본 주소가 비어도 후보로 쓴다.
 * 다만 이런 행은 풀 이름표(attractionName)만 있고 이름표가 틀린 행이 실제로 있다(예: 'Uzu-no-michi' 로 저장된 사진이 교토 야사카 탑).
 * 그래서 명소 일치는 사람이 눈으로 확인한 행만 여기에 올리고, 판정 글은 풀 이름표가 아니라 눈으로 확인한 장소 글을 쓴다.
 * 새 행은 같은 방식(사진을 직접 보고 장소 확인)으로 이 표에만 더한다. 표에 없는 원본 주소 없는 행은 기존대로 후보에서 뺀다.
 * REGRESSION-FREEZE[pool-eye-verified-1205]: 원본 주소 없는 풀 행은 눈 확인 표에 있는 것만 후보(이름표 신뢰 금지 유지) — manifest
 */
import { poolCandidateEvidence, type PoolEvidenceRow } from '@/lib/photo-pool-evidence-1122'

/** PhotoPool.id → 눈으로 확인한 장소(영어 명소명). 확인일 2026-12-05 KST(오대리, 사진을 직접 보고 확인). */
export const POOL_EYE_VERIFIED_1205: Readonly<Record<string, string>> = {
  // Kawasan Falls(세부): 청록 폭포 웅덩이, 안전 로프·부표
  cmpw67ur1000oaojc7dfgkfdq: 'kawasan falls cebu',
  // 장가계 대협곡 유리다리: 협곡을 가로지르는 긴 유리다리
  cmr4yb4rv01randf8acvx652r: 'zhangjiajie grand canyon glass bridge',
  // Nha Trang 해변(백사장·바다·시가지가 보이는 해변 사진만). 사람이 주인공인 사진·차량 사진은 올리지 않음
  cmp8ph3z702u23t9y07fn6gd9: 'nha trang beach',
  cmp8pijwt02ue3t9ys1p0sfhe: 'nha trang beach',
  cmr4xo3tu00r7ndf8h5va9qnb: 'nha trang beach',
  cmr4xoesh00rgndf872tvks2s: 'nha trang beach',
  cmrjf8m3w02mjcw8hq6hyhqku: 'nha trang beach',
}

/**
 * 눈으로 보니 사람이 주인공이거나 장소가 다른 사진 — 원본 주소 slug 가 있어도 가진 사진 재사용에서 뺀다(Pexels 사진 id).
 * 관문의 사람 판정은 '무리'를 풍경 속 작은 사람으로 보고 허용하므로(photo-autofill-gate.ts) 일광욕하는 사람이 가운데인 사진은 글로 못 거른다.
 */
export const EYE_REJECTED_PEXELS_IDS_1205: Readonly<Record<string, string>> = {
  '32856473': 'crowded beach scene with sunbathers in Nha Trang — 사람(누워 있는 사람)이 주인공',
}

export function isEyeRejectedPhoto(p: { sourceUrl?: string | null; externalId?: string | null }): boolean {
  const ids = Object.keys(EYE_REJECTED_PEXELS_IDS_1205)
  const ext = String(p.externalId ?? '').trim()
  const url = String(p.sourceUrl ?? '')
  return ids.some((id) => ext === id || new RegExp(`-${id}/?$`).test(url))
}

export function poolEyeVerifiedText(id: string | null | undefined): string | null {
  const k = String(id ?? '').trim()
  return k && Object.prototype.hasOwnProperty.call(POOL_EYE_VERIFIED_1205, k) ? POOL_EYE_VERIFIED_1205[k]! : null
}

/**
 * 풀 행 → 관문에 넘길 설명. 원본 주소 slug 가 있으면 그것, 없으면 눈 확인 표의 장소 글. 둘 다 없으면 null(후보에서 뺌).
 * eyeVerified=true 면 원본 주소 없이 눈 확인으로 들어온 행.
 */
export function poolRowEvidence(row: PoolEvidenceRow & { id?: string | null }): { evidence: string; eyeVerified: boolean } | null {
  if (isEyeRejectedPhoto({ sourceUrl: row.sourceUrl })) return null
  const slug = poolCandidateEvidence(row)
  if (slug) return { evidence: slug, eyeVerified: false }
  const eye = poolEyeVerifiedText(row.id)
  return eye ? { evidence: eye, eyeVerified: true } : null
}
