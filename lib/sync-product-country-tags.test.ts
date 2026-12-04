import { beforeEach, describe, expect, it } from 'vitest'
import { syncProductCountryTags, treeGroupKeyForMasterCountry } from '@/lib/sync-product-country-tags'
import { resetMegaMenuSsotCityKeysCache } from '@/lib/mega-menu-ssot-city-keys'

type Row = Record<string, unknown>

function fakeDb(countries: Array<{ countryKey: string; koreanLabel: string }>) {
  const tags: Row[] = []
  const inFilter = (rows: Row[], where?: { countryKey?: { in?: string[] } }) =>
    where?.countryKey?.in ? rows.filter((r) => where.countryKey!.in!.includes(String(r.countryKey))) : rows
  const db = {
    country: {
      findMany: async (a?: { where?: { countryKey?: { in?: string[] } } }) =>
        inFilter(countries.map((c) => ({ ...c, isActive: true })), a?.where),
    },
    city: { findMany: async () => [] },
    megaMenuGroupCardCity: { findMany: async () => [] },
    productCountryTag: {
      deleteMany: async () => ({ count: 0 }),
      createMany: async ({ data }: { data: Row[] }) => {
        tags.push(...data)
        return { count: data.length }
      },
    },
  }
  return { db, tags }
}

const COUNTRIES = [
  { countryKey: 'hong-kong', koreanLabel: '홍콩' },
  { countryKey: 'macau', koreanLabel: '마카오' },
  { countryKey: 'china', koreanLabel: '중국' },
  { countryKey: 'japan', koreanLabel: '일본' },
]

describe('syncProductCountryTags — 제목 국가 groupKey 보강', () => {
  beforeEach(() => resetMegaMenuSsotCityKeysCache())

  it('treeGroupKeyForMasterCountry: 트리 leaf로만 있는 홍콩·마카오도 그룹을 찾는다', () => {
    expect(treeGroupKeyForMasterCountry('hong-kong')).toBeTruthy()
    expect(treeGroupKeyForMasterCountry('macau')).toBeTruthy()
    expect(treeGroupKeyForMasterCountry('no-such-country')).toBeNull()
  })

  it('홍콩/마카오 상품은 macau·hong-kong 두 나라 태그 (전에는 macau 1행)', async () => {
    const { db, tags } = fakeDb(COUNTRIES)
    const groupKey = treeGroupKeyForMasterCountry('macau')
    await syncProductCountryTags(
      db as never,
      'p1',
      { countryKey: 'macau', nodeKey: null, groupKey } as never,
      { title: '홍콩/마카오 4일', primaryDestination: '마카오', destinationRaw: null, scheduleHaystack: '홍콩 침사추이\n마카오 세나도 광장' },
    )
    const keys = tags.map((t) => t.countryKey)
    expect(keys).toEqual(expect.arrayContaining(['macau', 'hong-kong']))
    expect(keys).not.toContain('china')
  })

  it('제목에 없는 나라(일정에서만 잡힌 나라)는 보강으로 추가하지 않는다', async () => {
    const { db, tags } = fakeDb(COUNTRIES)
    const groupKey = treeGroupKeyForMasterCountry('macau')
    await syncProductCountryTags(
      db as never,
      'p2',
      { countryKey: 'macau', nodeKey: null, groupKey } as never,
      { title: '마카오 3일', primaryDestination: '마카오', destinationRaw: null, scheduleHaystack: '마카오 시내\n홍콩 공항 이동' },
    )
    const keys = tags.map((t) => t.countryKey)
    expect(keys).toContain('macau')
    expect(keys).not.toContain('hong-kong')
  })
})

// REGRESSION-FREEZE[ingest-region-guard-1204]: 대표 국가(primary)는 트리 groupKey가 없어도 항상 태그에 남는다 + 말라카 일차 오염 방지
describe('syncProductCountryTags — ingest-region-guard-1204', () => {
  beforeEach(() => resetMegaMenuSsotCityKeysCache())
  const MY = [
    { countryKey: 'malaysia', koreanLabel: '말레이시아' },
    { countryKey: 'thailand', koreanLabel: '태국' },
    { countryKey: 'singapore', koreanLabel: '싱가포르' },
    { countryKey: 'greece', koreanLabel: '그리스' },
    { countryKey: 'chile', koreanLabel: '칠레' },
    { countryKey: 'netherlands', koreanLabel: '네덜란드' },
    { countryKey: 'japan', koreanLabel: '일본' },
  ]
  it('primary(malaysia)는 groupKey 가 트리에 없어도 다국가 태그에서 빠지지 않는다', async () => {
    const { db, tags } = fakeDb(MY)
    await syncProductCountryTags(
      db as never,
      'p1',
      { countryKey: 'malaysia', nodeKey: null, groupKey: 'sea-taiwan-south-asia' } as never,
      {
        title: '쿠알라룸푸르 4일',
        primaryDestination: '쿠알라룸푸르',
        destinationRaw: null,
        scheduleHaystack: '쿠알라룸푸르 시내관광\n방콕 시내관광\n도쿄 시내관광\n싱가포르 시내관광',
      },
    )
    const keys = tags.map((t) => t.countryKey)
    expect(keys).toContain('malaysia')
    expect(tags.find((t) => t.countryKey === 'malaysia')?.isPrimary).toBe(true)
  })
  it('말라카 일차(네덜란드 광장·산티아고 요새·그리스도 교회)는 greece·chile·netherlands 태그를 만들지 않는다', async () => {
    const { db, tags } = fakeDb(MY)
    await syncProductCountryTags(
      db as never,
      'p2',
      { countryKey: 'malaysia', nodeKey: null, groupKey: 'sea-taiwan-south-asia' } as never,
      {
        title: '[에어텔]<시내 5성/더블트리 바이 힐튼>쿠알라룸푸르 3박5일',
        primaryDestination: '쿠알라룸푸르',
        destinationRaw: null,
        scheduleHaystack:
          '말라카 · 세인트 폴 성당\n쿠알라룸푸르 - 말라카 시티 - 쳉훈텡 사원 - 스타더이스 - 그리스도 교회 - 세인트 폴 성당\n말라카 - 네덜란드 광장 - 산티아고 요새 - 존커 스트리트',
      },
    )
    const keys = tags.map((t) => t.countryKey)
    expect(keys).toContain('malaysia')
    expect(keys).not.toContain('greece')
    expect(keys).not.toContain('chile')
    expect(keys).not.toContain('netherlands')
  })
})
