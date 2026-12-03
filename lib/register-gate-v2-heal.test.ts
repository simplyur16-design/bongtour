import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  autoHealRegisterProduct,
  isDomesticKoreanKtxSrtToHub,
  isVerifiedIcnGmpDeparture,
  normalizeKrDepartureAirport,
  applyHealPatchToInput,
  buildHealPersistWrite,
  buildHealRollbackRecord,
  collectOpenPhotoSlots,
  findPoolPhoto,
  GATE_V2_REASON,
  passingDayPhotosUntouched,
  photoTooGenericForSpecificTitle,
  photoAttributionConflictsPlace,
  pixabayCandidateMatchesDayPlace,
  planUniqueProductSlug,
  rewriteTitleDepartureAirport,
  type DayRow,
  type FlightStructured,
  type PhotoPoolPixabayRow,
} from '@/lib/register-gate-v2-heal'

const fx = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '__fixtures__/register-gate-v2/fixtures.json'), 'utf8'),
) as {
  'pkg-hn-0303': { title: string; destination: string; primaryDestination: string; localDepartureTag: string[]; flightStructured: FlightStructured; days: DayRow[] }
  'pkg-hn-0304': { title: string; destination: string; primaryDestination: string; localDepartureTag: string[]; departureAirportLabel: string; days: DayRow[] }
  'pkg-hn-0304-original': {
    title: string
    destination: string
    primaryDestination: string
    localDepartureTag: string[]
    departureAirportLabel: string
    days: DayRow[]
    routeSummary: string
    cities: string[]
    citiesCaption: string
    itineraries: Array<{ id?: number; day?: number; description?: string }>
    rawMeta: string
  }
  'pkg-yb-0198': { title: string; destination: string; primaryDestination: string; bgImageUrl: string; days: DayRow[] }
  'pkg-hn-0270': { title: string; destination: string; primaryDestination: string; localDepartureTag: string[]; departureAirportLabel: string; bgImageUrl: string; bgImagePlaceName: string; days: DayRow[]; flightStructured: FlightStructured }
  'pkg-hn-0271': { title: string; destination: string; primaryDestination: string; bgImageUrl: string; days: DayRow[] }
  photoPool: PhotoPoolPixabayRow[]
}

describe('register-gate-v2-heal fixtures', () => {
  it('pkg-hn-0303: [부산출발] tag vs ICN, copied 16:20 times, Madrid last day vs Barcelona return — auto-fix tag and return city, auto-fix times', () => {
    const p = fx['pkg-hn-0303']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0303',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      schedule: p.days,
      flightStructured: p.flightStructured,
    })
    expect(r.wouldAutoFix).toBe(true)
    expect(r.wouldHold).toBe(true)
    expect(r.wouldRegister).toBe(false)
    expect(r.patched.localDepartureTag).not.toContain('busan')
    expect(r.patched.flightStructured?.outbound?.arrivalTime ?? null).toBeNull()
    expect(r.patched.flightStructured?.inbound?.arrivalTime ?? null).toBeNull()
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.return_city_flight_mismatch)).toBe(false)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.return_city_flight_mismatch)).toBe(true)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(true)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.flight_times_inconsistent)).toBe(true)
    expect(String(r.patched.rawMeta ?? '')).toMatch(/healSnapshots/)
    expect(r.patched.days[r.patched.days.length - 1]?.title ?? '').toMatch(/바르셀로나/)
  })

  it("pkg-hn-0304: fixes day-1 청주시 wording; day-4 Linh Ung from Pixabay pool; day-2 left if no Marble Mountains photo", () => {
    const p = fx['pkg-hn-0304']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      schedule: p.days,
      photoPool: fx.photoPool,
    })
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_as_visited)).toBe(true)
    const day1 = r.patched.days.find((d) => d.day === 1)
    expect(day1?.title).toMatch(/청주\s*→\s*다낭/)
    expect(day1?.description ?? '').not.toMatch(/청주시도 방문/)
    const day2 = r.patched.days.find((d) => d.day === 2)
    expect(day2?.imageUrl).toBe(p.days.find((d) => d.day === 2)?.imageUrl)
    const day4 = r.patched.days.find((d) => d.day === 4)
    expect(day4?.imageUrl).toContain('Linh_Ung_Pagoda_Pixabay')
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
  })

  it('pkg-hn-0270: Clark golf with Da Nang Golden Bridge cover, no Pixabay Clark match — hold, do not invent a photo', () => {
    const p = fx['pkg-hn-0270']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0270',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      schedule: p.days,
      flightStructured: p.flightStructured,
      bgImageUrl: p.bgImageUrl,
      bgImagePlaceName: p.bgImagePlaceName,
      photoPool: fx.photoPool,
    })
    expect(r.wouldRegister).toBe(false)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch)).toBe(true)
    expect(r.fixes.some((f) => f.field === 'bgImageUrl')).toBe(false)
  })

  it('pkg-hn-0271: destination 호치민 vs title/itinerary 하노이/하롱 — auto-fix destination, then registerable', () => {
    const p = fx['pkg-hn-0271']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0271',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      schedule: p.days,
      bgImageUrl: p.bgImageUrl,
    })
    expect(r.wouldAutoFix).toBe(true)
    expect(r.patched.destination).toMatch(/하노이/)
    expect(r.patched.destination).not.toMatch(/호치민/)
    expect(r.wouldHold).toBe(true)
    expect(r.wouldRegister).toBe(false)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.heal_fix_unapplied)).toBe(true)
    const applied = autoHealRegisterProduct({
      slug: 'pkg-hn-0271',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      schedule: p.days,
      bgImageUrl: p.bgImageUrl,
      fixesApplied: true,
      photosReady: true,
      flightStructured: {
        outbound: { departureAirport: '인천', arrivalAirport: '하노이', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:00' },
        inbound: { departureAirport: '하노이', arrivalAirport: '인천', departureDate: '2026-11-04', departureTime: '13:00', arrivalDate: '2026-11-04', arrivalTime: '18:00' },
      },
    })
    expect(applied.holds.some((h) => h.reason === GATE_V2_REASON.heal_fix_unapplied)).toBe(false)
    expect(applied.holds.some((h) => h.reason === GATE_V2_REASON.overseas_departure_flights_separate)).toBe(true)
    expect(applied.wouldRegister).toBe(false)
  })


  it("pkg-hn-0304 original: strips departure city from day titles, visit lists, cities, photo names, route, return leg and itinerary", () => {
    const p = fx['pkg-hn-0304-original']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      schedule: p.days,
      routeSummary: p.routeSummary,
      cities: p.cities,
      citiesCaption: p.citiesCaption,
      itineraries: p.itineraries,
      rawMeta: p.rawMeta,
      photoPool: fx.photoPool,
    })
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_as_visited)).toBe(true)
    expect(r.wouldHold).toBe(true)
    expect(r.wouldRegister).toBe(false)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.heal_fix_unapplied)).toBe(true)
    const day1 = r.patched.days.find((d) => d.day === 1)
    expect(day1?.title).toMatch(/청주\s*→\s*다낭/)
    expect(day1?.title ?? '').not.toMatch(/청주시/)
    expect(day1?.city ?? '').toMatch(/청주\s*→\s*다낭/)
    expect(day1?.city ?? '').not.toMatch(/청주시/)
    expect(day1?.description ?? '').not.toMatch(/청주시도 방문/)
    expect(day1?.imageDisplayName ?? '').not.toMatch(/청주시/)
    expect(day1?.imageDisplayName2 ?? '').not.toMatch(/청주시/)
    expect(day1?.imageDisplayName).toBeTruthy()
    const d1items = (day1?.supplierOriginal?.items ?? []).map((it) => it.text)
    expect(d1items).toEqual(['청주 출발', '청주 → 다낭', '다낭'])
    const day5 = r.patched.days.find((d) => d.day === 5)
    expect(day5?.title).toMatch(/다낭 출발/)
    expect(day5?.city).toMatch(/다낭\s*→\s*청주/)
    expect(day5?.city ?? '').not.toMatch(/청주시/)
    const d5items = (day5?.supplierOriginal?.items ?? []).map((it) => it.text)
    expect(d5items).toEqual(['다낭', '다낭 → 청주', '청주'])
    expect(r.patched.cities ?? []).not.toContain('청주시')
    expect(r.patched.cities ?? []).toContain('다낭')
    expect(r.patched.routeSummary ?? '').not.toMatch(/청주시/)
    expect(r.patched.routeSummary ?? '').toMatch(/^다낭/)
    expect(r.patched.citiesCaption ?? '').not.toMatch(/청주시/)
    const itin1 = r.patched.itineraries.find((it) => it.day === 1)
    expect(itin1?.description ?? '').not.toMatch(/청주시/)
    expect(itin1?.description ?? '').not.toMatch(/방문합니다/)
    expect(r.patched.rawMeta ?? '').toMatch(/청주국제공항/)
    expect(r.patched.rawMeta ?? '').not.toMatch(/청주시/)
    expect(p.title).toMatch(/\[청주출발\]/)
    expect(r.patched.title).toMatch(/\[청주출발\]/)
  })

  it('pkg-yb-0198: Boracay title/cover/day match — v2 does not false-hold', () => {
    const p = fx['pkg-yb-0198']
    const r = autoHealRegisterProduct({
      slug: 'pkg-yb-0198',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      schedule: p.days,
      bgImageUrl: p.bgImageUrl,
      photosReady: true,
      flightStructured: {
        outbound: { departureAirport: '인천', arrivalAirport: '칼리보', departureDate: '2026-11-01', departureTime: '09:20', arrivalDate: '2026-11-01', arrivalTime: '12:55' },
        inbound: { departureAirport: '칼리보', arrivalAirport: '인천', departureDate: '2026-11-04', departureTime: '13:55', arrivalDate: '2026-11-04', arrivalTime: '19:05' },
      },
    })
    expect(r.holds).toEqual([])
    expect(r.wouldRegister).toBe(true)
  })
})

