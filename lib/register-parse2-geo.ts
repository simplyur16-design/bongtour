/**
 * 새 파서(parse2) 지역 출력 → 상품 저장 칸 연결 — 해외 여부·나라(countryKey·ProductCountryTag)·목적지(cityKey·ProductCityTag)·
 * listingKind·출발공항(localDepartureTag·departureAirportLabel)을 쓰는 **유일한** 경로.
 * 사장님 2026-12-07 21:07 「새 파서 7곳 모두 등록에 연결해」.
 *
 * 값의 출처는 lib/parse2/common/geo.ts 의 Parse2Geo 하나(일정 원문에서 읽은 장소만). 제목·본문 키워드 추측, 메가메뉴 토큰 매칭
 * (normalizeProductGeoForPrisma·detectMultiCountryAutoPlan·syncProductCountryTags 계열)은 이 칸들을 쓰지 않는다.
 * 규칙:
 *  - 새 파서가 빈 값(원문에 없음)을 내면 그 칸은 쓰지 않는다(기존 값을 비움으로 덮지 않음).
 *  - 나라 마스터(Country)에 없는 나라는 추가하지 않고 unresolved 로만 남긴다.
 *  - 태그는 mode 'replace'(등록 확인: 지우고 다시 씀) / 'insert-only'(빈 칸 채우기: 없는 행만 추가, 다른 기존 행은 지우지 않음).
 * REGRESSION-FREEZE[register-parse2-geo-single-path]: 위 칸의 쓰기는 이 모듈만 — manifest
 */
import { isCountryOnlyCityKey, isStopoverCityKey } from '@/lib/parse2/common/main-stay-city'
import { canonicalCountryName } from '@/lib/country-name-canonical-1212'
import type { Prisma } from '@prisma/client'
import type { MultiCountryAutoPlan } from '@/lib/normalize-product-geo-master'
import type { ProductLocationKeyPrismaFields } from '@/lib/product-location-key-match'
import { travelScopeAndListingKindFromAdminRegister, type AdminRegisterCategoryMeta } from '@/lib/register-admin-travel-category'
import { AIR_HOTEL_PRODUCT_TYPE } from '@/lib/air-hotel-product-ssot'
import { defaultNodeKeyForMasterCountryTag } from '@/lib/default-node-key-for-country-tag'
import { findGroupKeyForCountryKey } from '@/lib/overseas-location-tree'
import { continentTabIdForMatch } from '@/lib/unified-location-tree'
import { buildMultiCountryTagRows, groupKeyForMasterCountryTag, treeGroupKeyForMasterCountry } from '@/lib/sync-product-country-tags'
import { deriveParse2Departure, type Parse2Geo, type Parse2GeoInput } from '@/lib/parse2/common/geo'
import { parseStoredGeoOnly, type StoredGeoRow } from '@/lib/parse2/common/stored-geo'
import type { StoredScheduleDay } from '@/lib/parse2/common/stored'
import { parseHanatourStoredToSpec } from '@/lib/parse2/hanatour/parse'
import { parseModetourStoredToSpec } from '@/lib/parse2/modetour/parse'
import { parseYbtourStoredToSpec } from '@/lib/parse2/ybtour/parse'
import { parseVerygoodStoredToSpec } from '@/lib/parse2/verygoodtour/parse'
import { parseHanjintourStoredToSpec } from '@/lib/parse2/hanjintour/parse'
import { hasValue, type Parse2Product } from '@/lib/parse2/common/spec'
import { rawCellsFromStructuredSignals, type RawCell } from '@/lib/parse2/common/departure-raw'

type Db = Prisma.TransactionClient | Prisma.DefaultPrismaClient

