/**
 * reg2 사유 코드 10종 — 기존 사진·등록 사유 문자열(160종+동적 2종)을 사람이 알아볼 수 있는 10종으로 묶는다.
 * 설계: /workspace/live/rebuild-1206/DESIGN.md §3, 대응표 reason-map.md(오대리 2026-12-06). 사장님 15:42 '설계 승인, 전체 점검 끝나고 구현해'.
 * - 운영 상태(시간 한도·잠금·쓰기 충돌 등 17종)는 사유가 아니라 다음 회차 재시도(REG2_RETRY)로 돌려준다.
 * - 이 PR(PR-1)에서는 기존 코드에 연결하지 않는다(순수 모듈 + 테스트).
 * - reason-map.md 와 다른 점: cover_policy_failed·day_photo_policy_failed 는 화면 문구가 '출처 기준 미달'이라 PHOTO_LICENSE 로 둔다.
 * REGRESSION-FREEZE[reg2-photo-standard-1206]: 사유 10종·기존 사유 대응표 — manifest
 */

export const REG2_REASON_CODES = [
  'NO_DEPARTURE',
  'NOT_TARGET',
  'SCHEDULE_PARSE',
  'FLIGHT_PARSE',
  'PLACE_UNRESOLVED',
  'PHOTO_NOT_FOUND',
  'PHOTO_WRONG_PLACE',
  'PHOTO_QUALITY',
  'PHOTO_LICENSE',
  'PHOTO_DUPLICATE',
] as const

export type Reg2ReasonCode = (typeof REG2_REASON_CODES)[number]

/** 사유가 아닌 운영 상태 — 다음 회차에 다시 시도한다 */
export const REG2_RETRY = 'RETRY' as const
export type Reg2Retry = typeof REG2_RETRY

/** 관리자 화면 문구 */
export const REG2_REASON_KO: Record<Reg2ReasonCode, string> = {
  NO_DEPARTURE: '예약 가능한 출발일·가격 없음',
  NOT_TARGET: '자동 등록 대상 아님(현지출발·항공별도·선박·국내)',
  SCHEDULE_PARSE: '일정 원문 문제(일차 수·빈 일차·자리표시)',
  FLIGHT_PARSE: '항공 정보 없음·불일치',
  PLACE_UNRESOLVED: '그날 장소(영어·현지어)를 못 정함·다른 날/나라로 번짐',
  PHOTO_NOT_FOUND: '4개 출처 모두 기준 통과 사진 없음',
  PHOTO_WRONG_PLACE: '저장 사진이 그날 장소와 다름',
  PHOTO_QUALITY: '해상도·용량·흑백·지도/글자·인물·AI',
  PHOTO_LICENSE: '출처 기준 위반(출처 표기 필요·Unsplash·AI·iStock 신규·Wikimedia 비CC0)',
  PHOTO_DUPLICATE: '상품 안·목록 대표 중복',
}

