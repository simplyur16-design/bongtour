import { describe, expect, it } from 'vitest'
import type { MegaMenuRegion } from '@/lib/travel-landing-mega-menu-data'
import { megaMenuGroupHref, megaMenuLeafHref, megaMenuRegionHref } from '@/lib/mega-menu-live-menu'
import {
  MEGA_MENU_MAJOR_COUNTRY_MIN_PRODUCTS,
  isContinentCountryMegaTab,
  shrinkMegaMenuGroupsToContinentCountries,
} from '@/lib/mega-menu-continent-country-display'
import { TOP_NAV_MEGA_REGIONS } from '@/lib/top-nav-resolve'

const city = (label: string) => ({ label, terms: [label], kind: 'city' as const })
const country = (label: string) => ({ label, terms: [label], kind: 'country' as const })

const sea: MegaMenuRegion = {
  id: 'southeast-asia',
  label: '동남아',
  countryGroups: [
    { countryLabel: '베트남', cities: [city('다낭'), city('나트랑')] },
    { countryLabel: '싱가포르', cities: [country('싱가포르')] },
    { countryLabel: '브루나이', cities: [country('브루나이')] },
  ],
}
const eu: MegaMenuRegion = {
  id: 'europe-me',
  label: '유럽',
  countryGroups: [
    { countryLabel: '서유럽', nonLinkHeader: true, cities: [country('프랑스'), country('독일')] },
    { countryLabel: '튀르키예', nonLinkHeader: true, cities: [city('이스탄불'), city('카파도키아')] },
    { countryLabel: '아프리카', nonLinkHeader: true, cities: [country('케냐')] },
  ],
}
const g = (r: MegaMenuRegion, label: string) => r.countryGroups!.find((x) => x.countryLabel === label)!

function seaCounts() {
  return {
    [megaMenuRegionHref(sea)]: 70,
    [megaMenuGroupHref(sea, g(sea, '베트남'))!]: 56,
    [megaMenuLeafHref(sea, g(sea, '베트남'), city('다낭'))]: 11,
    [megaMenuGroupHref(sea, g(sea, '싱가포르'))!]: 0,
    [megaMenuLeafHref(sea, g(sea, '싱가포르'), country('싱가포르'))]: 0,
    [megaMenuGroupHref(sea, g(sea, '브루나이'))!]: 1,
    [megaMenuLeafHref(sea, g(sea, '브루나이'), country('브루나이'))]: 1,
  }
}

describe('mega menu continent + major country display (표시 전용)', () => {
  it('기준은 공개 상품 1개 이상 (상품 있는 나라 모두)', () => {
    expect(MEGA_MENU_MAJOR_COUNTRY_MIN_PRODUCTS).toBe(1)
  })

  it('도시 leaf 를 빼고 국가 헤더만 남긴다 (1개 이상이면 보이고 0개는 숨김)', () => {
    const out = shrinkMegaMenuGroupsToContinentCountries(sea, seaCounts())
    expect(out.map((x) => x.countryLabel)).toEqual(['베트남', '브루나이'])
    expect(out[0]!.cities).toEqual([])
    expect(out[1]!.cities.map((c) => c.label)).toEqual(['브루나이'])
  })

  it('비링크 중분류는 상품 있는 국가 leaf 만, 도시만 있는 중분류는 국가 링크 헤더로, 남는 것 없으면 숨김', () => {
    const counts = {
      [megaMenuLeafHref(eu, g(eu, '서유럽'), country('프랑스'))]: 15,
      [megaMenuLeafHref(eu, g(eu, '서유럽'), country('독일'))]: 1,
      [megaMenuLeafHref(eu, g(eu, '튀르키예'), city('이스탄불'))]: 1,
      [megaMenuLeafHref(eu, g(eu, '아프리카'), country('케냐'))]: 0,
    }
    const out = shrinkMegaMenuGroupsToContinentCountries(eu, counts)
    expect(out.map((x) => x.countryLabel)).toEqual(['서유럽', '튀르키예'])
    expect(out[0]!.nonLinkHeader).toBe(true)
    expect(out[0]!.cities.map((c) => c.label)).toEqual(['프랑스', '독일'])
    expect(out[1]!.nonLinkHeader).toBe(false)
    expect(out[1]!.cities).toEqual([])
  })

  it('수를 모르면 기준 없이 도시만 뺀다', () => {
    const out = shrinkMegaMenuGroupsToContinentCountries(sea, null)
    expect(out.map((x) => x.countryLabel)).toEqual(['베트남', '싱가포르', '브루나이'])
    expect(out.every((x) => x.cities.every((c) => c.kind === 'country'))).toBe(true)
  })

  it('메뉴 데이터에 나라가 새로 들어오면(분류 교정) 상품 1개 이상일 때 자동으로 보인다 — 이름 하드코딩 없음', () => {
    const eu2: MegaMenuRegion = {
      ...eu,
      countryGroups: [{ countryLabel: '동유럽', nonLinkHeader: true, cities: [country('체코'), country('새나라')] }],
    }
    const grp = eu2.countryGroups![0]!
    const without = shrinkMegaMenuGroupsToContinentCountries(eu2, {
      [megaMenuLeafHref(eu2, grp, country('체코'))]: 40,
    })
    expect(without[0]!.cities.map((c) => c.label)).toEqual(['체코'])
    const withOne = shrinkMegaMenuGroupsToContinentCountries(eu2, {
      [megaMenuLeafHref(eu2, grp, country('체코'))]: 40,
      [megaMenuLeafHref(eu2, grp, country('새나라'))]: 1,
    })
    expect(withOne[0]!.cities.map((c) => c.label)).toEqual(['체코', '새나라'])
  })

  it('원본 데이터(키·라벨·URL 재료)는 바꾸지 않는다', () => {
    const before = JSON.stringify(sea)
    shrinkMegaMenuGroupsToContinentCountries(sea, seaCounts())
    expect(JSON.stringify(sea)).toBe(before)
  })

  it('테마여행·지방출발 탭은 그대로', () => {
    for (const r of TOP_NAV_MEGA_REGIONS) {
      if (r.id === 'sports_theme' || r.localDeparture) {
        expect(isContinentCountryMegaTab(r)).toBe(false)
        expect(shrinkMegaMenuGroupsToContinentCountries(r, {})).toBe(r.countryGroups ?? [])
      }
    }
  })

  it('대륙 탭 7개는 실제 메뉴 데이터에 있다', () => {
    const ids = TOP_NAV_MEGA_REGIONS.filter((r) => isContinentCountryMegaTab(r)).map((r) => r.id).sort()
    expect(ids).toEqual(['americas', 'china-hk-mo', 'europe-me', 'japan', 'oceania', 'south-america', 'southeast-asia'])
  })
})
