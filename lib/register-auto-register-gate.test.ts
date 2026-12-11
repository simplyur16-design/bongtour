import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/register-pre-photo-verify', () => ({
  verifyRegisterPrePhotoForStoredProduct: (p: { title?: string | null }) =>
    p.title === 'BAD' ? { ok: false, issues: ['day2_middle_keyword_empty'] } : { ok: true, issues: [] },
}))

import {
  evaluateAutoRegisterGate,
  coverCityMatchesProduct,
  AUTO_REGISTER_CARD_MAX_BYTES,
  AUTO_REGISTER_DETAIL_MAX_BYTES,
  type AutoRegisterGateInput,
} from '@/lib/register-auto-register-gate'
import { autoRegisterSwitches } from '@/lib/register-auto-photo-register-job'

const cover = 'https://cdn.example/a-pexels-1.webp'
const d1 = 'https://cdn.example/da-nang-my-khe-beach-pexels-2.webp'
const d2 = 'https://cdn.example/ba-na-hills-pexels-3.webp'
const sched = JSON.stringify([
  { day: 1, imageUrl: d1, imageKeyword: '미케비치', imageSource: { source: 'Pexels', photographer: 'A', originalLink: 'https://www.pexels.com/photo/1', cityMatch: 'meta' } },
  { day: 2, imageUrl: d2, imageKeyword: '바나힐', title: '다낭 바나힐 테마파크 관광', routeText: '다낭 바나힐', imageSource: { source: 'Pexels', photographer: 'B', originalLink: 'https://www.pexels.com/photo/2' } },
])
const ok = (bytes: number, width = 1920) => ({ bytes, width })