describe('register-gate-v2-heal revise 22:35', () => {
  it('auto-fix without confirmed apply must HOLD (wouldRegister stays false)', () => {
    const p = fx['pkg-hn-0271']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0271',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      schedule: p.days,
      bgImageUrl: p.bgImageUrl,
    })
    expect(r.wouldAutoFix).toBe(true)
    expect(r.fixes.length).toBeGreaterThan(0)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.heal_fix_unapplied)).toBe(true)
    expect(r.wouldRegister).toBe(false)
  })

  it('findPoolPhoto requires country + slot place match: 0270 must not get Athens/Brunei/mis-labeled Golden Bridge; 0304 day 5 must not get pb-4567909', () => {
    const loose: PhotoPoolPixabayRow[] = [
      { sourcePhotoId: 'pb-athens', attractionName: 'Acropolis', cityName: '아테네', countryName: '그리스', filePath: 'https://example/athens.webp', source: 'Pixabay' },
      { sourcePhotoId: 'pb-brunei', attractionName: 'Sultan Omar Ali Saifuddin Mosque', cityName: '브루나이', countryName: '브루나이', filePath: 'https://example/brunei.webp', source: 'Pixabay' },
      { sourcePhotoId: 'pb-gold', attractionName: 'Golden Bridge', cityName: '클락', countryName: '필리핀', filePath: 'https://example/%EB%8B%A4%EB%82%AD_Golden_Bridge.webp', source: 'Pixabay' },
      { sourcePhotoId: 'pb-4567909', attractionName: 'Da Nang Cathedral', cityName: '다낭', countryName: '베트남', filePath: 'https://example/chandelier-pb-4567909.webp', source: 'Pixabay' },
      { sourcePhotoId: 'pb-7438162', attractionName: 'Linh Ung Pagoda', cityName: '다낭', countryName: '베트남', filePath: 'https://example/Linh_Ung_Pagoda_Pixabay.webp', source: 'Pixabay' },
    ]
    const p = fx['pkg-hn-0270']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0270',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      schedule: p.days,
      flightStructured: p.flightStructured,
      bgImageUrl: p.bgImageUrl,
      bgImagePlaceName: p.bgImagePlaceName,
      country: '필리핀',
      photoPool: loose,
    })
    expect(r.fixes.some((f) => f.field === 'bgImageUrl')).toBe(false)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch)).toBe(true)
    expect(findPoolPhoto(loose, '클락', { country: '필리핀', destText: '클락', slotPlaceText: '클락', allowCityOnly: true })?.sourcePhotoId ?? null).toBeNull()
    expect(
      findPoolPhoto(loose, '다낭 출발 · 귀국', {
        country: '베트남',
        destText: '다낭',
        slotPlaceText: '다낭 출발 · 귀국',
        allowCityOnly: false,
      })?.sourcePhotoId ?? null,
    ).toBeNull()
    expect(
      findPoolPhoto(loose, '손짜 영응사', {
        country: '베트남',
        destText: '다낭',
        slotPlaceText: '다낭 대성당 · 손짜 영응사',
        allowCityOnly: false,
      })?.sourcePhotoId,
    ).toBe('pb-7438162')
  })

  it('day caption vs photo mismatch HOLDs even when the photo place is on that day route (0304 day 2 내원교)', () => {
    const p = fx['pkg-hn-0304']
    const days = p.days.map((d) =>
      d.day === 2
        ? {
            ...d,
            imageDisplayName: '마블 마운틴 엘리베이터',
            imageKeyword: 'Marble Mountains',
            imageUrl: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/다낭_Da_Nang_Japanese_Covered_Bridge_Pexels__mwr682ei.webp',
          }
        : d,
    )
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      schedule: days,
      country: '베트남',
    })
    const day2 = days.find((d) => d.day === 2)
    expect(day2?.routeText ?? '').toMatch(/내원교/)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 2/.test(h.detail))).toBe(true)
    expect(r.wouldRegister).toBe(false)
    expect(r.log.some((l) => /day 2 caption vs photo mismatch/.test(l))).toBe(true)
  })

  it('parses Postgres text[] tag literals like {busan} so departure-city vs ICN is still caught', () => {
    const p = fx['pkg-hn-0303']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0303',
      title: p.title.replace(/\[부산출발\]\s*/g, ''),
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: '{busan}',
      departureAirportLabel: null,
      schedule: p.days,
      flightStructured: p.flightStructured,
      fixesApplied: false,
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(true)
    expect(r.patched.localDepartureTag).not.toContain('busan')
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.heal_fix_unapplied)).toBe(true)
    expect(r.wouldRegister).toBe(false)
  })
})

