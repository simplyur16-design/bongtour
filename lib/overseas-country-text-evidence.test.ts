import { describe, expect, it } from 'vitest'
import type { ResultItem } from '@/components/products/ProductResultsList'
import { splitHeroPlusSmall } from '@/lib/hub-gallery-rotation'
import { filterOverseasHubCatalogByUrl } from '@/lib/overseas-hub-client-catalog-filter'
import {
  compoundCountryNamePair,
  computeGeoTextCountryKeys,
  dropCompoundWithoutCountryTextEvidence,
  isOwnCountryProduct,
  orderOwnCountryFirst,
} from '@/lib/overseas-country-text-evidence'

const tr = { countryKey: 'turkey', nodeKey: 'istanbul' }
const gr = { countryKey: 'greece', nodeKey: 'athens' }
const ch = { countryKey: 'switzerland', nodeKey: 'ch' }

function item(id: string, over: Partial<ResultItem>): ResultItem {
  return { id, title: id, originSource: 'x', productType: null, ...over } as ResultItem
}

const ISTANBUL_URL = 'scope=overseas&region=europe-me&country=turkey&menuGroup=turkey&city=istanbul'
const TURKEY_URL = 'scope=overseas&region=europe-me&country=turkey&menuGroup=turkey'

// 지역분류 회귀: 환승만 한 상품이 태그만으로 튀르키예 페이지에 오르던 문제
describe('compound products need text evidence on a country page', () => {
  const polluted = item('swiss-transit', {
    title: '스위스 9박 10일',
    countryTags: [ch, tr],
    cityTags: [{ cityKey: 'istanbul' }],
    geoTextCountryKeys: ['switzerland'],
  })
  const real = item('greece-turkey', {
    title: '카파도키아 7박 10일',
    countryTags: [gr, tr],
    cityTags: [{ cityKey: 'istanbul' }],
    geoTextCountryKeys: ['greece', 'turkey'],
  })
  const own = item('istanbul-only', {
    title: '이스탄불 7박 9일',
    countryTags: [tr],
    cityTags: [{ cityKey: 'istanbul' }],
    geoTextCountryKeys: ['turkey'],
  })

  it('drops the tag-only compound, keeps real compound and own-country product (city + country page)', () => {
    for (const q of [ISTANBUL_URL, TURKEY_URL]) {
      const out = filterOverseasHubCatalogByUrl([polluted, real, own], new URLSearchParams(q))
      expect(out.map((i) => i.id).sort()).toEqual(['greece-turkey', 'istanbul-only'])
    }
  })

  it('old cached catalog without geoTextCountryKeys is not filtered (compat)', () => {
    const legacy = { ...polluted, geoTextCountryKeys: undefined }
    const out = dropCompoundWithoutCountryTextEvidence([legacy, own], ['turkey'])
    expect(out.map((i) => i.id)).toEqual(['swiss-transit', 'istanbul-only'])
  })

  it('never empties a page', () => {
    expect(dropCompoundWithoutCountryTextEvidence([polluted], ['turkey'])).toEqual([polluted])
  })

  it('single-country product is kept even without text evidence', () => {
    const single = item('single', { countryTags: [tr], geoTextCountryKeys: [] })
    expect(dropCompoundWithoutCountryTextEvidence([single, polluted], ['turkey']).map((i) => i.id)).toEqual([
      'single',
    ])
  })
})

describe('computeGeoTextCountryKeys (server side evidence)', () => {
  const base = { originSource: 'x', primaryRegion: null }
  it('keeps only tag countries named by title/destination text', () => {
    expect(
      computeGeoTextCountryKeys(
        { ...base, title: '스위스 9박 10일', primaryDestination: '스위스' },
        ['switzerland', 'turkey'],
      ),
    ).toEqual(['switzerland'])
    expect(
      computeGeoTextCountryKeys(
        { ...base, title: '그리스/튀르키예 2개국 10일', primaryDestination: '아테네' },
        ['greece', 'turkey'],
      ),
    ).toEqual(['greece', 'turkey'])
  })
  it('country with unknown label counts as evidenced', () => {
    expect(computeGeoTextCountryKeys({ ...base, title: 'x', primaryDestination: null }, ['atlantis'])).toEqual([
      'atlantis',
    ])
  })
})

describe('compound card shows two country names', () => {
  it('returns the pair for a real compound', () => {
    const it2 = item('c', { countryTags: [gr, tr], geoTextCountryKeys: ['greece', 'turkey'] })
    expect(compoundCountryNamePair(it2)).toEqual(['그리스', '튀르키예'])
  })
  it('null for single-country or unevidenced second country', () => {
    expect(compoundCountryNamePair(item('s', { countryTags: [tr] }))).toBeNull()
    expect(
      compoundCountryNamePair(item('p', { countryTags: [ch, tr], geoTextCountryKeys: ['switzerland'] })),
    ).toBeNull()
  })
})

describe('hero prefers the page own-country products', () => {
  const compound = item('compound', { countryTags: [gr, tr], geoTextCountryKeys: ['greece', 'turkey'] })
  const own1 = item('own1', { countryTags: [tr], geoTextCountryKeys: ['turkey'] })
  const own2 = item('own2', { countryTags: [tr], geoTextCountryKeys: ['turkey'] })
  const list = [compound, own1, own2]

  it('own-country first, compound last', () => {
    expect(orderOwnCountryFirst(list, ['turkey']).map((i) => i.id)).toEqual(['own1', 'own2', 'compound'])
    expect(isOwnCountryProduct(compound, ['turkey'])).toBe(false)
  })
  it('no own-country product → order unchanged', () => {
    expect(orderOwnCountryFirst([compound], ['turkey'])).toEqual([compound])
  })
  it('featured is never a compound when own-country products exist (any seed)', () => {
    const prefer = new Set(list.filter((i) => isOwnCountryProduct(i, ['turkey'])).map((i) => i.id))
    for (let seed = 0; seed < 50; seed++) {
      const { featured } = splitHeroPlusSmall(list, seed, 'country:turkey', prefer)
      expect(featured?.id).not.toBe('compound')
    }
  })
  it('falls back to full pool when no preferred ids', () => {
    expect(splitHeroPlusSmall(list, 1, 's', new Set()).featured).not.toBeNull()
    expect(splitHeroPlusSmall(list, 1, 's').featured).not.toBeNull()
  })
})
