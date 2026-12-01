import {
  buildOverseasProductMatchHaystack,
  type MatchProductToOverseasNodeResult,
  type OverseasProductMatchInput,
} from '@/lib/match-overseas-product'
import { megaMenuPlacementForCityKey } from '@/lib/mega-menu-city-group-coherence'
import { isSupraNationalRegionPlaceLabel, resolvePublicRegionPlaceLabel } from '@/lib/public-region-place-label'

/** 여행상품 해외 허브 UI 권역 키 (상품 1건당 정확히 1개) */
export type OverseasDisplayBucketId =
  | 'europe_me_af'
  | 'sea_taiwan'
  | 'japan'
  | 'china_hk_mo'
  | 'americas'
  | 'oceania'
  | 'other'

/** 화면 표기 순서 — PC 해외·자유여행 허브·메가메뉴 대분류 SSOT */
export const DISPLAY_CATEGORIES = [
  '동남아/대만/서남아',
  '일본',
  '중국/홍콩/마카오/몽골',
  '괌/사이판/호주/뉴질랜드',
  '미주/캐나다/하와이/중남미',
  '유럽/중동/아프리카',
  '그외',
] as const

export const OVERSEAS_DISPLAY_BUCKET_ORDER: OverseasDisplayBucketId[] = [
  'sea_taiwan',
  'japan',
  'china_hk_mo',
  'oceania',
  'americas',
  'europe_me_af',
  'other',
]

export const OVERSEAS_DISPLAY_BUCKET_LABEL: Record<OverseasDisplayBucketId, string> = {
  europe_me_af: '유럽/중동/아프리카',
  sea_taiwan: '동남아/대만/서남아',
  japan: '일본',
  china_hk_mo: '중국/홍콩/마카오/몽골',
  americas: '미주/캐나다/하와이/중남미',
  oceania: '괌/사이판/호주/뉴질랜드',
  other: '그외',
}

/**
 * `matchProductToOverseasNode` 결과를 화면 권역 1곳으로 매핑.
 * 동일 상품이 두 버킷에 들어가지 않도록 분기만 사용 (중복 push 없음).
 */
export function mapMatchToOverseasDisplayBucket(
  match: MatchProductToOverseasNodeResult | null
): OverseasDisplayBucketId {
  if (!match) return 'other'
  switch (match.groupKey) {
    case 'japan':
      return 'japan'
    case 'china-circle': {
      const ck = match.countryKey
      if (!ck) return 'china_hk_mo'
      if (ck === 'hk-mo-sz') return 'china_hk_mo'
      // REGRESSION-FREEZE[mega-menu-guizhou-china]: master countryKey `china`도 중국 버킷 — manifest
      if (
        ck === 'china' ||
        ck === 'china-major' ||
        ck === 'inner-mongolia' ||
        ck === 'china-trekking' ||
        ck === 'mongolia'
      )
        return 'china_hk_mo'
      // REGRESSION-FREEZE[mega-menu-product-alignment]: central-asia display → europe_me_af — manifest
      if (ck === 'central-asia') return 'europe_me_af'
      return 'other'
    }
    case 'sea-taiwan-south-asia':
      if (match.countryKey === 'india-nepal-sri-bhutan') return 'sea_taiwan'
      return 'sea_taiwan'
    case 'europe-me-africa':
      return 'europe_me_af'
    case 'americas':
      return 'americas'
    case 'guam-au-nz':
      return 'oceania'
    default:
      return 'other'
  }
}

/** 호주·뉴질랜드 — 잘못된 `americas` 매칭 보정 */
const RE_AU_NZ_TRAVEL = new RegExp(
  [
    '시드니',
    'sydney',
    '\\bSYD\\b',
    '멜번',
    '멜버른',
    'melbourne',
    '브리즈번',
    'brisbane',
    '골드코스트',
    'gold\\s*coast',
    '퍼스',
    'perth',
    '케언즈',
    '케인즈',
    'cairns',
    '울룰루',
    'uluru',
    '호주',
    'australia',
    '뉴질랜드',
    'new\\s*zealand',
    '오클랜드',
    'auckland',
    '로토루아',
    'rotorua',
    '크라이스트처치',
    'christchurch',
    '퀸즈타운',
    'queenstown',
  ].join('|'),
  'i',
)

export const RE_GUAM_SAIPAN_TRAVEL = /괌|guam|사이판|saipan/i

