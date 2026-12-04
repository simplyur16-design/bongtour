/**
 * 영문 명소 검색어(photo-slot-query-1204)로 받은 Pixabay 후보 중 쓸 사진 고르기.
 * 1) pixabayCandidateMatchesSight: 검색한 명소가 후보 글(제목·태그·주소)에 있어야 한다(도시명만 같으면 거절).
 * 2) evaluateAutofillCandidate: 공개 사진 자동 채움과 같은 관문(사람 주제·무관 주제·글자/지도·다른 장소 등). 틀린 사진보다 빈칸.
 */
import { evaluateAutofillCandidate, PublicPhotoUsage, type AutofillCandidate } from '@/lib/photo-autofill-gate'
import { sightProfile } from '@/lib/photo-autofill-sight'

import { pixabayCandidateMatchesSight } from '@/lib/register-gate-v2-heal'
import { isCrossCitySingleWord, type SlotSearchQuery } from '@/lib/photo-slot-query-1204'
import { candidatePhotoMeta, normalizePixabaySourceId, photoCountryConflictsPrimaryDay, photoMetaHasOffDayCity } from '@/lib/photo-slot-country-1204'

/** 열차·역·공항·버스 사진은 장소 사진이 아니다(예: 장사 일차에 '고속열차 역' 사진). 명소 이름에 그 낱말이 있으면 허용. */
const TRANSPORT_SUBJECT_RE = /\b(?:railway|train|trains|station|airport|airplane|aircraft|subway|metro|bus|buses|tram|locomotive)\b/i

export function pickPixabayForSlotQuery(
  rows: readonly AutofillCandidate[],
  attempt: SlotSearchQuery,
  ctx: { productId: string; slotText: string; primaryPlace?: string; usedSourceIds?: Iterable<string> },
): { pick: AutofillCandidate | null; rejected: Record<string, number> } {
  const prof = sightProfile(attempt.sight)
  const rejected: Record<string, number> = {}
  if (isCrossCitySingleWord(attempt.sight)) return { pick: null, rejected: { cross_city_single_word: rows.length } }
  const used = new Set(
    [...(ctx.usedSourceIds ?? [])].map((id) => normalizePixabaySourceId(id)).filter((id): id is string => !!id),
  )
  for (const c of rows) {
    const srcId = normalizePixabaySourceId(c.id)
    if (srcId && used.has(srcId)) {
      rejected.duplicate_source = (rejected.duplicate_source ?? 0) + 1
      continue
    }
    const meta = candidatePhotoMeta(c)
    if (ctx.primaryPlace && photoCountryConflictsPrimaryDay(ctx.primaryPlace, meta)) {
      rejected.country_mismatch = (rejected.country_mismatch ?? 0) + 1
      continue
    }
    // 허용 도시는 제목 앞자리+이번 검색 명소만(오염된 동선에 있는 다른 나라 도시는 넣지 않음).
    if (photoMetaHasOffDayCity([ctx.primaryPlace ?? '', attempt.sight].join(' '), meta)) {
      rejected.off_day_city = (rejected.off_day_city ?? 0) + 1
      continue
    }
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
