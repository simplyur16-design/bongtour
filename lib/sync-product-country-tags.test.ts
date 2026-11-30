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