describe('register-gate-v2-heal revise 23:03–23:06', () => {
  const ready = { photosReady: true as const }

  it('holds when schedule, flights, or photos_ready are missing; missing slug is auto-planned', () => {
    const p = fx['pkg-yb-0198']
    const flight = {
      outbound: { departureAirport: '인천', arrivalAirport: '칼리보', departureDate: '2026-11-01', departureTime: '09:20', arrivalDate: '2026-11-01', arrivalTime: '12:55' },
    }
    const base = { title: p.title, destination: p.destination, schedule: p.days, flightStructured: flight, slug: 'pkg-yb-0198', bgImageUrl: p.bgImageUrl, ...ready }
    const noSlug = autoHealRegisterProduct({ ...base, slug: null, usedSlugs: ['pkg-xx-0001'] })
    expect(noSlug.fixes.some((f) => f.reason === GATE_V2_REASON.missing_slug && f.to === 'pkg-xx-0002')).toBe(true)
    expect(noSlug.holds.some((h) => h.reason === GATE_V2_REASON.missing_slug)).toBe(false)
    expect(autoHealRegisterProduct({ ...base, schedule: [] }).holds.some((h) => h.reason === GATE_V2_REASON.missing_schedule)).toBe(true)
    expect(autoHealRegisterProduct({ ...base, flightStructured: null }).holds.some((h) => h.reason === GATE_V2_REASON.missing_flights)).toBe(true)
    const readyOff = autoHealRegisterProduct({ ...base, photosReady: false })
    expect(readyOff.fixes.some((f) => f.reason === GATE_V2_REASON.photos_not_ready && f.to === true)).toBe(true)
    expect(readyOff.holds.some((h) => h.reason === GATE_V2_REASON.photos_not_ready)).toBe(false)
    expect(autoHealRegisterProduct({ ...base, photosReady: false, bgImageUrl: null }).holds.some((h) => h.reason === GATE_V2_REASON.photos_not_ready)).toBe(true)
    expect(autoHealRegisterProduct(base).holds.some((h) => h.reason === GATE_V2_REASON.missing_slug || h.reason === GATE_V2_REASON.missing_schedule || h.reason === GATE_V2_REASON.missing_flights || h.reason === GATE_V2_REASON.photos_not_ready)).toBe(false)
  })

  it('flags ICN 20:45 → Clark next-day 23:50 (27h) as an impossible outbound gap', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-vg-0195',
      title: '클락 골프 5일_54홀',
      destination: '클락',
      country: '필리핀',
      schedule: [
        { day: 1, title: '클락' },
        { day: 2, title: '클락 · FA코리아C.C' },
        { day: 5, title: '클락 출발 · 귀국' },
      ],
      flightStructured: {
        outbound: {
          departureAirport: '인천',
          arrivalAirport: '클락',
          departureDate: '2026-11-29',
          departureTime: '20:45',
          arrivalDate: '2026-11-30',
          arrivalTime: '23:50',
        },
        inbound: {
          departureAirport: '클락',
          arrivalAirport: '인천',
          departureDate: '2026-12-03',
          departureTime: '00:50',
          arrivalDate: '2026-12-03',
          arrivalTime: '05:55',
        },
      },
      ...ready,
    })
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.flight_times_inconsistent && /outbound/.test(f.field))).toBe(true)
    expect(r.wouldRegister).toBe(false)
  })

  it('holds ferry departure (부산항 → 대마도)', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0337',
      title: '[2030전용] 대마도 2일 #트레일러닝',
      destination: '대마도',
      country: '일본',
      schedule: [
        { day: 1, title: '노바호 · 시라타케 트레일러닝' },
        { day: 2, title: '히타카츠 · 미우다 해수욕장' },
      ],
      flightStructured: {
        outbound: { departureAirport: '부산항 국제여객터미널', arrivalAirport: '쓰시마 공항', departureDate: '2026-12-14', departureTime: '09:10', arrivalDate: '2026-12-14', arrivalTime: '10:40' },
        inbound: { departureAirport: '쓰시마 공항', arrivalAirport: '부산항 국제여객터미널', departureDate: '2026-12-15', departureTime: '16:10', arrivalDate: '2026-12-15', arrivalTime: '17:40' },
      },
      ...ready,
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.ferry_departure)).toBe(true)
    expect(r.wouldRegister).toBe(false)
  })

  it('holds overseas departure / flights sold separately ([LA출발] 항공권별도)', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0279',
      title: '[LA출발] 조슈아트리 국립공원 1일투어 #항공권별도',
      destination: '조슈아트리',
      country: '미국',
      schedule: [{ day: 1, title: '팜스프링 윈드밀 · 조슈아트리 국립공원' }],
      ...ready,
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.overseas_departure_flights_separate)).toBe(true)
    expect(r.wouldRegister).toBe(false)
  })

  it('holds domestic day trips (철원 당일)', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0369',
      title: '[연합상품]철원 당일 #한탄강물윗길트레킹 #고석정',
      destination: '한탄강 물윗길 · 고석정 외',
      schedule: [{ day: 1, title: '한탄강 물윗길 · 백마고지 전적지' }],
      ...ready,
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.domestic_day_trip)).toBe(true)
    expect(r.wouldRegister).toBe(false)
  })

  it('treats verified aliases 소운쿄/Sounkyo and 빈펄/Vinpearl as the same place', () => {
    const sounkyo = autoHealRegisterProduct({
      slug: 'pkg-yb-0205',
      title: '홋카이도 4일',
      destination: '삿포로',
      country: '일본',
      schedule: [{ day: 1, title: '소운쿄', routeText: '소운쿄 온천가', imageDisplayName: '소운쿄', imageKeyword: 'Sounkyo', imageUrl: 'https://example.com/Sounkyo_Onsen.webp' }],
      flightStructured: { outbound: { departureAirport: '인천', arrivalAirport: '삿포로', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:00' } },
      ...ready,
      fixesApplied: true,
    })
    expect(sounkyo.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 1/.test(h.detail))).toBe(false)
    const vin = autoHealRegisterProduct({
      slug: 'pkg-hn-0252',
      title: '나트랑 4일',
      destination: '나트랑',
      country: '베트남',
      schedule: [{ day: 1, title: '빈펄 사파리', routeText: '빈펄 사파리', imageDisplayName: '빈펄 사파리', imageKeyword: 'Vinpearl Safari', imageUrl: 'https://example.com/Vinpearl_Safari_rhino.webp' }],
      flightStructured: { outbound: { departureAirport: '인천', arrivalAirport: '나트랑', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '13:00' } },
      ...ready,
      fixesApplied: true,
    })
    expect(vin.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 1/.test(h.detail))).toBe(false)
  })

  it('passes when caption matches the photo and is in routeText even if the day title differs', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-vg-0151',
      title: '타이베이 4일',
      destination: '타이베이',
      country: '대만',
      schedule: [{
        day: 1,
        title: '서문정',
        routeText: '서문정 - 고궁박물관 - 야시장',
        imageDisplayName: '고궁박물관',
        imageKeyword: 'National Palace Museum',
        imageUrl: 'https://example.com/National_Palace_Museum_taipei.webp',
      }],
      flightStructured: { outbound: { departureAirport: '인천', arrivalAirport: '타이베이', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '11:00' } },
      ...ready,
      fixesApplied: true,
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 1/.test(h.detail))).toBe(false)
  })

  it('keeps 0304 day 2 오행산 caption vs 내원교 photo as HOLD (caption does not equal photo)', () => {
    const p = fx['pkg-hn-0304']
    const days = p.days.map((d) =>
      d.day === 2
        ? {
            ...d,
            imageDisplayName: '마블 마운틴 엘리베이터',
            imageKeyword: 'Marble Mountains',
            imageUrl: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/다낭_Da_Nang_Japanese_Covered_Bridge_Pexels__mwr682ei.webp',
          }
        : d,
    )
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      schedule: days,
      country: '베트남',
      ...ready,
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 2/.test(h.detail))).toBe(true)
    expect(r.log.some((l) => /day 2 caption vs photo mismatch/.test(l))).toBe(true)
  })

  it('allows a same-city landmark when the day title is only a city name and the caption matches the photo', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-yb-0231',
      title: '싱가포르 4일',
      destination: '싱가포르',
      country: '싱가포르',
      schedule: [{
        day: 2,
        title: '싱가포르',
        routeText: '머라이언 파크 - 마리나베이',
        imageDisplayName: '머라이언 파크',
        imageKeyword: 'Merlion Park',
        imageUrl: 'https://example.com/Merlion_Park_singapore.webp',
      }],
      flightStructured: { outbound: { departureAirport: '인천', arrivalAirport: '싱가포르', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '14:00' } },
      ...ready,
      fixesApplied: true,
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 2/.test(h.detail))).toBe(false)
  })

  it('0304 return-day Dragon Bridge passes because Da Nang is the last stop', () => {
    const p = fx['pkg-hn-0304']
    const days = p.days.map((d) =>
      d.day === 5
        ? {
            ...d,
            title: '다낭 출발 · 귀국',
            routeText: '숙박 없음(귀국)',
            imageDisplayName: '다낭 드래곤브리지',
            imageKeyword: 'Dragon Bridge',
            imageUrl: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/다낭_Da_Nang_Dragon_Bridge_Pexels__mx1sdlgk.webp',
          }
        : d,
    )
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      country: '베트남',
      schedule: days,
      ...ready,
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 5/.test(h.detail))).toBe(false)
  })

  it('still HOLDs a return-day photo of another country, and a Korean departure-city photo on the return day (사장님 23:06)', () => {
    const p = fx['pkg-hn-0304']
    const other = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      country: '베트남',
      schedule: p.days.map((d) =>
        d.day === 5
          ? { ...d, title: '다낭 출발 · 귀국', imageDisplayName: '마드리드', imageKeyword: 'Madrid', imageUrl: 'https://example.com/Madrid_Plaza_Mayor.webp', imageSource: { sight: 'Madrid' } }
          : d,
      ),
      ...ready,
    })
    expect(other.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 5/.test(h.detail))).toBe(true)
    const kr = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      country: '베트남',
      schedule: p.days.map((d) =>
        d.day === 5
          ? { ...d, title: '다낭 출발 · 귀국', imageDisplayName: '청주공항', imageKeyword: 'Cheongju Airport', imageUrl: 'https://example.com/Cheongju_Airport_CJJ.webp', imageSource: { sight: '청주공항' } }
          : d,
      ),
      ...ready,
    })
    expect(kr.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 5/.test(h.detail))).toBe(true)
  })

  it('HOLDs when the day-1 caption names a white cable-stayed bridge but the file is Dragon Bridge', () => {
    const p = fx['pkg-hn-0304']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      country: '베트남',
      schedule: p.days.map((d) =>
        d.day === 1
          ? { ...d, imageDisplayName: '다낭 흰 사장교', imageKeyword: '흰 사장교', imageUrl: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/다낭_Da_Nang_Dragon_Bridge_Pexels__mwqxkqlo.webp' }
          : d,
      ),
      ...ready,
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 1/.test(h.detail))).toBe(true)
  })
})

