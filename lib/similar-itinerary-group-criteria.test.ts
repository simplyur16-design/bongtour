/**
 * 비슷한 일정 묶음 기준 — 실제 상품 샘플(2026-12-11 DB 읽기): lib/__fixtures__/similar-group-criteria-1211.samples.json
 * 스페인/포르투갈 7박9일(교원·하나), 대구출발 방콕/파타야(하나·참좋은), 부산출발 후쿠오카/벳부(노랑·모두),
 * 반대 예: 다낭 3박5일 인천(참좋은) vs 부산(하나)은 묶이지 않는다.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildSimilarSeries,
  deriveStayCitySequence,
  isSimilarCompareSupplierKey,
  pickSimilarSeriesForCompare,
  sameSimilarGroup,
  similarGroupDepartureAirport,
  similarGroupKind,
  staySequencesMostlyMatch,
  type SimilarGroupFacts,
} from '@/lib/similar-itinerary-group-criteria'
import { resolveSimilarGroupDefaultWeek } from '@/lib/similar-itinerary-compare-week'
import { deriveTripNightsDays } from '@/lib/derive-trip-nights-days'

type Sample = {
  id: string
  slug: string
  title: string
  duration: string | null
  tripNights: number | null
  tripDays: number | null
  listingKind: string | null
  productType: string | null
  localDepartureTag: string[]
  departureAirportLabel: string | null
  departureAirports: string[]
  scheduleRows: Array<{ day: number; cities: string[] | null; routeText: string | null }>
  itineraryDays: Array<{ day: number; city: string | null }>
}
const SAMPLES: Sample[] = JSON.parse(readFileSync('lib/__fixtures__/similar-group-criteria-1211.samples.json', 'utf8'))
const bySlug = new Map(SAMPLES.map((s) => [s.slug, s]))

function facts(slug: string): SimilarGroupFacts {
  const s = bySlug.get(slug)!
  const length = { duration: s.duration, title: s.title, tripNights: s.tripNights, tripDays: s.tripDays, scheduleDayCount: s.itineraryDays.length || null }
  return {
    id: s.id,
    kind: similarGroupKind(s),
    length,
    airport: similarGroupDepartureAirport(s),
    stay: deriveStayCitySequence({ scheduleRows: s.scheduleRows, itineraryDays: s.itineraryDays, tripDays: deriveTripNightsDays(length).tripDays }),
  }
}

describe('similar group criteria 1211 (real samples)', () => {
  it('스페인/포르투갈 7박9일 교원·하나 — 인천·같은 도시 순서로 한 묶음', () => {
    const a = facts('pkg-ky-0007')
    const b = facts('pkg-hn-0303')
    expect(a.airport).toBe('incheon')
    expect(a.stay.seq).toEqual(['스페인', '포르투갈', '스페인'])
    expect(b.stay.seq).toEqual(['스페인', '포르투갈', '스페인'])
    expect(sameSimilarGroup(a, b)).toBe(true)
  })

  it('대구출발 방콕/파타야 — 지방출발 태그가 출발일 행 공항보다 먼저, 같은 대구끼리 묶음', () => {
    const a = facts('pkg-hn-0192')
    const b = facts('pkg-vg-0133')
    expect(a.airport).toBe('daegu')
    expect(b.airport).toBe('daegu')
    expect(a.stay.seq).toEqual(['방콕', '파타야', '방콕'])
    expect(sameSimilarGroup(a, b)).toBe(true)
  })

  it('부산출발 후쿠오카/벳부 3일 — 박 수가 없는 두 상품도 일수가 같으면 묶음', () => {
    const a = facts('pkg-yb-0141')
    const b = facts('pkg-mt-0420')
    expect(a.airport).toBe('busan')
    expect(a.stay.seq).toEqual(b.stay.seq)
    expect(sameSimilarGroup(a, b)).toBe(true)
  })

  it('반대 예: 다낭 3박5일 인천 vs 부산은 묶지 않는다(인천끼리는 묶음)', () => {
    const icn = facts('pkg-vg-0035')
    const pus = facts('pkg-hn-0141')
    expect(icn.airport).toBe('incheon')
    expect(pus.airport).toBe('busan')
    expect(staySequencesMostlyMatch(icn.stay, pus.stay)).toBe(true)
    expect(sameSimilarGroup(icn, pus)).toBe(false)
    expect(sameSimilarGroup(icn, facts('pkg-hn-0287'))).toBe(true)
  })

  it('하루 차이는 넓히지 않고, 유형이 다르면 묶지 않는다', () => {
    const a = facts('pkg-vg-0035')
    expect(sameSimilarGroup(a, { ...a, id: 'x', length: { duration: '3박 4일' } })).toBe(false)
    expect(sameSimilarGroup(a, { ...a, id: 'y', length: { duration: '4박 6일' } })).toBe(false)
    expect(sameSimilarGroup(a, { ...a, id: 'z', kind: 'fit' })).toBe(false)
  })

  it('출발공항을 모르면 묶지 않는다(인천으로 짐작하지 않음)', () => {
    expect(similarGroupDepartureAirport({ localDepartureTag: [], departureAirportLabel: null, departureAirports: [] })).toBeNull()
    expect(similarGroupDepartureAirport({ departureAirports: ['인천국제공항', '김해'] })).toBeNull()
    expect(similarGroupDepartureAirport({ departureAirports: ['인천국제공항', null] })).toBe('incheon')
    const a = facts('pkg-vg-0035')
    expect(sameSimilarGroup(a, { ...a, id: 'u', airport: null })).toBe(false)
  })

  it('도시 순서: 긴 쪽 기준 80% 이상만, 도시 4개 이하면 사실상 똑같아야 한다', () => {
    const st = (seq: string[]) => ({ seq, resolvedRatio: 1 })
    expect(staySequencesMostlyMatch(st(['A', 'B', 'C', 'D']), st(['A', 'B', 'C']))).toBe(false)
    expect(staySequencesMostlyMatch(st(['A', 'B', 'C', 'D', 'E']), st(['A', 'B', 'C', 'D']))).toBe(true)
    expect(staySequencesMostlyMatch(st(['A']), st(['B']))).toBe(false)
    expect(staySequencesMostlyMatch(st(['A']), { seq: ['A'], resolvedRatio: 0.4 })).toBe(false)
  })

  it('전체 묶음 만들기 — 샘플 9개가 기대한 묶음으로 나뉜다', () => {
    const all = SAMPLES.map((s) => facts(s.slug))
    const { series, ungrouped } = buildSimilarSeries(all)
    expect(ungrouped).toHaveLength(0)
    const slugOf = new Map(SAMPLES.map((s) => [s.id, s.slug]))
    const sets = series.map((g) => g.members.map((m) => slugOf.get(m.id)).sort().join(','))
    expect(sets).toContain('pkg-hn-0303,pkg-ky-0007')
    expect(sets).toContain('pkg-hn-0192,pkg-vg-0133')
    expect(sets).toContain('pkg-mt-0420,pkg-yb-0141')
    expect(sets).toContain('pkg-hn-0287,pkg-vg-0035')
    expect(sets).toContain('pkg-hn-0141')
  })

  it('기본 주 = 여행사 2곳 이상 출발하는 가장 가까운 주, 없으면 가까운 주, 고른 주가 있으면 그 주', () => {
    const o = (ws: string, supplierCount: number) => ({ weekStartYmd: ws, weekEndYmd: ws, productCount: supplierCount, supplierCount })
    const opts = [o('2026-12-14', 1), o('2026-12-21', 2), o('2026-12-28', 3)]
    expect(resolveSimilarGroupDefaultWeek(null, opts)).toBe('2026-12-21')
    expect(resolveSimilarGroupDefaultWeek('2026-12-14', opts)).toBe('2026-12-14')
    expect(resolveSimilarGroupDefaultWeek('2027-01-04', opts)).toBe('2026-12-21')
    expect(resolveSimilarGroupDefaultWeek(null, [o('2026-12-14', 1)])).toBe('2026-12-14')
    expect(resolveSimilarGroupDefaultWeek(null, [])).toBeNull()
  })

  it('김포·인천은 다른 공항 — 따로 묶는다(사장님 2026-12-11 22:18 「김포·인천 따로 봐」)', () => {
    expect(similarGroupDepartureAirport({ departureAirportLabel: 'gimpo' })).toBe('gimpo')
    expect(similarGroupDepartureAirport({ departureAirports: ['김포국제공항'] })).toBe('gimpo')
    expect(similarGroupDepartureAirport({ departureAirports: ['인천국제공항'] })).toBe('incheon')
    expect(similarGroupDepartureAirport({ departureAirports: ['김포국제공항', '인천국제공항'] })).toBeNull()
    const a = facts('pkg-ky-0007')
    const b = facts('pkg-hn-0303')
    expect(sameSimilarGroup(a, b)).toBe(true)
    expect(sameSimilarGroup(a, { ...b, airport: 'gimpo' })).toBe(false)
  })

  it('비교 공급사 = 기존 7개 + 한진(「한진도 넣어」), 그 밖은 넣지 않음', () => {
    for (const k of ['hanatour', 'modetour', 'ybtour', 'verygoodtour', 'kyowontour', 'lottetour', 'hanjintour']) {
      expect(isSimilarCompareSupplierKey(k)).toBe(true)
    }
    expect(isSimilarCompareSupplierKey('windsor')).toBe(false)
    expect(isSimilarCompareSupplierKey('etc')).toBe(false)
    expect(isSimilarCompareSupplierKey(null)).toBe(false)
  })

  it('기준 상품 없이 연 비교 페이지 — 여행사 가장 많은 묶음 하나(다낭: 인천 하나·참좋은, 부산 하나는 빠짐)', () => {
    const sup = (slug: string) => (slug.startsWith('pkg-vg') ? 'verygoodtour' : 'hanatour')
    const items = ['pkg-hn-0287', 'pkg-vg-0035', 'pkg-hn-0141'].map((slug) => ({ ...facts(slug), supplierKey: sup(slug) }))
    const slugOf = new Map(SAMPLES.map((s) => [s.id, s.slug]))
    const picked = pickSimilarSeriesForCompare(items).map((m) => slugOf.get(m.id)).sort()
    expect(picked).toEqual(['pkg-hn-0287', 'pkg-vg-0035'])
    expect(pickSimilarSeriesForCompare([])).toEqual([])
  })
})
