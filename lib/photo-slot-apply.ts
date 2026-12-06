/**
 * 사진 칸 교체(순수 함수). 일차 칸은 사진 관련 필드만 바꾼다 — title·description·routeText·가격·그 밖의 일정 글은 그대로.
 * 관리자가 고른 칸(imageManualSelected)은 바꾸지 않는다.
 * 교체 전 값은 되돌릴 수 있게 AssetUsageLog 노트(replaceNote)로 남긴다.
 * REGRESSION-FREEZE[photo-slot-apply]: 사진 칸만 교체·수동 칸 불변·되돌리기 기록 — manifest
 */
import { resolveProductBgImageFieldsFromPhoto } from '@/lib/product-image-source-attribution'

export type ReplacementPhoto = {
  url: string
  source: string
  photographer: string
  originalLink: string
  externalId?: string
  sight?: string
  matched?: string
  /**
   * 넣는 사진의 출처 메타(내부 기록, 화면 출처 표기 없음 — 사장님 2026-11-28 21:57·12/06 12:32).
   * 등록 게이트(storedSourceEvidenceText)는 저장된 title·tags 를 근거로 읽는다 — 후보 판정에 쓴 근거를 같이 저장해야
   * 다음 판정에서 원본 주소 slug 만 보고 다시 불일치로 막지 않는다.
   * REGRESSION-FREEZE[pending-heal-gate-trial-1206]: 힐 교체도 title·tags·license·query·filledAt·via 저장 — manifest
   */
  title?: string | null
  tags?: readonly string[] | null
  /** 후보 판정에 쓴 출처 설명(altText) — 게이트는 title 이 없으면 alt 를 근거로 읽는다 */
  alt?: string | null
  license?: string
  query?: string
  filledAt?: string
  via?: string
}

export type PreviousSlotValue = {
  imageUrl: string | null
  imageSource: Record<string, unknown> | null
  imagePhotographer: string | null
  imageSourcePageUrl: string | null
  imageCandidateOrigin: string | null
}

export const PHOTO_REPLACE_FIELDS = ['imageUrl', 'imageSource', 'imagePhotographer', 'imageSourcePageUrl', 'imageCandidateOrigin'] as const

export function applyDayPhotoReplacement(
  scheduleJson: string | null,
  day: number,
  photo: ReplacementPhoto,
  origin: 'heal' | 'nightly',
  opts?: { overrideManual?: boolean },
): { schedule: string; previous: PreviousSlotValue } | { error: 'no_schedule' | 'day_not_found' | 'manual_locked' } {
  if (!scheduleJson) return { error: 'no_schedule' }
  let rows: unknown
  try {
    rows = JSON.parse(scheduleJson)
  } catch {
    return { error: 'no_schedule' }
  }
  if (!Array.isArray(rows)) return { error: 'no_schedule' }
  const idx = rows.findIndex((r, i) => Math.floor(Number((r as Record<string, unknown>)?.day)) === day || (!Number.isFinite(Number((r as Record<string, unknown>)?.day)) && i + 1 === day))
  if (idx < 0) return { error: 'day_not_found' }
  const row = rows[idx] as Record<string, unknown>
  if (row.imageManualSelected === true && !opts?.overrideManual) return { error: 'manual_locked' }
  const prevSource = row.imageSource && typeof row.imageSource === 'object' ? (row.imageSource as Record<string, unknown>) : null
  const previous: PreviousSlotValue = {
    imageUrl: typeof row.imageUrl === 'string' ? row.imageUrl : null,
    imageSource: prevSource,
    imagePhotographer: typeof row.imagePhotographer === 'string' ? row.imagePhotographer : null,
    imageSourcePageUrl: typeof row.imageSourcePageUrl === 'string' ? row.imageSourcePageUrl : null,
    imageCandidateOrigin: typeof row.imageCandidateOrigin === 'string' ? row.imageCandidateOrigin : null,
  }
  const next = rows.map((r, i) =>
    i !== idx
      ? r
      : {
          ...(r as Record<string, unknown>),
          imageUrl: photo.url,
          imageSource: {
            source: photo.source,
            photographer: photo.photographer,
            originalLink: photo.originalLink,
            ...(photo.externalId ? { externalId: photo.externalId } : {}),
            cityMatch: 'meta',
            ...(photo.sight ? { sight: photo.sight } : {}),
            ...(photo.matched ? { sightMatch: photo.matched } : {}),
            ...(photo.title ? { title: photo.title } : {}),
            ...(photo.tags && photo.tags.length > 0 ? { tags: [...photo.tags] } : {}),
            ...(photo.alt ? { alt: photo.alt } : {}),
            ...(photo.license ? { license: photo.license } : {}),
            ...(photo.query ? { query: photo.query } : {}),
            ...(photo.filledAt ? { filledAt: photo.filledAt } : {}),
            ...(photo.via ? { via: photo.via } : {}),
          },
          imagePhotographer: photo.photographer,
          imageSourcePageUrl: photo.originalLink,
          imageCandidateOrigin: origin,
          // Wikimedia 등 쓰지 않는 출처를 관리자 선택 칸에서 바꿀 때만(photo-banned-source-1129) 수동 선택 표시를 내린다
          ...(opts?.overrideManual && (r as Record<string, unknown>).imageManualSelected === true ? { imageManualSelected: false } : {}),
          // 실사진 교체 — AI 생성 표시는 내린다(photo-replace-wrong-1128)
          ...('imageIsGenerated' in (r as Record<string, unknown>) ? { imageIsGenerated: false } : {}),
        },
  )
  return { schedule: JSON.stringify(next), previous }
}


