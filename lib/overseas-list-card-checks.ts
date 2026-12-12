/**
 * 해외 목록 카드 공통 검사·규칙 (봉실장 12/12 20:29 전달, 사장님 17:46 「전체적으로」).
 * 1) 카드 아래 작은 글씨는 카드 도시·박일에서만 만든다(상품 제목·옛 목적지 값 안 씀).
 * 2) 카드 도시는 그 카드가 놓인 블록 나라의 도시여야 한다 — 사전에서 나라가 하나로 정해지는 도시는 그 나라 블록에 둔다.
 * 3) 대표사진은 카드 도시와 맞는 사진만 — 그 카드 상품 사진, 없으면 목록에 이미 있는 다른 상품 사진(저장 사진) 중에서. 외부 요청 0.
 *    목록 카드끼리 같은 대표사진은 쓰지 않는다(사장님 11/14 대표사진 중복 금지). 맞는 사진이 없으면 비우고 검사 목록에 남긴다.
 * 저장된 칸만 읽는다(DB 쓰기·공급사 요청·외부 요청 0).
 */
import * as PlaceDict from '@/lib/parse2/common/place-dict'
import { PLACE_DICT_CITIES, PLACE_DICT_COUNTRIES, PLACE_DICT_SUPPLEMENT } from '@/lib/parse2/common/place-dict'

/** 보충 도시 키(오키나와→okinawa 등) — #313(parse2 사전 보충)이 들어오면 쓰고, 없으면 빈 표 */
const PLACE_DICT_SUPPLEMENT_CITY_KEYS: Record<string, string> =
  (PlaceDict as unknown as { PLACE_DICT_SUPPLEMENT_CITY_KEYS?: Record<string, string> }).PLACE_DICT_SUPPLEMENT_CITY_KEYS ?? {}

const cityRowsByKey = new Map<string, { countryKey: string }[]>()
for (const c of PLACE_DICT_CITIES) {
  const arr = cityRowsByKey.get(c.cityKey)
  if (arr) arr.push({ countryKey: c.countryKey })
  else cityRowsByKey.set(c.cityKey, [{ countryKey: c.countryKey }])
}

/** 카드 도시 이름 → 사전 도시 키들(이름 + 보충 별칭) */
export function cityKeysOfCardCity(city: string | null | undefined): string[] {
  const n = String(city ?? '').replace(/\(.*?\)/g, '').trim()
  if (!n) return []
  const keys = new Set(PLACE_DICT_CITIES.filter((c) => c.label === n).map((c) => c.cityKey))
  const sup = PLACE_DICT_SUPPLEMENT_CITY_KEYS[n]
  if (sup) keys.add(sup)
  return [...keys]
}

/** 카드 도시가 속한 나라 이름 — 사전에서 나라가 하나로 정해질 때만(여러 나라 이름·사전에 없는 이름은 null) */
export function cardCityCountryLabel(city: string | null | undefined): string | null {
  const countries = new Set<string>()
  for (const k of cityKeysOfCardCity(city)) for (const r of cityRowsByKey.get(k) ?? []) countries.add(r.countryKey)
  const n = String(city ?? '').replace(/\(.*?\)/g, '').trim()
  if (!countries.size && PLACE_DICT_SUPPLEMENT[n] && PLACE_DICT_COUNTRIES[PLACE_DICT_SUPPLEMENT[n]!]) countries.add(PLACE_DICT_SUPPLEMENT[n]!)
  if (countries.size !== 1) return null
  return PLACE_DICT_COUNTRIES[[...countries][0]!] ?? null
}

const norm = (k: string) => k.toLowerCase().replace(/[^a-z]/g, '')
const ALL_CITY_KEYS = [...new Set(PLACE_DICT_CITIES.flatMap((c) => [norm(c.cityKey), norm(c.cityKey.split('-')[0] ?? '')]))].filter((k) => k.length >= 5)