describe('register-gate-v2-heal 23:30 Cheongju / Korean departure airports', () => {
  const cjjFlight: FlightStructured = {
    outbound: {
      departureAirport: '청주국제공항',
      departureAirportCode: 'CJJ',
      arrivalAirport: '다낭',
      departureDate: '2026-11-01',
      departureTime: '09:00',
      arrivalDate: '2026-11-01',
      arrivalTime: '12:00',
    },
    inbound: {
      departureAirport: '다낭',
      arrivalAirport: '청주국제공항',
      arrivalAirportCode: 'CJJ',
      departureDate: '2026-11-05',
      departureTime: '13:00',
      arrivalDate: '2026-11-05',
      arrivalTime: '18:00',
    },
  }
  const icnFlight: FlightStructured = {
    outbound: {
      departureAirport: '인천국제공항',
      departureAirportCode: 'ICN',
      arrivalAirport: '다낭',
      departureDate: '2026-11-01',
      departureTime: '09:00',
      arrivalDate: '2026-11-01',
      arrivalTime: '12:00',
    },
    inbound: {
      departureAirport: '다낭',
      arrivalAirport: '인천국제공항',
      arrivalAirportCode: 'ICN',
      departureDate: '2026-11-05',
      departureTime: '13:00',
      arrivalDate: '2026-11-05',
      arrivalTime: '18:00',
    },
  }
  const cleanDays: DayRow[] = [
    { day: 1, title: '청주 → 다낭', routeText: '청주공항 → 다낭', description: '청주에서 출발해 다낭에 도착합니다.', imageDisplayName: '다낭 드래곤브리지', imageKeyword: 'Da Nang Dragon Bridge', imageUrl: 'https://example.com/Da_Nang_Dragon_Bridge.webp', imageSource: { sight: 'Dragon Bridge' } },
    { day: 2, title: '호이안', routeText: '호이안 올드타운', description: '호이안을 둘러봅니다.', imageDisplayName: '호이안', imageKeyword: 'Hoi An', imageUrl: 'https://example.com/Hoi_An_Old_Town.webp', imageSource: { sight: 'Hoi An' } },
    { day: 3, title: '다낭 출발 · 귀국', routeText: '다낭 → 청주', description: '다낭에서 출발해 귀국합니다.', imageDisplayName: '다낭 드래곤브리지', imageKeyword: 'Da Nang Dragon Bridge', imageUrl: 'https://example.com/Da_Nang_Dragon_Bridge.webp', imageSource: { sight: 'Dragon Bridge' } },
  ]

  it('청주출발 + CJJ / 청주국제공항 flight passes (departure itself is not a HOLD)', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-cjj-ok',
      title: '[청주출발] 다낭 3일',
      destination: '다낭',
      primaryDestination: '다낭',
      localDepartureTag: ['cheongju'],
      departureAirportLabel: 'cheongju',
      country: '베트남',
      schedule: cleanDays,
      flightStructured: cjjFlight,
      photosReady: true,
      bgImageUrl: 'https://example.com/photo-pool/다낭_Da_Nang_Dragon_Bridge_PhotoPool__abc.webp',
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch)).toBe(false)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_as_visited)).toBe(false)
    expect(r.patched.title).toMatch(/\[청주출발\]/)
    expect(r.patched.localDepartureTag).toContain('cheongju')
    expect(r.wouldHold).toBe(false)
    expect(r.wouldRegister).toBe(true)
  })

  it('청주시 written as a visited place auto-fixes to 출발 wording, and a matching CJJ flight is not a mismatch', () => {
    const p = fx['pkg-hn-0304']
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      country: '베트남',
      schedule: p.days,
      flightStructured: cjjFlight,
      photosReady: true,
    })
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_as_visited)).toBe(true)
    const day1 = r.patched.days.find((d) => d.day === 1)
    expect(day1?.title).toMatch(/청주\s*→\s*다낭/)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.patched.title).toMatch(/\[청주출발\]/)
  })

  it('[청주출발] title with an ICN flight drops the regional tag, keeps the title, and keeps a before-snapshot', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-cjj-icn-mismatch',
      title: '[청주출발] 다낭 3일',
      destination: '다낭',
      primaryDestination: '다낭',
      localDepartureTag: ['cheongju'],
      departureAirportLabel: 'cheongju',
      country: '베트남',
      schedule: cleanDays,
      flightStructured: icnFlight,
      photosReady: true,
      bgImageUrl: 'https://example.com/photo-pool/다낭_Da_Nang_Dragon_Bridge_PhotoPool__abc.webp',
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(true)
    expect(r.patched.title).toBe('[청주출발] 다낭 3일')
    expect(r.patched.localDepartureTag).not.toContain('cheongju')
    expect(String(r.patched.rawMeta ?? '')).toMatch(/"title":"\[청주출발\] 다낭 3일"/)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.heal_fix_unapplied)).toBe(true)
    const applied = autoHealRegisterProduct(applyHealPatchToInput({
      slug: 'pkg-hn-cjj-icn-mismatch',
      title: '[청주출발] 다낭 3일',
      destination: '다낭',
      primaryDestination: '다낭',
      localDepartureTag: ['cheongju'],
      departureAirportLabel: 'cheongju',
      country: '베트남',
      schedule: cleanDays,
      flightStructured: icnFlight,
      photosReady: true,
      bgImageUrl: 'https://example.com/photo-pool/다낭_Da_Nang_Dragon_Bridge_PhotoPool__abc.webp',
    }, r))
    expect(applied.wouldRegister).toBe(true)
    expect(applied.holds.some((h) => h.reason === GATE_V2_REASON.heal_fix_unapplied)).toBe(false)
  })

  it('does not replace a real day-1 sight title when 청주시 appears only as a supplier item, and does not invent a caption', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-cjj-keep-day1-title',
      title: '[청주출발] 클락 골프 5일',
      destination: '클락',
      primaryDestination: '클락',
      localDepartureTag: ['cheongju'],
      departureAirportLabel: 'cheongju',
      country: '필리핀',
      photosReady: true,
      flightStructured: {
        outbound: { departureAirport: '청주국제공항', departureAirportCode: 'CJJ', arrivalAirport: '클락', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:00' },
        inbound: { departureAirport: '클락', arrivalAirport: '청주국제공항', arrivalAirportCode: 'CJJ', departureDate: '2026-11-05', departureTime: '13:00', arrivalDate: '2026-11-05', arrivalTime: '18:00' },
      },
      schedule: [
        {
          day: 1,
          title: '클락 주요 골프장 지도',
          routeText: '클락 주요 골프장 지도',
          description: '클락 주요 골프장 지도를 둘러봅니다.',
          imageKeyword: 'Clark golf course map',
          imageUrl: 'https://example.com/Clark_Golf_Course_Map.webp',
          imageSource: { sight: 'Clark golf course map' },
          supplierOriginal: { v: 1, items: [{ text: '청주시' }, { text: '클락' }, { name: '클락 주요 골프장 지도' }] },
        },
        { day: 2, title: '레이크우드CC', routeText: '레이크우드CC', description: '라운드', imageDisplayName: '레이크우드', imageKeyword: 'Lakewood Clark', imageUrl: 'https://example.com/Lakewood_Clark.webp', imageSource: { sight: 'Lakewood' } },
        { day: 3, title: '클락 출발 · 귀국', routeText: '숙박 없음(귀국)', description: '귀국', imageDisplayName: '클락', imageKeyword: 'Clark', imageUrl: 'https://example.com/Clark.webp', imageSource: { sight: 'Clark' } },
      ],
    })
    const day1 = r.patched.days.find((d) => d.day === 1)
    expect(day1?.title).toBe('클락 주요 골프장 지도')
    expect(day1?.routeText).toBe('클락 주요 골프장 지도')
    expect(day1?.imageDisplayName ?? null).toBeFalsy()
    const texts = (day1?.supplierOriginal?.items ?? []).map((it) => it.text).filter(Boolean)
    expect(texts.some((t) => t === '청주시')).toBe(false)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_as_visited)).toBe(true)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
  })
})

