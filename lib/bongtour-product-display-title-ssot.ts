/**
 * 공개 상품 짧은 제목(A) · 보조(B) SSOT — product-surface v1.
 * Product.title 저장·R-5 marketing compose와 분리. confirm 경로 미연결.
 *
 * REGRESSION-FREEZE[bongtour-ocean-warm-design-l0]: heroShortTitle 계약 — manifest
 */

import { isBroadUmbrellaRegionPlaceLabel, isSupraNationalRegionPlaceLabel } from '@/lib/public-region-place-label'
import {
  deriveTripNightsDays,
  durationHintFromTitleLocal,
  needsScheduleDayCountForTripLabel,
} from '@/lib/derive-trip-nights-days'
import {
  isPlaceContradictingProduct,
  pickProductConsistentPlace,
  type ProductPlaceEvidence,
} from '@/lib/public-title-place-evidence'
import { BONGTOUR_PRODUCT_TITLE_FORBIDDEN_TOKENS } from '@/lib/bongtour-product-title-tone-ssot'
import {
  collapseAdjacentDuplicateTitlePhrases,
  decodePublicHtmlEntities,
} from '@/lib/decode-public-html-entities'
import { isRegisterDestinationScheduleActivityToken } from '@/lib/register-destination-schedule-activity-noise'
import {
  alignDestinationToMegaMenuLeaf,
  classifyMegaMenuDestinationLabel,
  firstMegaMenuLeafInText,
  isIndiaMultiCityCircuitTitle,
  megaMenuLeafMentionedInHaystack,
} from '@/lib/align-destination-to-mega-menu-leaf'
import { megaMenuClickLabelForCityKey } from '@/lib/mega-menu-click-label'
// REGRESSION-FREEZE[place-name-spelling-n1]: 카드·히어로 제목 출력 시 지명 표준 표기(저장 title 불변)
import { normalizePlaceNameSpellingText } from '@/lib/place-name-spelling'

export const BONGTOUR_PRODUCT_DISPLAY_TITLE_VERSION = 'v1-2026-10-15'

/** 도시가 브랜드급일 때 short title에 국가 대신 도시 사용 */
export const BONGTOUR_HERO_BRAND_CITIES: readonly string[] = [
  '다낭',
  '푸켓',
  '세부',
  '보라카이',
  '발리',
  '방콕',
  '치앙마이',
  '나트랑',
  '푸꾸옥',
  '호이안',
  '괌',
  '사이판',
  '하와이',
  '오키나와',
  '삿포로',
  '오사카',
  '도쿄',
  '후쿠오카',
  '타이베이',
  '홍콩',
  '마카오',
  '싱가포르',
  '두바이',
  '파리',
  '런던',
  '로마',
  '바르셀로나',
  '프라하',
  '부다페스트',
  '이스탄불',
  '카파도키아',
  '시드니',
  '멜버른',
  '뉴욕',
  '밴쿠버',
  '청도',
  '칭다오',
  '북경',
  '베이징',
  '상해',
  '상하이',
] as const

/**
 * 위치 트리·메가메뉴 그룹 헤더 — short place로 쓰면 「중국권 홍콩 마카오… 2박3일」 오염.
 * REGRESSION-FREEZE[public-card-hero-short-title]: 그룹 헤더≠목적지 — manifest
 */
/** browse 탭 id·영문 slug — 카드 place로 쓰지 않음 (oceania·southeast-asia…) */
export function isBrowseRegionSlugPlaceLabel(s: string): boolean {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return false
  // 순수 영문/하이픈 권역 키 (한글 dest와 혼용 금지)
  if (/^[a-z][a-z0-9_-]{1,40}$/i.test(t)) return true
  return false
}

export function isUmbrellaMegaRegionPlaceLabel(s: string): boolean {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return false
  // REGRESSION-FREEZE[public-card-hero-short-title]: 유럽·미주·동남아 ≠ 카드 place — manifest
  if (/^(유럽|미주|아시아|동남아|서남아|지중해)$/u.test(t)) return true
  if (t.length < 4) return false
  if (isBrowseRegionSlugPlaceLabel(t)) return true
  if (/중국권/.test(t)) return true
  if (/홍콩/.test(t) && /마카오/.test(t) && /몽골|중앙아/.test(t)) return true
  if (/괌/.test(t) && /사이판/.test(t) && /호주|뉴질랜드/.test(t)) return true
  if (/유럽/.test(t) && /중동/.test(t) && /아프리카|성지/.test(t)) return true
  // 「A · B · C」식 다단 권역 헤더
  if ((t.match(/·/g) || []).length >= 2 && t.length >= 10) return true
  return false
}

/**
 * 카드 short place 금지 — 메가 중분류·탭 권역·국가 상위(일본/중국/미국).
 * REGRESSION-FREEZE[public-card-hero-short-title]: 일본·동남아 N박 금지 — manifest
 */
export function isBannedPublicCardPlaceLabel(s: string | null | undefined): boolean {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return false
  if (isUmbrellaMegaRegionPlaceLabel(t)) return true
  if (classifyMegaMenuDestinationLabel(t) === 'group') return true
  if (/^(일본|중국|미국)$/u.test(t)) return true
  // primaryRegion 「동남아, 베트남」
  if (/^(동남아|서남아)\b/.test(t) || /,\s*(동남아|서남아)\b/.test(t)) return true
  return false
}

