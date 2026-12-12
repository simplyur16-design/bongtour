/**
 * 도시 많은 나라 지역 나눔(사장님 12/12 16:18) — 지도 데이터·묶음 규칙 그대로·지역 밖 도시 0
 * REGRESSION-FREEZE[overseas-list-group-split-audit-1212]
 */
import { describe, expect, it } from 'vitest'
import cityFixture from './__fixtures__/overseas-list-region-cities-1212.json'
import {
  OVERSEAS_LIST_REGION_MAP,
  REGION_OTHER,
  REGION_UNKNOWN_CITY,
  regionMapDuplicateCities,
  regionNameOfCity,
} from '@/lib/overseas-list-region-map'
import {
  buildOverseasCountryCityNightsView,
  buildOverseasListEntries,
  type OverseasListCatalogItem,
  type OverseasListProductRow,
} from '@/lib/overseas-country-city-nights-list'

describe('지역 지도', () => {
  it('한 도시는 한 지역에만 든다', () => {
    expect(regionMapDuplicateCities(OVERSEAS_LIST_REGION_MAP)).toEqual([])
  })
  it('미리보기 데이터(2026-12-12)의 일본·중국·미국·태국·베트남 도시는 하나도 빠지지 않고 지역에 든다', () => {
    for (const [country, cities] of Object.entries(cityFixture as Record<string, string[]>)) {
      expect(OVERSEAS_LIST_REGION_MAP[country], country).toBeTruthy()
      for (const c of cities) {
        const r = regionNameOfCity(OVERSEAS_LIST_REGION_MAP, country, c)
        expect(r, country + ' ' + c).not.toBe(REGION_OTHER)
        expect(r, country + ' ' + c).not.toBeNull()
      }
    }
  })
  it('지도에 없는 나라는 지역이 없고, 지도에 없는 새 도시는 그 밖의 지역', () => {
    expect(regionNameOfCity(OVERSEAS_LIST_REGION_MAP, '필리핀', '세부')).toBeNull()
    expect(regionNameOfCity(OVERSEAS_LIST_REGION_MAP, '일본', '없는도시')).toBe(REGION_OTHER)
    expect(regionNameOfCity(OVERSEAS_LIST_REGION_MAP, '일본', '일본')).toBe(REGION_UNKNOWN_CITY)
  })
  it('태국·베트남: 태국 북부/중부(방콕권)/동부/남부, 베트남 북/중/남 — 도시마다 지역 하나', () => {
    const t = (c: string) => regionNameOfCity(OVERSEAS_LIST_REGION_MAP, '태국', c)
    expect([t('치앙마이'), t('방콕'), t('아유타야'), t('골프'), t('파타야'), t('푸켓'), t('태국')]).toEqual(['북부', '중부(방콕권)', '중부(방콕권)', '중부(방콕권)', '동부', '남부', REGION_UNKNOWN_CITY])
    const v = (c: string) => regionNameOfCity(OVERSEAS_LIST_REGION_MAP, '베트남', c)
    expect([v('하노이'), v('다낭'), v('나트랑'), v('호치민'), v('푸꾸옥')]).toEqual(['북부', '중부', '중부', '남부', '남부'])
  })
  it('지역 이름 예: 삿포로=홋카이도 · 오사카=간사이 · 후쿠오카=규슈 · 오키나와=오키나와 · 도쿄=간토', () => {
    const n = (c: string) => regionNameOfCity(OVERSEAS_LIST_REGION_MAP, '일본', c)
    expect([n('삿포로'), n('오사카'), n('후쿠오카'), n('오키나와'), n('도쿄')]).toEqual(['홋카이도', '간사이', '규슈', '오키나와', '간토'])
  })
})

function row(id: string, city: string, over: Partial<OverseasListProductRow> = {}): OverseasListProductRow {
  return { id, slug: id, title: city + ' 3박4일', duration: '3박 4일', tripNights: 3, tripDays: 4, listingKind: 'travel', productType: 'travel', originSource: 'hanatour', primaryDestination: city, destination: city, cityKey: null, scheduleDayCount: null, ...over }
}
function item(id: string, over: Partial<OverseasListCatalogItem> = {}): OverseasListCatalogItem {
  return { id, slug: id, title: id, originSource: 'hanatour', duration: '3박 4일', coverImageUrl: null, effectivePricePerPersonKrw: 1000000, browseCountry: '일본', countryRowLabel: '일본', ...over }
}

describe('목록 지역 제목', () => {
  const rows = [row('a1', '오사카'), row('a2', '오사카', { originSource: 'ybtour' }), row('b1', '삿포로'), row('c1', '후쿠오카'), row('d1', '오키나와')]
  const catalog = rows.map((r) => item(r.id))
  const entries = buildOverseasListEntries(rows)

  it('지도에 든 나라는 지역 제목 아래에 같은 카드가 놓이고, 지도 순서를 따른다', () => {
    const [jp] = buildOverseasCountryCityNightsView(catalog, entries)
    expect(jp!.regions!.map((r) => r.name)).toEqual(['홋카이도', '간사이', '규슈', '오키나와'])
    expect(jp!.regions!.flatMap((r) => r.cards.map((c) => c.key)).sort()).toEqual(jp!.cards.map((c) => c.key).sort())
  })
  it('묶음 규칙(도시+박일)은 지도와 무관 — 지도를 비워도 카드 목록은 같다', () => {
    const withMap = buildOverseasCountryCityNightsView(catalog, entries)
    const noMap = buildOverseasCountryCityNightsView(catalog, entries, {})
    expect(withMap.map((b) => ({ country: b.country, productCount: b.productCount, cards: b.cards }))).toEqual(noMap.map((b) => ({ country: b.country, productCount: b.productCount, cards: b.cards })))
    expect(noMap[0]!.regions).toBeUndefined()
    const osaka = withMap[0]!.cards.find((c) => c.label === '오사카 3박4일')!
    expect(osaka.count).toBe(2)
  })
  it('지도에 없는 나라는 지역 제목이 없다', () => {
    const rows2 = [row('t1', '세부')]
    const blocks = buildOverseasCountryCityNightsView([item('t1', { browseCountry: '필리핀', countryRowLabel: '세부' })], buildOverseasListEntries(rows2))
    expect(blocks[0]!.regions).toBeUndefined()
  })
})