// ---------------------------------------------------------------- 1) 저장 일정 → Parse2Geo
export type RegisterParse2GeoInput = {
  originSource: string
  originCode?: string | null
  title: string
  airline?: string | null
  duration?: string | null
  originUrl?: string | null
  /** 일정 JSON 문자열(등록 코드의 buildScheduleJson 결과) 또는 일정 배열 */
  schedule: string | ReadonlyArray<unknown> | null | undefined
  /** 등록 확인 때의 출발공항 판정 인자(수동 태그·항공 facts·명시 신호·포함사항 본문) */
  departureResolverArgs?: Parse2GeoInput['departureResolverArgs']
  /** 저장 항공 구조(rawMeta.structuredSignals) — 있으면 가는편 출발공항을 쓴다 */
  ss?: StoredGeoRow['ss']
  /** 일정 JSON 에 도시 줄이 없고 ItineraryDay.city 만 있는 공급사(노랑풍선) */
  idays?: StoredGeoRow['idays']
  /** 출발일별 가는편 출발공항(저장 출발일 행) */
  departureAirports?: StoredGeoRow['departureAirports']
  /** 저장 원문 칸(항공 구간·출발일 카드·집결 안내·원 제목 …) — 출발공항 근거. ss 의 칸은 자동으로 더해진다 */
  rawCells?: ReadonlyArray<RawCell>
}

function scheduleRows(schedule: RegisterParse2GeoInput['schedule']): Array<Record<string, unknown>> {
  let v: unknown = schedule
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {
      return []
    }
  }
  if (!Array.isArray(v)) return []
  return v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
}

function toStoredDays(rows: Array<Record<string, unknown>>): StoredScheduleDay[] {
  return rows
    .map((d) => ({ ...d, day: Number(d.day) }))
    .filter((d) => Number.isFinite(d.day) && d.day > 0) as unknown as StoredScheduleDay[]
}

const TODAY_FOR_STORED = () => new Date().toISOString().slice(0, 10)

/**
 * 저장 일정으로 새 파서 지역 출력을 만든다(공급사 요청·DB 쓰기 없음).
 * 한진은 저장 일정의 rawDay(도시·방문지)를 한진 파서 입력 형식으로 옮긴다.
 */
export function buildRegisterParse2Geo(inp: RegisterParse2GeoInput): Parse2Geo {
  const rows = scheduleRows(inp.schedule)
  const sch = toStoredDays(rows)
  const code = String(inp.originCode ?? '').trim() || 'unknown'
  const base = { code, title: inp.title, duration: inp.duration ?? null, airline: inp.airline ?? null, originUrl: inp.originUrl ?? null, sch, idays: inp.idays ?? [], deps: [], ss: inp.ss ?? null }
  const today = TODAY_FOR_STORED()
  let product: Parse2Product | null = null
  switch (inp.originSource) {
    case 'hanatour':
      product = parseHanatourStoredToSpec(base as never, today)
      break
    case 'modetour':
      product = parseModetourStoredToSpec(base as never, today)
      break
    case 'ybtour':
      product = parseYbtourStoredToSpec(base as never, today)
      break
    case 'verygoodtour':
      product = parseVerygoodStoredToSpec(base as never, today)
      break
    case 'hanjintour': {
      const hsch = rows.map((d) => {
        const rd = (d.rawDay && typeof d.rawDay === 'object' ? d.rawDay : {}) as Record<string, unknown>
        return {
          day: Number(d.day),
          title: (d.title as string | null) ?? null,
          routeText: (d.routeText as string | null) ?? null,
          description: ((d.description as string | null) ?? (rd.description as string | null)) ?? null,
          cities: ((d.cities ?? rd.cities) as string[] | null) ?? null,
          spots: ((d.spots ?? rd.spots) as string[] | null) ?? null,
          hotels: ((d.hotels ?? rd.hotels) as string[] | null) ?? null,
          meals: ((d.meals ?? rd.meals) as never) ?? null,
          items: (d.items as never) ?? null,
        }
      })
      product = parseHanjintourStoredToSpec({ code, title: inp.title, duration: inp.duration ?? null, airline: inp.airline ?? null, sch: hsch, deps: [], idays: [] } as never, today)
      break
    }
    default:
      break
  }
  const rawCells: RawCell[] = [...(inp.rawCells ?? []), ...rawCellsFromStructuredSignals(inp.ss)]
  const scheduleDays = sch.map((d) => ({ day: d.day, title: d.title, routeText: d.routeText, description: d.description, hotelText: d.hotelText ?? null }))
  if (product?.geo) {
    // 출발공항만 등록 확인 때 입력(수동 태그·항공 facts·명시 신호)을 더해 다시 판정한다
    if (inp.departureResolverArgs || inp.departureAirports?.length || rawCells.length) {
      const departureAirport = deriveParse2Departure({
        title: inp.title,
        airline: inp.airline ?? null,
        target: product.target as never,
        days: product.days,
        flights: product.flights,
        scheduleDays,
        departureAirports: inp.departureAirports ?? [],
        departureResolverArgs: inp.departureResolverArgs ?? null,
        rawCells,
      })
      return { ...product.geo, departureAirport }
    }
    return product.geo
  }
  // 교원·롯데·내일 등 공급사 전용 저장분 파서가 아직 없는 공급사 — 저장 일정 공통 입구(parseStoredGeoOnly)
  const { geo } = parseStoredGeoOnly({
    code,
    title: inp.title,
    airline: inp.airline ?? null,
    originSource: inp.originSource,
    originUrl: inp.originUrl ?? null,
    sch: sch.length ? sch : null,
    idays: inp.idays ?? null,
    departureAirports: inp.departureAirports,
    ss: inp.ss,
    cityFromItineraryDay: inp.originSource === 'ybtour',
    departureResolverArgs: inp.departureResolverArgs ?? null,
    rawCells,
  })
  return geo
}

