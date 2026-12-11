/**
 * REGRESSION-FREEZE[register-parse2-geo-single-path]: 해외 여부·나라·목적지·listingKind·출발공항 쓰기는 새 파서(parse2) 출력 경로 하나뿐 — manifest
 * 사장님 2026-12-07 21:07 「새 파서 7곳 모두 등록에 연결해」. 옛 경로(제목·본문 추측, 메가메뉴 토큰 태그)가 다시 이 칸을 쓰면 실패한다.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hasValue } from '@/lib/parse2/common/spec'
import {
  applyParse2GeoTags,
  buildRegisterParse2Geo,
  departureFieldsFromParse2,
  omitEmptyGeo,
  planParse2Geo,
  registerListingMetaFromParse2,
  type Parse2GeoMaster,
} from '@/lib/register-parse2-geo'
import { resolveMegaMenuGeoForRegister } from '@/lib/register-resolve-mega-menu-geo'
import { syncProductGeoTags } from '@/lib/sync-product-geo-tags'

const read = (p: string) => readFileSync(p, 'utf8')

const FLOWS = [
  'lib/hanatour-register-flow.ts',
  'lib/modetour-register-flow.ts',
  'lib/ybtour-register-flow.ts',
  'lib/verygoodtour-register-flow.ts',
  'lib/kyowontour-register-flow.ts',
  'lib/lottetour-register-flow.ts',
  'lib/naeiltour-register-flow.ts',
]
const OLD_SCRIPTS = [
  'resync-all-mega-menu-geo',
  'backfill-product-geo-d3',
  'fix-recent-overseas-mega-menu-geo',
  'backfill-product-country-tag',
  'backfill-product-city-tag',
  'heal-mega-menu-empty-geo-products',
  'ops-fix-fit-hn-yb-products',
  'fix-product-citykey-country-slugs',
  'backfill-product-departure-airport-label',
  'apply-mega-menu-geo-corrections',
]

describe('옛 쓰기 경로가 끊겼다(정적)', () => {
  it.each(FLOWS)('%s — 공급사 등록 흐름은 새 파서 출력만 지역 칸에 쓴다', (f) => {
    const s = read(f)
    expect(s).toContain('buildRegisterParse2Geo({')
    expect(s).toContain('registerListingMetaFromParse2(parse2Geo)')
    expect(s).toContain('departureFieldsFromParse2(parse2Geo)')
    expect(s).toContain('resolveMegaMenuGeoForRegister(prisma, geoInput, parse2Geo)')
    expect(s).toContain('...productGeoWrite,')
    expect(s).toContain('...registerListingMeta.writeFields,')
    expect(s).toContain('registerGeoTagSyncOpts(geoInput, scheduleHaystack, cityVisitHaystack, parse2Plan)')
    expect(s).not.toContain('resolveRegisterProductDepartureAirportFields(')
    expect(s).not.toContain('normalizeProductGeoForPrisma(')
    expect(s).not.toContain('detectMultiCountryAutoPlan(')
    expect(s).not.toMatch(/\.\.\.geo,/)
    expect(s).not.toMatch(/localDepartureTag:\s*departureAirportFields\./)
    // productData 에 공급사 추출 목적지 문자열을 직접 쓰지 않는다(목적지는 새 파서 출력)
    const pd = s.slice(s.indexOf('const productData = {'), s.indexOf('const productData = {') + 900)
    expect(pd).not.toMatch(/\n\s+destination:\s*parsed\.destination/)
    expect(pd).not.toMatch(/\n\s+primaryDestination:\s*parsed\./)
  })

  it('choke point(resolve·sync)는 옛 판정·옛 태그 쓰기를 호출하지 않는다', () => {
    const r = read('lib/register-resolve-mega-menu-geo.ts')
    expect(r).not.toContain('normalizeProductGeoForPrisma(')
    expect(r).not.toContain('detectMultiCountryAutoPlan(')
    const s = read('lib/sync-product-geo-tags.ts')
    expect(s).not.toContain('syncProductCountryTags(')
    expect(s).not.toContain('syncProductCityTags(')
    expect(s).not.toContain('syncSupplementalCountryTagsFromCityKeys(')
  })

  it('한진 등록·자가힐링도 같은 경로(제목 판정·제목 추정 목적지·옛 출발공항 추론 쓰기 없음)', () => {
    const h = read('lib/hanjintour-register.ts')
    expect(h).toContain('buildRegisterParse2Geo({')
    expect(h).not.toContain('resolveHanjintourTitleGeo')
    expect(h).not.toContain('plan.category.travelScope')
    expect(h).not.toContain('plan.category.kind')
    expect(h).not.toContain('plan.category.localDepartureTag')
    const c = read('lib/register-pre-photo-country-schedule-self-heal.ts')
    expect(c).toContain('buildRegisterParse2Geo({')
    expect(c).not.toContain('detectActiveRegisterGeoRegionCluster(')
    expect(c).not.toContain('strongOtherCountryKeysFromHay(haystack')
    const p = read('lib/register-pending-pre-photo-self-heal.ts')
    expect(p).toContain('departureFieldsFromParse2(')
    expect(p).toContain('const destinationChanged = false')
    expect(p).not.toContain('resolveRegisterProductDepartureAirportFields(')
  })

  it.each(OLD_SCRIPTS)('scripts/%s.ts — 옛 지역 쓰기 운영 스크립트는 진입점에서 멈춘다', (n) => {
    const s = read(`scripts/${n}.ts`)
    expect(s).toContain('blockOldGeoWrite(')
    expect(s).toContain("from '@/lib/old-geo-write-block'")
  })
})

// ---------------------------------------------------------------- 마스터 모형
const MASTER: Parse2GeoMaster = {
  countries: new Map([
    ['france', { continentKey: 'europe', koreanLabel: '프랑스' }],
    ['italy', { continentKey: 'europe', koreanLabel: '이탈리아' }],
    ['turkey', { continentKey: 'middle-east', koreanLabel: '튀르키예' }],
    ['greece', { continentKey: 'europe', koreanLabel: '그리스' }],
    ['japan', { continentKey: 'northeast-asia', koreanLabel: '일본' }],
  ]),
  cities: [
    { cityKey: 'fr', countryKey: 'france', koreanLabel: '프랑스' },
    { cityKey: 'paris', countryKey: 'france', koreanLabel: '파리' },
    { cityKey: 'it', countryKey: 'italy', koreanLabel: '이탈리아' },
    { cityKey: 'rome', countryKey: 'italy', koreanLabel: '로마' },
    { cityKey: 'istanbul', countryKey: 'turkey', koreanLabel: '이스탄불' },
    { cityKey: 'athens', countryKey: 'greece', koreanLabel: '아테네' },
    { cityKey: 'osaka', countryKey: 'japan', koreanLabel: '오사카' },
  ],
}

const sched = (rows: Array<[string, string, string]>) => rows.map(([title, routeText, description], i) => ({ day: i + 1, title, routeText, description }))

describe('buildRegisterParse2Geo + planParse2Geo', () => {
  it('일정에서 읽은 나라·도시로 Product 칸과 태그 행을 만든다(대표 도시·나라 단위 도시 행)', () => {
    const geo = buildRegisterParse2Geo({
      originSource: 'kyowontour',
      originCode: 'K1',
      title: '일본 오사카 3일',
      schedule: sched([
        ['인천 - 오사카', '인천 - 오사카', '오사카 도착'],
        ['오사카 시내', '오사카', '오사카 관광'],
        ['오사카 - 인천', '오사카 - 인천', '귀국'],
      ]),
    })
    const plan = planParse2Geo(geo, MASTER)
    expect(plan.decided).toBe(true)
    expect(plan.product).toMatchObject({ countryKey: 'japan', country: '일본', continentKey: 'northeast-asia', cityKey: 'osaka', city: '오사카', locationMatchSource: 'parse2-geo' })
    expect(plan.countryTags).toHaveLength(1)
    expect(plan.countryTags[0]).toMatchObject({ countryKey: 'japan', isPrimary: true, sortOrder: 0 })
    expect(plan.cityTags.find((t) => t.isPrimary)?.cityKey).toBe('osaka')
  })

  it('이스탄불 시내관광 하루가 있는 튀르키예+그리스 상품은 튀르키예를 잃지 않는다(허브 규칙), 단순 경유만이면 뺀다', () => {
    const withDay = buildRegisterParse2Geo({
      originSource: 'kyowontour',
      title: '튀르키예 그리스 5일',
      schedule: sched([
        ['인천 - 이스탄불', '인천 - 이스탄불', '이스탄불 도착'],
        ['이스탄불 시내관광', '이스탄불', '블루모스크'],
        ['이스탄불 - 아테네', '이스탄불 - 아테네', '아테네 이동'],
        ['아테네 관광', '아테네', '파르테논'],
        ['귀국', '아테네 - 인천', '귀국'],
      ]),
    })
    expect(hasValue(withDay.countries) && withDay.countries.value.map((c) => c.key)).toEqual(['turkey', 'greece'])
    const transitOnly = buildRegisterParse2Geo({
      originSource: 'kyowontour',
      title: '그리스 4일',
      schedule: sched([
        ['인천 - 이스탄불 - 아테네', '인천 - 이스탄불 - 아테네', '이스탄불 경유하여 아테네 도착'],
        ['아테네 관광', '아테네', '파르테논 신전 관광'],
        ['산토리니', '아테네 - 산토리니', '이아마을'],
        ['귀국', '산토리니 - 이스탄불 - 인천', '이스탄불 경유 귀국'],
      ]),
    })
    expect(hasValue(transitOnly.countries) && transitOnly.countries.value.map((c) => c.key)).toEqual(['greece'])
  })

  it('나라 마스터에 없는 나라는 추가하지 않고 unresolved 로만 남긴다', () => {
    const geo = buildRegisterParse2Geo({
      originSource: 'kyowontour',
      title: '튀르키예',
      schedule: sched([
        ['인천 - 이스탄불', '인천 - 이스탄불', '도착'],
        ['이스탄불 관광', '이스탄불', '관광'],
        ['귀국', '이스탄불 - 인천', '귀국'],
      ]),
    })
    const noTurkey: Parse2GeoMaster = { countries: new Map(), cities: [] }
    const plan = planParse2Geo(geo, noTurkey)
    expect(plan.decided).toBe(false)
    expect(plan.countryTags).toEqual([])
    expect(plan.unresolved.join('|')).toContain('나라 마스터에 없음')
  })

  it('새 파서가 못 정하면(일정 없음) 아무 칸도 쓰지 않는다 — 빈 값으로 기존 값을 덮지 않음', () => {
    const geo = buildRegisterParse2Geo({ originSource: 'hanatour', title: '제목에 프랑스 파리 7일', schedule: [] })
    const plan = planParse2Geo(geo, MASTER)
    expect(plan.decided).toBe(false)
    expect(plan.product).toEqual({})
    const meta = registerListingMetaFromParse2(geo)
    expect(meta.writeFields).toEqual({})
    expect(departureFieldsFromParse2(geo)).toEqual({})
    expect(omitEmptyGeo({ a: null, b: '', c: 'x' })).toEqual({ c: 'x' })
  })

  it('listingKind·해외 여부·productType 은 새 파서(일정 일차 유무)에서만: 일차 있음=패키지', () => {
    const geo = buildRegisterParse2Geo({
      originSource: 'kyowontour',
      title: '파리 3일',
      schedule: sched([
        ['인천 - 파리', '인천 - 파리', '파리 도착'],
        ['파리 시내', '파리', '관광'],
        ['귀국', '파리 - 인천', '귀국'],
      ]),
    })
    expect(registerListingMetaFromParse2(geo).writeFields).toEqual({ travelScope: 'overseas', listingKind: 'travel', productType: 'travel' })
  })

  it('출발공항: 수동 지방출발 태그·원 제목 명시 신호(등록 확인 입력)도 새 파서 출력에 반영되고, 값이 없으면 쓰지 않는다', () => {
    const geo = buildRegisterParse2Geo({
      originSource: 'kyowontour',
      title: '파리 3일',
      schedule: sched([['인천 - 파리', '인천 - 파리', '파리 도착'], ['파리', '파리', '관광'], ['귀국', '파리 - 인천', '귀국']]),
      departureResolverArgs: { manualLocalDepartureTags: ['busan'], inferHaystack: '', factFlights: [], explicitSignals: null },
    })
    // departure-airport-fill-1211: 원문에서 읽은 공항은 라벨 칸에도 남긴다(지방출발 구분은 태그 그대로)
    expect(departureFieldsFromParse2(geo)).toMatchObject({ localDepartureTag: ['busan'], departureAirportLabel: 'busan' })
  })

  it('출발공항(departure-airport-fill-1211): 원문에 인천·김포가 적혀 있으면 라벨에 incheon·gimpo, 태그는 비움(메인). 표기 없으면 쓰지 않는다', () => {
    const one = (dep: string) =>
      departureFieldsFromParse2(
        buildRegisterParse2Geo({
          originSource: 'kyowontour',
          title: '파리 3일',
          schedule: sched([['파리', '파리', '관광'], ['파리', '파리', '관광'], ['귀국', '파리', '귀국']]),
          departureAirports: [dep],
        }),
      )
    expect(one('인천국제공항')).toEqual({ localDepartureTag: [], departureAirportLabel: 'incheon' })
    expect(one('GMP')).toEqual({ localDepartureTag: [], departureAirportLabel: 'gimpo' })
    expect(one('김해국제공항')).toEqual({ localDepartureTag: ['busan'], departureAirportLabel: 'busan' })
    // 기본 규칙(한국 공항 표기 없음, 항공편 단서만) → 인천으로 짐작해 쓰지 않음
    const def = buildRegisterParse2Geo({
      originSource: 'kyowontour',
      title: '파리 3일',
      airline: '대한항공',
      schedule: sched([['파리', '파리', '관광'], ['파리', '파리', '관광'], ['귀국', '파리', '귀국']]),
    })
    expect(departureFieldsFromParse2(def)).toEqual({})
  })
})

// ---------------------------------------------------------------- 태그 쓰기(가짜 DB)
function fakeDb(existing: { country?: string[]; city?: string[] } = {}) {
  const log: string[] = []
  const countryRows = (existing.country ?? []).map((countryKey) => ({ countryKey }))
  const cityRows = (existing.city ?? []).map((cityKey) => ({ cityKey }))
  const db = {
    productCountryTag: {
      findMany: async () => countryRows,
      deleteMany: async () => (log.push('deleteCountry'), { count: countryRows.length }),
      createMany: async ({ data }: { data: unknown[] }) => (log.push(`createCountry:${data.length}`), { count: data.length }),
    },
    productCityTag: {
      findMany: async () => cityRows,
      deleteMany: async () => (log.push('deleteCity'), { count: cityRows.length }),
      createMany: async ({ data }: { data: unknown[] }) => (log.push(`createCity:${data.length}`), { count: data.length }),
    },
  }
  return { db, log }
}

describe('applyParse2GeoTags — 이 모듈만 태그를 쓴다', () => {
  const geo = buildRegisterParse2Geo({
    originSource: 'kyowontour',
    title: '프랑스 3일',
    schedule: sched([['인천 - 파리', '인천 - 파리', '파리 도착'], ['파리', '파리', '관광'], ['귀국', '파리 - 인천', '귀국']]),
  })
  const plan = planParse2Geo(geo, MASTER)

  it("replace(등록 확인): 지우고 새 파서 행만 넣는다", async () => {
    const { db, log } = fakeDb({ country: ['italy'], city: ['rome'] })
    const r = await applyParse2GeoTags(db as never, 'p1', plan, 'replace')
    expect(log).toEqual(['deleteCountry', 'deleteCity', 'createCountry:1', expect.stringMatching(/^createCity:/)])
    expect(r.countryInserted).toBe(1)
  })

  it('insert-only(빈 칸 채우기): 절대 지우지 않고, 없는 행만 추가하며, 다른 기존 행은 목록으로 남긴다', async () => {
    const { db, log } = fakeDb({ country: ['italy'], city: ['rome'] })
    const r = await applyParse2GeoTags(db as never, 'p1', plan, 'insert-only')
    expect(log.some((l) => l.startsWith('delete'))).toBe(false)
    expect(r.differingExisting.join('|')).toContain('italy')
    expect(r.differingExisting.join('|')).toContain('rome')
  })

  it('새 파서가 못 정했으면(decided=false) 기존 태그를 건드리지 않는다', async () => {
    const empty = planParse2Geo(buildRegisterParse2Geo({ originSource: 'hanatour', title: 'x', schedule: [] }), MASTER)
    const { db, log } = fakeDb({ country: ['italy'] })
    await applyParse2GeoTags(db as never, 'p1', empty, 'replace')
    expect(log).toEqual([])
  })

  it('syncProductGeoTags — parse2Plan 없이 호출하면(옛 호출) 태그를 쓰지 않는다', async () => {
    const { db, log } = fakeDb({ country: ['italy'] })
    const res = await syncProductGeoTags(
      db as never,
      'p1',
      { countryKey: 'france', nodeKey: null, groupKey: null, locationMatchConfidence: null, locationMatchSource: null, continent: null, continentKey: null, cityKey: null, country: null, city: null },
      { title: '프랑스', primaryDestination: null, destinationRaw: null, scheduleHaystack: null, cityVisitHaystack: null } as never,
    )
    expect(log).toEqual([])
    expect(res.country.tagCount).toBe(0)
  })
})

describe('resolveMegaMenuGeoForRegister — 새 파서 출력만', () => {
  it('제목에 나라명이 있어도 새 파서가 못 정하면 geo 는 비고 운영자 검토(pending)로 간다', async () => {
    const db = { country: { findMany: async () => [{ countryKey: 'france', continentKey: 'europe', koreanLabel: '프랑스' }] }, city: { findMany: async () => [] } }
    const geo = buildRegisterParse2Geo({ originSource: 'hanatour', title: '프랑스 파리 7일', schedule: [] })
    const r = await resolveMegaMenuGeoForRegister(db as never, { title: '프랑스 파리 7일', originSource: 'hanatour', destination: '프랑스' }, geo)
    expect(r.geo.countryKey).toBeNull()
    expect(r.masterRegistrationOk).toBe(false)
    expect(r.needsOperatorReview).toBe(true)
    expect(r.productGeoWrite).toEqual({})
  })
})

describe('listingWriteFieldsKeepExisting — productType 등 기존 값 보존(한진 등록)', () => {
  it('기존 값이 있는 칸은 그대로 돌려주고, 빈 칸은 돌려주지 않는다(새 파서 값이 채움)', async () => {
    const { listingWriteFieldsKeepExisting } = await import('@/lib/register-parse2-geo')
    expect(listingWriteFieldsKeepExisting(null)).toEqual({})
    expect(listingWriteFieldsKeepExisting({ travelScope: null, listingKind: 'travel', productType: null })).toEqual({ listingKind: 'travel' })
    expect(listingWriteFieldsKeepExisting({ travelScope: 'overseas', listingKind: 'travel', productType: 'air-hotel' })).toEqual({ travelScope: 'overseas', listingKind: 'travel', productType: 'air-hotel' })
    const spread = { ...{ travelScope: 'overseas', listingKind: 'travel', productType: 'travel' }, ...listingWriteFieldsKeepExisting({ productType: 'airtel' }) }
    expect(spread.productType).toBe('airtel')
  })
})
