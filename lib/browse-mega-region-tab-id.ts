import {
  buildOverseasProductMatchHaystack,
  type MatchProductToOverseasNodeResult,
  type OverseasProductMatchInput,
} from '@/lib/match-overseas-product'
import {
  type OverseasDisplayBucketId,
  RE_GUAM_SAIPAN_TRAVEL,
} from '@/lib/overseas-display-buckets'
import { continentTabIdForMatch } from '@/lib/unified-location-tree'

const BUCKET_TO_MEGA_TAB: Partial<Record<OverseasDisplayBucketId, string>> = {
  europe_me_af: 'europe-me',
  sea_taiwan: 'southeast-asia',
  japan: 'japan',
  china_hk_mo: 'china-hk-mo',
  oceania: 'oceania',
  americas: 'americas',
}

/**
 * browse·허브 카탈로그 — 메가메뉴 대분류 탭 id (트리 매칭 보정 포함).
 * 스포츠 테마 상품도 지리(대륙) 탭 id를 그대로 받는다 — 대륙·나라·도시 목록과 테마여행 탭 양쪽에 나온다
 * (사장님 2026-12-07 20:48 "테마를 왜 빼니?"). 테마여행 탭은 `sportsThemeTags`로 거르므로 탭 id에 의존하지 않는다.
 * `sportsThemeTags` 인자는 호출부 호환용으로만 남긴다(결과에 영향 없음).
 */
export function resolveBrowseMegaRegionTabIdForBrowse(
  product: OverseasProductMatchInput,
  match: MatchProductToOverseasNodeResult | null,
  overseasBucket: OverseasDisplayBucketId,
  _sportsThemeTags?: readonly string[] | null | undefined,
): string | null {
  const haystack = buildOverseasProductMatchHaystack(product)
  if (RE_GUAM_SAIPAN_TRAVEL.test(haystack) && match?.countryKey !== 'hawaii') {
    return 'oceania'
  }

  if (match) {
    const fromMatch = continentTabIdForMatch(match.groupKey, match.countryKey)
    if (fromMatch === 'oceania' || overseasBucket === 'oceania') return 'oceania'
    if (fromMatch) return fromMatch
  }

  return BUCKET_TO_MEGA_TAB[overseasBucket] ?? null
}
