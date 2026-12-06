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
import { mapKoreanPoiSegment } from '@/lib/pexels-keyword'
import { isRegisterScheduleRoutePlaceNoise } from '@/lib/register-schedule-route-place-noise'
import { isNonLandmarkFoodOrDiningImageKeyword, isNonLandmarkSpaShoppingLoungeImageKeyword } from '@/lib/pexels-place-name-keyword'

export type PlaceKeywordRow = {
  day: number
  routeText?: string | null
  supplierOriginal?: { items?: PlaceItem[] | null } | null
  imageKeyword?: string | null
  imageKeyword2?: string | null
}

export const itineraryKeywordOpts = {
  toText: englishFromScheduleKoreanSegment,
  isKnown: (n: string) => !!mapKoreanPoiSegment(n),
  isNoise: isRegisterScheduleRoutePlaceNoise,
  isNonLandmark: (t: string) => isNonLandmarkFoodOrDiningImageKeyword(t) || isNonLandmarkSpaShoppingLoungeImageKeyword(t),
}

export function applyItineraryPlaceKeywordsToRows<T extends PlaceKeywordRow>(rows: T[], opts: { countryKey?: string | null } = {}): T[] {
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
    return {
      day: r.day,
      places: ext.places.flatMap((x) =>
        'value' in x.name
          ? [{ name: x.name.value, city: 'value' in x.city ? x.city.value : null, countryLabel: 'value' in x.country ? placeCountryLabel(x.country.value) : null, isCity: placeCountryOf(x.name.value) != null }]
          : [],
      ),
    }
  })
  const kws = new Map(assignDayKeywords(inputs, itineraryKeywordOpts).map((k) => [k.day, k]))
  return rows.map((r) => {
    const k = kws.get(r.day)
    return { ...r, imageKeyword: k?.imageKeyword ?? '', imageKeyword2: k?.imageKeyword2 ?? null }
  })
}