// ---------------------------------------------------------------- 2) 칸별 값(빈 값은 쓰지 않음)
/** 등록 확인이 Product 에 쓰는 해외 여부·listingKind·productType. 새 파서가 비면 해당 칸은 쓰지 않는다. reader 용 meta 는 기본 패키지 */
export type RegisterListingMeta = AdminRegisterCategoryMeta & {
  writeFields: Partial<{ travelScope: string; listingKind: string; productType: string }>
}
export function registerListingMetaFromParse2(geo: Parse2Geo): RegisterListingMeta {
  const writeFields: RegisterListingMeta['writeFields'] = {}
  if (hasValue(geo.overseas) && geo.overseas.value === true) writeFields.travelScope = 'overseas'
  const kind = hasValue(geo.listingKind) ? geo.listingKind.value : null
  const meta = travelScopeAndListingKindFromAdminRegister(kind === 'air_hotel_free' ? 'air_hotel_free' : 'overseas')
  if (kind) {
    writeFields.listingKind = meta.listingKind
    writeFields.productType = kind === 'air_hotel_free' ? AIR_HOTEL_PRODUCT_TYPE : 'travel'
  }
  return { ...meta, writeFields }
}

/**
 * 기존 상품 행에 이미 값이 있는 칸(travelScope·listingKind·productType)은 새 파서 값이 덮지 못하게 기존 값을 그대로 되돌려 준다
 * (writeFields 뒤에 spread). 빈 칸만 새 파서 값으로 채워진다.
 * REGRESSION-FREEZE[register-parse2-geo-single-path]: 기존 값 보존 — manifest
 */
export function listingWriteFieldsKeepExisting(
  existing: { travelScope?: string | null; listingKind?: string | null; productType?: string | null } | null | undefined,
): { travelScope?: string; listingKind?: string; productType?: string } {
  const out: { travelScope?: string; listingKind?: string; productType?: string } = {}
  if (!existing) return out
  const has = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
  if (has(existing.travelScope)) out.travelScope = existing.travelScope
  if (has(existing.listingKind)) out.listingKind = existing.listingKind
  if (has(existing.productType)) out.productType = existing.productType
  return out
}