const icnDadFlight = {
  outbound: { departureAirport: '인천', arrivalAirport: '다낭', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:30' },
  inbound: { departureAirport: '다낭', arrivalAirport: '인천', departureDate: '2026-11-04', departureTime: '13:00', arrivalDate: '2026-11-04', arrivalTime: '19:00' },
}

function base(over: Partial<AutoRegisterGateInput> = {}): AutoRegisterGateInput {
  return {
    slug: 'pkg-hn-test-happy',
    photosReady: true,
    flightStructured: icnDadFlight,
    registrationStatus: 'pending',
    listingKind: null,
    productType: null,
    sportsThemeTag: null,
    schedule: sched,
    destination: '다낭',
    title: '다낭 4일',
    countryKey: 'VN',
    bgImageUrl: cover,
    bgImageSource: 'pexels',
    bgImageIsGenerated: false,
    bgImageCityName: 'Da Nang',
    departureCount: 3,
    itineraryDayCount: 4,
    hasBookablePrice: true,
    probes: {
      [cover]: { url: cover, ...ok(150_000) },
      [d1]: { url: d1, ...ok(300_000) },
      [d2]: { url: d2, ...ok(300_000) },
    },
    ...over,
  }
}

describe('register-auto-register-gate', () => {
  it('passes when every admin gate and photo check passes', () => {
    const r = evaluateAutoRegisterGate(base())
    expect(r.reasons).toEqual([])
    expect(r.ok).toBe(true)
  })
  it('keeps the admin PATCH gates: departures, itinerary, price presence, country, verify', () => {
    const r = evaluateAutoRegisterGate(
      base({ departureCount: 0, itineraryDayCount: 0, hasBookablePrice: false, countryKey: null, title: 'BAD' }),
    )
    expect(r.ok).toBe(false)
    expect(r.reasons).toEqual(
      expect.arrayContaining(['no_departures', 'no_itinerary_days', 'no_bookable_price', 'no_country', 'verify_failed']),
    )
  })
  it('no photo = 사진 필요, never registered', () => {
    const r = evaluateAutoRegisterGate(base({ bgImageUrl: null }))
    expect(r.ok).toBe(false)
    expect(r.reasons).toContain('photo_needed')
  })
  // 12-11 ②: 용량은 저장 목표(대표 200KB·일차 400KB, 저장 때 줄임)일 뿐 사장님 사진 기준 다섯 가지 밖 → 등록을 막지 않는다
  it('12-11 ②: byte size is a storage target (cover 200,000 B, day 400,000 B), not a register block', () => {
    expect(AUTO_REGISTER_CARD_MAX_BYTES).toBe(200_000)
    expect(AUTO_REGISTER_DETAIL_MAX_BYTES).toBe(400_000)
    const r = evaluateAutoRegisterGate(
      base({
        probes: {
          [cover]: { url: cover, ...ok(200_000) },
          [d1]: { url: d1, ...ok(400_000) },
          [d2]: { url: d2, ...ok(1000) },
        },
      }),
    )
    expect(r.reasons).not.toContain('cover_over_card_bytes')
    expect(r.reasons).not.toContain('day_photo_over_detail_bytes')
    expect(r.ok).toBe(true)
  })
  it('12-11 ②: measurement failure is outside the owner 5 checks — not held for it', () => {
    const r = evaluateAutoRegisterGate(base({ probes: {} }))
    expect(r.reasons).not.toContain('cover_not_measured')
    expect(r.reasons).not.toContain('day_photo_not_measured')
    expect(r.reasons).not.toContain('cover_policy_failed') // T1-RES-UNKNOWN 은 기준 밖
    expect(r.ok).toBe(true)
  })
  it('12-11 ②: under 1200px is not held; new iStock, CC BY (source credit) and unlabeled AI are still held', () => {
    const r1 = evaluateAutoRegisterGate(
      base({ probes: { [cover]: { url: cover, ...ok(100_000, 1000) }, [d1]: { url: d1, ...ok(1, 800) }, [d2]: { url: d2, ...ok(1) } } }),
    )
    expect(r1.reasons).not.toContain('cover_policy_failed')
    expect(r1.reasons).not.toContain('day_photo_low_res')
    expect(r1.ok).toBe(true)
    const ccby = JSON.stringify([
      { day: 1, imageUrl: d1, imageKeyword: '미케비치', imageSource: { source: 'openverse', license: 'CC BY 4.0', originalLink: 'https://openverse.org/x', cityMatch: 'meta' } },
    ])
    expect(evaluateAutoRegisterGate(base({ schedule: ccby })).reasons).toContain('day_photo_policy_failed')
    const r2 = evaluateAutoRegisterGate(base({ bgImageUrl: 'https://cdn.example/new-istock-9.jpg', bgImageSource: 'istock' }))
    expect(r2.reasons).toContain('cover_policy_failed')
    const r3 = evaluateAutoRegisterGate(base({ bgImageSource: 'gemini_auto', bgImageIsGenerated: false }))
    expect(r3.reasons).toContain('cover_policy_failed')
  })
  it('cover and day photos must differ', () => {
    const s = JSON.stringify([{ day: 1, imageUrl: cover, imageSource: { source: 'Pexels' } }])
    const r = evaluateAutoRegisterGate(base({ schedule: s }))
    expect(r.reasons).toContain('cover_day_duplicate')
  })
  it('cover city must match the product (Korean destination mapped to English too)', () => {
    expect(coverCityMatchesProduct(base())).toBe(true)
    expect(coverCityMatchesProduct(base({ bgImageCityName: 'Paris' }))).toBe(false)
    expect(coverCityMatchesProduct(base({ bgImageCityName: null }))).toBe(false)
    expect(evaluateAutoRegisterGate(base({ bgImageCityName: 'Paris' })).reasons).toContain('cover_city_unverified')
  })
  it('only pending products are in scope', () => {
    expect(evaluateAutoRegisterGate(base({ registrationStatus: 'registered' })).reasons).toContain('status_out_of_scope')
    expect(evaluateAutoRegisterGate(base({ registrationStatus: 'pre_photo_blocked' })).reasons).toContain('status_out_of_scope')
  })
  it('all switches are off by default', () => {
    expect(autoRegisterSwitches({})).toEqual({ fill: false, flip: false, record: false })
    expect(autoRegisterSwitches({ BONGTOUR_AUTO_REGISTER_FLIP: '1' })).toEqual({ fill: false, flip: true, record: true })
    expect(autoRegisterSwitches({ BONGTOUR_AUTO_PHOTO_FILL: 'true' }).fill).toBe(false)
  })
  it('day photo city match: needs a recorded match or the day keyword in that day text', () => {
    const bad = JSON.stringify([
      { day: 1, imageUrl: d1, imageKeyword: 'Eiffel Tower', imageSource: { source: 'Pexels', photographer: 'A', originalLink: 'https://www.pexels.com/photo/1' } },
    ])
    const r = evaluateAutoRegisterGate(base({ schedule: bad }))
    expect(r.reasons).toContain('day_photo_city_unverified')
  })
})

// REGRESSION-FREEZE[ingest-region-guard-1204]: region_mismatch — 시험 모드는 기록만, 보류하지 않는다
describe('register-auto-register-gate — region_mismatch (시험 모드)', () => {
  const mismatch = { ok: false, rules: ['R6_extra_tag_without_evidence' as const], fixable: true, detail: [] }
  it('시험 모드(기본): 사유로 막지 않고 shadowNotes 에만 남긴다', () => {
    const g = evaluateAutoRegisterGate({ ...base(), regionConsistency: mismatch })
    expect(g.reasons).not.toContain('region_mismatch')
    expect(g.ok).toBe(true)
    expect(g.shadowNotes?.[0]).toContain('region_mismatch(shadow)')
    expect(g.shadowNotes?.[0]).toContain('R6_extra_tag_without_evidence')
  })
  it('사진 대기(photo_needed)로 일찍 끝나도 shadowNotes 는 남는다', () => {
    const g = evaluateAutoRegisterGate({ ...base({ bgImageUrl: null }), regionConsistency: mismatch })
    expect(g.reasons).toContain('photo_needed')
    expect(g.shadowNotes?.length).toBe(1)
  })
  it('regionConsistency 가 없거나 ok 면 아무것도 기록하지 않는다', () => {
    expect(evaluateAutoRegisterGate(base()).shadowNotes).toBeUndefined()
    expect(evaluateAutoRegisterGate({ ...base(), regionConsistency: { ok: true, rules: [], fixable: true, detail: [] } }).shadowNotes).toBeUndefined()
  })
  it('공개(registered) 상품은 범위 밖 — status_out_of_scope 만', () => {
    const g = evaluateAutoRegisterGate({ ...base({ registrationStatus: 'registered' }), regionConsistency: mismatch })
    expect(g.reasons).toContain('status_out_of_scope')
    expect(g.reasons).not.toContain('region_mismatch')
  })
  it('한국어 사유 맵에 region_mismatch 가 있다', async () => {
    const { AUTO_REGISTER_BLOCK_REASON_KO } = await import('@/lib/register-auto-register-gate')
    expect(AUTO_REGISTER_BLOCK_REASON_KO.region_mismatch).toContain('지역')
  })
})