/** 출국·귀국·공항만 칸의 사진을 비운다(행 삭제는 하지 않음). 수동 칸은 그대로. */
export function applyDayPhotoClear(
  scheduleJson: string | null,
  day: number,
  opts?: { overrideManual?: boolean },
): { schedule: string; previous: PreviousSlotValue } | { error: 'no_schedule' | 'day_not_found' | 'manual_locked' } {
  if (!scheduleJson) return { error: 'no_schedule' }
  let rows: unknown
  try {
    rows = JSON.parse(scheduleJson)
  } catch {
    return { error: 'no_schedule' }
  }
  if (!Array.isArray(rows)) return { error: 'no_schedule' }
  const idx = rows.findIndex((r, i) => Math.floor(Number((r as Record<string, unknown>)?.day)) === day || (!Number.isFinite(Number((r as Record<string, unknown>)?.day)) && i + 1 === day))
  if (idx < 0) return { error: 'day_not_found' }
  const row = rows[idx] as Record<string, unknown>
  if (row.imageManualSelected === true && !opts?.overrideManual) return { error: 'manual_locked' }
  const prevSource = row.imageSource && typeof row.imageSource === 'object' ? (row.imageSource as Record<string, unknown>) : null
  const previous: PreviousSlotValue = {
    imageUrl: typeof row.imageUrl === 'string' ? row.imageUrl : null,
    imageSource: prevSource,
    imagePhotographer: typeof row.imagePhotographer === 'string' ? row.imagePhotographer : null,
    imageSourcePageUrl: typeof row.imageSourcePageUrl === 'string' ? row.imageSourcePageUrl : null,
    imageCandidateOrigin: typeof row.imageCandidateOrigin === 'string' ? row.imageCandidateOrigin : null,
  }
  const next = rows.map((r, i) =>
    i !== idx
      ? r
      : {
          ...(r as Record<string, unknown>),
          imageUrl: '',
          imageSource: null,
          imagePhotographer: null,
          imageSourcePageUrl: null,
          imageCandidateOrigin: 'heal-clear',
          ...(opts?.overrideManual && (r as Record<string, unknown>).imageManualSelected === true ? { imageManualSelected: false } : {}),
          ...('imageIsGenerated' in (r as Record<string, unknown>) ? { imageIsGenerated: false } : {}),
        },
  )
  return { schedule: JSON.stringify(next), previous }
}