/** 출발공항 라벨로 저장하는 공항(원문에서 직접 읽은 경우만). 지방출발 구분은 여전히 localDepartureTag(busan·cheongju·daegu·jeju)만 본다 */
export const DEPARTURE_AIRPORT_LABEL_KEYS: ReadonlySet<string> = new Set(['incheon', 'gimpo', 'busan', 'cheongju', 'daegu', 'jeju'])

/**
 * 출발공항 칸 — 새 파서가 값을 낸 경우만.
 * departure-airport-fill-1211(사장님 2026-12-11 19:24 「출발공항 칸 먼저 채우고」): 저장 원문에 공항이 적혀 있으면(인천·김포 포함)
 * 그 공항 키를 departureAirportLabel 에 남긴다. 등록·자가힐링·7곳 채우기·출발공항 채우기 작업이 모두 이 함수 하나를 쓴다.
 * 기본 규칙(원문에 한국 공항 표기 없음)은 여전히 저장하지 않는다 — 인천으로 짐작해 쓰지 않는다.
 */
const REGIONAL_DEPARTURE_TAG_KEYS: ReadonlySet<string> = new Set(['busan', 'cheongju', 'daegu', 'jeju'])

/**
 * 지방출발 태그를 출발공항 라벨에 맞춘다(departure-airport-selfheal-fix-1211, 사장님 2026-12-11 21:26
 * 「인천으로 채우는 건 인천 이때 채우는 거고 지방은 지방대로 채워야지」).
 * 인천·김포 → 태그 없음. 지방 공항 → 그 지방 태그(이미 그 태그를 포함한 여러 지방 태그는 지방 태그만 남겨 유지).
 * 라벨이 없으면 태그를 바꾸지 않는다.
 * REGRESSION-FREEZE[departure-airport-selfheal-fix-1211]: 태그는 출발공항 값과 항상 같다 — manifest
 */
export function alignLocalDepartureTagsToAirport(label: string | null | undefined, tags: readonly string[]): string[] {
  const l = String(label ?? '').trim().toLowerCase()
  if (!l) return [...tags]
  if (l === 'incheon' || l === 'gimpo') return []
  if (!REGIONAL_DEPARTURE_TAG_KEYS.has(l)) return [...tags]
  const regional = tags.map((t) => String(t).trim().toLowerCase()).filter((t) => REGIONAL_DEPARTURE_TAG_KEYS.has(t))
  return regional.includes(l) ? [...new Set(regional)] : [l]
}

export function departureFieldsFromParse2(geo: Parse2Geo): { localDepartureTag?: string[]; departureAirportLabel?: string | null } {
  if (!hasValue(geo.departureAirport)) return {}
  const d = geo.departureAirport.value
  // 기본 규칙(원문에 한국 공항 표기 없음 → 인천 메인)은 저장하지 않는다 — 기존 값을 지우지 않고, 컬럼 기본값이 이미 같은 뜻이다
  if (d.kind === 'default-rule') return {}
  const label = d.label ?? (DEPARTURE_AIRPORT_LABEL_KEYS.has(d.airport) ? d.airport : null)
  return { localDepartureTag: alignLocalDepartureTagsToAirport(label, d.localDepartureTag), departureAirportLabel: label }
}

/** Product 에 spread 하기 전, 빈(null) 칸을 뺀다 — 새 파서가 못 정한 칸을 기존 값 위에 쓰지 않는다 */
export function omitEmptyGeo<T extends Record<string, unknown>>(geo: T): Partial<T> {
  const out: Partial<T> = {}
  for (const [k, v] of Object.entries(geo)) {
    if (v == null) continue
    if (typeof v === 'string' && !v.trim()) continue
    ;(out as Record<string, unknown>)[k] = v
  }
  return out
}

// ---------------------------------------------------------------- 3) 마스터와 맞춰 쓸 계획(순수 함수)
export type Parse2GeoMaster = {
  countries: Map<string, { continentKey: string; koreanLabel: string }>
  cities: Array<{ cityKey: string; countryKey: string; koreanLabel: string }>
}

