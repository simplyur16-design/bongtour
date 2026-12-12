/**
 * 해외여행 목록 — 나라 아래 「도시 + N박M일」 묶음 (사장님 2026-12-12 12:18).
 * 묶는 규칙은 새로 만들지 않고 비슷한 일정 묶음 기준(lib/similar-itinerary-group-criteria.ts, 2026-12-11 승인)을 그대로 쓴다:
 *  같은 유형 · 같은 박일 · 같은 출발공항 · 일차별 머무는 도시 순서가 대부분 같음.
 * 도시 이름은 비교 페이지가 쓰는 메가메뉴 leaf(resolveComparePlaceCluster) 그대로.
 * 저장된 칸만 읽는다(스키마·새 칸 없음, 공급사·외부 요청 0, LLM 없음).
 *
 * 서버가 `buildOverseasListEntries` 로 항목(묶음/단독)을 만들고, 클라이언트가 카탈로그(ResultItem)와 합쳐
 * `buildOverseasCountryCityNightsView` 로 나라 → 카드 목록을 만든다.
 */
import { deriveTripNightsDays } from '@/lib/derive-trip-nights-days'
import { normalizeSupplierOrigin } from '@/lib/normalize-supplier-origin'
import { koreanCountryLabelFromBrowseSlug } from '@/lib/location-url-slugs'
import { compareProductTripLengths, resolveComparePlaceCluster } from '@/lib/similar-itinerary-compare-cluster'
import {
  SIMILAR_ITINERARY_COMPARE_PATH,
  buildSimilarItineraryCompareHref,
  similarItineraryCompareDurationFromProduct,
} from '@/lib/similar-itinerary-compare-href'
import {
  buildSimilarSeries,
  deriveStayCitySequence,
  isSimilarCompareSupplierKey,
  parseStayScheduleRows,
  similarGroupDepartureAirport,
  similarGroupKind,
  type SimilarGroupFacts,
} from '@/lib/similar-itinerary-group-criteria'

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
  localDepartureTag: readonly string[] | null
  departureAirportLabel: string | null
  departureAirports: ReadonlyArray<string | null | undefined> | null
  schedule: string | null
  itineraryDays: ReadonlyArray<{ day: number; city?: string | null }> | null
}

/** 목록 한 칸의 뼈대 — 클라이언트로 넘기는 작은 JSON */
export type OverseasListEntry = {
  key: string
  /** 메가메뉴 leaf 도시 이름. 못 정하면 null */
  city: string | null
  /** 예: '3박4일' / 박을 모르면 '4일' (nights 를 지어내지 않음) */
  lengthLabel: string
  /** 정렬용: 일수 × 100 + 박수(모르면 0) */
  lengthSort: number
  airport: string | null
  /** 일차별 머무는 도시 순서 (같은 이름 카드 구분용) */
  stayPlaces: string[]
  memberIds: string[]
  /** 여행사별 비교 페이지 href — 묶음(여행사 2곳 이상)일 때만 */
  href: string | null
}

const AIRPORT_KO: Record<string, string> = {
  incheon: '인천',
  gimpo: '김포',
  busan: '부산(김해)',
  daegu: '대구',
  cheongju: '청주',
  jeju: '제주',
  muan: '무안',
  yangyang: '양양',
  gwangju: '광주',
}

/** 인천·김포·모름이면 null, 지방 출발이면 '부산(김해) 출발' */
export function regionalAirportNote(airport: string | null | undefined): string | null {
  const parts = String(airport ?? '')
    .split('+')
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x && x !== 'incheon' && x !== 'gimpo')
  if (!parts.length) return null
  return `${parts.map((x) => AIRPORT_KO[x] ?? x).join('·')} 출발`
}

export function listLengthOf(input: {
  duration?: string | null
  title?: string | null
  tripNights?: number | null
  tripDays?: number | null
  scheduleDayCount?: number | null
}): { label: string; sort: number } {
  const d = deriveTripNightsDays(input)
  if (d.tripDays == null) return { label: '', sort: 0 }
  return {
    label: d.tripNights != null ? `${d.tripNights}박${d.tripDays}일` : `${d.tripDays}일`,
    sort: d.tripDays * 100 + (d.tripNights ?? 0),
  }
}

type RowFacts = SimilarGroupFacts & { supplierKey: string; row: OverseasListProductRow }

function factsOf(row: OverseasListProductRow): RowFacts {
  const scheduleRows = parseStayScheduleRows(row.schedule)
  const itineraryDays = (row.itineraryDays ?? []).map((d) => ({ day: d.day, city: d.city ?? null }))
  const length = {
    duration: row.duration,
    title: row.title,
    tripNights: row.tripNights,
    tripDays: row.tripDays,
    scheduleDayCount: itineraryDays.length || null,
  }
  return {
    id: row.id,
    kind: similarGroupKind(row),
    length,
    airport: similarGroupDepartureAirport({
      localDepartureTag: row.localDepartureTag,
      departureAirportLabel: row.departureAirportLabel,
      departureAirports: row.departureAirports,
    }),
    stay: deriveStayCitySequence({ scheduleRows, itineraryDays, tripDays: deriveTripNightsDays(length).tripDays }),
    supplierKey: normalizeSupplierOrigin(row.originSource),
    row,
  }
}