/**
 * 사진이 카드 도시 사진인지 — 저장 사진 파일 이름(「장소_English_Name_출처__id」)으로만 판단(외부 요청 0).
 * ① 로마자 부분에 카드 도시 키가 있음, 또는 ② 파일 이름 첫 한글 낱말(그 사진을 저장한 장소)이 카드 도시 이름이고 로마자 부분에 다른 도시 키가 없음.
 * 「홍콩_마카오_피크트램」은 첫 낱말이 홍콩이라 마카오 카드 사진이 아니다.
 */
export function photoMatchesCardCity(url: string | null | undefined, city: string | null | undefined): boolean {
  if (!url) return false
  let file = String(url).split('?')[0]!.split('/').pop() ?? ''
  try { file = decodeURIComponent(file) } catch { /* 그대로 */ }
  const all = cityKeysOfCardCity(city).map((k) => k.toLowerCase())
  // 짧은 키(nyc·la)는 파일 이름 낱말과 똑같을 때만, 'guangzhou-cn' 같은 키는 앞 낱말(guangzhou)로도
  const tokens = new Set(file.toLowerCase().split(/[^a-z]+/).filter(Boolean))
  if (all.some((k) => k.length < 4 && tokens.has(k))) return true
  const keys = [...new Set(all.flatMap((k) => [norm(k), norm(k.split('-')[0] ?? '')]))].filter((k) => k.length >= 4)
  const latin = norm(file.replace(/(pexels|pixabay|openverse|wikimedia|unsplash|photopool|primary|cover|main|manual|slot|webp|jpe?g|png)/gi, ' '))
  if (keys.some((k) => latin.includes(k))) return true
  const first = file.split(/[_\s]/)[0] ?? ''
  if (!/^[가-힣]+$/.test(first)) return false
  const labels = new Set(PLACE_DICT_CITIES.filter((c) => keys.includes(norm(c.cityKey))).map((c) => c.label))
  labels.add(String(city).replace(/\(.*?\)/g, '').trim())
  if (!labels.has(first)) return false
  return !ALL_CITY_KEYS.some((k) => !keys.includes(k) && latin.includes(k))
}

/** 카드 아래 작은 글씨 — 박을 아는 카드는 없음(라벨이 이미 도시+박일), 박을 모르는 카드는 「도시 N일」 */
export function cardSubtitleOf(cityName: string | null, lengthLabel: string, tripDays: number | null): string | null {
  if (lengthLabel || !cityName || tripDays == null) return null
  return cityName + ' ' + tripDays + '일'
}

export type OverseasListCardCheckCard = { label: string; city: string | null; title: string | null; coverUrl: string | null }
export type OverseasListCardCheckBlock = { country: string; cards: readonly OverseasListCardCheckCard[] }

/**
 * 전체 검사·CI 검사 항목 3가지(목표 0): 작은 글씨 ≠ 카드 도시, 카드 도시 ∉ 블록 나라, 대표사진 장소 ≠ 카드 도시.
 * 사진 없는 카드(맞는 사진 없음)는 noPhoto 목록으로 따로 센다.
 */
export function auditOverseasListCards(blocks: readonly OverseasListCardCheckBlock[]) {
  const subtitleNotCity: { country: string; label: string; subtitle: string }[] = []
  const cityNotInBlock: { country: string; label: string; cityCountry: string }[] = []
  const photoNotCity: { country: string; label: string; coverUrl: string }[] = []
  const noPhoto: { country: string; label: string }[] = []
  for (const b of blocks) {
    for (const c of b.cards) {
      if (c.title && c.city && !c.title.startsWith(c.city)) subtitleNotCity.push({ country: b.country, label: c.label, subtitle: c.title })
      const cc = cardCityCountryLabel(c.city)
      if (c.city && cc && cc !== b.country && c.city !== b.country) cityNotInBlock.push({ country: b.country, label: c.label, cityCountry: cc })
      if (c.city && c.coverUrl && !photoMatchesCardCity(c.coverUrl, c.city)) photoNotCity.push({ country: b.country, label: c.label, coverUrl: c.coverUrl })
      if (!c.coverUrl) noPhoto.push({ country: b.country, label: c.label })
    }
  }
  return { subtitleNotCity, cityNotInBlock, photoNotCity, noPhoto }
}
