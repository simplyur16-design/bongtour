import { describe, expect, it } from 'vitest'
import {
  buildOverseasCountryCityNightsView,
  buildOverseasListEntries,
  isOverseasCountryCityNightsListUrl,
  regionalAirportNote,
  type OverseasListCatalogItem,
  type OverseasListProductRow,
} from '@/lib/overseas-country-city-nights-list'

function sched(cities: string[]): string {
  return JSON.stringify(cities.map((c, i) => ({ day: i + 1, cities: [c], routeText: c })))
}

function row(over: Partial<OverseasListProductRow> & { id: string }): OverseasListProductRow {
  return {
    slug: over.id,
    title: '오사카 3박4일',
    duration: '3박 4일',
    tripNights: 3,
    tripDays: 4,
    listingKind: 'travel',
    productType: 'travel',
    originSource: 'hanatour',
    primaryDestination: '오사카',
    destination: '오사카',
    localDepartureTag: [],
    departureAirportLabel: 'incheon',
    departureAirports: [],
    schedule: sched(['오사카', '오사카', '오사카', '오사카']),
    itineraryDays: [],
    ...over,
  }
}

function item(id: string, over: Partial<OverseasListCatalogItem> = {}): OverseasListCatalogItem {
  return {
    id,
    slug: id,
    title: id,
    originSource: 'hanatour',
    duration: '3박 4일',
    coverImageUrl: `https://img/${id}.jpg`,
    effectivePricePerPersonKrw: 1000000,
    browseCountry: '일본',
    countryRowLabel: '오사카',
    ...over,
  }
}

describe('buildOverseasListEntries', () => {
  it('여행사 2곳 이상이 같은 도시·박일·공항·도시 순서면 묶음 하나 + 비교 페이지 href(group=기준 slug)', () => {
    const e = buildOverseasListEntries([
      row({ id: 'a1', originSource: 'hanatour' }),
      row({ id: 'a2', originSource: 'ybtour' }),
    ])
    expect(e).toHaveLength(1)
    expect(e[0]!.city).toBe('오사카')
    expect(e[0]!.lengthLabel).toBe('3박4일')
    expect(e[0]!.memberIds.sort()).toEqual(['a1', 'a2'])
    const href = e[0]!.href!
    expect(href.startsWith('/travel/similar-itinerary-compare?')).toBe(true)
    const q = new URL(href, 'https://x').searchParams
    expect(q.get('place')).toBe('오사카')
    expect(q.get('kind')).toBe('package')
    expect(q.get('group')).toBe('a1')
    expect(q.get('from')).toBeNull()
  })

  it('같은 여행사 상품끼리만이면 묶지 않고 상품마다 단독 항목', () => {
    const e = buildOverseasListEntries([row({ id: 'a1' }), row({ id: 'a2' })])
    expect(e).toHaveLength(2)
    expect(e.every((x) => x.memberIds.length === 1 && x.href === null)).toBe(true)
  })

  it('출발공항을 모르면 묶지 않지만 목록에서 빠지지 않는다', () => {
    const e = buildOverseasListEntries([
      row({ id: 'a1', departureAirportLabel: null }),
      row({ id: 'a2', originSource: 'ybtour', departureAirportLabel: null }),
    ])
    expect(e.map((x) => x.memberIds).flat().sort()).toEqual(['a1', 'a2'])
    expect(e.every((x) => x.href === null)).toBe(true)
  })

  it('박을 모르면 「4일」, 박을 지어내지 않는다', () => {
    const e = buildOverseasListEntries([row({ id: 'a1', title: '오사카 여행', duration: '4일', tripNights: null, tripDays: 4 })])
    expect(e[0]!.lengthLabel).toBe('4일')
  })

  it('다른 박일은 다른 항목', () => {
    const e = buildOverseasListEntries([
      row({ id: 'a1' }),
      row({ id: 'a2', originSource: 'ybtour', duration: '4박 5일', tripNights: 4, tripDays: 5, schedule: sched(['오사카', '오사카', '오사카', '오사카', '오사카']) }),
    ])
    expect(e).toHaveLength(2)
  })

  it('비교 페이지 도시(leaf)가 다른 상품은 묶음에서 빼 단독으로 둔다 — 비교 페이지가 보여 주는 상품과 같게', () => {
    const e = buildOverseasListEntries([
      row({ id: 'a1', originSource: 'hanatour' }),
      row({ id: 'a2', originSource: 'ybtour' }),
      row({ id: 'a3', originSource: 'modetour', primaryDestination: '와카야마', destination: '와카야마', title: '와카야마 3박4일' }),
    ])
    const group = e.find((x) => x.memberIds.length > 1)!
    expect(group.memberIds.sort()).toEqual(['a1', 'a2'])
    expect(e.some((x) => x.memberIds.join() === 'a3')).toBe(true)
  })
})