export async function loadParse2GeoMaster(db: Db): Promise<Parse2GeoMaster> {
  const [cs, ci] = await Promise.all([
    db.country.findMany({ where: { isActive: true }, select: { countryKey: true, continentKey: true, koreanLabel: true } }),
    db.city.findMany({ where: { isActive: true }, select: { cityKey: true, countryKey: true, koreanLabel: true } }),
  ])
  return {
    countries: new Map(cs.map((c) => [c.countryKey, { continentKey: c.continentKey, koreanLabel: c.koreanLabel }])),
    cities: ci,
  }
}

export type CountryTagRow = { countryKey: string; nodeKey: string | null; groupKey: string; isPrimary: boolean; sortOrder: number }
export type CityTagRow = { cityKey: string; isPrimary: boolean; sortOrder: number }
export type Parse2GeoPlan = {
  /** 나라가 정해졌는가(대표 나라가 마스터에 있고 트리 그룹이 있음) */
  decided: boolean
  /** Product 컬럼에 쓸 값(빈 값 없음) */
  product: Partial<ProductLocationKeyPrismaFields> & { destination?: string; primaryDestination?: string; destinationRaw?: string }
  countryTags: CountryTagRow[]
  cityTags: CityTagRow[]
  /** 새 파서가 냈지만 쓰지 못한 값과 이유(마스터에 없는 나라·트리 그룹 없음·마스터에 없는 도시) */
  unresolved: string[]
}

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()

function matchMasterCity(master: Parse2GeoMaster, countryKey: string, name: string) {
  const n = norm(name)
  return (
    master.cities.find((c) => c.countryKey === countryKey && norm(c.koreanLabel) === n) ??
    master.cities.find((c) => c.countryKey === countryKey && c.koreanLabel.split(/[·/,]/).map(norm).includes(n))
  )
}

