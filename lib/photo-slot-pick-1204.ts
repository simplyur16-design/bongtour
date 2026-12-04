/**
 * 영문 명소 검색어(photo-slot-query-1204)로 받은 Pixabay 후보 중 쓸 사진 고르기.
 * 1) pixabayCandidateMatchesSight: 검색한 명소가 후보 글(제목·태그·주소)에 있어야 한다(도시명만 같으면 거절).
 * 2) evaluateAutofillCandidate: 공개 사진 자동 채움과 같은 관문(사람 주제·무관 주제·글자/지도·다른 장소 등). 틀린 사진보다 빈칸.
 */
import { evaluateAutofillCandidate, PublicPhotoUsage, type AutofillCandidate } from '@/lib/photo-autofill-gate'
import { sightProfile } from '@/lib/photo-autofill-sight'

import { pixabayCandidateMatchesSight } from '@/lib/register-gate-v2-heal'
import { isCrossCitySingleWord, type SlotSearchQuery } from '@/lib/photo-slot-query-1204'

/** 열차·역·공항·버스 사진은 장소 사진이 아니다(예: 장사 일차에 '고속열차 역' 사진). 명소 이름에 그 낱말이 있으면 허용. */
const TRANSPORT_SUBJECT_RE = /\b(?:railway|train|trains|station|airport|airplane|aircraft|subway|metro|bus|buses|tram|locomotive)\b/i

export function pickPixabayForSlotQuery(
  rows: readonly AutofillCandidate[],
  attempt: SlotSearchQuery,
  ctx: { productId: string; slotText: string },
): { pick: AutofillCandidate | null; rejected: Record<string, number> } {
  const prof = sightProfile(attempt.sight)
  const rejected: Record<string, number> = {}
  if (isCrossCitySingleWord(attempt.sight)) return { pick: null, rejected: { cross_city_single_word: rows.length } }
  for (const c of rows) {
    if (!pixabayCandidateMatchesSight(c, attempt.sight, ctx.slotText)) {
      rejected.sight_text = (rejected.sight_text ?? 0) + 1
      continue
    }
    const metaText = [c.title, c.altText, ...(c.tags ?? [])].join(' ')
    if (TRANSPORT_SUBJECT_RE.test(metaText) && !TRANSPORT_SUBJECT_RE.test(attempt.sight)) {
      rejected.transport_subject = (rejected.transport_subject ?? 0) + 1
      continue
    }
    const v = evaluateAutofillCandidate({ candidate: c, sight: prof, cityTerms: attempt.cityTerms, slotText: ctx.slotText, slotKind: 'day', productId: ctx.productId, usage: new PublicPhotoUsage() })
    if (!v.ok) {
      for (const r of v.reasons) rejected[r] = (rejected[r] ?? 0) + 1
      continue
    }
    return { pick: c, rejected }
  }
  return { pick: null, rejected }
}
