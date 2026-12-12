/**
 * 해외여행 목록 — 나라 아래 「도시 + N박M일」 묶음 (사장님 2026-12-12 12:18, 12:45).
 * 묶는 기준: 같은 도시(메가메뉴 leaf, 없으면 저장된 cityKey 의 공용 사전 한글 이름 — resolveProductListGroupPlace) · 같은 박일.
 * 출발공항은 묶음 조건이 아니라 비교표의 「출발공항」 칸. 박을 모르는 상품(「4일」)은 묶지 않고 일수 없는 단독 카드 — 박은 지어내지 않는다.
 * 묶음 카드 → 비교 페이지(place=도시&group=1 또는 group=<cityKey>). 비교 페이지도 같은 키(loadSimilarItineraryCompare listGroup).
 * 저장된 칸만 읽는다(스키마·새 칸 없음, 공급사·외부 요청 0, LLM 없음).
 *
 * 서버가 `buildOverseasListEntries` 로 상품별 항목을 만들고, 클라이언트가 카탈로그(ResultItem)와 합쳐
 * `buildOverseasCountryCityNightsView` 로 나라 → 카드 목록을 만든다.
 */
import { PLACE_DICT_CITIES, PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'
import { OVERSEAS_LIST_REGION_MAP, REGION_OTHER, regionNameOfCity, type OverseasListRegionMap } from '@/lib/overseas-list-region-map'
import { deriveTripNightsDays, formatTripNightsDaysLabel } from '@/lib/derive-trip-nights-days'
import { normalizeSupplierOrigin } from '@/lib/normalize-supplier-origin'
import { koreanCountryLabelFromBrowseSlug } from '@/lib/location-url-slugs'
import { resolveProductListGroupPlace } from '@/lib/similar-itinerary-compare-product-place'
import { cityKeyFromGroupKey } from '@/lib/similar-itinerary-compare-citykey-key'
import { overseasListAreaLabel } from '@/lib/overseas-list-area-label'
import { buildSimilarItineraryCompareHref, SIMILAR_ITINERARY_COMPARE_PATH } from '@/lib/similar-itinerary-compare-href'
import { isSimilarCompareSupplierKey, similarGroupKind } from '@/lib/similar-itinerary-group-criteria'
import { cardCityCountryLabel, cardSubtitleOf, isAiPhotoUrl, photoMatchesCardCity, sameImageHash } from '@/lib/overseas-list-card-checks'

/** 서버가 DB 에서 읽어 오는 상품 한 줄 (저장된 칸만) */
export type OverseasListProductRow = {
  id: string
  slug: string | null
  title: string
  duration: string | null
  tripNights: number | null
  tripDays: number | null
  listingKind: string | null
  productType: string | null
  originSource: string | null
  primaryDestination: string | null
  destination: string | null
  /** 저장된 대표 도시 키 — 목적지·제목으로 도시를 못 정할 때만(비교 페이지와 같은 규칙) */
  cityKey: string | null
  /** 저장된 대표 나라 키 — 도시를 못 정한 카드 이름(나라 이름)에만 */
  countryKey?: string | null
  /** 일정(일차) 행 수 — 일수를 못 읽을 때만 근거 */
  scheduleDayCount: number | null
  /** 이 상품의 저장 사진(대표·일차 사진) — 주소 · 저장된 장소 메타(imageKeyword·imageCityName 등) · 내용 지문(dHash). 서버가 채운다 */
  photos?: readonly OverseasListPhoto[] | null
}

/** 목록 대표사진 후보 — 이미 저장된 사진만(외부 요청 0) */
export type OverseasListPhoto = { url: string; meta: string | null; hash?: string | null; source?: string | null; /** 저장 출처 기록에 AI 생성 표시 — 대표사진 후보에서 뺀다 */ ai?: boolean }

/** 상품 하나의 목록 뼈대 — 클라이언트로 넘기는 작은 JSON */
export type OverseasListEntry = {
  id: string
  /** 도시 이름(메가메뉴 leaf, 없으면 저장된 cityKey 의 공용 사전 한글 이름). 못 정하면 null */
  city: string | null
  /** 묶음 키 — 메가메뉴 leaf 키 또는 'ck:<cityKey>'. 못 정하면 null */
  placeKey: string | null
  /** 도시를 못 정했을 때 카드 이름: 사전 나라 이름 하나, 여러 나라면 메가메뉴 묶음 이름('·' 로 이은 이름 아님). 못 정하면 null */
  areaLabel?: string | null
  /** 예: '3박4일'. 박을 모르면 '' (박을 지어내지 않음 — 이런 상품은 카드로 만들지 않는다) */
  lengthLabel: string
  /** 정렬용: 일수 × 100 + 박수 */
  lengthSort: number
  supplierKey: string
  /** 비교 페이지 duration 값(예: '3박 4일'). 비교 페이지로 보낼 수 없으면 '' */
  duration: string
  /** 비교 페이지가 이 상품을 보여 줄 수 있음: 패키지 · 비교 공급사 · 도시 · 박일(박 포함) 확정 · 1일 투어 아님 */
  comparable: boolean
  /** 1일 투어(0박1일·당일) — 해외 목록에서 내림(사장님 2026-12-11 15:17 동의 방향, 봉실장 12/12 전달). 카드를 만들지 않는다 */
  dayTrip: boolean
  /** 카드 도시와 맞는 이 상품 저장 사진(대표·일차, 최대 4) — 대표사진 고르기에만 */
  /** 원본 제목까지 보고 카드 도시와 안 맞아 뺀 저장 사진 주소(카탈로그 대표 주소로도 쓰지 않음) */
  rejectedPhotoUrls?: string[]
  photos?: OverseasListPhoto[]
}

export function listLengthOf(input: {
  duration?: string | null
  title?: string | null
  tripNights?: number | null
  tripDays?: number | null
  scheduleDayCount?: number | null
}): { label: string; sort: number } {
  const d = deriveTripNightsDays(input)
  // 박을 모르면(「4일」) 라벨 없음 — 박을 지어내지 않는다
  if (d.tripDays == null || d.tripNights == null) return { label: '', sort: d.tripDays != null ? d.tripDays * 100 : 0 }
  return { label: `${d.tripNights}박${d.tripDays}일`, sort: d.tripDays * 100 + d.tripNights }
}

function placeOf(row: Pick<OverseasListProductRow, 'primaryDestination' | 'destination' | 'title' | 'cityKey'>) {
  return resolveProductListGroupPlace(row)
}

/** 1일 투어: 일수가 1일(0박1일·당일). 박을 모르는 1일도 포함 */
export function isOverseasListDayTrip(d: { tripNights: number | null; tripDays: number | null }): boolean {
  return d.tripDays === 1
}

/**
 * 저장 사진 라이브러리(PhotoPool, 우리 NCloud) 사진을 사진 없는 목록 항목에 후보로 붙인다 — 사장님 12/7 사진 순서 ① 저장 사진.
 * 원본 페이지 주소가 있는 사진만(원본 제목이 카드 도시·명소를 말해야 통과), 카드 도시와 맞는 것만, 항목마다 최대 3장. 외부 요청·DB 쓰기 0.
 */
export function attachPoolPhotosToEntries(entries: OverseasListEntry[], pool: readonly OverseasListPhoto[]): number {
  const byCity = new Map<string, OverseasListPhoto[]>()
  let n = 0
  for (const e of entries) {
    if (!e.city || (e.photos && e.photos.length)) continue
    let c = byCity.get(e.city)
    if (!c) {
      const seen = new Set<string>()
      const hashes: string[] = []
      c = []
      for (const ph of pool) {
        if (c.length >= 3) break
        // Gemini 생성 사진·원본 주소 없는 사진 제외, 같은 주소·같은 내용 지문은 한 번만, 내용 불일치 목록·도시 검사는 photoMatchesCardCity
        if (!ph.source || ph.ai || isAiPhotoUrl(ph.url) || seen.has(ph.url)) continue
        if (ph.hash && hashes.some((h) => sameImageHash(h, ph.hash))) continue
        if (!photoMatchesCardCity(ph.url, e.city, ph.meta, ph.source)) continue
        seen.add(ph.url)
        if (ph.hash) hashes.push(ph.hash)
        c.push(ph)
      }
      byCity.set(e.city, c)
    }
    if (c.length) { e.photos = c; n++ }
  }
  return n
}

/** 서버: 상품 → 목록 항목(상품마다 하나). 묶는 일은 화면 쪽(나라 단위)에서 한다. */
export function buildOverseasListEntries(rows: readonly OverseasListProductRow[]): OverseasListEntry[] {
  return rows.map((row) => {
    const len = listLengthOf({
      duration: row.duration,
      title: row.title,
      tripNights: row.tripNights,
      tripDays: row.tripDays,
      scheduleDayCount: row.scheduleDayCount,
    })
    const place = placeOf(row)
    const city = place?.label ?? null
    const supplierKey = normalizeSupplierOrigin(row.originSource)
    // 비교 페이지 duration — 목록이 센 박·일(저장 칸에서 읽은 값) 그대로. 원문 duration 문자열이 아니라 같은 도출 결과를 쓴다.
    const nd = deriveTripNightsDays({
      duration: row.duration,
      title: row.title,
      tripNights: row.tripNights,
      tripDays: row.tripDays,
      scheduleDayCount: row.scheduleDayCount,
    })
    const duration = len.label ? (formatTripNightsDaysLabel(nd.tripNights, nd.tripDays) ?? '') : ''
    const dayTrip = isOverseasListDayTrip(nd)
    // 비교 페이지(loadSimilarItineraryCompare)가 보여 주는 상품과 같은 조건
    const comparable =
      Boolean(city) &&
      Boolean(len.label) &&
      Boolean(duration) &&
      !dayTrip &&
      similarGroupKind(row) === 'package' &&
      isSimilarCompareSupplierKey(supplierKey)
    const areaLabel = city ? null : overseasListAreaLabel(row)
    const ok = city ? (row.photos ?? []).filter((ph) => !ph.ai && photoMatchesCardCity(ph.url, city, ph.meta, ph.source)) : []
    const photos = ok.slice(0, 2)
    // 원본 제목까지 보고 떨어진 저장 사진 주소 — 화면 쪽 카탈로그 대표 주소(출처 칸 없음)로 같은 사진이 다시 들어오지 않게(미야코지마 버섯바위 12/12 23:55)
    const rejectedPhotoUrls = city ? [...new Set((row.photos ?? []).filter((ph) => !ok.includes(ph)).map((ph) => ph.url))] : []
    return { id: row.id, city, placeKey: place?.key ?? null, areaLabel, lengthLabel: len.label, lengthSort: len.sort, supplierKey, duration: comparable ? duration : '', comparable, dayTrip, ...(photos.length ? { photos } : {}), ...(rejectedPhotoUrls.length ? { rejectedPhotoUrls } : {}) }
  })
}

// ───────────────────────── 클라이언트 쪽: 나라 → 카드 ─────────────────────────

/** 카드에 쓰는 카탈로그 항목 필드 (ResultItem 의 부분집합) */
export type OverseasListCatalogItem = {
  id: string
  slug?: string | null
  title: string
  originSource: string
  duration: string | null
  coverImageUrl?: string | null
  bgImageUrl?: string | null
  coverImageSeoKeyword?: string | null
  effectivePricePerPersonKrw: number | null
  countryRowLabel?: string | null
  browseCountry?: string | null
  primaryDestination?: string | null
}

export type OverseasListCard<T extends OverseasListCatalogItem = OverseasListCatalogItem> = {
  key: string
  city: string | null
  /** 「오키나와 3박4일」 */
  label: string
  /** 카드 아래 작은 글씨 — 카드 도시·일수에서만 만든다(상품 제목·옛 목적지 값 안 씀, 12/12 20:29). 박을 아는 카드는 null */
  title: string | null
  href: string
  coverUrl: string | null
  /** 고른 대표사진의 저장 장소 메타(일차 사진 imageKeyword 등) — 검사용 */
  coverMeta?: string | null
  coverSource?: string | null
  /** 고른 대표사진의 내용 지문(dHash) — 중복 검사용 */
  coverHash?: string | null
  minPriceKrw: number | null
  count: number
  items: T[]
  lengthSort: number
}

/** 지역 안 도시 소제목 — 그 도시 카드만(박일 순). 도시를 못 정한 카드는 카드 이름(나라 이름) 그대로 */
export type OverseasListCitySection<T extends OverseasListCatalogItem = OverseasListCatalogItem> = { name: string; cards: OverseasListCard<T>[] }

/** 지역 제목 → 도시 소제목 → 그 도시 박일 카드 (사장님 2026-12-12 17:43·17:44 「도시별로 분류」). cards 는 그 지역 카드 전부(cities 를 이은 것과 같다) */
export type OverseasListRegionSection<T extends OverseasListCatalogItem = OverseasListCatalogItem> = {
  name: string
  cards: OverseasListCard<T>[]
  cities: OverseasListCitySection<T>[]
}

export type OverseasCountryBlock<T extends OverseasListCatalogItem = OverseasListCatalogItem> = {
  country: string
  productCount: number
  cards: OverseasListCard<T>[]
  /** 지역 지도(lib/overseas-list-region-map.ts)에 든 나라만 — 지역 제목과 그 아래 카드(cards 와 같은 카드를 지역별로 나눈 것, 순서는 지도 순서) */
  regions?: OverseasListRegionSection<T>[]
}

export function overseasListCountryLabel(it: OverseasListCatalogItem): string {
  const raw = String(it.browseCountry ?? '').trim()
  const fromSlug = koreanCountryLabelFromBrowseSlug(raw) ?? raw
  if (fromSlug) return fromSlug
  const row = String(it.countryRowLabel ?? '').trim()
  // 화면 칸 이름이 여러 곳을 이은 이름(「산동 · 칭다오 · 연태」「시즈오카 · 이즈(아타미)」)이면 나라 칸 이름으로 쓰지 않는다 → 목적지·칸 이름 속 사전 도시의 나라 (12/12 규칙 3)
  if (row && !/[·/]/.test(row)) return row
  for (const name of [it.primaryDestination, ...row.split(/\s*[·/]\s*/)]) {
    const n = String(name ?? '').replace(/\(.*?\)/g, '').trim()
    const c = n ? PLACE_DICT_CITIES.find((x) => x.label === n) : undefined
    const label = c ? PLACE_DICT_COUNTRIES[c.countryKey] : undefined
    if (label) return label
  }
  return '기타'
}

function productHref(it: OverseasListCatalogItem): string {
  return `/products/${encodeURIComponent((it.slug ?? '').trim() || it.id)}`
}

function minPrice(items: readonly OverseasListCatalogItem[]): number | null {
  const ps = items.map((i) => i.effectivePricePerPersonKrw).filter((n): n is number => typeof n === 'number' && n > 0)
  return ps.length ? Math.min(...ps) : null
}

function coverPhotosOf(items: readonly OverseasListCatalogItem[], byEntry: ReadonlyMap<string, OverseasListEntry>): OverseasListPhoto[] {
  const sorted = [...items].sort((a, b) => (a.effectivePricePerPersonKrw ?? Infinity) - (b.effectivePricePerPersonKrw ?? Infinity))
  const out: OverseasListPhoto[] = []
  const seen = new Set<string>()
  const push = (ph: OverseasListPhoto) => { if (!seen.has(ph.url)) { seen.add(ph.url); out.push(ph) } }
  // 상품 저장 사진(원본 페이지 주소가 붙은 것)을 먼저 — 같은 주소의 카탈로그 대표 주소(출처 없음)가 먼저 들어가면 원본 제목 검사를 건너뛴다
  // (봉실장 12/12 23:4x 미야코지마 「Miyakojima_Pexels__1717863」 = pexels brown-rock-formation-above-body-of-water, 샤오류추 화병암)
  for (const i of sorted) for (const ph of byEntry.get(i.id)?.photos ?? []) push(ph)
  // 상품 저장 사진 검사(원본 제목 포함)에서 떨어진 주소는 카탈로그 대표 주소로도 쓰지 않는다
  for (const i of sorted) for (const u of [i.coverImageUrl, i.bgImageUrl]) if (u && !byEntry.get(i.id)?.rejectedPhotoUrls?.includes(u)) push({ url: u, meta: null })
  return out
}

/**
 * 대표사진 공통 규칙(사장님 사진 기준 1 「그 장소와 맞는지」, 12/12 20:29·20:57): 카드 도시와 맞는 사진만.
 * 그 카드 상품 사진(대표·일차) → 목록의 다른 상품 저장 사진 순서. 목록 카드끼리 같은 사진(주소 또는 내용 지문이 거의 같음)은 쓰지 않는다. 없으면 null.
 */
function pickCardCover(cands: readonly OverseasListPhoto[], city: string | null, hashByUrl: ReadonlyMap<string, string>, usedUrls: Set<string>, usedHashes: string[]): OverseasListPhoto | null {
  if (!city) return null
  for (const ph of cands) {
    const hash = ph.hash ?? hashByUrl.get(ph.url) ?? null
    if (ph.ai || usedUrls.has(ph.url) || (hash && usedHashes.some((h) => sameImageHash(h, hash))) || !photoMatchesCardCity(ph.url, city, ph.meta, ph.source)) continue
    usedUrls.add(ph.url)
    if (hash) usedHashes.push(hash)
    return { ...ph, hash }
  }
  return null
}

/** 「해외여행」 메뉴로 들어온 기본 주소(권역·나라·도시·메뉴그룹·종목 선택 없음)일 때만 나라별 묶음 목록 */
export function isOverseasCountryCityNightsListUrl(sp: URLSearchParams): boolean {
  return !['region', 'country', 'city', 'menuGroup', 'sportsTheme'].some((k) => (sp.get(k) ?? '').trim() !== '')
}

/** 묶음 카드가 여는 비교 페이지 주소 — group=1: 도시+박일이 같은 상품을 여행사별로(출발공항은 표의 칸) */
export const OVERSEAS_LIST_GROUP_COMPARE_PARAM = 'group'

/**
 * 묶음 카드 → 비교 페이지. 메가메뉴 도시면 place=도시&group=1, 메가메뉴 도시가 없으면 group=<cityKey>(저장된 대표 도시) — 둘 다 박·일 duration.
 * 비교 페이지(loadSimilarItineraryCompare listGroup)가 같은 키(resolveProductListGroupPlace)로 상품을 모은다.
 */
export function groupCompareHref(entry: Pick<OverseasListEntry, 'city' | 'placeKey' | 'duration'>): string | null {
  if (!entry.duration || !entry.placeKey) return null
  const ck = cityKeyFromGroupKey(entry.placeKey)
  if (ck) {
    const qs = new URLSearchParams({ group: ck, duration: entry.duration, kind: 'package' })
    return `${SIMILAR_ITINERARY_COMPARE_PATH}?${qs.toString()}`
  }
  const base = entry.city ? buildSimilarItineraryCompareHref({ place: entry.city, duration: entry.duration, kind: 'package' }) : null
  return base ? `${base}&${OVERSEAS_LIST_GROUP_COMPARE_PARAM}=1` : null
}

/** 나라 줄 이름이 'A · B' 처럼 이어진 화면 칸 이름이면 첫 이름만(카드 이름에 이은 이름을 쓰지 않음) */
function shortCountry(country: string): string {
  return country.split(/\s*[·/]\s*/)[0]!.trim() || country
}

/**
 * 카탈로그(화면에 나온 상품)와 서버 항목을 합쳐 나라별 카드 목록을 만든다.
 * - 같은 도시 · 같은 박일 상품이 2개 이상이면 묶음 카드 하나(비교 페이지로). 카드는 그 상품 대부분이 속한 나라 아래.
 * - 1일 투어(0박1일·당일)는 카드를 만들지 않는다.
 * - 그 밖의 상품은 상품마다 카드(상세로).
 * - 박을 모르는 상품은 묶지 않고 상품 1개 단독 카드로 둔다. 라벨에 '4일' 같은 일수만 쓰지 않는다(박을 지어내지 않음, 리필로 박이 채워지면 묶임).
 * - 1일 투어(0박1일·당일)는 카드를 만들지 않는다.
 */
export function buildOverseasCountryCityNightsView<T extends OverseasListCatalogItem>(
  catalog: readonly T[],
  entries: readonly OverseasListEntry[] | null | undefined,
  regionMap: OverseasListRegionMap = OVERSEAS_LIST_REGION_MAP,
): OverseasCountryBlock<T>[] {
  const byEntry = new Map((entries ?? []).map((e) => [e.id, e]))
  type Placed = { item: T; entry: OverseasListEntry; country: string }
  const placed: Placed[] = []
  for (const item of catalog) {
    let entry = byEntry.get(item.id)
    if (!entry) {
      // 서버 항목에 없는 상품 — 카탈로그 값만으로 단독 카드
      const len = listLengthOf({ duration: item.duration, title: item.title })
      entry = {
        id: item.id,
        city: null,
        placeKey: null,
        lengthLabel: len.label,
        lengthSort: len.sort,
        supplierKey: normalizeSupplierOrigin(item.originSource),
        duration: '',
        comparable: false,
        dayTrip: isOverseasListDayTrip(deriveTripNightsDays({ duration: item.duration, title: item.title })),
      }
    }
    if (entry.dayTrip) continue
    // 카드 도시는 블록 나라의 도시여야 한다 — 사전에서 나라가 하나로 정해지는 도시는 그 나라 블록에(묶음 이름 블록의 리마·리가 등도 제 나라로)
    const blockCountry = overseasListCountryLabel(item)
    const cityCountry = cardCityCountryLabel(entry.city)
    placed.push({ item, entry, country: cityCountry && entry.city !== blockCountry ? cityCountry : blockCountry })
  }

  type Raw = { card: OverseasListCard<T>; country: string; sortCity: string }
  const raws: Raw[] = []
  const cardOf = (country: string, key: string, city: string | null, lengthLabel: string, lengthSort: number, items: T[], href: string, single: boolean, area: string | null = null): Raw => {
    const first = items[0]!
    // 도시가 없으면 나라 이름(묶음 이름) — 화면 칸 이름(countryRowLabel, 'A · B' 이은 이름)은 쓰지 않는다
    const cityName = city ?? (area || null)
    return {
      country,
      sortCity: cityName ?? '',
      card: {
        key,
        city: cityName,
        // 박을 모르면 도시(없으면 나라)만 — '4일' 같은 일수만 라벨은 만들지 않는다
        label: [cityName, lengthLabel].filter(Boolean).join(' ') || shortCountry(country),
        title: single ? cardSubtitleOf(cityName, lengthLabel, deriveTripNightsDays({ duration: first.duration, title: first.title }).tripDays) : null,
        href,
        coverUrl: null,
        minPriceKrw: minPrice(items),
        count: items.length,
        items,
        lengthSort,
      },
    }
  }

  const buckets = new Map<string, Placed[]>()
  for (const p of placed) {
    if (!p.entry.lengthLabel || !p.entry.comparable || !p.entry.city) {
      raws.push(cardOf(p.country, `p:${p.item.id}`, p.entry.city, p.entry.lengthLabel, p.entry.lengthSort, [p.item], productHref(p.item), true, p.entry.areaLabel ?? null))
      continue
    }
    // 묶음 키는 도시+박일 — 비교 페이지가 도시(leaf)+박일로만 상품을 모으므로 목록 카드와 같은 상품이 되게 한다.
    // 나라는 그 묶음 상품 대부분이 속한 나라 아래에 둔다(저장된 나라 칸이 상품마다 어긋난 경우도 한 카드로).
    const k = `${p.entry.placeKey ?? p.entry.city}|${p.entry.lengthLabel}`
    const arr = buckets.get(k)
    if (arr) arr.push(p)
    else buckets.set(k, [p])
  }
  for (const [k, ms] of buckets) {
    const first = ms[0]!
    const countryCount = new Map<string, number>()
    for (const m of ms) countryCount.set(m.country, (countryCount.get(m.country) ?? 0) + 1)
    const country = [...countryCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))[0]![0]
    // 같은 도시+박일 상품이 2개 이상이면 한 카드(여행사 수와 무관 — 같은 여행사 상품끼리도 같은 이름 카드로 쪼개지지 않게)
    const base = ms.length >= 2 ? groupCompareHref(first.entry) : null
    if (!base) {
      for (const m of ms) raws.push(cardOf(m.country, `p:${m.item.id}`, m.entry.city, m.entry.lengthLabel, m.entry.lengthSort, [m.item], productHref(m.item), true, m.entry.areaLabel ?? null))
      continue
    }
    raws.push(
      cardOf(country, `g:${country}|${k}`, first.entry.city, first.entry.lengthLabel, first.entry.lengthSort, ms.map((m) => m.item), base, false),
    )
  }

  const byCountry = new Map<string, Raw[]>()
  for (const r of raws) {
    const arr = byCountry.get(r.country)
    if (arr) arr.push(r)
    else byCountry.set(r.country, [r])
  }
  const blocks: OverseasCountryBlock<T>[] = []
  for (const [country, rs] of byCountry) {
    const cityProducts = new Map<string, number>()
    for (const r of rs) cityProducts.set(r.sortCity, (cityProducts.get(r.sortCity) ?? 0) + r.card.count)
    rs.sort((a, b) => {
      if (!a.sortCity !== !b.sortCity) return a.sortCity ? -1 : 1
      const c = (cityProducts.get(b.sortCity) ?? 0) - (cityProducts.get(a.sortCity) ?? 0)
      if (c !== 0) return c
      const n = a.sortCity.localeCompare(b.sortCity, 'ko')
      if (n !== 0) return n
      if (a.card.lengthSort !== b.card.lengthSort) return a.card.lengthSort - b.card.lengthSort
      return b.card.count - a.card.count || a.card.key.localeCompare(b.card.key)
    })
    const cards = rs.map((r) => r.card)
    const defs = regionMap[country]
    let regions: OverseasListRegionSection<T>[] | undefined
    if (defs) {
      const order = [...defs.map((d) => d.name), REGION_OTHER]
      const by = new Map<string, OverseasListCard<T>[]>()
      for (const c of cards) {
        const name = regionNameOfCity(regionMap, country, c.city) ?? REGION_OTHER
        const arr = by.get(name)
        if (arr) arr.push(c)
        else by.set(name, [c])
      }
      regions = [...new Set(order)].filter((n) => by.has(n)).map((n) => {
        const rc = by.get(n)!
        // 도시 소제목 — 카드 순서(도시별 상품 수 → 박일) 그대로 도시가 처음 나온 순서로. 묶는 기준(도시+박일)은 그대로
        const byCity = new Map<string, OverseasListCard<T>[]>()
        for (const c of rc) {
          const cn = c.city ?? shortCountry(country)
          const arr = byCity.get(cn)
          if (arr) arr.push(c)
          else byCity.set(cn, [c])
        }
        return { name: n, cards: rc, cities: [...byCity].map(([name, cs]) => ({ name, cards: cs })) }
      })
    }
    blocks.push({ country, productCount: rs.reduce((n, r) => n + r.card.count, 0), cards, ...(regions ? { regions } : {}) })
  }
  blocks.sort((a, b) => b.productCount - a.productCount || a.country.localeCompare(b.country, 'ko'))
  // 대표사진 — 화면 순서대로 카드 도시와 맞는 사진을 고른다(카드끼리 중복 금지)
  const pool = coverPhotosOf(catalog, byEntry)
  const hashByUrl = new Map<string, string>()
  for (const e of entries ?? []) for (const ph of e.photos ?? []) if (ph.hash) hashByUrl.set(ph.url, ph.hash)
  const usedUrls = new Set<string>()
  const usedHashes: string[] = []
  const setCover = (c: OverseasListCard<T>, ph: OverseasListPhoto | null) => { c.coverUrl = ph?.url ?? null; c.coverMeta = ph?.meta ?? null; c.coverSource = ph?.source ?? null; c.coverHash = ph?.hash ?? null }
  // 1차: 카드 자기 상품 사진 중 맞는 것, 2차: 아직 비었으면 목록의 다른 저장 사진 중 안 쓴 것(남의 카드 사진을 먼저 가져가지 않게)
  for (const b of blocks) for (const c of b.cards) setCover(c, pickCardCover(coverPhotosOf(c.items, byEntry), c.city, hashByUrl, usedUrls, usedHashes))
  for (const b of blocks) for (const c of b.cards) if (!c.coverUrl) setCover(c, pickCardCover(pool, c.city, hashByUrl, usedUrls, usedHashes))
  return blocks
}

