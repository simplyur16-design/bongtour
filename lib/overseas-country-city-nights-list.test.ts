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
    cityKey: null,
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

  it('같은 여행사 상품끼리여도 도시+박일이 같으면 한 카드(같은 이름 카드로 쪼개지지 않음)', () => {
    const e = buildOverseasListEntries([row({ id: 'c1' }), row({ id: 'c2' })])
    const blocks = buildOverseasCountryCityNightsView([item('c1'), item('c2')], e)
    expect(blocks[0]!.cards).toHaveLength(1)
    expect(blocks[0]!.cards[0]!.count).toBe(2)
    expect(blocks[0]!.cards[0]!.href.startsWith('/travel/similar-itinerary-compare?')).toBe(true)
  })

  it('목적지가 나라 이름이고 제목 도시가 모호하면 저장된 대표 도시(cityKey)로 같은 도시 묶음에 들어간다', () => {
    const e = buildOverseasListEntries([
      row({ id: 's1', primaryDestination: '삿포로', destination: '삿포로', title: '삿포로 3박 4일' }),
      row({ id: 's2', originSource: 'hanjintour', primaryDestination: '일본', destination: '일본', title: '북해도 4일 후라노,오타루,삿포로', duration: '4일', tripNights: 3, tripDays: 4, cityKey: 'sapporo' }),
    ])
    expect(e.map((x) => x.city)).toEqual(['삿포로', '삿포로'])
    const blocks = buildOverseasCountryCityNightsView([item('s1'), item('s2', { originSource: 'hanjintour' })], e)
    expect(blocks[0]!.cards).toHaveLength(1)
    expect(blocks[0]!.cards[0]!.label).toBe('삿포로 3박4일')
  })

  it('메가메뉴 도시가 없으면 저장된 cityKey(공용 사전 한글 이름)로 묶고 비교 링크는 group=<cityKey>', () => {
    const e = buildOverseasListEntries([
      row({ id: 'n1', originSource: 'hanjintour', primaryDestination: '일본', destination: '일본', title: '신세계쇼핑 니가타 · 야마가타 4일', duration: '4일', tripNights: 3, tripDays: 4, cityKey: 'niigata' }),
      row({ id: 'n2', originSource: 'hanjintour', primaryDestination: '일본', destination: '일본', title: '니가타 4일 #온천', duration: '4일', tripNights: 3, tripDays: 4, cityKey: 'niigata' }),
    ])
    expect(e.map((x) => [x.city, x.placeKey, x.comparable])).toEqual([
      ['니가타', 'ck:niigata', true],
      ['니가타', 'ck:niigata', true],
    ])
    const blocks = buildOverseasCountryCityNightsView([item('n1', { originSource: 'hanjintour' }), item('n2', { originSource: 'hanjintour' })], e)
    expect(blocks[0]!.cards).toHaveLength(1)
    const card = blocks[0]!.cards[0]!
    expect(card.label).toBe('니가타 3박4일')
    expect(card.count).toBe(2)
    const q = new URL(card.href, 'https://x').searchParams
    expect(q.get('group')).toBe('niigata')
    expect(q.get('duration')).toBe('3박 4일')
    expect(q.get('place')).toBeNull()
  })

  it('나라 단위 cityKey 는 사전의 나라 한글 이름 전체(줄인 나라 이름 아님)', () => {
    const e = buildOverseasListEntries([
      row({ id: 'f1', originSource: 'hanjintour', primaryDestination: '프랑스령 폴리네시아', destination: '프랑스령 폴리네시아', title: '타히티 무레아 보라보라 8일', duration: '8일', tripNights: 6, tripDays: 8, cityKey: 'french-polynesia' }),
    ])
    expect(e[0]!.city).toBe('프랑스령 폴리네시아')
    expect(e[0]!.placeKey).toBe('ck:french-polynesia')
  })

  it('cityKey 가 사전에 없으면 지어내지 않는다(묶지 않음)', () => {
    const e = buildOverseasListEntries([row({ id: 'z1', primaryDestination: '일본', destination: '일본', title: '어딘가 4일', duration: '4일', tripNights: 3, tripDays: 4, cityKey: 'no-such-city-key' })])
    expect(e[0]!.city).toBeNull()
    expect(e[0]!.placeKey).toBeNull()
    expect(e[0]!.comparable).toBe(false)
  })

  it('1일 투어(0박1일·당일)는 카드를 만들지 않고 박 모름에도 세지 않는다', () => {
    const e = buildOverseasListEntries([
      row({ id: 't1', title: '오키나와 0박 1일', duration: '0박 1일', tripNights: 0, tripDays: 1 }),
      row({ id: 't2', originSource: 'ybtour', title: '오키나와 0박 1일', duration: '0박 1일', tripNights: 0, tripDays: 1 }),
      row({ id: 't3', title: '오키나와 1일', duration: '1일', tripNights: null, tripDays: 1 }),
    ])
    expect(e.every((x) => x.dayTrip && !x.comparable)).toBe(true)
    const catalog = [item('t1'), item('t2', { originSource: 'ybtour' }), item('t3'), item('t4', { duration: '0박 1일', title: '세부 0박 1일' })]
    expect(buildOverseasCountryCityNightsView(catalog, e)).toEqual([])
    expect(overseasListNightsUnknownItems(catalog, e)).toEqual([])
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

  it('박을 모르는 상품(「4일」)은 묶지 않고 단독 카드로 두며 라벨에 일수만(「4일」) 쓰지 않는다', () => {
    const catalog = [item('a1'), item('a2', { originSource: 'ybtour' }), item('a4', { duration: '4일', title: '오사카 여행' })]
    const blocks = buildOverseasCountryCityNightsView(catalog, entries)
    const cards = blocks.flatMap((b) => b.cards)
    const a4 = cards.find((c) => c.items.some((i) => i.id === 'a4'))!
    expect(a4.count).toBe(1)
    expect(a4.href).toBe('/products/a4')
    expect(cards.find((c) => c.items.some((i) => i.id === 'a1'))!.items.map((i) => i.id).sort()).toEqual(['a1', 'a2'])
    for (const c of cards) expect(c.label).not.toMatch(/(^|[^박0-9])[0-9]+일/)
    expect(overseasListNightsUnknownItems(catalog, entries).map((i) => i.id)).toEqual(['a4'])
  })

  it('서버 항목에 없는 상품은 카탈로그 값으로 단독 카드(박을 모르면 일수 없는 라벨)', () => {
    const catalog = [item('x1'), item('x2', { duration: '5일', title: '오사카 5일' })]
    const blocks = buildOverseasCountryCityNightsView(catalog, entries)
    const cards = blocks.flatMap((b) => b.cards)
    expect(cards.map((c) => c.items.map((i) => i.id).join(',')).sort()).toEqual(['x1', 'x2'])
    for (const c of cards) expect(c.label).not.toMatch(/(^|[^박0-9])[0-9]+일/)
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