export function planParse2Geo(geo: Parse2Geo, master: Parse2GeoMaster): Parse2GeoPlan {
  const empty: Parse2GeoPlan = { decided: false, product: {}, countryTags: [], cityTags: [], unresolved: [] }
  if (!hasValue(geo.countries)) return empty
  const unresolved: string[] = []
  const inMaster = geo.countries.value.filter((c) => {
    if (master.countries.has(c.key)) return true
    unresolved.push(`나라 마스터에 없음: ${c.label}(${c.key})`)
    return false
  })
  if (inMaster.length === 0) return { ...empty, unresolved }
  // 나라 판정(공용 decideCountryStay, fix-all 과 같은 함수) — 일정 원문에서 가장 많이 묵는 나라를 대표 나라로(홍콩·마카오·중국 분리 포함)
  const stay = geo.countryStay && hasValue(geo.countryStay) && master.countries.has(geo.countryStay.value.countryKey) ? geo.countryStay.value : null
  const keys0 = inMaster.map((c) => c.key)
  const keys = stay ? [stay.countryKey, ...keys0.filter((k) => k !== stay.countryKey)] : keys0

  // 나라 태그 — 기존 다국가 태그 행 규칙(트리 groupKey·기본 nodeKey)을 그대로 쓴다
  const primaryKey = keys[0]!
  const primaryCity = (() => {
    if (!hasValue(geo.cities)) return null
    for (const c of geo.cities.value) {
      if (c.countryKey !== primaryKey) continue
      const hit = matchMasterCity(master, primaryKey, c.name)
      if (hit) return hit
      unresolved.push(`도시 마스터에 없음: ${c.name}(${primaryKey})`)
    }
    return null
  })()
  const primaryLabel = master.countries.get(primaryKey)!.koreanLabel
  const countryLevelCity = (ck: string) => master.cities.find((c) => c.countryKey === ck && norm(c.koreanLabel) === norm(master.countries.get(ck)!.koreanLabel)) ?? null
  const primaryCityRow = primaryCity ?? countryLevelCity(primaryKey)

  const geoLike = {
    countryKey: primaryKey,
    groupKey: groupKeyForMasterCountryTag(primaryKey) ?? treeGroupKeyForMasterCountry(primaryKey) ?? findGroupKeyForCountryKey(primaryKey) ?? null,
    nodeKey: primaryCityRow?.cityKey ?? null,
    cityKey: primaryCityRow?.cityKey ?? null,
  } as ProductLocationKeyPrismaFields
  let countryTags: CountryTagRow[] = []
  if (keys.length >= 2) {
    const multi = buildMultiCountryTagRows('', geoLike, keys, keys)
    if (multi?.length) countryTags = multi.map(({ countryKey, nodeKey, groupKey, isPrimary, sortOrder }) => ({ countryKey, nodeKey, groupKey, isPrimary, sortOrder }))
    for (const k of keys) if (!countryTags.some((t) => t.countryKey === k)) unresolved.push(`나라 태그 행 못 만듦(트리 그룹 없음): ${k}`)
  }
  if (!countryTags.length) {
    const gk = geoLike.groupKey?.trim()
    if (gk) countryTags = [{ countryKey: primaryKey, nodeKey: primaryCityRow?.cityKey ?? defaultNodeKeyForMasterCountryTag(primaryKey), groupKey: gk, isPrimary: true, sortOrder: 0 }]
    else unresolved.push(`나라 태그 행 못 만듦(트리 그룹 없음): ${primaryKey}`)
  }
  if (!countryTags.length) return { ...empty, unresolved }
  // 대표 나라 행 기준 Product 컬럼
  const pRow = countryTags.find((t) => t.isPrimary) ?? countryTags[0]!
  const groupKey = pRow.groupKey
  // 나라 이름은 트리 나라 이름으로(터키 → 튀르키예, 사장님 12/12 15:55) — 7곳 공통
  // 나라 판정으로 대표 나라가 바뀌면 목적지도 그 나라(옛 목적지 「마카오」가 홍콩 상품 카드 도시로 남지 않게)
  const destination = canonicalCountryName(stay ? stay.countryLabel : hasValue(geo.destination) ? geo.destination.value : primaryLabel)
  const countryName = canonicalCountryName(master.countries.get(pRow.countryKey)!.koreanLabel)
  const product: Parse2GeoPlan['product'] = {
    countryKey: pRow.countryKey,
    country: countryName,
    continentKey: master.countries.get(pRow.countryKey)!.continentKey,
    groupKey,
    continent: continentTabIdForMatch(groupKey, pRow.countryKey),
    nodeKey: primaryCityRow && pRow.countryKey === primaryKey ? primaryCityRow.cityKey : pRow.nodeKey ?? undefined,
    ...(primaryCityRow && pRow.countryKey === primaryKey ? { cityKey: primaryCityRow.cityKey, city: primaryCityRow.koreanLabel } : {}),
    // 마스터 도시를 못 정했거나 나라 단위 행(오스트리아·스위스 등)뿐이면 일정 원문 대표 도시(가장 많이 묵는 도시)를 cityKey 로 — 카드 이름은 도시(봉실장 12/12 18:24 규칙 1)
    // 묶음 나라 상품의 경유지 도시(두바이 등)도 대표 도시로 두지 않는다 — fix-all 과 같은 isStopoverCityKey
    ...((!primaryCity || isCountryOnlyCityKey(primaryCityRow?.cityKey) || isStopoverCityKey(primaryCityRow?.cityKey, { countryKey: pRow.countryKey })) && geo.mainStayCity && hasValue(geo.mainStayCity) ? { cityKey: geo.mainStayCity.value.cityKey, city: geo.mainStayCity.value.label } : {}),
    ...(stay && pRow.countryKey === stay.countryKey ? { cityKey: stay.cityKey, city: master.cities.find((c) => c.cityKey === stay.cityKey)?.koreanLabel ?? stay.cityKey } : {}),
    locationMatchConfidence: 'high',
    locationMatchSource: 'parse2-geo',
    destination,
    destinationRaw: destination,
    primaryDestination: countryName,
  }

  // 도시 태그 — 일정에서 읽은 도시(마스터 이름 일치) + 센 나라마다 나라 단위 도시 행(기존 등록 상품과 같은 형식)
  const cityKeys: string[] = []
  if (hasValue(geo.cities)) {
    for (const c of geo.cities.value) {
      if (!keys.includes(c.countryKey)) continue
      const hit = c.countryKey === primaryKey && primaryCity && norm(primaryCity.koreanLabel) === norm(c.name) ? primaryCity : matchMasterCity(master, c.countryKey, c.name)
      if (!hit) {
        if (c.countryKey !== primaryKey) unresolved.push(`도시 마스터에 없음: ${c.name}(${c.countryKey})`)
        continue
      }
      if (!cityKeys.includes(hit.cityKey)) cityKeys.push(hit.cityKey)
    }
  }
  for (const k of keys) {
    const cl = countryLevelCity(k)
    if (cl && !cityKeys.includes(cl.cityKey)) cityKeys.push(cl.cityKey)
  }
  const primaryCityKey = primaryCityRow?.cityKey && cityKeys.includes(primaryCityRow.cityKey) ? primaryCityRow.cityKey : cityKeys[0] ?? null
  const cityTags: CityTagRow[] = cityKeys.map((cityKey, i) => ({ cityKey, isPrimary: cityKey === primaryCityKey, sortOrder: i }))
  return { decided: true, product, countryTags, cityTags, unresolved }
}

