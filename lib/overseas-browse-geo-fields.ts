/**
 * browse 목록 한 건의 해외 분류 필드(버킷·국가행·탭·하위분류) 계산 — 서버(`products-browse-build-payload`)와
 * 감사 테스트(`overseas-region-consistency.test.ts`)가 같은 함수를 쓴다.
 *
 * 지역분류 12/04: 예전에는 캐시 키가 (cityKey·countryKey·nodeKey·primaryDestination)뿐이라 제목·destinationRaw 가 다른 상품이
 * 같은 키의 "첫 상품" 결과를 물려받았고, 하위분류 라벨은 첫 상품=전체 해석 / 나머지=row만 해석으로 갈려
 * 같은 지역이 두 섹션(오키나와 / 오키나와 본섬)으로 쪼개졌다. 지금은 키에 매칭 입력 전부를 넣고 라벨까지 같이 캐시한다.
 * 불변식: 같은 입력 → 같은 분류, 처리 순서 무관.
 */
import { matchProductToOverseasNode, type OverseasProductMatchInput } from '@/lib/match-overseas-product'
import {
  resolveOverseasCountryRowLabelForBrowse,
  resolveOverseasDisplayBucketForBrowse,
  type OverseasDisplayBucketId,
} from '@/lib/overseas-display-buckets'
import { resolveBrowseMegaRegionTabIdForBrowse } from '@/lib/browse-mega-region-tab-id'
import {
  isMegaMenuRegionCityGroupTabId,
  resolveOverseasMegaMenuSubgroupLabelForBrowse,
} from '@/lib/overseas-mega-region-city-group'

export type OverseasBrowseGeoFields = {
  overseasBucket: OverseasDisplayBucketId
  countryRowLabel: string
  browseMegaSubgroupLabel: string | null
  browseMegaRegionTabId: string | null
}

type CacheEntry = {
  overseasBucket: OverseasDisplayBucketId
  countryRowLabel: string
  browseMegaRegionTabId: string | null
  match: ReturnType<typeof matchProductToOverseasNode>
  subgroupLabelByRegion: Map<string, string>
}

export function overseasBrowseGeoCacheKey(
  input: OverseasProductMatchInput,
  sportsThemeTags: readonly string[],
): string {
  return [
    input.cityKey ?? '',
    input.countryKey ?? '',
    input.nodeKey ?? '',
    input.primaryDestination ?? '',
    sportsThemeTags.join(','),
    (input.countryTags ?? []).map((t) => t.countryKey).sort().join(','),
    (input.cityTags ?? []).map((t) => t.cityKey).sort().join(','),
    input.title,
    input.destinationRaw ?? '',
    input.destination ?? '',
    input.primaryRegion ?? '',
    input.country ?? '',
    input.city ?? '',
    input.continentKey ?? '',
    input.originSource,
  ].join('\0')
}

export function createOverseasBrowseGeoResolver(): (
  input: OverseasProductMatchInput,
  sportsThemeTags: readonly string[],
  regionParam?: string | null,
) => OverseasBrowseGeoFields {
  const cache = new Map<string, CacheEntry>()
  return (input, sportsThemeTags, regionParam) => {
    const key = overseasBrowseGeoCacheKey(input, sportsThemeTags)
    let geo = cache.get(key)
    if (!geo) {
      const match = matchProductToOverseasNode(input)
      const overseasBucket = resolveOverseasDisplayBucketForBrowse(input, match)
      const countryRowLabel = resolveOverseasCountryRowLabelForBrowse(input, match)
      const browseMegaRegionTabId = resolveBrowseMegaRegionTabIdForBrowse(
        input,
        match,
        overseasBucket,
        [...sportsThemeTags],
      )
      geo = { overseasBucket, countryRowLabel, browseMegaRegionTabId, match, subgroupLabelByRegion: new Map() }
      cache.set(key, geo)
    }
    const tab = geo.browseMegaRegionTabId
    const regionForSubgroup =
      (regionParam ?? '').trim() || (tab && isMegaMenuRegionCityGroupTabId(tab) ? tab : '')
    let browseMegaSubgroupLabel: string | null = null
    if (regionForSubgroup) {
      const hit = geo.subgroupLabelByRegion.get(regionForSubgroup)
      if (hit !== undefined) browseMegaSubgroupLabel = hit
      else {
        browseMegaSubgroupLabel = resolveOverseasMegaMenuSubgroupLabelForBrowse(
          input,
          geo.match,
          regionForSubgroup,
          geo.countryRowLabel,
        )
        geo.subgroupLabelByRegion.set(regionForSubgroup, browseMegaSubgroupLabel)
      }
    }
    return {
      overseasBucket: geo.overseasBucket,
      countryRowLabel: geo.countryRowLabel,
      browseMegaSubgroupLabel,
      browseMegaRegionTabId: geo.browseMegaRegionTabId,
    }
  }
}