function clusterLabelOf(row: OverseasListProductRow): string | null {
  return (
    resolveComparePlaceCluster({
      primaryDestination: row.primaryDestination,
      destination: row.destination,
      title: row.title,
    })?.label ?? null
  )
}

function singleEntry(f: RowFacts): OverseasListEntry {
  const len = listLengthOf(f.length)
  return {
    key: `p:${f.id}`,
    city: clusterLabelOf(f.row),
    lengthLabel: len.label,
    lengthSort: len.sort,
    airport: f.airport,
    stayPlaces: f.stay.seq,
    memberIds: [f.id],
    href: null,
  }
}

/**
 * 서버: 상품 → 목록 항목.
 * - 비슷한 일정 묶음(buildSimilarSeries) 중 여행사 2곳 이상 → 묶음 항목 하나(비교 페이지 href 포함)
 * - 여행사 1곳뿐인 묶음, 묶이지 않은 상품(출발공항·도시 순서·박일을 모름) → 상품마다 단독 항목
 */
export function buildOverseasListEntries(rows: readonly OverseasListProductRow[]): OverseasListEntry[] {
  const facts = rows.map(factsOf)
  const { series, ungrouped } = buildSimilarSeries(facts)
  const out: OverseasListEntry[] = []
  for (const s of series) {
    const members = s.members as RowFacts[]
    // 비교 페이지가 실제로 보여 주는 상품 = 같은 메가메뉴 leaf(place) · 같은 박일 · 지원 공급사 — 그 안에서 여행사 2곳 이상이어야 묶음
    const count = new Map<string, number>()
    for (const m of members) {
      const c = clusterLabelOf(m.row)
      if (c) count.set(c, (count.get(c) ?? 0) + 1)
    }
    const city = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))[0]?.[0] ?? null
    const first = city ? members.find((m) => clusterLabelOf(m.row) === city) : undefined
    const durationLabel = first ? similarItineraryCompareDurationFromProduct(first.row) : ''
    const cands =
      city && durationLabel
        ? members.filter(
            (m) =>
              clusterLabelOf(m.row) === city &&
              isSimilarCompareSupplierKey(m.supplierKey) &&
              compareProductTripLengths(m.length, { duration: durationLabel, title: null }),
          )
        : []
    const agencies = new Set(cands.map((m) => m.supplierKey))
    const anchor = cands.find((m) => m.row.slug)
    const base = city && anchor && agencies.size >= 2 ? buildSimilarItineraryCompareHref({ place: city, duration: durationLabel, kind: s.kind }) : null
    if (!city || !anchor || !base) {
      for (const m of members) out.push(singleEntry(m))
      continue
    }
    const inGroup = new Set(cands.map((m) => m.id))
    for (const m of members) if (!inGroup.has(m.id)) out.push(singleEntry(m))
    const len = listLengthOf(anchor.length)
    out.push({
      key: `s:${anchor.id}`,
      city,
      lengthLabel: len.label,
      lengthSort: len.sort,
      airport: s.airport,
      stayPlaces: anchor.stay.seq,
      memberIds: cands.map((m) => m.id),
      // group=기준 상품 slug — from 과 달리 기준 상품을 표에서 빼지 않고, 그 상품과 한 묶음인 행만 남긴다
      href: `${base}&group=${encodeURIComponent(anchor.row.slug!)}`,
    })
  }
  for (const u of ungrouped as RowFacts[]) out.push(singleEntry(u))
  return out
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
  /** 같은 이름 카드가 한 나라 안에 둘 이상일 때만: 지방출발·일차별 도시 순서 */
  note: string | null
  /** 상품 하나짜리 카드일 때만 상품 제목 */
  title: string | null
  href: string
  coverUrl: string | null
  minPriceKrw: number | null
  count: number
  items: T[]
  lengthSort: number
}

export type OverseasCountryBlock<T extends OverseasListCatalogItem = OverseasListCatalogItem> = {
  country: string
  productCount: number
  cards: OverseasListCard<T>[]
}

export function overseasListCountryLabel(it: OverseasListCatalogItem): string {
  const raw = String(it.browseCountry ?? '').trim()
  return koreanCountryLabelFromBrowseSlug(raw) ?? (raw || String(it.countryRowLabel ?? '').trim() || '기타')
}

function productHref(it: OverseasListCatalogItem): string {
  return `/products/${encodeURIComponent((it.slug ?? '').trim() || it.id)}`
}

function minPrice(items: readonly OverseasListCatalogItem[]): number | null {
  const ps = items.map((i) => i.effectivePricePerPersonKrw).filter((n): n is number => typeof n === 'number' && n > 0)
  return ps.length ? Math.min(...ps) : null
}