/** soft-alt·키워드 EN 랜드마크가 도시 토큰/제목으로 새는 것 차단 */
function isEnLandmarkNoiseToken(s: string): boolean {
  // 「ㅣ The Rocks ㅣ」같은 장식 파이프 dest 포함
  const t = String(s || '')
    .replace(/[ㅣ|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return false
  if (/\bthe\s+rocks\b/i.test(t)) return true
  if (/\brocks\b/i.test(t) && /sydney|harbor|harbour/i.test(t)) return true
  if (/^[A-Za-z][A-Za-z\s'-]{2,40}$/.test(t) && !/^(USA|UK)$/i.test(t)) {
    // 순수 영문 토큰은 카드 place로 쓰지 않음(한글 dest가 있을 때 호출측에서 걸러짐)
    return /harbor|harbour|bridge|street|market|temple|palace|garden|island|beach|rock/i.test(t)
  }
  return false
}

/** 나라+테마+일수 허용 테마 (1토큰) */
export const BONGTOUR_HERO_THEME_WHITELIST: readonly string[] = [
  '오로라',
  '성지순례',
  '크루즈',
  '골프',
  '트레킹',
  '다이빙',
  '온천',
] as const

const REGION_LABELS: readonly string[] = [
  '동유럽',
  '북유럽',
  '서유럽',
  '남유럽',
  '발칸',
  '중동',
  '아프리카',
  '중남미',
  '남미',
  '미동부',
  '미서부',
  '캐나다',
  '호주',
  '뉴질랜드',
  '동남아',
  '서남아',
  '중앙아시아',
  '지중해',
] as const

export type BongtourDisplayTitleInput = {
  duration?: string | null
  totalDays?: number | null
  /** 국가 한글 라벨 1개 (단일국) */
  countryLabel?: string | null
  /** 방문 도시 (순서 유지, 중복 제거는 호출측 또는 여기) */
  cities?: readonly string[] | null
  /** 다국가·일주 등 권역 라벨 */
  regionLabel?: string | null
  /** 원제목·destination — 테마·폴백 스캔 */
  haystack?: string | null
  multiCountry?: boolean | null
}

export type BongtourDisplayTitleResult = {
  heroShortTitle: string | null
  heroSubtitle: string | null
  placeKind: 'city' | 'country' | 'region' | 'theme' | 'fallback' | null
  dayToken: string | null
}

// REGRESSION-FREEZE[public-card-hero-short-title]: 중복 place 토큰 붕괴 — manifest
export { collapseAdjacentDuplicateTitlePhrases } from '@/lib/decode-public-html-entities'

function cleanToken(s: string): string {
  let t = decodePublicHtmlEntities(String(s || ''))
    .replace(/\s+/g, ' ')
    .trim()
  t = collapseAdjacentDuplicateTitlePhrases(t)
  for (const tok of BONGTOUR_PRODUCT_TITLE_FORBIDDEN_TOKENS) {
    if (!tok.trim()) continue
    const re = new RegExp(tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    t = t.replace(re, '')
  }
  return t.replace(/\s{2,}/g, ' ').trim()
}

/** 짧은 제목용 장소 — 괄호 조각·반쪽 ( 제거 (예: 규슈 (후쿠오카 → 규슈) */
export function sanitizePlaceLabel(s: string): string {
  let t = cleanToken(s)
  if (!t) return ''
  // 완결된 괄호 구간 통째 제거: 규슈 (후쿠오카·벳푸) → 규슈
  t = t.replace(/[（(][^）)]*[）)]/g, ' ')
  // 닫히지 않은 여는 괄호 이후 버림
  t = t.replace(/[（(][^）)]*$/g, ' ')
  t = t.replace(/[）)]+/g, ' ')
  t = t.replace(/\s{2,}/g, ' ').trim()
  // 쉼표·슬래시 나열이면 앞 토큰만 (동남아, 싱가포르 → 동남아는 split에서 처리; 잔여 방어)
  if (/[,，、]/.test(t)) t = (t.split(/[,，、]/)[0] ?? t).trim()
  return t
}

/** DB duration 없을 때 원제목에서 N박 M일 / M일 추출 */
// REGRESSION-FREEZE[trip-duration-hashtag-leak]: 머리 구간(첫 # 이전) 우선 — derive-trip-nights-days SSOT
export function durationHintFromTitle(title: string): string | null {
  return durationHintFromTitleLocal(title)
}

function uniqPreserve(list: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of list) {
    const s = sanitizePlaceLabel(String(raw || ''))
    if (!s || seen.has(s)) continue
    seen.add(s)
    out.push(s)
  }
  return out
}

/** duration `N박 M일` → 공개도 `N박 M일` (카드에서 숙박·일수 함께 읽히게) */
export function composeHeroDayToken(
  duration?: string | null,
  totalDays?: number | null
): string | null {
  const d = String(duration || '').trim()
  // deriveTripNightsDays SSOT — days-only/nights-only 상대값 미발명; duration 빈칸이면 totalDays→n일만
  const derived = deriveTripNightsDays({
    duration: d || null,
    scheduleDayCount: d ? null : totalDays ?? null,
  })
  if (derived.label) return derived.label
  return null
}

function pickBrandCity(cities: readonly string[]): string | null {
  for (const c of cities) {
    if (BONGTOUR_HERO_BRAND_CITIES.includes(c)) return c
  }
  return null
}

/** 메가메뉴 도시 leaf만 — 중분류(홋카이도·규슈)·오염 제외 */
function pickMegaMenuCityPlace(cities: readonly string[]): string | null {
  const megaCities = cities.filter((c) => classifyMegaMenuDestinationLabel(c) === 'city')
  if (megaCities.length) return pickBrandCity(megaCities) || megaCities[0] || null
  // 메가 도시 leaf는 없으나 카드용 soft 도시(시드니·파리 등)
  for (const c of cities) {
    if (/^(시드니|멜버른|오클랜드|파리|니스|보르도|울란바토르|울란바타르)$/u.test(c)) return c
  }
  return null
}

function pickMegaMenuCountryPlace(country: string | null | undefined): string | null {
  const c = cleanToken(String(country || ''))
  if (!c) return null
  if (classifyMegaMenuDestinationLabel(c) === 'country') return c
  return null
}

function detectTheme(hay: string): string | null {
  for (const t of BONGTOUR_HERO_THEME_WHITELIST) {
    if (hay.includes(t)) return t
  }
  return null
}

function detectRegion(hay: string, regionLabel?: string | null): string | null {
  const r = cleanToken(String(regionLabel || ''))
  // REGRESSION-FREEZE[public-card-hero-short-title]: 그룹 헤더≠목적지 · EN browse slug 금지 — manifest
  // 동유럽 multi 등 호출측 regionLabel은 허용. 동남아·유럽·일본 등 금지어·중분류는 거부.
  if (
    r &&
    !isBannedPublicCardPlaceLabel(r) &&
    !isBrowseRegionSlugPlaceLabel(r)
  ) {
    return r
  }
  for (const lab of REGION_LABELS) {
    if (!hay.includes(lab)) continue
    if (isBannedPublicCardPlaceLabel(lab)) continue
    if (classifyMegaMenuDestinationLabel(lab) === 'group') continue
    return lab
  }
  // 유럽·미주 우산은 카드 region으로 쓰지 않음 (노르웨이·스위스 leaf 우선)
  return null
}

/**
 * 공개 카드·히어로용 짧은 제목 + 보조 한 줄.
 * 실패 시 short=null → UI는 기존 title 폴백.
 */
export function composeBongtourHeroDisplayTitle(
  input: BongtourDisplayTitleInput
): BongtourDisplayTitleResult {
  const cities = uniqPreserve(input.cities ?? [])
  const country = cleanToken(String(input.countryLabel || ''))
  const hay = cleanToken(String(input.haystack || ''))
  const dayToken =
    deriveTripNightsDays({ duration: input.duration, title: input.haystack }).label ||
    composeHeroDayToken(input.duration, input.totalDays)
  const multi = Boolean(input.multiCountry) || Boolean(input.regionLabel && !country)
  const theme = detectTheme(hay)
  const region = detectRegion(hay, input.regionLabel)

  let place: string | null = null
  let placeKind: BongtourDisplayTitleResult['placeKind'] = null

  // REGRESSION-FREEZE[mega-menu-dest-city-country-leaf]: 카드 short — 도시 leaf 우선·국가 leaf만 나라 — manifest
  // REGRESSION-FREEZE[public-card-hero-short-title]: 일본 N박N일 ≠ 마츠야마/삿포로 상품 — manifest
  const megaCity = pickMegaMenuCityPlace(cities)
  const megaCountry = pickMegaMenuCountryPlace(country)
  const brandCity = pickBrandCity(cities)
  // 일본·중국·미국·동남아 등은 country/region place 금지 — dest 도시(사가·다낭) 우선
  const countryOk =
    country && !isBannedPublicCardPlaceLabel(country) ? country : ''
  const regionOkRaw =
    region &&
    !isBrowseRegionSlugPlaceLabel(region) &&
    !isBannedPublicCardPlaceLabel(region)
      ? region
      : null

  if (!multi && megaCity) {
    place = megaCity
    placeKind = 'city'
  } else if (theme && (megaCountry || countryOk) && dayToken) {
    // 아이슬란드 오로라 7일
    place = `${megaCountry || countryOk} ${theme}`
    placeKind = 'theme'
  } else if (multi || (!megaCountry && !countryOk && regionOkRaw)) {
    // 메가 leaf·도시 우선 — continent EN slug(oceania)로 short를 덮지 않음
    if (multi && regionOkRaw) {
      // 다국가: 호출측 regionLabel(동유럽) 또는 권역 LC short
      place = regionOkRaw
      placeKind = 'region'
    } else {
      place = megaCountry || megaCity || countryOk || cities[0] || regionOkRaw || null
      if (place && isBannedPublicCardPlaceLabel(place)) place = megaCity || cities[0] || null
      placeKind = megaCountry
        ? 'country'
        : megaCity
          ? 'city'
          : regionOkRaw && place === regionOkRaw
            ? 'region'
            : place
              ? 'fallback'
              : null
    }
  } else if (megaCountry || (countryOk && !megaCity)) {
    // 메가 국가 leaf(홍콩·프랑스)만 — 일본/중국 상위 금지
    place = megaCountry || countryOk
    placeKind = 'country'
  } else if (megaCity || brandCity || cities[0]) {
    const c = megaCity || brandCity || cities[0]!
    // 그룹명(홋카이도)·일본 금지어는 short place 금지
    if (isBannedPublicCardPlaceLabel(c) || classifyMegaMenuDestinationLabel(c) === 'group') {
      place = megaCountry || null
      placeKind = place ? 'country' : null
    } else {
      place = c
      placeKind = classifyMegaMenuDestinationLabel(c) === 'city' ? 'city' : 'fallback'
    }
  } else if (hay) {
    const fromHay = firstMegaMenuLeafInText(hay)
    if (fromHay && classifyMegaMenuDestinationLabel(fromHay) === 'city') {
      place = fromHay
      placeKind = 'city'
    } else if (fromHay && classifyMegaMenuDestinationLabel(fromHay) === 'country') {
      place = fromHay
      placeKind = 'country'
    } else {
      const raw = sanitizePlaceLabel(hay.slice(0, 16).replace(/[^\p{L}\p{N}\s]/gu, ' '))
      place = raw && classifyMegaMenuDestinationLabel(raw) !== 'group' ? raw : null
      placeKind = place ? 'fallback' : null
    }
  }

  place = place ? sanitizePlaceLabel(place) : null
  if (place && isBannedPublicCardPlaceLabel(place)) {
    place = megaCity || brandCity || cities.find((c) => !isBannedPublicCardPlaceLabel(c)) || null
    placeKind = place
      ? classifyMegaMenuDestinationLabel(place) === 'city'
        ? 'city'
        : 'fallback'
      : null
  }
  if (!place || !dayToken) {
    return { heroShortTitle: null, heroSubtitle: null, placeKind: null, dayToken }
  }
  // REGRESSION-FREEZE[public-card-hero-short-title]: 권역 혼선·POI place 거부 — manifest
  // EN browse slug(oceania 등)도 place 거부
  if (
    isCrossRegionPollutedPlace(place) ||
    isNonPlaceMarketingToken(place) ||
    isBrowseRegionSlugPlaceLabel(place) ||
    isBannedPublicCardPlaceLabel(place)
  ) {
    return { heroShortTitle: null, heroSubtitle: null, placeKind: null, dayToken }
  }

  const shortFinal = cleanToken(`${place} ${dayToken}`)
  if ([...shortFinal].length < 4 || /[（(）)]/.test(shortFinal)) {
    return { heroShortTitle: null, heroSubtitle: null, placeKind: null, dayToken }
  }
  if (isPollutedPublicProductTitle(shortFinal)) {
    return { heroShortTitle: null, heroSubtitle: null, placeKind: null, dayToken }
  }

  let heroSubtitle: string | null = null
  if (placeKind === 'country') {
    const subCities = cities.filter((c) => c !== place).slice(0, 2)
    heroSubtitle = subCities.length ? subCities.join(' · ') : null
  } else if (placeKind === 'city') {
    if (country && country !== place) heroSubtitle = country
    else if (cities.length > 1) {
      const second = cities.find((c) => c !== place)
      heroSubtitle = second ?? null
    }
  } else if (placeKind === 'region') {
    if (country) heroSubtitle = country
    else if (cities.length) heroSubtitle = cities.slice(0, 2).join(' · ')
  } else if (placeKind === 'theme') {
    // short already has country+theme — subtitle = cities only
    if (cities.length) heroSubtitle = cities.slice(0, 2).join(' · ')
  }

  return { heroShortTitle: shortFinal, heroSubtitle, placeKind, dayToken }
}

function splitPlaceTokens(...parts: (string | null | undefined)[]): string[] {
  const out: string[] = []
  for (const raw of parts) {
    const s = String(raw ?? '').trim()
    if (!s || s === '—') continue
    for (const piece of s.split(/[·/,|，、]+|\s{2,}/)) {
      const t = sanitizePlaceLabel(piece)
      if (t) out.push(t)
    }
  }
  return uniqPreserve(out)
}

/**
 * 국내 출발 허브·「X출발」라벨 — 해외 상품 short 제목 place로 쓰지 않음.
 * REGRESSION-FREEZE[public-card-no-kr-departure-place]: 부산·대구 등 출발지≠목적지 — manifest
 */
export function isKrHomeDeparturePlaceLabel(s: string): boolean {
  const t = sanitizePlaceLabel(s)
  if (!t) return false
  if (/^(?:부산|대구|청주|김해|김포|인천|서울|제주)(?:공항)?$/u.test(t)) return true
  if (/^(?:부산|대구|청주|김해|제주|인천)\s*출발$/u.test(t)) return true
  // 「인천출발」「청주출발」단독 토큰
  if (/출발$/u.test(t) && /(?:부산|대구|청주|김해|김포|인천|제주)/u.test(t) && t.length <= 8) {
    return true
  }
  return false
}

function stripKrDepartureMarkersFromTitle(title: string): string {
  return String(title || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/(?:부산|대구|청주|김해|제주|인천)\s*출발/gu, ' ')
    .replace(/#[^\s#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 목적지 라벨로 쓰기엔 부적합한 마케팅·조건·출발시각·일정 POI 토큰 */
function isNonPlaceMarketingToken(s: string): boolean {
  const t = sanitizePlaceLabel(s)
  if (!t) return true
  if (
    /최소화|포함|리무진|노쇼핑|노옵션|특가|긴급|모집|마감|확정|대기|할인|혜택|자유일정|핵심쏙쏙|식비|금까|실속|플러스/u.test(
      t,
    )
  ) {
    return true
  }
  // 「밤출발」「새벽출발」등 — 도시명 아님
  if (/^(?:밤|새벽|오전|오후|저녁|아침)?출발$/u.test(t)) return true
  // REGRESSION-FREEZE[public-card-hero-short-title]: 일정 POI≠카드 place — manifest
  if (isRegisterDestinationScheduleActivityToken(t)) return true
  return false
}

/** 일본+미국처럼 권역이 섞인 짧은 제목 — 공개 카드에 쓰지 않음 */
function isCrossRegionPollutedPlace(place: string): boolean {
  const t = place.replace(/\s+/g, '')
  const hasJp = /일본|도쿄|오사카|후쿠오카|홋카이도|훗카이도|규슈|오키나와/.test(t)
  const hasUs = /미국|미주|하와이|뉴욕|LA|로스앤젤레스|괌|사이판/.test(t)
  const hasEu = /유럽|이탈리아|프랑스|스페인|독일|스위스/.test(t)
  const hasSea = /동남아|태국|베트남|방콕|다낭|세부/.test(t)
  const axes = [hasJp, hasUs, hasEu, hasSea].filter(Boolean).length
  return axes >= 2
}

function filterKrDeparturePlaceTokens(cities: readonly string[]): string[] {
  return cities.filter((c) => !isKrHomeDeparturePlaceLabel(c) && !isNonPlaceMarketingToken(c))
}

/**
 * 공개 목적지 라벨에서 국내출발 허브 토큰 제거 (`부산 · 마츠야마` → `마츠야마`).
 * 전부 출발 허브·마케팅이면 빈 문자열 (원문 유지 금지 — UI에서 `|| destination` 폴백 금지).
 * REGRESSION-FREEZE[public-card-no-kr-departure-place]: dest scrub 빈결과 — manifest
 */
export function scrubKrDepartureFromPlaceLabel(label: string | null | undefined): string {
  const raw = String(label ?? '').trim()
  if (!raw || raw === '—') return raw
  const parts = raw
    .split(/[·/,|，、]+/)
    .map((p) => sanitizePlaceLabel(p))
    .filter(Boolean)
  const kept = filterKrDeparturePlaceTokens(parts)
  if (kept.length === 0) return ''
  return kept.join(' · ')
}

/**
 * 히어로 메타·travelCities 공개 한 줄. scrub 후 비면 `—`.
 * REGRESSION-FREEZE[public-card-no-kr-departure-place]: 공개 dest 메타 — manifest
 */
export function formatPublicDestinationDisplayLabel(
  ...labels: Array<string | null | undefined>
): string {
  const kept: string[] = []
  const seen = new Set<string>()
  for (const label of labels) {
    const scrubbed = scrubKrDepartureFromPlaceLabel(label)
    if (!scrubbed) continue
    for (const part of scrubbed.split(/\s*·\s*/)) {
      const t = part.trim()
      if (!t || seen.has(t)) continue
      seen.add(t)
      kept.push(t)
    }
  }
  return kept.length ? kept.join(' · ') : '—'
}

export type PublicBrowseCardTitleInput = {
  /** Plan B / DB 원문 제목 — 폴백·haystack */
  title: string
  duration?: string | null
  primaryDestination?: string | null
  destination?: string | null
  destinationRaw?: string | null
  primaryRegion?: string | null
  countryRowLabel?: string | null
  /** 메가메뉴 도시 leaf 정합용 (있으면 그룹 dest→도시) */
  cityKey?: string | null
  countryKey?: string | null
  /** ProductCountryTag.countryKey — 짧은 제목 place ↔ 상품 국가 대조 근거 (public-title-place-evidence) */
  countryTagKeys?: readonly (string | null | undefined)[] | null
  /** 일정 일수 — duration·제목 머리 일수가 어긋날 때만 근거로 씀 (needsScheduleDayCountForTripLabel) */
  scheduleDayCount?: number | null
  /**
   * 상세 히어로용 상품 국가 근거(get-or-build 후처리가 viewProduct.publicPlaceEvidence 로 채움).
   * 짧은 제목 근거 대조에만 쓰고 기존 짧은 제목 조합(align·cityKey)에는 넣지 않는다.
   */
  placeEvidence?: ProductPlaceEvidence | null
  /**
   * 목록 카드: 공급사 목적지를 PR204 규칙으로 고친 값이 다국가 좁은 권역(동유럽 등)일 때만 — 카드 제목도 상세와 같은 「권역 N일」.
   * (목록용 대표 목적지 라벨에서 새로 만든 권역은 넣지 않는다 — 상세와 어긋남 방지)
   */
  multiCountryRegionPlace?: string | null
}

export type PublicBrowseCardTitleResult = {
  /** 카드 h2 — short 우선, 실패 시 Plan B 정리 제목 */
  cardTitle: string
  heroSubtitle: string | null
  usedHeroShort: boolean
}

/** 제목에 북인도/남인도가 있으면 카드 short place — 바라나시·자이푸르 금지 */
export function indiaSubregionCardPlaceFromTitle(title: string | null | undefined): string | null {
  const t = String(title || '')
  if (/북인도/.test(t)) return '북인도'
  if (/남인도/.test(t)) return '남인도'
  return null
}

/**
 * 홈·browse 카드 공개 제목 — DB Product.title 덮어쓰지 않음.
 * REGRESSION-FREEZE[public-card-hero-short-title]: 카드는 heroShort · 원문은 폴백 — manifest
 */
export function resolvePublicBrowseCardTitle(
  input0: PublicBrowseCardTitleInput,
  fallbackTitle: string,
): PublicBrowseCardTitleResult {
  // REGRESSION-FREEZE[public-place-label-geo-consistent]: duration 일수가 제목 머리·일정 일수와 어긋나면 일정 근거 일수 — manifest
  const input = withScheduleEvidencedDuration(input0)
  // REGRESSION-FREEZE[public-place-label-geo-consistent]: 다국가 좁은 권역(동유럽) 목적지면 카드도 상세와 같은 「권역 N일」 (12/01 19:54) — manifest
  const regionShort = input.multiCountryRegionPlace
    ? detailHeroMultiCountryRegionShort({ ...input, primaryDestination: input.multiCountryRegionPlace })
    : null
  if (regionShort) return regionShort
  // REGRESSION-FREEZE[public-place-label-geo-consistent]: 짧은 제목 place ↔ 상품 국가 데이터 대조, 원문 폴백 대신 근거 지명 — manifest
  const r = enforceProductPlaceEvidence(
    input,
    resolvePublicBrowseCardTitleBeforePlaceNameSpelling(input, fallbackTitle),
  )
  const cardTitle = normalizePlaceNameSpellingText(r.cardTitle)
  const heroSubtitle = normalizePlaceNameSpellingText(r.heroSubtitle)
  return cardTitle === r.cardTitle && heroSubtitle === r.heroSubtitle ? r : { ...r, cardTitle, heroSubtitle }
}

function withScheduleEvidencedDuration(input: PublicBrowseCardTitleInput): PublicBrowseCardTitleInput {
  if (input.scheduleDayCount == null) return input
  if (!needsScheduleDayCountForTripLabel({ duration: input.duration, title: input.title })) return input
  const d = deriveTripNightsDays({
    duration: input.duration,
    title: input.title,
    scheduleDayCount: input.scheduleDayCount,
  })
  // 일정 일수와 맞는 결과일 때만 (제목 머리·일정이 서로 다르면 근거 불충분 — 그대로)
  if (d.tripDays !== input.scheduleDayCount) return input
  return d.label && d.label !== String(input.duration || '').trim() ? { ...input, duration: d.label } : input
}

/**
 * 짧은 제목 근거 대조 (public-title-place-evidence) — 판단 근거가 없으면 r 그대로.
 * 1) short place 계보가 상품 국가 데이터와 전혀 겹치지 않으면(나라≠이탈리아, 대련≠센다이) 상품 쪽 지명으로
 * 2) short 실패로 원문 상품명이 카드에 남으면, 상품명에 지명으로 나오는 상품 목적지 + 박일로
 * 3) 박일 근거가 없어 「여행」만 남으면 상품 목적지 지명만
 */
function enforceProductPlaceEvidence(
  input: PublicBrowseCardTitleInput,
  r: PublicBrowseCardTitleResult,
): PublicBrowseCardTitleResult {
  const pe = input.placeEvidence
  const ev = {
    countryKey: input.countryKey ?? pe?.countryKey ?? null,
    countryTagKeys: input.countryTagKeys ?? pe?.countryTagKeys ?? null,
    countryRowLabel: input.countryRowLabel ?? pe?.countryRowLabel ?? null,
    primaryDestination: input.primaryDestination,
    destination: input.destination,
    cityKey: input.cityKey ?? pe?.cityKey ?? null,
  }
  const allowed = (c: string) =>
    !isBannedPublicCardPlaceLabel(c) &&
    !isBrowseRegionSlugPlaceLabel(c) &&
    !isUmbrellaMegaRegionPlaceLabel(c) &&
    !isKrHomeDeparturePlaceLabel(c)
  const dayToken =
    deriveTripNightsDays({ duration: input.duration, title: input.title }).label ||
    durationHintFromTitle(input.title) ||
    null
  const titleHay = stripKrDepartureMarkersFromTitle(input.title)
  if (r.usedHeroShort) {
    if (!dayToken || !r.cardTitle.endsWith(dayToken)) return r
    const place = r.cardTitle.slice(0, -dayToken.length).trim()
    if (!place || !isPlaceContradictingProduct(place, ev)) return r
    // 공급사 목적지 값 자체가 그 지명이면(국가 데이터 쪽이 틀렸을 수 있음) 근거 충돌 — 바꾸지 않음
    const supplierDest = [input.destination, input.destinationRaw]
      .map((x) => String(x ?? '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
    if (
      supplierDest.some(
        (d) => d === place || d.split(/\s*[·,/|]\s*/).some((x) => x.trim() === place),
      )
    ) {
      return r
    }
    const anchor = pickProductConsistentPlace(ev, allowed)
    if (!anchor || anchor === place) return r
    return { cardTitle: cleanToken(`${anchor} ${dayToken}`), heroSubtitle: null, usedHeroShort: true }
  }
  const anchor = pickProductConsistentPlace(ev, allowed)
  if (!anchor) return r
  if (dayToken) {
    if (!megaMenuLeafMentionedInHaystack(anchor, titleHay) && !titleHay.includes(anchor)) return r
    return { cardTitle: cleanToken(`${anchor} ${dayToken}`), heroSubtitle: null, usedHeroShort: true }
  }
  if (r.cardTitle === '여행') return { cardTitle: anchor, heroSubtitle: null, usedHeroShort: false }
  return r
}

function resolvePublicBrowseCardTitleBeforePlaceNameSpelling(
  input: PublicBrowseCardTitleInput,
  fallbackTitle: string,
): PublicBrowseCardTitleResult {
  // REGRESSION-FREEZE[public-card-hero-short-title]: 북인도 short ≠ 바라나시 — manifest
  // 인도 서킷·권역 — 도시 short 금지 (북인도/남인도 문구 우선, 없으면 인도)
  const indiaPlaceForced =
    indiaSubregionCardPlaceFromTitle(input.title) ||
    (isIndiaMultiCityCircuitTitle(input.title) ? '인도' : null)
  if (indiaPlaceForced) {
    const dayToken =
      deriveTripNightsDays({ duration: input.duration, title: input.title }).label ||
      composeHeroDayToken(
        String(input.duration || '').trim() || durationHintFromTitle(input.title) || null,
        null,
      )
    if (dayToken) {
      const cardTitle = cleanToken(`${indiaPlaceForced} ${dayToken}`)
      if (cardTitle && !isBannedPublicCardPlaceLabel(indiaPlaceForced)) {
        return { cardTitle, heroSubtitle: null, usedHeroShort: true }
      }
    }
  }

  // REGRESSION-FREEZE[public-card-no-kr-departure-place]: 출발 허브 도시 제거 — manifest
  let cities = filterKrDeparturePlaceTokens(
    splitPlaceTokens(input.primaryDestination, input.destination, input.destinationRaw),
  )
  if (cities.length === 0) {
    cities = filterKrDeparturePlaceTokens(
      splitPlaceTokens(stripKrDepartureMarkersFromTitle(input.title)),
    )
  }
  // REGRESSION-FREEZE[public-card-hero-short-title]: The Rocks 등 EN 키워드≠상품명 — manifest
  cities = cities
    .map((c) => (c === '칭다오' ? '청도' : c === '베이징' ? '북경' : c === '상하이' ? '상해' : c))
    .filter((c) => !isEnLandmarkNoiseToken(c) && !isUmbrellaMegaRegionPlaceLabel(c))

  // REGRESSION-FREEZE[mega-menu-dest-city-country-leaf]: 카드 short = 제목 대표 도시 leaf + N박N일
  // 비교군은 ProductCityTag(도시 1개라도 겹치면 포함) — short는 상품명에 나온 대표 도시만
  const titleHay = stripKrDepartureMarkersFromTitle(input.title)
  // 해시태그 본문(#타지마할,바라나시)도 leaf 탐지에 포함 — strip이 #[^\s#]+ 통째 삭제함
  const titleHayForLeaf = `${titleHay} ${String(input.title || '').replace(/#/g, ' ')}`
  // 중국권·홍콩·마카오 우산 헤더 제목은 leaf 훔치기 금지 → primaryDestination align 우선
  const titleUmbrella =
    isUmbrellaMegaRegionPlaceLabel(titleHay) ||
    isUmbrellaMegaRegionPlaceLabel(String(input.title || ''))
  const titleLeaf = titleUmbrella ? null : firstMegaMenuLeafInText(titleHayForLeaf)
  const titleCityLeaf =
    titleLeaf && classifyMegaMenuDestinationLabel(titleLeaf) === 'city' ? titleLeaf : null
  const titleCountryLeaf =
    titleLeaf && classifyMegaMenuDestinationLabel(titleLeaf) === 'country' ? titleLeaf : null
  const alignedDest = alignDestinationToMegaMenuLeaf({
    current: cities[0] || input.primaryDestination,
    title: input.title,
    cityKey: input.cityKey,
    countryKey: input.countryKey,
  })
  const alignedKind = alignedDest.destination
    ? classifyMegaMenuDestinationLabel(alignedDest.destination)
    : 'empty'

  // 1) 제목 대표 도시 leaf 최우선 (바라나시·나이아가라·호놀룰루…)
  if (titleCityLeaf) {
    cities = [titleCityLeaf, ...cities.filter((c) => c !== titleCityLeaf)]
  } else if (alignedDest.destination && alignedKind === 'city') {
    cities = [alignedDest.destination, ...cities.filter((c) => c !== alignedDest.destination)]
  } else if (alignedDest.destination && alignedKind === 'country') {
    cities = [alignedDest.destination, ...cities.filter((c) => c !== alignedDest.destination)]
  } else if (
    titleCountryLeaf &&
    alignedKind !== 'city' &&
    !cities.some((c) => classifyMegaMenuDestinationLabel(c) === 'city')
  ) {
    cities = [titleCountryLeaf, ...cities.filter((c) => c !== titleCountryLeaf)]
  }

  // 제목에 시드니·파리 등(메가 도시 leaf 아님)이 있으면 short place로 유지
  for (const soft of ['시드니', '멜버른', '오클랜드', '파리', '니스', '보르도', '울란바토르']) {
    // REGRESSION-FREEZE[mega-menu-dest-city-country-leaf]: 니스≠비즈니스 — manifest
    const softRe =
      soft.length <= 2
        ? new RegExp(`(?<![가-힣])${soft}(?![가-힣])`)
        : null
    const inTitle = softRe ? softRe.test(titleHay) : titleHay.includes(soft)
    if (inTitle || cities.some((c) => c === soft || (soft.length >= 3 && c.includes(soft)))) {
      const norm = soft === '울란바토르' ? '울란바타르' : soft
      if (!cities.includes(norm) && !cities.includes(soft)) cities = [soft, ...cities]
      break
    }
  }
  const fromCityKey = megaMenuClickLabelForCityKey(input.cityKey)
  // cityKey는 제목에 그 도시가 있을 때만 short를 덮음 (오매칭 niagara/jaipur 금지)
  if (
    fromCityKey &&
    classifyMegaMenuDestinationLabel(fromCityKey) === 'city' &&
    titleHay.includes(fromCityKey)
  ) {
    cities = [fromCityKey, ...cities.filter((c) => c !== fromCityKey)]
  } else if (
    fromCityKey &&
    classifyMegaMenuDestinationLabel(fromCityKey) === 'city' &&
    !titleCityLeaf &&
    classifyMegaMenuDestinationLabel(String(input.primaryDestination || '')) === 'group'
  ) {
    // 그룹 dest만 cityKey로 교정 (홋카이도→삿포로)
    cities = [fromCityKey, ...cities.filter((c) => c !== fromCityKey)]
  }
  // 중분류 그룹명은 cities에서 제거 (일본 short로 떨어지지 않게)
  cities = cities.filter((c) => classifyMegaMenuDestinationLabel(c) !== 'group')
  // 제목에 도시 leaf 없고 국가 leaf만이면 국가 short (스리랑카 일주)
  const forceCountryScale =
    !titleCityLeaf &&
    (alignedKind === 'country' ||
      (titleCountryLeaf != null &&
        !cities.some((c) => classifyMegaMenuDestinationLabel(c) === 'city')))
  if (forceCountryScale) {
    cities = cities.filter(
      (c) =>
        classifyMegaMenuDestinationLabel(c) !== 'city' || megaMenuLeafMentionedInHaystack(c, titleHay),
    )
  }

  const countryLabel = cleanToken(String(input.countryRowLabel || ''))
  const regionLabel = cleanToken(String(input.primaryRegion || ''))
  const duration =
    deriveTripNightsDays({ duration: input.duration, title: input.title }).label ||
    String(input.duration || '').trim() ||
    durationHintFromTitle(input.title) ||
    null
  let regionClean = sanitizePlaceLabel(regionLabel)
  // 「동남아, 베트남」→ 국가 leaf 조각만 (동남아 카드 금지)
  if (regionClean && /[,/]/.test(regionClean)) {
    const parts = regionClean
      .split(/[,/]/)
      .map((p) => sanitizePlaceLabel(p))
      .filter(Boolean)
    regionClean =
      parts.find((p) => classifyMegaMenuDestinationLabel(p) === 'country') ||
      parts.find((p) => !isBannedPublicCardPlaceLabel(p)) ||
      ''
  }
  // REGRESSION-FREEZE[public-card-hero-short-title]: 그룹·동남아·유럽·일본 ≠ 카드 place — manifest
  if (regionClean && isBannedPublicCardPlaceLabel(regionClean)) regionClean = ''
  let countryClean = sanitizePlaceLabel(countryLabel)
  if (countryClean && isKrHomeDeparturePlaceLabel(countryClean)) countryClean = ''
  if (countryClean && isBannedPublicCardPlaceLabel(countryClean)) countryClean = ''
  // align·제목 국가 leaf면 countryClean 맞춤 (스리랑카 일주 short)
  if (forceCountryScale && alignedKind === 'country' && alignedDest.destination) {
    countryClean = alignedDest.destination
  } else if (forceCountryScale && titleCountryLeaf) {
    countryClean = titleCountryLeaf
  }
  if (countryClean && isBannedPublicCardPlaceLabel(countryClean)) countryClean = ''

  const multiCountry =
    Boolean(regionClean) &&
    !isBannedPublicCardPlaceLabel(regionClean) &&
    (/중동|아프리카|중남미|남미|일주/.test(regionClean) || cities.length >= 3)

  const composed = composeBongtourHeroDisplayTitle({
    duration,
    countryLabel: countryClean || null,
    cities,
    regionLabel: regionClean || null,
    haystack: [
      stripKrDepartureMarkersFromTitle(input.title),
      ...cities,
      input.primaryDestination,
      input.destination,
    ]
      .filter(Boolean)
      .join(' '),
    multiCountry,
  })

  const shortPlace = (composed.heroShortTitle || '').replace(/\s*\d+\s*박.*$/, '').trim()
  if (
    composed.heroShortTitle &&
    !isBannedPublicCardPlaceLabel(shortPlace) &&
    !isBannedPublicCardPlaceLabel(composed.heroShortTitle)
  ) {
    return {
      cardTitle: composed.heroShortTitle,
      heroSubtitle: composed.heroSubtitle,
      usedHeroShort: true,
    }
  }

  // short 실패 시에도 해시태그·반쪽 괄호·EN 랜드마크·POI·엔티티는 카드에 안 남김
  // REGRESSION-FREEZE[public-card-hero-short-title]: 오염 Plan B 폴백 차단 — manifest
  const fbRaw =
    collapseAdjacentDuplicateTitlePhrases(
      decodePublicHtmlEntities(String(fallbackTitle || input.title || '')),
    ).trim() || '여행'
  let fb =
    sanitizePlaceLabel(fbRaw.replace(/#[^\s#]+/g, ' ').replace(/\bThe\s+Rocks\b[^·,]*/gi, ' '))
      .replace(/\s{2,}/g, ' ')
      .trim() || '여행'
  fb = collapseAdjacentDuplicateTitlePhrases(fb)
  // 권역·국가 상위로 시작하는 Plan B는 카드 place로 쓰지 않음
  // JS \b는 한글에 안 먹음 — 공백·끝·비한글로 경계
  const fbStartsWithRegionGroup =
    /^(북유럽|동유럽|서유럽|남유럽|미동부|미서부|중동|지중해|발칸|유럽|미주|아시아|동남아|서남아|일본|중국|미국)(?:\s|$|[^가-힣])/.test(
      fb,
    )
  if (
    isEnLandmarkNoiseToken(fb) ||
    isUmbrellaMegaRegionPlaceLabel(fb) ||
    isPollutedPublicProductTitle(fb) ||
    fbStartsWithRegionGroup
  ) {
    const durLabel =
      deriveTripNightsDays({
        duration: input.duration,
        title: `${fbRaw} ${input.title || ''}`,
      }).label ||
      durationHintFromTitle(fbRaw) ||
      durationHintFromTitle(input.title) ||
      ''
    const region = detectRegion(cleanToken(fbRaw), fbStartsWithRegionGroup ? null : input.primaryRegion)
    const brand = pickBrandCity(
      filterKrDeparturePlaceTokens(splitPlaceTokens(fbRaw, input.primaryDestination)),
    )
    const alignedFb = fbStartsWithRegionGroup
      ? alignDestinationToMegaMenuLeaf({
          current: input.primaryDestination || cities[0],
          title: input.title,
          cityKey: input.cityKey,
          countryKey: input.countryKey,
        }).destination
      : null
    const place =
      brand ||
      (alignedFb && classifyMegaMenuDestinationLabel(alignedFb) !== 'group' ? alignedFb : null) ||
      region ||
      countryClean ||
      '여행'
    fb = durLabel ? cleanToken(`${place} ${durLabel}`) : place
  }
  return { cardTitle: fb || '여행', heroSubtitle: null, usedHeroShort: false }
}

export type PublicDetailHeroTitlesResult = {
  /** 히어로 오버레이 — short 우선 */
  heroTitle: string
  /** 히어로 옆(정보 카드) — Plan B·원 상품명 */
  listingTitle: string
  heroSubtitle: string | null
  usedHeroShort: boolean
}

/**
 * Plan B 원문이 권역 헤더·EN 랜드마크 키워드로 오염됐는지.
 * REGRESSION-FREEZE[public-detail-hero-short-listing]: 오염 listingTitle 차단 — manifest
 * REGRESSION-FREEZE[public-card-hero-short-title]: The Rocks·중국권 헤더≠상품명 — manifest
 */
export function isPollutedPublicProductTitle(raw: string): boolean {
  const decoded = decodePublicHtmlEntities(String(raw || '')).trim()
  const t = collapseAdjacentDuplicateTitlePhrases(decoded)
  if (!t) return false
  if (isUmbrellaMegaRegionPlaceLabel(t)) return true
  if (/중국권/.test(t) && /홍콩|마카오|몽골|중앙아/.test(t)) return true
  if (/\bThe\s+Rocks\b/i.test(t)) return true
  if (isEnLandmarkNoiseToken(t)) return true
  // 미디코드 HTML 엔티티 잔존
  if (/&(?:harr|rarr|larr|hearts|amp|nbsp|middot|mdash|ndash);?/i.test(t)) return true
  // 연속 중복 어절이 원문에 남아 붕괴 전에도 잡힘
  if (/([가-힣A-Za-z0-9]{2,})(?:\s+\1){1,}/u.test(decoded)) return true
  if (isCrossRegionPollutedPlace(t)) return true
  // 일정 POI·혜택이 제목 본문인 경우
  if (
    /주조\s*공장|양조장|스위트피아|덴마구|사이클링\s*코스|해안선|자유\s*식비|식비\s*제공|현지\s*투어\s*플러스|국제\s*거리|노렌\s*거리|롯카테이|캄파나/i.test(
      t,
    )
  ) {
    return true
  }
  // 「여행 1박국제거리」「여행 …」폴백 오염
  if (/^여행\b/.test(t) && /박|일|거리|공장|가든/.test(t)) return true
  if (isRegisterDestinationScheduleActivityToken(t) && t.length <= 40) return true
  return false
}

/**
 * 스티키 카드 listing — 권역헤더·EN 랜드마크만 short로 대체.
 * 중복어절·일정 POI 등은 원문을 유지하고 line-clamp로 축약 (나라 N박N일로 바꾸지 않음).
 * REGRESSION-FREEZE[public-detail-hero-short-listing]: sticky 원명 ≠ short 폴백 — manifest
 */
export function isSeverePollutedStickyListingTitle(raw: string): boolean {
  const decoded = decodePublicHtmlEntities(String(raw || '')).trim()
  if (!decoded) return false
  if (isUmbrellaMegaRegionPlaceLabel(decoded)) return true
  if (/중국권/.test(decoded) && /홍콩|마카오|몽골|중앙아/.test(decoded)) return true
  if (/\bThe\s+Rocks\b/i.test(decoded)) return true
  if (isEnLandmarkNoiseToken(decoded)) return true
  if (/&(?:harr|rarr|larr|hearts|amp|nbsp|middot|mdash|ndash);?/i.test(decoded)) return true
  return false
}

/**
 * 상세 큰 제목 — 목적지가 다국가 좁은 권역(동유럽·코카서스 3국·발트3국 등, 넓은 유럽·아시아 제외)이면
 * 「권역 N박 N일」. 상세 화면은 목적지를 화면 직전에 PR204 규칙으로 교정해 넘긴다
 * (geo-consistent-place-render). 「동유럽 3국 9일 아시아나항공 유럽 9일」 같은 조합 깨짐 방지.
 */
function detailHeroMultiCountryRegionShort(input: PublicBrowseCardTitleInput): PublicBrowseCardTitleResult | null {
  const region = String(input.primaryDestination || '').replace(/\s+/g, ' ').trim()
  if (!region || !isSupraNationalRegionPlaceLabel(region) || isBroadUmbrellaRegionPlaceLabel(region)) return null
  // 카드 place 금지 목록(동유럽 등 그룹명)은 목록 카드용 — 상세 큰 제목은 사장님 12/01 18:20 「동유럽으로 좋아」(PR204) 기준으로 좁은 권역 허용
  const dayToken =
    deriveTripNightsDays({ duration: input.duration, title: input.title }).label ||
    durationHintFromTitle(input.title) ||
    null
  if (!dayToken) return null
  return { cardTitle: normalizePlaceNameSpellingText(`${region} ${dayToken}`), heroSubtitle: null, usedHeroShort: true }
}

/**
 * 상품 상세 히어로 — 짧은 제목(오버레이) + 원 상품명(옆 정보 카드).
 * REGRESSION-FREEZE[public-detail-hero-short-listing]: 상세 short·원명 분리 — manifest
 */
export function resolvePublicDetailHeroTitles(
  input: PublicBrowseCardTitleInput,
): PublicDetailHeroTitlesResult {
  const rawListing =
    String(input.title || '').trim() ||
    String(input.primaryDestination || '').trim() ||
    '여행'
  const card0 = resolvePublicBrowseCardTitle(input, rawListing)
  // REGRESSION-FREEZE[public-place-label-geo-consistent]: 다국가 좁은 권역 목적지(동유럽·코카서스 3국)면 큰 제목 = 권역 + 박일 (PR204 기준) — manifest
  const card = detailHeroMultiCountryRegionShort(input) ?? card0
  // REGRESSION-FREEZE[public-detail-hero-short-listing]: sticky 원명 ≠ short 폴백 — manifest
  // 권역헤더·The Rocks만 short. 그 외는 원 상품명(중복 붕괴만) — 나라 N박N일 치환 금지
  const listingTitle = isSeverePollutedStickyListingTitle(rawListing)
    ? card.cardTitle ||
      String(input.primaryDestination || '').trim() ||
      '여행'
    : collapseAdjacentDuplicateTitlePhrases(decodePublicHtmlEntities(rawListing)).trim() ||
      rawListing
  return {
    heroTitle: card.cardTitle,
    listingTitle: normalizePlaceNameSpellingText(listingTitle),
    heroSubtitle: card.heroSubtitle,
    usedHeroShort: card.usedHeroShort,
  }
}