export type CoverPreviousValue = {
  bgImageUrl: string | null
  bgImageExternalId: string | null
  bgImageSource: string | null
  bgImagePhotographer: string | null
  bgImageSourceUrl: string | null
}

/** 대표 사진 칸만 바꾸는 갱신 값(다른 칸 없음) */
export function coverReplacementData(photo: ReplacementPhoto): Record<string, unknown> {
  // REGRESSION-FREEZE[photo-replace-wrong-1128]: 실사진으로 바꾸면 AI 생성 표시도 내린다(다음 실행 재교체 방지) — manifest
  return { bgImageUrl: photo.url, ...resolveProductBgImageFieldsFromPhoto(photo), bgImageIsGenerated: false }
}

/** 대표 사진 칸을 비우는 갱신 값(맞는 사진이 없을 때 틀린·쓰지 않는 출처 사진을 두지 않는다). 다른 칸은 건드리지 않는다. */
export function coverClearData(): Record<string, unknown> {
  return {
    bgImageUrl: null,
    bgImageSource: null,
    bgImageSourceType: null,
    bgImagePhotographer: null,
    bgImageSourceUrl: null,
    bgImageExternalId: null,
    bgImageStoragePath: null,
    bgImageStorageBucket: null,
    bgImageRehostSearchLabel: null,
    bgImagePlaceName: null,
    bgImageCityName: null,
    bgImageIsGenerated: false,
  }
}

export type ReplaceNote = {
  v: 1
  reason: string
  slot: 'day' | 'cover'
  origin: 'heal' | 'nightly'
  prev: Record<string, unknown>
}

/** AssetUsageLog.notes — 교체 전 값을 담아 되돌릴 수 있게 한다 */
export function replaceNote(input: { reason: string; slot: 'day' | 'cover'; origin: 'heal' | 'nightly'; prev: PreviousSlotValue | CoverPreviousValue }): string {
  const note: ReplaceNote = { v: 1, reason: input.reason, slot: input.slot, origin: input.origin, prev: input.prev as unknown as Record<string, unknown> }
  return `photo-replace:${JSON.stringify(note)}`
}

export function parseReplaceNote(note: string | null | undefined): ReplaceNote | null {
  if (!note || !note.startsWith('photo-replace:')) return null
  try {
    const v = JSON.parse(note.slice('photo-replace:'.length)) as ReplaceNote
    return v && v.v === 1 && v.prev && typeof v.prev === 'object' ? v : null
  } catch {
    return null
  }
}

/** 기록으로 되돌릴 때: 일차 칸 사진 필드를 교체 전 값으로 돌린 일정 JSON */
export function revertDayPhoto(scheduleJson: string, day: number, prev: PreviousSlotValue): string | null {
  let rows: unknown
  try {
    rows = JSON.parse(scheduleJson)
  } catch {
    return null
  }
  if (!Array.isArray(rows)) return null
  const idx = rows.findIndex((r) => Math.floor(Number((r as Record<string, unknown>)?.day)) === day)
  if (idx < 0) return null
  const next = rows.map((r, i) => {
    if (i !== idx) return r
    const { imageSource, imageUrl, imagePhotographer, imageSourcePageUrl, imageCandidateOrigin, ...rest } = r as Record<string, unknown>
    void imageSource
    void imageUrl
    void imagePhotographer
    void imageSourcePageUrl
    void imageCandidateOrigin
    return {
      ...rest,
      imageUrl: prev.imageUrl,
      imageSource: prev.imageSource ?? undefined,
      imagePhotographer: prev.imagePhotographer,
      imageSourcePageUrl: prev.imageSourcePageUrl,
      imageCandidateOrigin: prev.imageCandidateOrigin,
    }
  })
  return JSON.stringify(next)
}