/** 기존 resolve 결과 형식과 맞추는 다국가 계획(검수·요약용) */
export function multiPlanFromParse2Plan(plan: Parse2GeoPlan): MultiCountryAutoPlan {
  const keys = plan.countryTags.map((t) => t.countryKey)
  return keys.length >= 2 ? { kind: 'multi', confidence: 'high', countryKeys: keys, declaredN: keys.length, titleCountryKeys: keys, fromTitle: true } : { kind: 'none' }
}

/** Product.update/create 에 spread 할 지역 컬럼(빈 칸 없음) */
export function productGeoWriteFromPlan(plan: Parse2GeoPlan): Parse2GeoPlan['product'] {
  return omitEmptyGeo(plan.product as Record<string, unknown>) as Parse2GeoPlan['product']
}

// ---------------------------------------------------------------- 4) 태그 쓰기(이 모듈만)
export type TagWriteMode = 'replace' | 'insert-only'
export type TagWriteResult = { countryInserted: number; cityInserted: number; countryDeleted: number; cityDeleted: number; differingExisting: string[] }

export async function applyParse2GeoTags(db: Db, productId: string, plan: Parse2GeoPlan, mode: TagWriteMode): Promise<TagWriteResult> {
  const res: TagWriteResult = { countryInserted: 0, cityInserted: 0, countryDeleted: 0, cityDeleted: 0, differingExisting: [] }
  if (!plan.decided) return res // 새 파서가 못 정했으면 기존 태그를 건드리지 않는다
  const [haveC, haveCity] = await Promise.all([
    db.productCountryTag.findMany({ where: { productId }, select: { countryKey: true } }),
    db.productCityTag.findMany({ where: { productId }, select: { cityKey: true } }),
  ])
  if (mode === 'replace') {
    res.countryDeleted = (await db.productCountryTag.deleteMany({ where: { productId } })).count
    res.cityDeleted = (await db.productCityTag.deleteMany({ where: { productId } })).count
    if (plan.countryTags.length) res.countryInserted = (await db.productCountryTag.createMany({ data: plan.countryTags.map((t) => ({ productId, ...t })) })).count
    if (plan.cityTags.length) res.cityInserted = (await db.productCityTag.createMany({ data: plan.cityTags.map((t) => ({ productId, ...t })) })).count
    return res
  }
  const haveCKeys = new Set(haveC.map((t) => t.countryKey))
  const haveCityKeys = new Set(haveCity.map((t) => t.cityKey))
  const wantC = new Set(plan.countryTags.map((t) => t.countryKey))
  const wantCity = new Set(plan.cityTags.map((t) => t.cityKey))
  for (const k of haveCKeys) if (!wantC.has(k)) res.differingExisting.push(`나라 태그 ${k}(새 파서 결과에 없음, 지우지 않음)`)
  for (const k of haveCityKeys) if (!wantCity.has(k)) res.differingExisting.push(`도시 태그 ${k}(새 파서 결과에 없음, 지우지 않음)`)
  const sortBase = haveC.length
  const newC = plan.countryTags.filter((t) => !haveCKeys.has(t.countryKey))
  // 이미 대표 태그가 있으면 새 행은 대표가 아니다
  const hasPrimary = haveC.length > 0
  if (newC.length) res.countryInserted = (await db.productCountryTag.createMany({ data: newC.map((t, i) => ({ productId, ...t, isPrimary: hasPrimary ? false : t.isPrimary, sortOrder: hasPrimary ? sortBase + i : t.sortOrder })) })).count
  const newCity = plan.cityTags.filter((t) => !haveCityKeys.has(t.cityKey))
  const hasPrimaryCity = haveCity.length > 0
  if (newCity.length) res.cityInserted = (await db.productCityTag.createMany({ data: newCity.map((t, i) => ({ productId, ...t, isPrimary: hasPrimaryCity ? false : t.isPrimary, sortOrder: hasPrimaryCity ? haveCity.length + i : t.sortOrder })) })).count
  return res
}