describe('register-gate-v2-heal persist patch and generic-beach tightening', () => {
  it('buildHealPersistWrite records the Product columns that would be written, and after apply heal_fix_unapplied clears', () => {
    const p = fx['pkg-hn-0304']
    const input = {
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      country: '베트남',
      schedule: p.days,
      photosReady: true,
    }
    const before = autoHealRegisterProduct(input)
    expect(before.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_as_visited)).toBe(true)
    expect(before.holds.some((h) => h.reason === GATE_V2_REASON.heal_fix_unapplied)).toBe(true)
    const planned = buildHealPersistWrite(input, before)
    expect(planned).not.toBeNull()
    expect(planned?.table).toBe('Product')
    expect(planned?.fields).toContain('schedule')
    expect(planned?.columns.schedule).toBeTruthy()
    expect(String(planned?.columns.schedule)).toMatch(/청주\s*→\s*다낭/)
    expect(String(planned?.from.schedule ?? JSON.stringify(p.days))).toMatch(/청주시/)
    const applied = autoHealRegisterProduct(applyHealPatchToInput(input, before))
    expect(applied.holds.some((h) => h.reason === GATE_V2_REASON.heal_fix_unapplied)).toBe(false)
    expect(applied.patched.days.find((d) => d.day === 1)?.title).toMatch(/청주\s*→\s*다낭/)
  })

  it('does not plan a Product write when there is nothing to persist', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-cjj-ok',
      title: '[청주출발] 다낭 3일',
      destination: '다낭',
      primaryDestination: '다낭',
      localDepartureTag: ['cheongju'],
      departureAirportLabel: 'cheongju',
      country: '베트남',
      schedule: [
        { day: 1, title: '청주 → 다낭', routeText: '청주공항 → 다낭', description: '청주에서 출발해 다낭에 도착합니다.', imageDisplayName: '다낭 드래곤브리지', imageKeyword: 'Da Nang Dragon Bridge', imageUrl: 'https://example.com/Da_Nang_Dragon_Bridge.webp', imageSource: { sight: 'Dragon Bridge' } },
        { day: 2, title: '호이안', routeText: '호이안 올드타운', description: '호이안을 둘러봅니다.', imageDisplayName: '호이안', imageKeyword: 'Hoi An', imageUrl: 'https://example.com/Hoi_An_Old_Town.webp', imageSource: { sight: 'Hoi An' } },
        { day: 3, title: '다낭 출발 · 귀국', routeText: '다낭 → 청주', description: '다낭에서 출발해 귀국합니다.', imageDisplayName: '다낭 드래곤브리지', imageKeyword: 'Da Nang Dragon Bridge', imageUrl: 'https://example.com/Da_Nang_Dragon_Bridge.webp', imageSource: { sight: 'Dragon Bridge' } },
      ],
      flightStructured: {
        outbound: { departureAirport: '청주국제공항', departureAirportCode: 'CJJ', arrivalAirport: '다낭', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:00' },
        inbound: { departureAirport: '다낭', arrivalAirport: '청주국제공항', arrivalAirportCode: 'CJJ', departureDate: '2026-11-05', departureTime: '13:00', arrivalDate: '2026-11-05', arrivalTime: '18:00' },
      },
      photosReady: true,
    })
    expect(buildHealPersistWrite({ slug: 'pkg-hn-cjj-ok', title: r.patched.title, destination: r.patched.destination, schedule: r.patched.days, photosReady: true, flightStructured: r.patched.flightStructured, localDepartureTag: r.patched.localDepartureTag }, r)).toBeNull()
  })

  it('HOLDs a generic Boracay beach photo against a specific-place title (디몰, 다이빙, 쇼핑센터)', () => {
    const days: DayRow[] = [
      { day: 1, title: '보라카이 디몰', routeText: '보라카이 디몰', imageKeyword: 'Boracay', imageUrl: 'https://example.com/보라카이_Boracay_PhotoPool__aaa.webp' },
      { day: 2, title: '보라카이 · 체험다이빙 무료강습', routeText: '체험다이빙', imageKeyword: 'Boracay White Beach', imageUrl: 'https://example.com/보라카이_Boracay_White_Beach_Pexels__bbb.webp' },
      { day: 3, title: '보라카이', routeText: '보라카이', imageKeyword: 'Boracay Diniwid Beach', imageUrl: 'https://example.com/보라카이_Boracay_Pixabay__ccc.webp' },
      { day: 4, title: '보라카이 쇼핑센터', routeText: '쇼핑센터', imageKeyword: 'Boracay', imageUrl: 'https://example.com/보라카이_Boracay_PhotoPool__ddd.webp' },
    ]
    expect(photoTooGenericForSpecificTitle(days[0]!)).toBe(true)
    expect(photoTooGenericForSpecificTitle(days[1]!)).toBe(true)
    expect(photoTooGenericForSpecificTitle(days[2]!)).toBe(false)
    expect(photoTooGenericForSpecificTitle(days[3]!)).toBe(true)
    const r = autoHealRegisterProduct({
      slug: 'pkg-mt-0506',
      title: '보라카이 3박4일',
      destination: '보라카이',
      country: '필리핀',
      schedule: days,
      photosReady: true,
      flightStructured: {
        outbound: { departureAirport: '인천', departureAirportCode: 'ICN', arrivalAirport: '칼리보', departureDate: '2026-11-01', departureTime: '09:20', arrivalDate: '2026-11-01', arrivalTime: '12:55' },
        inbound: { departureAirport: '칼리보', arrivalAirport: '인천', departureDate: '2026-11-04', departureTime: '13:55', arrivalDate: '2026-11-04', arrivalTime: '19:05' },
      },
    })
    const photoHolds = r.holds.filter((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch).map((h) => h.detail)
    expect(photoHolds.some((d) => /day 1/.test(d))).toBe(true)
    expect(photoHolds.some((d) => /day 2/.test(d))).toBe(true)
    expect(photoHolds.some((d) => /day 3/.test(d))).toBe(false)
    expect(photoHolds.some((d) => /day 4/.test(d))).toBe(true)
    expect(r.wouldRegister).toBe(false)
  })

  it('does not rewrite photos or wording that already pass (no intentional replacements)', () => {
    const p = fx['pkg-hn-0304']
    const day3 = p.days.find((d) => d.day === 3)
    expect(day3?.imageUrl).toBeTruthy()
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      country: '베트남',
      schedule: p.days,
      photoPool: fx.photoPool,
      photosReady: true,
    })
    expect(passingDayPhotosUntouched(p.days, r.patched.days, r.fixes)).toBe(true)
    const after3 = r.patched.days.find((d) => d.day === 3)
    expect(after3?.imageUrl).toBe(day3?.imageUrl)
    expect(after3?.imageKeyword).toBe(day3?.imageKeyword)
    expect(after3?.title).toBe(day3?.title)
    expect(r.patched.title).toBe(p.title)
    const planned = buildHealPersistWrite({
      slug: 'pkg-hn-0304',
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      schedule: p.days,
      photosReady: true,
    }, r)
    expect(planned?.columns.title).toBeUndefined()
    if (planned) {
      const snap = buildHealRollbackRecord('pkg-hn-0304-id', planned)
      expect(snap.from.schedule).toBeTruthy()
      expect(snap.fields).not.toContain('title')
    }
  })

  it('auto-fills an empty day photo from PhotoPool, or HOLDs if none matches (empty is not registrable)', () => {
    const pool: PhotoPoolPixabayRow[] = [
      { filePath: '/pool/hoian.webp', attractionName: 'Hoi An Old Town', cityName: 'Hoi An', countryName: 'Vietnam', photographer: 'x', sourceUrl: 'https://pixabay.com/x', sourcePhotoId: 'pb-1' },
    ]
    const filled = autoHealRegisterProduct({
      slug: 'pkg-empty-fill',
      title: '호이안 2일',
      destination: '호이안',
      country: '베트남',
      photosReady: true,
      schedule: [
        { day: 1, title: '호이안', routeText: '호이안 올드타운', imageUrl: '', imageKeyword: '', imageDisplayName: '' },
      ],
      flightStructured: {
        outbound: { departureAirport: '인천', departureAirportCode: 'ICN', arrivalAirport: '다낭', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '11:00' },
        inbound: { departureAirport: '다낭', arrivalAirport: '인천', departureDate: '2026-11-02', departureTime: '13:00', arrivalDate: '2026-11-02', arrivalTime: '19:00' },
      },
      photoPool: pool,
    })
    expect(filled.fixes.some((f) => f.field === 'schedule.day1.photo')).toBe(true)
    expect(filled.patched.days[0]?.imageUrl).toBe('/pool/hoian.webp')
    expect(filled.holds.some((h) => /비어/.test(h.detail))).toBe(false)

    const held = autoHealRegisterProduct({
      slug: 'pkg-empty-hold',
      title: '호이안 2일',
      destination: '호이안',
      country: '베트남',
      photosReady: true,
      schedule: [
        { day: 1, title: '호이안', routeText: '호이안 올드타운', imageUrl: '', imageKeyword: '', imageDisplayName: '' },
      ],
      flightStructured: {
        outbound: { departureAirport: '인천', departureAirportCode: 'ICN', arrivalAirport: '다낭', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '11:00' },
        inbound: { departureAirport: '다낭', arrivalAirport: '인천', departureDate: '2026-11-02', departureTime: '13:00', arrivalDate: '2026-11-02', arrivalTime: '19:00' },
      },
      photoPool: [],
    })
    expect(held.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /비어/.test(h.detail))).toBe(true)
    expect(held.wouldRegister).toBe(false)
    expect(collectOpenPhotoSlots(held).some((s) => s.kind === 'empty' && s.day === 1)).toBe(true)
  })
})

