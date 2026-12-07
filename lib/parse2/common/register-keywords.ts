/**
 * 등록 단계(일정 행 → imageKeyword·imageKeyword2) 어댑터. 옛 applyHanatourScheduleImageKeywordsToRows 대체.
 * 입력은 일정 행의 supplierOriginal.items(방문지·도시 줄) 또는 routeText(일정요약 구간)뿐이다.
 * title·description·productTitle·LLM 키워드는 읽지 않는다. 규칙은 keywords.ts.
 *
 * REGRESSION-FREEZE[schedule-poi-regex-ssot]: 지명 영문 변환은 schedule-poi-regex-ssot(공유 사전)만 쓰고 공급사별 지역 테이블을 두지 않는다 — manifest
 * REGRESSION-FREEZE[hanatour-schedule-image-keyword-landmark]: 식당·카페·스파 후보 제외(isNonLandmark) — manifest
 * REGRESSION-FREEZE[gemini-client-client-bundle]: gemini-client·fs 를 import 하지 않는다 — manifest
 */
import { val, why, type RawRef } from './spec'
import { extractDayPlaces, placeCountryLabel, placeCountryOf, type PlaceItem } from './places'
import { assignDayKeywords } from './keywords'
import { englishFromScheduleKoreanSegment } from '@/lib/register-schedule-llm-image-keyword-fallback'
import { findAllMappedKoreanPoisInText, mapKoreanPoiSegment } from '@/lib/pexels-keyword'
import { finalizeScheduleImageKeyword, isBareCityOrCountryKeyword } from '@/lib/pexels-place-name-keyword'
import { isRegisterScheduleRoutePlaceNoise } from '@/lib/register-schedule-route-place-noise'
import { isNonLandmarkFoodOrDiningImageKeyword, isNonLandmarkSpaShoppingLoungeImageKeyword } from '@/lib/pexels-place-name-keyword'

export type PlaceKeywordRow = {
  day: number
  /** 자유일 판정에만 사용(키워드 재료 아님) */
  title?: string | null
  description?: string | null
  routeText?: string | null
  supplierOriginal?: { items?: PlaceItem[] | null } | null
  imageKeyword?: string | null
  imageKeyword2?: string | null
}

/**
 * 같은 날 도시를 붙여야 사전에 걸리는 장소('코타키나발루' + '아일랜드 투어' → Kota Kinabalu island hopping).
 * 옛 하나 코드는 일차 routeText 전체를 사전에 넣어 같은 효과를 냈다(옛 lib/hanatour-schedule-image-keyword.ts:1104 collectHanatourRouteOrderedSegmentKeywords).
 * 도시 자체 매핑·도시만 키워드는 장소로 보지 않는다.
 */
export function mapPlaceWithDayCity(name: string, city?: string | null): string {
  const c = String(city ?? '').trim()
  if (!c || c === name) return ''
  const cityOnly = new Set(findAllMappedKoreanPoisInText(c).map((x) => x.toLowerCase()))
  // 도시 없이도 걸리는 매핑(차이나타운 → Chinatown Singapore 등 사전 기본값)은 도시가 정한 게 아니라 쓰지 않는다
  const nameOnly = new Set(findAllMappedKoreanPoisInText(name).map((x) => x.toLowerCase()))
  return findAllMappedKoreanPoisInText(`${c} - ${name}`).find((en) => !cityOnly.has(en.toLowerCase()) && !nameOnly.has(en.toLowerCase()) && !isBareCityOrCountryKeyword(en)) ?? ''
}

export const itineraryKeywordOpts = {
  toText: (n: string, city?: string | null) => {
    const en = englishFromScheduleKoreanSegment(n) || mapPlaceWithDayCity(n, city)
    if (!en) return ''
    // 영문 지명은 옛 하나 tryAcceptHanatourMappedPoiKeyword(옛 :538-560)처럼 공통 finalize(대소문자·정리)를 거친다
    try {
      return finalizeScheduleImageKeyword(en) || en
    } catch {
      return en
    }
  },
  isKnown: (n: string, city?: string | null) => !!mapKoreanPoiSegment(n) || !!mapPlaceWithDayCity(n, city),
  isNoise: isRegisterScheduleRoutePlaceNoise,
  isNonLandmark: (t: string) => isNonLandmarkFoodOrDiningImageKeyword(t) || isNonLandmarkSpaShoppingLoungeImageKeyword(t),
}

export function applyItineraryPlaceKeywordsToRows<T extends PlaceKeywordRow>(
  rows: T[],
  opts: { countryKey?: string | null; /** 정리(sanitize) 전 같은 날 routeText — 정리로 잘린 구간('아일랜드 투어'→'아일랜드')의 지명 매핑에만 쓴다 */ rawRouteTextByDay?: ReadonlyMap<number, string | null> | null
  } = {},
): T[] {
  if (!rows.length) return rows
  const sorted = [...rows].sort((a, b) => a.day - b.day)
  const country = opts.countryKey ? val(opts.countryKey, { raw: 'register:Product.countryKey' } as RawRef) : why<string>('NOT_IN_RAW', 'countryKey 없음')
  let prevCity: string | null = null
  const inputs = sorted.map((r) => {
    const items = r.supplierOriginal?.items ?? []
    const route = items.length ? [] : String(r.routeText ?? '').split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean)
    const placeItems: PlaceItem[] = items.length ? items : route.map((n) => ({ name: n, text: null }))
    const ext = extractDayPlaces({ day: r.day, items: placeItems, routeText: r.routeText, prevCity, countryKey: country, S: { raw: 'register:schedule', path: `day${r.day}` } as RawRef })
    prevCity = ext.lastCity
    const rawSegs = String(opts.rawRouteTextByDay?.get(r.day) ?? '').split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean)
    const rawOf = (name: string) => rawSegs.find((seg) => seg !== name && seg.replace(/\s+/g, '').startsWith(name.replace(/\s+/g, ''))) ?? null
    return {
      day: r.day,
      places: ext.places.flatMap((x) =>
        'value' in x.name
          ? [{ name: x.name.value, city: 'value' in x.city ? x.city.value : null, countryLabel: 'value' in x.country ? placeCountryLabel(x.country.value) : null, isCity: 'value' in x.city && x.city.value === x.name.value, rawSegment: rawOf(x.name.value) }]
          : [],
      ),
    }
  })
  const kws = new Map(assignDayKeywords(inputs, itineraryKeywordOpts).map((k) => [k.day, k]))
  // 자유관광일도 같은 규칙: 그날 일정 원문 장소, 없으면 그날 도시·나라(keywords.ts R6). 선택관광 이름은 쓰지 않는다(사장님 12/7 00:57).
  return rows.map((r) => {
    const k = kws.get(r.day)
    return { ...r, imageKeyword: k?.imageKeyword ?? '', imageKeyword2: k?.imageKeyword2 ?? null }
  })
}
