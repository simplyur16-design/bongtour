import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  autoHealRegisterProduct,
  GATE_V2_REASON,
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
  it('pkg-hn-0303: [부산출발] tag vs ICN, copied 16:20 times, Madrid last day vs Barcelona return — auto-fix tag/times, hold return city', () => {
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
    expect(r.holds.some((h) => h.reason === GATE_V2_REASON.return_city_flight_mismatch)).toBe(true)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.departure_city_flight_mismatch)).toBe(true)
    expect(r.fixes.some((f) => f.reason === GATE_V2_REASON.flight_times_inconsistent)).toBe(true)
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
    expect(r.wouldHold).toBe(false)
    expect(r.wouldRegister).toBe(true)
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
    expect(r.wouldHold).toBe(false)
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
    })
    expect(r.holds).toEqual([])
    expect(r.wouldRegister).toBe(true)
  })
})
