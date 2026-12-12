import type { MegaMenuCountryGroup, MegaMenuRegion } from '@/lib/travel-landing-mega-menu-data'
import { megaMenuGroupHref, megaMenuLeafHref, type MegaMenuLiveCounts } from '@/lib/mega-menu-live-menu'

/**
 * 해외 메가메뉴 표시 축소(대륙 + 주요 국가) — 표시 전용.
 * 분류·메뉴 키·URL·상품 수는 바꾸지 않는다. arrangeMegaMenuRegionsByCounts 결과를 받아 화면에 보일 항목만 고른다.
 * - 도시 leaf(kind 'city')는 메뉴에서 뺀다(도시는 목록 페이지에서 찾는다).
 * - 국가 단위 항목(링크 중분류 헤더, kind 'country' leaf)은 공개 상품이 1개 이상이면 모두 보인다(사장님 12/12 13:00 "상품 있는 나라 모두").
 * - 나라 목록은 메뉴 데이터·분류 결과를 그대로 따른다(나라 이름 하드코딩 없음).
 * - 숨긴 국가·도시는 탭(대륙) 링크와 패널의 대륙 전체 링크(같은 region URL)로 그대로 들어갈 수 있다.
 */
export const MEGA_MENU_MAJOR_COUNTRY_MIN_PRODUCTS = 1

/** 대륙(권역) 탭만 축소. 테마여행·지방출발 탭은 그대로 */
export const MEGA_MENU_CONTINENT_COUNTRY_TAB_IDS: ReadonlySet<string> = new Set([
  'europe-me',
  'southeast-asia',
  'japan',
  'china-hk-mo',
  'oceania',
  'americas',
  'south-america',
])

export function isContinentCountryMegaTab(region: Pick<MegaMenuRegion, 'id' | 'localDeparture'>): boolean {
  return !region.localDeparture && MEGA_MENU_CONTINENT_COUNTRY_TAB_IDS.has(region.id)
}

function countOf(counts: MegaMenuLiveCounts, href: string | null): number {
  if (!href) return 0
  const n = counts[href]
  return typeof n === 'number' && Number.isFinite(n) ? n : 0
}

/**
 * 대륙 탭의 중분류 목록을 '주요 국가'만 남긴 표시용 목록으로 바꾼다.
 * counts 가 없으면(받기 전·실패) 기준 없이 도시만 뺀다.
 */
export function shrinkMegaMenuGroupsToContinentCountries(
  region: MegaMenuRegion,
  counts: MegaMenuLiveCounts | null,
  minProducts: number = MEGA_MENU_MAJOR_COUNTRY_MIN_PRODUCTS,
): MegaMenuCountryGroup[] {
  const groups = region.countryGroups ?? []
  if (!isContinentCountryMegaTab(region)) return groups
  const passes = (n: number) => counts == null || n >= minProducts
  const out: MegaMenuCountryGroup[] = []
  for (const g of groups) {
    const countryLeaves = g.cities.filter((c) => c.kind === 'country')
    if (!g.nonLinkHeader) {
      if (counts != null && !passes(countOf(counts, megaMenuGroupHref(region, g)))) continue
      out.push({
        ...g,
        cities: countryLeaves.filter((c) => counts == null || passes(countOf(counts, megaMenuLeafHref(region, g, c)))),
      })
      continue
    }
    const keptLeaves = countryLeaves.filter(
      (c) => counts == null || passes(countOf(counts, megaMenuLeafHref(region, g, c))),
    )
    if (keptLeaves.length > 0) {
      out.push({ ...g, cities: keptLeaves })
      continue
    }
    if (countryLeaves.length === 0 && g.cities.length > 0) {
      /** 도시만 있는 비링크 중분류(예: 튀르키예·이집트·그리스) = 국가 1개 → 기존 중분류 헤더 URL로 국가 링크 */
      const best = counts == null ? 0 : Math.max(0, ...g.cities.map((c) => countOf(counts, megaMenuLeafHref(region, g, c))))
      if (counts == null || passes(best)) out.push({ ...g, nonLinkHeader: false, cities: [] })
    }
  }
  return out
}