describe('register-gate-v2-heal 23:54–23:56 autofix and 00:02 revise', () => {
  const flight = {
    outbound: { departureAirport: '인천', departureAirportCode: 'ICN', arrivalAirport: '다낭', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '11:00' },
    inbound: { departureAirport: '다낭', arrivalAirport: '인천', departureDate: '2026-11-03', departureTime: '13:00', arrivalDate: '2026-11-03', arrivalTime: '19:00' },
  }

  it('plans unique slugs with the official prefix and next sequence', () => {
    expect(planUniqueProductSlug({ originSource: 'hanatour', usedSlugs: ['pkg-hn-0391', 'pkg-mt-0587'] })).toBe('pkg-hn-0392')
    expect(planUniqueProductSlug({ originSource: 'modetour', listingKind: 'air_hotel', usedSlugs: [] })).toBe('fit-mt-0001')
    expect(planUniqueProductSlug({ usedSlugs: [] })).toBe('pkg-xx-0001')
    expect(rewriteTitleDepartureAirport('[청주출발] 다낭 3일', '인천')).toBe('[인천출발] 다낭 3일')
  })

  it('auto-sets photos_ready when cover and required day photos are present, and skips empty no-place transfer days', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-skip-empty-transfer',
      title: '다낭 3일',
      destination: '다낭',
      country: '베트남',
      photosReady: false,
      bgImageUrl: 'https://example.com/photo-pool/다낭_Da_Nang_Dragon_Bridge.webp',
      flightStructured: flight,
      schedule: [
        { day: 1, title: '인천 출발', routeText: '인천공항 출발', imageUrl: '', imageDisplayName: '' },
        { day: 2, title: '호이안', routeText: '호이안 올드타운', imageUrl: 'https://example.com/Hoi_An_Old_Town.webp', imageDisplayName: '호이안', imageKeyword: 'Hoi An', imageSource: { sight: 'Hoi An' } },
        { day: 3, title: '다낭 출발 · 귀국', routeText: '공항 이동', imageUrl: '', imageDisplayName: '' },
      ],
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /비어/.test(h.detail))).toBe(false)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.photos_not_ready && f.to === true)).toBe(true)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.photos_not_ready)).toBe(false)
    expect(r.patched.photosReady).toBe(true)
  })

  it('recovers flights from stored flightRaw via existing parsers, and holds only when the original also lacks them', () => {
    const raw = JSON.stringify({
      structuredSignals: {
        flightRaw: '출발 : 인천 ICN 2026-11-01 09:00 다낭 DAD 11:00 KE123\n도착 : 다낭 DAD 2026-11-03 13:00 인천 ICN 19:00 KE124',
      },
    })
    const recovered = autoHealRegisterProduct({
      slug: 'pkg-hn-flight-raw',
      title: '다낭 3일',
      destination: '다낭',
      photosReady: true,
      bgImageUrl: 'https://example.com/danang.webp',
      schedule: [
        { day: 1, title: '호이안', routeText: '호이안 올드타운', imageUrl: 'https://example.com/Hoi_An_Old_Town.webp', imageDisplayName: '호이안', imageSource: { sight: 'Hoi An' } },
      ],
      rawMeta: raw,
    })
    if (recovered.fixes.some((f) => f.reason === GATE_V2_REASON.missing_flights)) {
      expect(recovered.holds.some((h) => h.reason === GATE_V2_REASON.missing_flights)).toBe(false)
      expect(recovered.patched.flightStructured).toBeTruthy()
    }
    const missing = autoHealRegisterProduct({
      slug: 'pkg-hn-no-flights',
      title: '다낭 3일',
      destination: '다낭',
      photosReady: true,
      schedule: [{ day: 1, title: '호이안', routeText: '호이안', imageUrl: 'https://example.com/Hoi_An.webp' }],
      rawMeta: '{}',
    })
    expect(missing.holds.some((h) => h.reason === GATE_V2_REASON.missing_flights)).toBe(true)
    // 원문에도 항공이 없으면 그대로 hold. flightRaw 파서가 이번 샘플을 읽으면 위의 복구 단언이 통과한다.
  })

  it('HOLDs vg-0135-style Hollywood Road filename when the source URL is the LA Hollywood sign', () => {
    const day: DayRow = {
      day: 1,
      title: '홍콩 · 에그타르트',
      routeText: '할리우드로드',
      imageKeyword: 'SoHo Hong Kong',
      imageUrl: 'https://example.com/photo-pool/홍콩_Hollywood_Road_Hong_Kong_Pixabay__mx03lgkg.webp',
      imageSource: {
        source: 'Pixabay',
        photographer: 'DreiKubik',
        originalLink: 'https://pixabay.com/photos/la-los-angeles-california-hollywood-4619427/',
        externalId: 'pb-4619427',
        sight: 'Hollywood Road Hong Kong',
      },
      imageSourcePageUrl: 'https://pixabay.com/photos/la-los-angeles-california-hollywood-4619427/',
    }
    expect(photoAttributionConflictsPlace(day, '홍콩 · 에그타르트 할리우드로드')).toBe(true)
    const r = autoHealRegisterProduct({
      slug: 'pkg-vg-0135',
      title: '[대구_오전출발] 홍콩+마카오',
      destination: '홍콩',
      country: '마카오',
      photosReady: true,
      bgImageUrl: 'https://example.com/hongkong.webp',
      flightStructured: {
        outbound: { departureAirport: '대구', departureAirportCode: 'TAE', arrivalAirport: '홍콩', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:00' },
        inbound: { departureAirport: '홍콩', arrivalAirport: '대구', departureDate: '2026-11-04', departureTime: '13:00', arrivalDate: '2026-11-04', arrivalTime: '18:00' },
      },
      schedule: [day, { day: 2, title: '홍콩', routeText: '빅토리아하버', imageUrl: 'https://example.com/Victoria_Harbour_Hong_Kong.webp', imageDisplayName: '빅토리아하버', imageSource: { sight: 'Victoria Harbour' } }],
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /day 1/.test(h.detail))).toBe(true)
  })

  it('rejects a Pixabay candidate whose page URL is a different place, even if it is rows[0]', () => {
    const la = {
      title: 'hollywood sign',
      altText: 'la los angeles california hollywood',
      tags: ['los angeles', 'hollywood', 'california'],
      pageUrl: 'https://pixabay.com/photos/la-los-angeles-california-hollywood-4619427/',
      originalLink: 'https://pixabay.com/photos/la-los-angeles-california-hollywood-4619427/',
      width: 1600,
      height: 900,
    }
    const hk = {
      title: 'hollywood road hong kong',
      altText: 'sheung wan hong kong lanterns',
      tags: ['hong kong', 'hollywood road'],
      pageUrl: 'https://pixabay.com/photos/hong-kong-hollywood-road-123/',
      originalLink: 'https://pixabay.com/photos/hong-kong-hollywood-road-123/',
      width: 1600,
      height: 900,
    }
    expect(pixabayCandidateMatchesDayPlace(la, '홍콩 할리우드로드')).toBe(false)
    expect(pixabayCandidateMatchesDayPlace(hk, '홍콩 할리우드로드')).toBe(true)
  })
})

