import { describe, expect, it } from 'vitest'
import { AUTO_REGISTER_BLOCK_REASON_KO } from '@/lib/register-auto-register-gate'
import { WRONG_PHOTO_REPLACE_REASONS } from '@/lib/register-photo-registration-gate'
import {
  isPhotoReason,
  LEGACY_REASON_COUNT,
  LEGACY_REASON_GROUPS,
  mapLegacyReason,
  mapLegacyReasons,
  REG2_REASON_CODES,
  REG2_REASON_KO,
} from '@/lib/reg2/reasons'

describe('reg2 사유 10종', () => {
  it('새 코드는 정확히 10종이고 모두 화면 문구가 있다', () => {
    expect(REG2_REASON_CODES).toHaveLength(10)
    for (const c of REG2_REASON_CODES) expect(REG2_REASON_KO[c]).toBeTruthy()
  })

  it('기존 사유 문자열은 한 묶음에만 들어간다(160종 + 동적 2종 = 162)', () => {
    const all = Object.values(LEGACY_REASON_GROUPS).flat()
    expect(new Set(all).size).toBe(all.length)
    expect(LEGACY_REASON_COUNT).toBe(162)
    expect(LEGACY_REASON_GROUPS.RETRY).toHaveLength(17)
  })

  it('지금 자동 등록 판정이 내는 사유는 모두 새 코드로 옮겨진다', () => {
    for (const r of Object.keys(AUTO_REGISTER_BLOCK_REASON_KO)) {
      const c = mapLegacyReason(r)
      expect(c, r).not.toBeNull()
      expect(c, r).not.toBe('RETRY')
    }
    for (const r of WRONG_PHOTO_REPLACE_REASONS) expect(mapLegacyReason(r), r).not.toBeNull()
    for (const r of ['photo_low_res', 'photo_over_bytes', 'photo_not_measured', 'photo_wrong_kind']) expect(mapLegacyReason(r), r).toBe('PHOTO_QUALITY')
  })

  it('14:26 회차 사유 대응(봉실장 집계)', () => {
    expect(mapLegacyReason('no_slot_filled')).toBe('PHOTO_NOT_FOUND')
    expect(mapLegacyReason('pexels_limit')).toBe('PHOTO_NOT_FOUND')
    expect(mapLegacyReason('excluded')).toBe('PHOTO_NOT_FOUND')
    expect(mapLegacyReason('photo_sight_mismatch')).toBe('PHOTO_WRONG_PLACE')
    expect(mapLegacyReason('city_only_match')).toBe('PHOTO_WRONG_PLACE')
    expect(mapLegacyReason('verify_failed')).toBe('PLACE_UNRESOLVED')
    expect(mapLegacyReason('day_photo_not_measured')).toBe('PHOTO_QUALITY')
    expect(mapLegacyReason('no_future_departures')).toBe('NO_DEPARTURE')
    expect(mapLegacyReason('overseas_departure_flights_separate')).toBe('NOT_TARGET')
    expect(mapLegacyReason('day_photo_policy_failed')).toBe('PHOTO_LICENSE')
    expect(mapLegacyReason('photo_banned_source')).toBe('PHOTO_LICENSE')
    expect(mapLegacyReason('photo_in_product_duplicate')).toBe('PHOTO_DUPLICATE')
  })

  it('머리·꼬리가 붙은 사유도 찾고, 모르는 사유는 추측하지 않는다', () => {
    expect(mapLegacyReason('day3:low_res')).toBe('PHOTO_QUALITY')
    expect(mapLegacyReason('region_mismatch(shadow)')).toBe('SCHEDULE_PARSE')
    expect(mapLegacyReason('cover: photo_sight_mismatch')).toBe('PHOTO_WRONG_PLACE')
    expect(mapLegacyReason('something_new')).toBeNull()
    expect(mapLegacyReason('')).toBeNull()
  })

  it('운영 상태는 사유가 아니라 재시도', () => {
    const r = mapLegacyReasons(['time_budget', 'photo_needed', 'photo_needed', 'no_departures', 'zzz'])
    expect(r.retry).toBe(true)
    expect(r.codes).toEqual(['NO_DEPARTURE', 'PHOTO_NOT_FOUND'])
    expect(r.unmapped).toEqual(['zzz'])
    expect(isPhotoReason('PHOTO_QUALITY')).toBe(true)
    expect(isPhotoReason('FLIGHT_PARSE')).toBe(false)
  })
})
