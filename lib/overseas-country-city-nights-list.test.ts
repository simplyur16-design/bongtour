import { describe, expect, it } from 'vitest'
import {
  buildOverseasCountryCityNightsView,
  buildOverseasListEntries,
  isOverseasCountryCityNightsListUrl,
  listLengthOf,
  overseasListNightsUnknownItems,
  type OverseasListCatalogItem,
  type OverseasListProductRow,
} from '@/lib/overseas-country-city-nights-list'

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
    scheduleDayCount: null,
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

describe('listLengthOf — 박을 모르면 라벨 없음(지어내지 않음)', () => {
  it('3박4일', () => expect(listLengthOf({ duration: '3박 4일' }).label).toBe('3박4일'))
  it('「4일」만 있으면 라벨 없음', () => expect(listLengthOf({ duration: '4일', title: '오사카 여행' }).label).toBe(''))
  it('저장된 tripNights 가 있으면 그 박', () => expect(listLengthOf({ duration: '4일', title: '오사카 여행', tripNights: 3, tripDays: 4 }).label).toBe('3박4일'))
})

describe('buildOverseasListEntries', () => {
  it('상품마다 항목 하나 — 도시·박일·여행사·비교 가능 여부', () => {
    const e = buildOverseasListEntries([row({ id: 'a1' }), row({ id: 'a2', originSource: 'ybtour' })])
    expect(e).toHaveLength(2)
    expect(e[0]).toMatchObject({ id: 'a1', city: '오사카', lengthLabel: '3박4일', supplierKey: 'hanatour', comparable: true })
    expect(e[0]!.duration).toBe('3박 4일')
  })

  it('박을 모르는 상품은 박일 라벨이 비고 비교 대상이 아니다', () => {
    const e = buildOverseasListEntries([row({ id: 'a1', title: '오사카 여행', duration: '4일', tripNights: null, tripDays: 4 })])
    expect(e[0]!.lengthLabel).toBe('')
    expect(e[0]!.comparable).toBe(false)
  })

  it('출발공항은 항목에 없다 — 묶음 조건이 아니다', () => {
    const e = buildOverseasListEntries([row({ id: 'a1' })])
    expect(Object.keys(e[0]!)).not.toContain('airport')
  })
})

describe('buildOverseasCountryCityNightsView', () => {
  const entries = buildOverseasListEntries([
    row({ id: 'a1', originSource: 'hanatour' }),
    row({ id: 'a2', originSource: 'ybtour' }),
    row({ id: 'a3', originSource: 'hanatour', duration: '4박 5일', tripNights: 4, tripDays: 5 }),
    row({ id: 'a4', originSource: 'hanatour', title: '오사카 여행', duration: '4일', tripNights: null, tripDays: 4 }),
  ])

  it('같은 도시·박일이고 여행사 2곳 이상이면 묶음 카드(비교 페이지 group=1), 상품 하나는 상세', () => {
    const catalog = [
      item('a1', { effectivePricePerPersonKrw: 900000 }),
      item('a2', { originSource: 'ybtour', effectivePricePerPersonKrw: 800000 }),
      item('a3', { duration: '4박 5일' }),
    ]
    const blocks = buildOverseasCountryCityNightsView(catalog, entries)
    expect(blocks.map((b) => b.country)).toEqual(['일본'])
    const cards = blocks[0]!.cards
    expect(cards.map((c) => c.label)).toEqual(['오사카 3박4일', '오사카 4박5일'])
    const g = cards[0]!
    expect(g.count).toBe(2)
    expect(g.minPriceKrw).toBe(800000)
    const q = new URL(g.href, 'https://x').searchParams
    expect(g.href.startsWith('/travel/similar-itinerary-compare?')).toBe(true)
    expect(q.get('place')).toBe('오사카')
    expect(q.get('duration')).toBe('3박 4일')
    expect(q.get('kind')).toBe('package')
    expect(q.get('group')).toBe('1')
    expect(q.get('from')).toBeNull()
    expect(cards[1]!.href).toBe('/products/a3')
  })

  it('출발공항이 달라도 같은 도시·박일이면 한 묶음(공항은 묶음 조건이 아님)', () => {
    const e = buildOverseasListEntries([row({ id: 'b1' }), row({ id: 'b2', originSource: 'modetour' })])
    const blocks = buildOverseasCountryCityNightsView([item('b1'), item('b2', { originSource: 'modetour' })], e)
    expect(blocks[0]!.cards).toHaveLength(1)
    expect(blocks[0]!.cards[0]!.count).toBe(2)
  })

  it('같은 여행사 상품끼리만이면 묶지 않고 상품마다 카드', () => {
    const e = buildOverseasListEntries([row({ id: 'c1' }), row({ id: 'c2' })])
    const blocks = buildOverseasCountryCityNightsView([item('c1'), item('c2')], e)
    expect(blocks[0]!.cards.map((c) => c.href)).toEqual(['/products/c1', '/products/c2'])
  })

  it('저장된 나라 칸이 상품마다 달라도 도시+박일이 같으면 한 카드 — 상품 대부분이 속한 나라 아래(비교 페이지와 같은 상품)', () => {
    const e = buildOverseasListEntries([row({ id: 'd1' }), row({ id: 'd2', originSource: 'ybtour' }), row({ id: 'd3', originSource: 'modetour' })])
    const blocks = buildOverseasCountryCityNightsView(
      [item('d1'), item('d2', { originSource: 'ybtour' }), item('d3', { originSource: 'modetour', browseCountry: '태국' })],
      e,
    )
    expect(blocks.map((b) => b.country)).toEqual(['일본'])
    expect(blocks[0]!.cards).toHaveLength(1)
    expect(blocks[0]!.cards[0]!.count).toBe(3)
  })

  it('박을 모르는 상품(「4일」)은 카드를 만들지 않고 센다', () => {
    const catalog = [item('a1'), item('a2', { originSource: 'ybtour' }), item('a4', { duration: '4일', title: '오사카 여행' })]
    const blocks = buildOverseasCountryCityNightsView(catalog, entries)
    expect(blocks.flatMap((b) => b.cards).flatMap((c) => c.items.map((i) => i.id)).sort()).toEqual(['a1', 'a2'])
    expect(overseasListNightsUnknownItems(catalog, entries).map((i) => i.id)).toEqual(['a4'])
  })

  it('서버 항목에 없는 상품은 카탈로그 값으로 단독 카드(박을 알 때만)', () => {
    const catalog = [item('x1'), item('x2', { duration: '5일', title: '오사카 5일' })]
    const blocks = buildOverseasCountryCityNightsView(catalog, entries)
    expect(blocks.flatMap((b) => b.cards).flatMap((c) => c.items.map((i) => i.id))).toEqual(['x1'])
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
})