describe('buildOverseasCountryCityNightsView', () => {
  const entries = buildOverseasListEntries([
    row({ id: 'a1', originSource: 'hanatour' }),
    row({ id: 'a2', originSource: 'ybtour' }),
  ])

  it('나라 아래 「도시 N박M일」 카드: 묶음은 비교 페이지로, 상품 하나는 상세로', () => {
    const catalog = [
      item('a1', { effectivePricePerPersonKrw: 900000 }),
      item('a2', { originSource: 'ybtour', effectivePricePerPersonKrw: 800000 }),
      item('z1', { title: '다낭 3박5일', browseCountry: '베트남', countryRowLabel: '다낭', duration: '3박 5일' }),
    ]
    const blocks = buildOverseasCountryCityNightsView(catalog, entries)
    expect(blocks.map((b) => b.country)).toEqual(['일본', '베트남'])
    const jp = blocks[0]!
    expect(jp.cards).toHaveLength(1)
    expect(jp.cards[0]!.label).toBe('오사카 3박4일')
    expect(jp.cards[0]!.href.startsWith('/travel/similar-itinerary-compare')).toBe(true)
    expect(jp.cards[0]!.count).toBe(2)
    expect(jp.cards[0]!.minPriceKrw).toBe(800000)
    const vn = blocks[1]!.cards[0]!
    expect(vn.label).toBe('다낭 3박5일')
    expect(vn.href).toBe('/products/z1')
    expect(vn.title).toBe('다낭 3박5일')
  })

  it('서버 항목에 없는 상품도 단독 카드로 남는다(목록에서 빠지는 상품 없음)', () => {
    const catalog = [item('x1'), item('x2')]
    const blocks = buildOverseasCountryCityNightsView(catalog, entries)
    expect(blocks.flatMap((b) => b.cards).flatMap((c) => c.items.map((i) => i.id)).sort()).toEqual(['x1', 'x2'])
  })

  it('묶음의 일부만 화면에 남으면(필터) 여행사 2곳 미만이라 단독 카드로 푼다', () => {
    const blocks = buildOverseasCountryCityNightsView([item('a1')], entries)
    expect(blocks[0]!.cards).toHaveLength(1)
    expect(blocks[0]!.cards[0]!.href).toBe('/products/a1')
  })

  it('나라는 상품이 많은 순', () => {
    const catalog = [item('b1', { browseCountry: '태국' }), item('c1'), item('c2'), item('c3')]
    expect(buildOverseasCountryCityNightsView(catalog, []).map((b) => b.country)).toEqual(['일본', '태국'])
  })
})

describe('helpers', () => {
  it('기본 해외여행 주소(권역·나라·도시 선택 없음)일 때만 나라별 목록', () => {
    expect(isOverseasCountryCityNightsListUrl(new URLSearchParams(''))).toBe(true)
    expect(isOverseasCountryCityNightsListUrl(new URLSearchParams('country=japan'))).toBe(false)
    expect(isOverseasCountryCityNightsListUrl(new URLSearchParams('region=japan'))).toBe(false)
  })
  it('인천·김포·모름은 표기 없음, 지방 출발만 표기', () => {
    expect(regionalAirportNote('incheon')).toBeNull()
    expect(regionalAirportNote(null)).toBeNull()
    expect(regionalAirportNote('busan')).toBe('부산(김해) 출발')
  })
})
