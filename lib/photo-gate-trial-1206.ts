/**
 * 넣기 전 등록 게이트 시험 판정(사장님 2026-12-06 12:30~12:32 '자동힐로 교정해서 등록되게하라').
 * 자동 채움·자가 힐이 고른 사진을 그 칸에 넣었다고 가정하고 등록 게이트(evaluateRegistrationPhotos)를 그대로 돌려,
 * 게이트가 그 칸을 다시 막는 사진은 넣지 않는다. 게이트 기준은 바꾸지 않는다(같은 함수를 부를 뿐).
 * 해상도·용량은 저장 단계(evaluateStoredPhotoSize)가 따로 본다 — 여기서는 측정값이 없어 제외한다.
 * REGRESSION-FREEZE[pending-heal-gate-trial-1206]: 힐·채움 후보는 게이트와 같은 판정으로 미리 거른다(넣은 뒤 다시 불일치로 막히던 칸) — manifest
 */
import { PublicPhotoUsage } from '@/lib/photo-autofill-gate'
import { evaluateRegistrationPhotos, type RegistrationPhotoBlock } from '@/lib/register-photo-registration-gate'
import { applyDayPhotoReplacement, type ReplacementPhoto } from '@/lib/photo-slot-apply'

const SIZE_REASONS = new Set(['photo_not_measured', 'photo_low_res', 'photo_over_bytes'])

/** 일차 칸에 photo 를 넣었을 때 게이트가 그 일차에 남기는 차단(크기 제외). 빈 배열이면 통과. */
export function dayPhotoGateTrial(input: {
  productId: string
  destinationTerms: readonly string[]
  schedule: string | null
  day: number
  photo: ReplacementPhoto
}): RegistrationPhotoBlock[] {
  const applied = applyDayPhotoReplacement(input.schedule, input.day, input.photo, 'heal', { overrideManual: true })
  if ('error' in applied) return [{ kind: 'day', day: input.day, reason: 'photo_sight_mismatch', detail: `trial_${applied.error}` }]
  const r = evaluateRegistrationPhotos({
    productId: input.productId,
    destinationTerms: input.destinationTerms,
    cover: null,
    schedule: applied.schedule,
    usage: new PublicPhotoUsage(),
    probes: {},
  })
  return r.blocks.filter((b) => b.kind === 'day' && b.day === input.day && !SIZE_REASONS.has(b.reason))
}

/** 대표 칸에 photo 를 넣었을 때 게이트가 대표에 남기는 차단(크기 제외). */
export function coverPhotoGateTrial(input: {
  productId: string
  destinationTerms: readonly string[]
  placeLabel: string | null
  photo: ReplacementPhoto
}): RegistrationPhotoBlock[] {
  const r = evaluateRegistrationPhotos({
    productId: input.productId,
    destinationTerms: input.destinationTerms,
    cover: { url: input.photo.url, externalId: input.photo.externalId ?? null, originalLink: input.photo.originalLink, source: input.photo.source, placeLabel: input.placeLabel },
    schedule: null,
    usage: new PublicPhotoUsage(),
    probes: {},
  })
  return r.blocks.filter((b) => b.kind === 'cover' && !SIZE_REASONS.has(b.reason))
}