/** 미서부·5대 캐년 등 — 목적지 한 줄(특전·호텔명)만 있을 때 `other`로 떨어지는 케이스 보정 */
/** 인도네시아·자카르타·족자카르타 — 트리 leaf 누락 시 `other` 보정 */
const RE_INDONESIA_SEA_TRAVEL = new RegExp(
  [
    '인도네시아',
    'indonesia',
    '자카르타',
    'jakarta',
    '족자카르타',
    'yogyakarta',
    '보로부두르',
    'borobudur',
    '프람반난',
    'prambanan',
    '따만',
    'tamansari',
    '발리',
    '\\bbali\\b',
  ].join('|'),
  'i',
)

/** 북인도·골든트라이앵글 등 — 트리 leaf 토큰 누락 시 `other`(그외) 보정 */
const RE_INDIA_SEA_TRAVEL = new RegExp(
  [
    '북인도',
    '남인도',
    '서인도',
    'north\\s*india',
    '인도\\b',
    '\\bindia\\b',
    '델리',
    'delhi',
    '뭄바이',
    'mumbai',
    '아그라',
    'agra',
    '타지마할',
    'taj\\s*mahal',
    '자이푸르',
    'jaipur',
    '바라나시',
    'varanasi',
    '골든트라이앵글',
    'golden\\s*triangle',
    '갠지스',
    'ganges',
    '라다크',
    'ladakh',
    '\\bleh\\b',
    '라자스탄',
    'rajasthan',
  ].join('|'),
  'i',
)

const RE_US_WEST_TRAVEL = new RegExp(
  [
    '5\\s*대\\s*캐년',
    '5대캐년',
    '그랜드\\s*캐년',
    'grand\\s*canyon',
    '세도나',
    'sedona',
    '요세미티',
    'yosemite',
    '브라이스',
    'bryce',
    '자이언',
    'zion',
    '모뉴먼트\\s*밸리',
    'monument\\s*valley',
    '샌프란시스코',
    'san\\s*francisco',
    '\\bSFO\\b',
    '라스베이거스',
    'las\\s*vegas',
    '로스앤젤레스',
    'los\\s*angeles',
    '프레스노',
    'fresno',
    '미서부',
    '미국\\s*서부',
  ].join('|'),
  'i',
)

/** 귀주성·라평·황과수 — 트리 토큰 누락 시 `other`(그외) 보정 */
// REGRESSION-FREEZE[mega-menu-guizhou-china]: 귀주성 haystack → china_hk_mo — manifest
const RE_GUIZHOU_CHINA_TRAVEL = new RegExp(
  ['귀주성', '귀주', '귀양', 'guiyang', 'guizhou', '안순', 'anshun', '라평', 'luoping', '황과수', 'huangguoshu'].join(
    '|',
  ),
  'i',
)

/** 영국일주·런던 — dest 붙여쓰기 매칭 실패 시 `other` 보정 */
// REGRESSION-FREEZE[mega-menu-compound-geo-haystack]: 영국일주 → europe_me_af — manifest
const RE_UK_EUROPE_TRAVEL = new RegExp(
  ['영국일주', '영국\\s*완전\\s*일주', 'london', '런던', '에딘버러', 'edinburgh', '스톤헨지', 'stonehenge', '\\bUK\\b'].join(
    '|',
  ),
  'i',
)

/** 유후인·벳부·쿠로가와 — 상호 붙여쓰기·온천지명 매칭 실패 시 `other` 보정 */
// REGRESSION-FREEZE[mega-menu-compound-geo-haystack]: 유후인 → japan — manifest
// REGRESSION-FREEZE[mega-menu-kurokawa-monogram-city]: 쿠로가와 → japan — manifest
const RE_YUFUIN_JAPAN_TRAVEL = new RegExp(
  [
    '유후인',
    'yufuin',
    '벳부',
    '벳푸',
    'beppu',
    '쿠로가와',
    '쿠로카와',
    'kurokawa',
    '구마모토',
    'kumamoto',
    '규슈',
    '큐슈',
    'kyushu',
  ].join('|'),
  'i',
)

/** 신라모노그램·바나힐 — 호텔/POI만 있을 때 `other`(그외) → 동남아 */
// REGRESSION-FREEZE[mega-menu-kurokawa-monogram-city]: 신라모노그램 → sea_taiwan — manifest
const RE_DANANG_VIETNAM_TRAVEL = new RegExp(
  [
    '신라모노그램',
    '모노그램',
    'shinra\\s*monogram',
    '바나힐',
    'ba\\s*na\\s*hills?',
    'banahill',
    '다낭',
    'danang',
    'da\\s*nang',
  ].join('|'),
  'i',
)

/** 시코쿠·마츠야마 등 — 자유여행·호텔명만 있을 때 `other`(그외) 보정 */
const RE_JAPAN_SHIKOKU_TRAVEL = new RegExp(
  [
    '마츠야마',
    '마쓰야마',
    'matsuyama',
    '다카마츠',
    'takamatsu',
    '도쿠시마',
    'tokushima',
    '고치',
    'kochi',
    '시코쿠',
    '四国',
    'shikoku',
  ].join('|'),
  'i',
)