// ---------------------------------------------------------------- 일차 글(일정 요약·추천일정) — 공통 등록 경로
/**
 * 등록 저장 직후 일차 글 생성(어느 공급사든 이 함수 하나). 사장님 2026-12-07 23:27 「제미나이로 샘플들처럼되게 만드는 코드」.
 * 실제 규칙은 lib/register-day-text-gemini.ts(샘플 고정·대상 규칙·검사), 쓰기는 lib/register-day-text-persist.ts.
 * Gemini 는 공급사가 아니라 간격 없음 · 동시 최대 3 · 상품당 1회 · 429/결제·한도 오류 나면 이후 전부 멈춤 · 키 없으면 아무것도 안 함.
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 공통 등록 경로 훅 — manifest
 */
export const REGISTER_DAY_TEXT_MAX_CONCURRENCY = 3
let dayTextRunning = 0
const dayTextQueue: Array<() => void> = []
let dayTextStopped: string | null = null

export function registerDayTextStopped(): string | null {
  return dayTextStopped
}

export function __resetRegisterDayTextForTest(): void {
  dayTextRunning = 0
  dayTextQueue.length = 0
  dayTextStopped = null
}

export function fireRegisterDayTextsAfterRegister(
  productId: string,
  deps?: { run?: (productId: string) => Promise<{ status: string; reason?: string }> },
): Promise<void> {
  const id = String(productId ?? '').trim()
  if (!id || dayTextStopped) return Promise.resolve()
  if (!deps?.run && !(process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '').trim()) return Promise.resolve()
  const run =
    deps?.run ??
    (async (pid: string) => {
      const [{ prisma }, persist] = await Promise.all([import('@/lib/prisma'), import('@/lib/register-day-text-persist')])
      return persist.runRegisterDayTextsForProduct(prisma, pid, persist.geminiDayTextGenerate)
    })
  return new Promise<void>((resolve) => {
    const start = () => {
      if (dayTextStopped) {
        resolve()
        return
      }
      dayTextRunning++
      run(id)
        .then((r) => {
          if (r.status === 'stopped') dayTextStopped = r.reason ?? 'stopped'
        })
        .catch((err) => console.error('[register-day-text] failed', id, err))
        .finally(() => {
          dayTextRunning--
          dayTextQueue.shift()?.()
          resolve()
        })
    }
    if (dayTextRunning < REGISTER_DAY_TEXT_MAX_CONCURRENCY) start()
    else dayTextQueue.push(start)
  })
}