function coverOf(items: readonly OverseasListCatalogItem[]): string | null {
  const sorted = [...items].sort((a, b) => (a.effectivePricePerPersonKrw ?? Infinity) - (b.effectivePricePerPersonKrw ?? Infinity))
  for (const i of sorted) {
    const u = i.coverImageUrl || i.bgImageUrl
    if (u) return u
  }
  return null
}

/** 「해외여행」 메뉴로 들어온 기본 주소(권역·나라·도시·메뉴그룹·종목 선택 없음)일 때만 나라별 묶음 목록 */
export function isOverseasCountryCityNightsListUrl(sp: URLSearchParams): boolean {
  return !['region', 'country', 'city', 'menuGroup', 'sportsTheme'].some((k) => (sp.get(k) ?? '').trim() !== '')
}

const COMPARE_PATH_PREFIX = SIMILAR_ITINERARY_COMPARE_PATH

/**
 * 카탈로그(화면에 나온 상품)와 서버 항목을 합쳐 나라별 카드 목록을 만든다.
 * 서버 항목에 없는 상품도 단독 카드로 넣어 목록에서 빠지는 상품이 없게 한다.
 */
export function buildOverseasCountryCityNightsView<T extends OverseasListCatalogItem>(
  catalog: readonly T[],
  entries: readonly OverseasListEntry[] | null | undefined,
): OverseasCountryBlock<T>[] {
  const byId = new Map(catalog.map((i) => [i.id, i]))
  const used = new Set<string>()
  type Raw = { card: OverseasListCard<T>; country: string; airport: string | null; stayPlaces: string[]; sortCity: string }
  const raws: Raw[] = []

  const push = (e: Pick<OverseasListEntry, 'key' | 'city' | 'lengthLabel' | 'lengthSort' | 'airport' | 'stayPlaces'>, items: T[], href: string, single: boolean) => {
    const first = items[0]!
    const city = e.city ?? (String(first.countryRowLabel ?? '').trim() || null)
    const label = [city, e.lengthLabel].filter(Boolean).join(' ') || first.title
    raws.push({
      card: {
        key: e.key,
        city,
        label,
        note: null,
        title: single ? first.title : null,
        href,
        coverUrl: coverOf(items),
        minPriceKrw: minPrice(items),
        count: items.length,
        items,
        lengthSort: e.lengthSort,
      },
      country: overseasListCountryLabel(first),
      airport: e.airport,
      stayPlaces: e.stayPlaces,
      sortCity: city ?? '',
    })
  }

  for (const e of entries ?? []) {
    const items = e.memberIds.map((id) => byId.get(id)).filter((x): x is T => Boolean(x))
    if (!items.length) continue
    for (const i of items) used.add(i.id)
    const agencies = new Set(items.map((i) => normalizeSupplierOrigin(i.originSource)))
    if (items.length >= 2 && agencies.size >= 2 && e.href && e.href.startsWith(COMPARE_PATH_PREFIX)) {
      push(e, items, e.href, false)
    } else {
      for (const i of items) push({ ...e, key: `p:${i.id}`, stayPlaces: e.stayPlaces }, [i], productHref(i), true)
    }
  }
  for (const i of catalog) {
    if (used.has(i.id)) continue
    const len = listLengthOf({ duration: i.duration, title: i.title })
    push({ key: `p:${i.id}`, city: null, lengthLabel: len.label, lengthSort: len.sort, airport: null, stayPlaces: [] }, [i], productHref(i), true)
  }

  // 같은 나라 안에서 이름(도시+박일)이 같은 묶음 카드끼리만 구분 문구를 붙인다
  const nameCount = new Map<string, number>()
  for (const r of raws) {
    if (r.card.count < 2) continue
    const k = `${r.country}|${r.card.label}`
    nameCount.set(k, (nameCount.get(k) ?? 0) + 1)
  }
  for (const r of raws) {
    if (r.card.count < 2) {
      r.card.note = regionalAirportNote(r.airport)
      continue
    }
    const dup = (nameCount.get(`${r.country}|${r.card.label}`) ?? 0) > 1
    const parts = [regionalAirportNote(r.airport), dup && r.stayPlaces.length ? r.stayPlaces.join('→') : null].filter(Boolean)
    r.card.note = parts.length ? parts.join(' · ') : null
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
      const ra = regionalAirportNote(a.airport) ? 1 : 0
      const rb = regionalAirportNote(b.airport) ? 1 : 0
      if (ra !== rb) return ra - rb
      return b.card.count - a.card.count || a.card.key.localeCompare(b.card.key)
    })
    blocks.push({ country, productCount: rs.reduce((n, r) => n + r.card.count, 0), cards: rs.map((r) => r.card) })
  }
  blocks.sort((a, b) => b.productCount - a.productCount || a.country.localeCompare(b.country, 'ko'))
  return blocks
}