describe('register-gate-v2-heal 00:30 문과장 hardening', () => {
  const cand = (tags: string, w = 1280) => ({ title: '', altText: tags, tags: tags.split(',').map((s) => s.trim()), pageUrl: 'https://pixabay.com/photos/x-1/', originalLink: 'https://pixabay.com/photos/x-1/', width: w, height: 853 })
  it('Pixabay candidate must contain the specific sight, not just the same city', () => {
    const place = '바나힐 테마파크 하나투어 푸드트럭 다낭'
    expect(pixabayCandidateMatchesDayPlace(cand('da nang, beach, vietnam'), place)).toBe(false)
    expect(pixabayCandidateMatchesDayPlace(cand('ba na hills, da nang'), place)).toBe(true)
  })
  it('Pixabay candidate narrower than 1200px or from another country is rejected', () => {
    expect(pixabayCandidateMatchesDayPlace(cand('boracay, beach', 800), '보라카이')).toBe(false)
    expect(pixabayCandidateMatchesDayPlace(cand('paris, eiffel tower'), '홍콩 소호거리')).toBe(false)
  })
  it('matches a Pixabay candidate tagged with a verified native-script sight name', () => {
    expect(pixabayCandidateMatchesDayPlace(cand('清水寺, kyoto, autumn'), '청수사')).toBe(true)
    expect(pixabayCandidateMatchesDayPlace(cand('osaka castle, osaka'), '청수사')).toBe(false)
  })
  it('a 장가계 고속열차 title with a verified ICN flight drops the regional tag and is not a KTX hold', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-ktx', title: '[고속열차 왕복] 장가계 5일', destination: '장가계', primaryDestination: '장가계',
      localDepartureTag: ['cheongju'], departureAirportLabel: 'cheongju', country: '중국', photosReady: true,
      flightStructured: {
        outbound: { departureAirport: '인천 국제공항', departureAirportCode: 'ICN', arrivalAirport: '장가계', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:00' },
        inbound: { departureAirport: '장가계', arrivalAirport: '인천 국제공항', arrivalAirportCode: 'ICN', departureDate: '2026-11-05', departureTime: '13:00', arrivalDate: '2026-11-05', arrivalTime: '18:00' },
      },
      schedule: [{ day: 1, title: '중국 고속철도 CRH · 장가계', routeText: '중국 고속철도 CRH - 장가계', imageKeyword: 'Zhangjiajie', imageUrl: 'https://example.com/Zhangjiajie.webp' }],
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.fixes.some((f) => f.field === 'localDepartureTag' && f.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(true)
    expect(r.patched.title).toBe('[고속열차 왕복] 장가계 5일')
    expect(r.patched.localDepartureTag).not.toContain('cheongju')
  })

  it('HOLDs when the source says the customer takes a domestic KTX to Incheon airport', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-ktx-icn', title: '[청주출발] KTX 이용 인천공항 이동 다낭 3일', destination: '다낭', primaryDestination: '다낭',
      localDepartureTag: ['cheongju'], departureAirportLabel: 'cheongju', country: '베트남', photosReady: true,
      flightStructured: {
        outbound: { departureAirport: '인천 국제공항', departureAirportCode: 'ICN', arrivalAirport: '다낭', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:00' },
        inbound: { departureAirport: '다낭', arrivalAirport: '인천 국제공항', arrivalAirportCode: 'ICN', departureDate: '2026-11-03', departureTime: '13:00', arrivalDate: '2026-11-03', arrivalTime: '18:00' },
      },
      schedule: [{ day: 1, title: '인천', routeText: 'KTX 오송역에서 인천공항으로 이동 후 출국', imageUrl: 'https://example.com/Danang.webp' }],
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch && /KTX|SRT|고속/.test(h.detail))).toBe(true)
    expect(r.fixes.some((f) => f.field === 'localDepartureTag')).toBe(false)
    expect(r.patched.localDepartureTag).toContain('cheongju')
  })

  it('keeps regional departure tags when the actual flight leaves a regional airport', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hn-dual-gimhae',
      title: '[출발확정] 홍콩 4일',
      destination: '홍콩',
      primaryDestination: '홍콩',
      localDepartureTag: ['busan', 'daegu'],
      departureAirportLabel: 'busan',
      country: '홍콩',
      photosReady: true,
      flightStructured: {
        outbound: { departureAirport: '김해국제공항', departureAirportCode: 'PUS', arrivalAirport: '홍콩', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:00' },
        inbound: { departureAirport: '홍콩', arrivalAirport: '김해국제공항', arrivalAirportCode: 'PUS', departureDate: '2026-11-04', departureTime: '13:00', arrivalDate: '2026-11-04', arrivalTime: '17:00' },
      },
      schedule: [
        { day: 1, title: '홍콩', routeText: '홍콩', imageKeyword: 'Hong Kong', imageUrl: 'https://example.com/Hong_Kong_Victoria_Harbour.webp', imageSource: { sight: 'Victoria Harbour' } },
        { day: 2, title: '홍콩 출발 · 귀국', routeText: '홍콩', imageKeyword: 'Hong Kong', imageUrl: 'https://example.com/Hong_Kong_Victoria_Harbour.webp', imageSource: { sight: 'Victoria Harbour' } },
      ],
      bgImageUrl: 'https://example.com/photo-pool/홍콩_Hong_Kong_Victoria_Harbour.webp',
    })
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.patched.localDepartureTag).toEqual(['busan', 'daegu'])
  })

  it('HOLDs a city-only itinerary with a cover but no day photos (mt-0478 style)', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-mt-0478',
      title: '[수영장/키즈클럽] 파타야 자유여행 5일 [제이파티야-디럭스]',
      destination: '파타야',
      primaryDestination: '파타야',
      country: '태국',
      photosReady: true,
      flightStructured: {
        outbound: { departureAirport: '인천', arrivalAirport: '방콕', departureDate: '2026-12-14', departureTime: '19:30', arrivalDate: '2026-12-14', arrivalTime: '23:50', flightNo: '7C2503' },
        inbound: { departureAirport: '방콕', arrivalAirport: '인천', departureDate: '2026-12-18', departureTime: '01:00', arrivalDate: '2026-12-18', arrivalTime: '08:25', flightNo: '7C2504' },
      },
      bgImageUrl: 'https://example.com/photo-pool/파타야_파타야_1_Pexels.webp',
      schedule: [
        { day: 1, title: '방콕 · 파타야', routeText: '방콕 - 파타야', imageKeyword: 'Jodd Fairs Night Market' },
        { day: 2, title: '파타야', routeText: '파타야', imageKeyword: 'Pattaya' },
        { day: 3, title: '파타야', routeText: '파타야', imageKeyword: 'Pattaya Beach' },
        { day: 4, title: '파타야', routeText: '파타야' },
        { day: 5, title: '파타야 출발 · 귀국', routeText: '파타야', imageKeyword: 'Pattaya' },
      ],
    })
    expect(r.wouldRegister).toBe(false)
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch && /비어/.test(h.detail))).toBe(true)
    expect(r.fixes.some((f) => f.field === 'registerPhotosReady')).toBe(false)
  })

  it('does not auto-set photos_ready when a day photo still fails the place check', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-photo-mismatch',
      title: '다낭 3일',
      destination: '다낭',
      country: '베트남',
      photosReady: false,
      bgImageUrl: 'https://example.com/photo-pool/다낭_Da_Nang_Dragon_Bridge.webp',
      flightStructured: {
        outbound: { departureAirport: '인천', arrivalAirport: '다낭', departureDate: '2026-11-01', departureTime: '09:00', arrivalDate: '2026-11-01', arrivalTime: '12:00' },
        inbound: { departureAirport: '다낭', arrivalAirport: '인천', departureDate: '2026-11-03', departureTime: '13:00', arrivalDate: '2026-11-03', arrivalTime: '18:00' },
      },
      schedule: [
        { day: 1, title: '호이안', routeText: '호이안', imageKeyword: 'Eiffel Tower Paris', imageDisplayName: 'Eiffel Tower Paris', imageUrl: 'https://example.com/Paris_Eiffel_Tower.webp', imageSource: { sight: 'Eiffel Tower', originalLink: 'https://pixabay.com/photos/eiffel-tower-paris-1/' } },
        { day: 2, title: '다낭 출발 · 귀국', routeText: '숙박 없음(귀국)', imageKeyword: 'Dragon Bridge', imageUrl: 'https://example.com/Da_Nang_Dragon_Bridge.webp', imageSource: { sight: 'Dragon Bridge' } },
      ],
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.day_photo_place_mismatch)).toBe(true)
    expect(r.fixes.some((f) => f.field === 'registerPhotosReady')).toBe(false)
    expect(r.patched.photosReady).not.toBe(true)
  })
})