/** 박을 몰라 묶지 못하고 단독 카드(일수 표기 없음)로 둔 카탈로그 상품 — 숫자·ID 보고용 */
export function overseasListNightsUnknownItems<T extends OverseasListCatalogItem>(
  catalog: readonly T[],
  entries: readonly OverseasListEntry[] | null | undefined,
): T[] {
  const byEntry = new Map((entries ?? []).map((e) => [e.id, e]))
  return catalog.filter((item) => {
    const e = byEntry.get(item.id)
    if (e) return !e.dayTrip && !e.lengthLabel
    const d = deriveTripNightsDays({ duration: item.duration, title: item.title })
    return !isOverseasListDayTrip(d) && !listLengthOf({ duration: item.duration, title: item.title }).label
  })
}

/** 최종 검사 「목록 묶음 쪼개짐」 한 건 — 같은 나라 안에서 같은 라벨(도시+박일) 카드가 2장 이상 */
export type OverseasListGroupSplit = { country: string; label: string; cardCount: number; productIds: string[] }

/**
 * 최종 검사 항목 「목록 묶음 쪼개짐」(목표 0). 목록 화면과 같은 묶음 코드(buildOverseasCountryCityNightsView)로 카드를 만든 뒤,
 * 나라마다 화면에 보이는 라벨(도시 + N박M일)이 2장 이상인 카드를 센다. 박을 모르는 단독 카드(라벨에 박일 없음)는 세지 않는다.
 * 서버 전체 검사 작업(fix-all-1212-audit)과 CI 테스트가 같이 쓴다. 저장된 칸만 읽는다(DB 쓰기·공급사 요청 0).
 */
export function auditOverseasListGroupSplits<T extends OverseasListCatalogItem>(
  catalog: readonly T[],
  entries: readonly OverseasListEntry[] | null | undefined,
): { count: number; splits: OverseasListGroupSplit[] } {
  const byEntry = new Map((entries ?? []).map((e) => [e.id, e]))
  const splits: OverseasListGroupSplit[] = []
  for (const block of buildOverseasCountryCityNightsView(catalog, entries)) {
    const byLabel = new Map<string, OverseasListCard<T>[]>()
    for (const card of block.cards) {
      const lengthLabel = byEntry.get(card.items[0]?.id ?? '')?.lengthLabel ?? ''
      if (!lengthLabel) continue
      const arr = byLabel.get(card.label)
      if (arr) arr.push(card)
      else byLabel.set(card.label, [card])
    }
    for (const [label, cards] of byLabel) {
      if (cards.length < 2) continue
      splits.push({ country: block.country, label, cardCount: cards.length, productIds: cards.flatMap((c) => c.items.map((i) => i.id)) })
    }
  }
  return { count: splits.length, splits }
}