/** cityKey 메가메뉴 placement → 화면 버킷 (트리 match 실패해도 그외로 떨어지지 않게) */
// REGRESSION-FREEZE[mega-menu-kurokawa-monogram-city]: cityKey placement → bucket — manifest
function overseasDisplayBucketFromCityKey(cityKey: string | null | undefined): OverseasDisplayBucketId | null {
  const placement = megaMenuPlacementForCityKey(cityKey)
  if (!placement) return null
  switch (placement.regionId) {
    case 'japan':
      return 'japan'
    case 'southeast-asia':
      return 'sea_taiwan'
    case 'china-hk-mo':
      return 'china_hk_mo'
    case 'oceania':
      return 'oceania'
    case 'americas':
    case 'south-america':
      return 'americas'
    case 'europe-me':
      return 'europe_me_af'
    default:
      return null
  }
}

/**
 * `/api/products/browse` 전용: 트리 매칭 후 **상품 문자열**로 미주 오분류를 덮어쓴다.
 */
export function resolveOverseasDisplayBucketForBrowse(
  product: OverseasProductMatchInput,
  match: MatchProductToOverseasNodeResult | null,
): OverseasDisplayBucketId {
  const h = buildOverseasProductMatchHaystack(product)
  let base = mapMatchToOverseasDisplayBucket(match)
  /** 괌·사이판 — 유럽·미주 등 트리 오매칭 시에도 oceania SSOT */
  if (RE_GUAM_SAIPAN_TRAVEL.test(h) && match?.countryKey !== 'hawaii') {
    return 'oceania'
  }
  if (base === 'other') {
    const fromCity =
      overseasDisplayBucketFromCityKey(product.cityKey) ||
      (product.cityTags ?? []).map((t) => overseasDisplayBucketFromCityKey(t.cityKey)).find(Boolean) ||
      null
    if (fromCity) base = fromCity
  }
  if (base === 'other' && RE_INDONESIA_SEA_TRAVEL.test(h)) {
    return 'sea_taiwan'
  }
  if (base === 'other' && RE_INDIA_SEA_TRAVEL.test(h)) {
    return 'sea_taiwan'
  }
  if (base === 'other' && RE_US_WEST_TRAVEL.test(h)) {
    return 'americas'
  }
  if (base === 'other' && RE_JAPAN_SHIKOKU_TRAVEL.test(h)) {
    return 'japan'
  }
  if (base === 'other' && RE_GUIZHOU_CHINA_TRAVEL.test(h)) {
    return 'china_hk_mo'
  }
  if (base === 'other' && RE_UK_EUROPE_TRAVEL.test(h)) {
    return 'europe_me_af'
  }
  if (base === 'other' && RE_YUFUIN_JAPAN_TRAVEL.test(h)) {
    return 'japan'
  }
  if (base === 'other' && RE_DANANG_VIETNAM_TRAVEL.test(h)) {
    return 'sea_taiwan'
  }
  if (base !== 'americas') return base

  if (RE_AU_NZ_TRAVEL.test(h)) {
    if (match?.groupKey === 'americas' && match.countryKey === 'hawaii') return base
    return 'oceania'
  }

  return base
}

/** browse 목록 국가 행 라벨 — 클러스터 국가명·북인도 등을 「인도」로 정규화 */
export function resolveOverseasCountryRowLabelForBrowse(
  product: OverseasProductMatchInput,
  match: MatchProductToOverseasNodeResult | null,
): string {
  const h = buildOverseasProductMatchHaystack(product)
  if (match?.leafKey === 'india' || match?.leafLabel === '인도') return '인도'
  if (RE_INDIA_SEA_TRAVEL.test(h)) return '인도'
  if (match?.leafLabel?.trim()) return match.leafLabel.trim()
  if (match?.countryLabel?.trim()) return match.countryLabel.trim()
  const dest = product.primaryDestination?.trim() || ''
  if (!dest) return '기타'
  // REGRESSION-FREEZE[public-region-label-single-country]: 목적지가 권역(유럽 등)뿐이면 단일 국가=국가, 다국가=좁은 권역 — manifest
  if (isSupraNationalRegionPlaceLabel(dest)) {
    return (
      resolvePublicRegionPlaceLabel(dest, {
        title: product.title,
        country: product.country,
        countryKey: product.countryKey,
        countryTagKeys: (product.countryTags ?? []).map((t) => t.countryKey),
      }) || '기타'
    )
  }
  return dest
}