/** 기존 사유 문자열 → 새 코드(또는 RETRY). 키 하나는 한 묶음에만 들어간다. */
export const LEGACY_REASON_GROUPS: Record<Reg2ReasonCode | Reg2Retry, readonly string[]> = {
  RETRY: [
    'aborted_concurrent',
    'aborted_lock',
    'aborted_missing',
    'aborted_race',
    'aborted_status',
    'clear_skipped',
    'heal_cap',
    'pool_save_failed',
    'product_cap',
    'product_write',
    'row_changed_after_check',
    'skipped_locked',
    'skipped_no_origin',
    'skipped_not_thin',
    'time_budget',
    'write_conflict',
    'write_failed',
  ],
  NO_DEPARTURE: [
    'no_bookable_price',
    'no_departures',
    'no_future_departures',
  ],
  NOT_TARGET: [
    'domestic_day_trip',
    'ferry_departure',
    'flag_off',
    'origin_unsellable',
    'overseas_departure_flights_separate',
    'skipped_status',
    'skipped_supplier',
    'status_out_of_scope',
    'supplier_unlicensed',
    'travel_airport_only',
  ],
  SCHEDULE_PARSE: [
    'country_schedule_day_title_poison_scrub',
    'day_not_found',
    'destination_itinerary_mismatch',
    'destination_placeholder',
    'duplicate_title',
    'edge_route_restore_resynth',
    'facts_missing',
    'fit_itinerary_missing',
    'fit_route_refill',
    'geo_rematerialize',
    'hub_poison_scrub',
    'missing_schedule',
    'missing_slug',
    'no_country',
    'no_description',
    'no_id',
    'no_itinerary_days',
    'ocean_cruise_at_sea_description',
    'ocean_cruise_at_sea_route_scrub',
    'parser_fix_required',
    'product_missing',
    'region_mismatch',
    'schedule_empty',
    'schedule_facts_empty',
    'schedule_heal',
    'terms_penalty_clause_scrub',
    'theme_tag_missing',
    'title_placeholder',
    'title_placeholder_not_persisted',
    'unresolved_script',
  ],
  FLIGHT_PARSE: [
    'departure_city_as_visited',
    'departure_city_flight_mismatch',
    'departure_unverified',
    'flight_times_inconsistent',
    'missing_flights',
    'missing_return_flight',
    'return_city_flight_mismatch',
  ],
  PLACE_UNRESOLVED: [
    'aurora_primary_keyword_missing',
    'confirmed_real_claim',
    'example_unlabeled',
    'fit_keyword_empty',
    'free_day_itinerary_missing',
    'interior_not_place',
    'last_stay',
    'lodging_or_non_landmark',
    'no_confirmed_sightseeing',
    'no_invent_without_route',
    'no_place_identity',
    'not_in_route',
    'not_transport',
    'off_day_city',
    'pre_photo_verify_failed',
    'query_country_mismatch',
    'same_as_keyword',
    'same_day_country_clash',
    'sight_not_in_day_plan',
    'transport_mismatch',
    'unverified_facility',
    'verify_failed',
    'wrong_country',
  ],
  PHOTO_NOT_FOUND: [
    'acquire_error',
    'cleared_no_replacement',
    'generate_no_buffer',
    'heal_fix_unapplied',
    'no_sight_match',
    'no_slot_filled',
    'photo_needed',
    'photo_review_pending',
    'photos_not_ready',
    'rate_limited',
    'pexels_limit',
    'excluded',
  ],
  PHOTO_WRONG_PLACE: [
    'city_mismatch',
    'city_only',
    'city_only_match',
    'country_mismatch',
    'cover_city_unverified',
    'day_photo_city_unverified',
    'day_photo_place_mismatch',
    'no_place_match',
    'no_place_relevance',
    'other_city',
    'other_place',
    'other_place_landmark',
    'photo_sight_mismatch',
    'photo_travel_day_empty',
    'wrong_place',
  ],
  PHOTO_QUALITY: [
    'animal_not_in_itinerary',
    'broken_http',
    'cover_not_measured',
    'cover_over_card_bytes',
    'day_photo_low_res',
    'day_photo_not_measured',
    'day_photo_over_detail_bytes',
    'irrelevant_subject',
    'low_res',
    'low_resolution',
    'monochrome_text',
    'no_hd_url',
    'not_https',
    'not_measured',
    'not_photo',
    'over_bytes',
    'person_main',
    'person_photo',
    'person_subject',
    'photo_ai_generated',
    'photo_irrelevant_subject',
    'photo_low_res',
    'photo_monochrome_text',
    'photo_not_measured',
    'photo_over_bytes',
    'photo_text_map',
    'photo_wrong_kind',
    'portrait_orientation',
    'quality_tag',
    'text_or_map',
    'unrelated_object',
  ],
  PHOTO_LICENSE: [
    'ai_unlabeled',
    'banned_source_candidate',
    'blocked_auto_source',
    'blocked_original',
    'cc_by',
    'cover_policy_failed',
    'day_photo_policy_failed',
    'existing_istock',
    'missing_attribution',
    'photo_banned_source',
  ],
  PHOTO_DUPLICATE: [
    'cover_day_duplicate',
    'photo_in_product_duplicate',
    'photo_public_duplicate',
    'public_duplicate',
  ],
}

const LEGACY_TO_REG2: ReadonlyMap<string, Reg2ReasonCode | Reg2Retry> = (() => {
  const m = new Map<string, Reg2ReasonCode | Reg2Retry>()
  for (const [code, list] of Object.entries(LEGACY_REASON_GROUPS) as Array<[Reg2ReasonCode | Reg2Retry, readonly string[]]>) {
    for (const legacy of list) m.set(legacy, code)
  }
  return m
})()

/** 기존 사유 문자열 수(동적 pexels_limit·excluded 포함) */
export const LEGACY_REASON_COUNT = LEGACY_TO_REG2.size

/**
 * 기존 사유 하나를 새 코드로. 'photo_sight_mismatch(shadow)'·'day3:low_res' 같은 꼬리·머리는 떼고 찾는다.
 * 대응표에 없으면 null(추측해서 묶지 않는다 — 호출측이 그대로 기록).
 */
export function mapLegacyReason(raw: string | null | undefined): Reg2ReasonCode | Reg2Retry | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const direct = LEGACY_TO_REG2.get(s)
  if (direct) return direct
  const head = s.replace(/^(?:cover|day\d+)\s*:\s*/i, '').replace(/\(.*\)$/, '').split(/[\s:]/)[0] ?? ''
  return LEGACY_TO_REG2.get(head) ?? null
}

/** 여러 기존 사유 → 새 코드 목록(중복 제거, REG2_REASON_CODES 순서). RETRY 는 사유 목록에 넣지 않고 retry 로 따로 돌려준다. */
export function mapLegacyReasons(list: readonly (string | null | undefined)[]): {
  codes: Reg2ReasonCode[]
  retry: boolean
  unmapped: string[]
} {
  const set = new Set<Reg2ReasonCode>()
  const unmapped: string[] = []
  let retry = false
  for (const raw of list) {
    const c = mapLegacyReason(raw)
    if (c === REG2_RETRY) retry = true
    else if (c) set.add(c)
    else if (String(raw ?? '').trim()) unmapped.push(String(raw).trim())
  }
  return { codes: REG2_REASON_CODES.filter((c) => set.has(c)), retry, unmapped }
}

/** 사진 칸 단위 사유인지(사진 채움·교체로 풀 수 있는 사유) */
export function isPhotoReason(code: Reg2ReasonCode): boolean {
  return code.startsWith('PHOTO_')
}