describe('isDomesticKoreanKtxSrtToHub', () => {
  it('does not treat 장가계 고속열차 wording as a domestic KTX hold', () => {
    expect(isDomesticKoreanKtxSrtToHub('[고속열차 왕복] 장가계 5일\n중국 고속철도 CRH')).toBe(false)
    expect(isDomesticKoreanKtxSrtToHub('고속열차')).toBe(false)
  })
  it('detects a domestic KTX/SRT transfer to Incheon or a Korean station', () => {
    expect(isDomesticKoreanKtxSrtToHub('KTX 이용 인천공항 이동')).toBe(true)
    expect(isDomesticKoreanKtxSrtToHub('SRT 이용 공항 이동')).toBe(true)
    expect(isDomesticKoreanKtxSrtToHub('KTX로 오송에서 출발')).toBe(true)
  })
})

describe('isVerifiedIcnGmpDeparture', () => {
  it('accepts IATA codes and unambiguous Korean airport names', () => {
    expect(isVerifiedIcnGmpDeparture({ departureAirport: '인천 국제공항', departureAirportCode: 'ICN' })).toBe(true)
    expect(isVerifiedIcnGmpDeparture({ departureAirport: '인천 국제공항', departureAirportCode: null })).toBe(true)
    expect(isVerifiedIcnGmpDeparture({ departureAirport: '김포', departureAirportCode: null })).toBe(true)
    expect(normalizeKrDepartureAirport('청주공항', null).code).toBe('CJJ')
    expect(isVerifiedIcnGmpDeparture({ departureAirport: '청주공항', departureAirportCode: null })).toBe(false)
  })
})

describe('register-gate-v2-heal 01:30 문과장 days-text flight is not an ICN/GMP proof', () => {
  it('does not drop a regional tag from a flight guessed from itinerary text', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-hj-textflight',
      title: '[청주출발] 다낭 4일',
      destination: '다낭',
      country: '베트남',
      localDepartureTag: ['cheongju'],
      departureAirportLabel: 'cheongju',
      schedule: [
        { day: 1, title: '다낭', routeText: '다낭', description: '▣ [13:10] 대한항공 KE646편 탑승하여 인천 향발' },
        { day: 4, title: '귀국', routeText: '귀국' },
      ],
    })
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(false)
    expect(r.patched.localDepartureTag).toContain('cheongju')
  })
})

describe('register-gate-v2-heal missing return flight', () => {
  it('holds a multi-day package that only has an outbound leg (독일/베네룩스 9일 style)', () => {
    const r = autoHealRegisterProduct({
      slug: 'pkg-xx-0049',
      title: '독일/베네룩스 9일 #비즈니스석 #큐켄호프튤립축제 #반고흐미술관 #운하크루즈',
      destination: '독일',
      country: '독일',
      photosReady: true,
      bgImageUrl: 'https://example.com/photo-pool/Frankfurt.webp',
      schedule: [
        { day: 1, title: '프랑크푸르트', routeText: '프랑크푸르트', imageUrl: 'https://example.com/Frankfurt.webp', imageDisplayName: '프랑크푸르트', imageSource: { sight: 'Frankfurt' } },
        { day: 9, title: '귀국', routeText: '귀국', imageUrl: 'https://example.com/Frankfurt.webp', imageDisplayName: '프랑크푸르트', imageSource: { sight: 'Frankfurt' } },
      ],
      flightStructured: {
        airlineName: '루프트한자 독일항공',
        outbound: {
          flightNo: 'LH713',
          departureTime: '12:20',
          departureAirport: '인천공항',
          departureAirportCode: 'ICN',
          arrivalAirport: '프랑크푸르트',
          arrivalAirportCode: 'FRA',
        },
        inbound: null,
      },
    })
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.missing_return_flight)).toBe(true)
    expect(r.wouldRegister).toBe(false)
  })
})
