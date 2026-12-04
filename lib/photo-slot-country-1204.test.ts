import { describe, expect, it } from 'vitest'
import {
  collectUsedPixabaySourceIds,
  normalizePixabaySourceId,
  photoCountryConflictsPrimaryDay,
  photoMetaHasOffDayCity,
  photoTextCountries,
  primaryDayPlaceText,
} from '@/lib/photo-slot-country-1204'
import { buildPixabaySlotQueries } from '@/lib/photo-slot-query-1204'
import { pickPixabayForSlotQuery } from '@/lib/photo-slot-pick-1204'

const tourRows = [
  { day: 1, title: '멕시코시티', routeText: '멕시코시티 - 이과수 폭포 악마의 목구멍', description: '' },
  { day: 2, title: '멕시코시티 · 테오티와칸', routeText: '멕시코시티 - 테오티우아칸 - 칸쿤 - 소칼로 - 대통령궁 - 과달루페 성당 - 테오티와칸', description: '' },
  { day: 3, title: '치첸이사 · 세노테', routeText: '치첸이사 - 칸쿤 - 전사의 신전 - 세노테', description: '' },
  { day: 4, title: '리마 · 테오티와칸', routeText: '리마 - 테오티와칸', description: '' },
  { day: 5, title: '쿠스코 · 푸카푸카라', routeText: '쿠스코 - 우루밤바 - 산토도밍고 성당 - 아르마스광장 - 잉카유적지 - 탐보마차이 - 푸카푸카라', description: '' },
]

const teo = {
  id: 'pb-1340799',
  title: 'teotihuacan mexico aztec pyramids',
  tags: ['teotihuacan', 'mexico', 'aztec', 'pyramids'],
  url: 'https://x/teo.jpg',
  pageUrl: 'https://pixabay.com/photos/teotihuacan-mexico-aztec-pyramids-1340799/',
  originalLink: 'https://pixabay.com/photos/teotihuacan-mexico-aztec-pyramids-1340799/',
  width: 2592,
  height: 1936,
  photographer: 'jjnanni',
}
const atl = {
  id: 'pb-4181231',
  title: 'mexico to travel puebla atlixco',
  tags: ['mexico', 'puebla', 'atlixco'],
  url: 'https://x/atl.jpg',
  pageUrl: 'https://pixabay.com/photos/mexico-to-travel-puebla-atlixco-4181231/',
  originalLink: 'https://pixabay.com/photos/mexico-to-travel-puebla-atlixco-4181231/',
  width: 5616,
  height: 3744,
  photographer: 'maximaxi65',
}
const chi = {
  id: 'pb-1025099',
  title: 'chichen itza mexico pyramid',
  tags: ['chichen itza', 'mexico', 'pyramid'],
  url: 'https://x/chi.jpg',
  pageUrl: 'https://pixabay.com/photos/chichen-itza-mexico-pyramid-1025099/',
  originalLink: 'https://pixabay.com/photos/chichen-itza-mexico-pyramid-1025099/',
  width: 3500,
  height: 2114,
  photographer: 'Walkerssk',
}

describe('photo-slot-country-1204 (14:30 lima/teotihuacan)', () => {
  it('제목 앞자리만 대표 장소로 본다', () => {
    expect(primaryDayPlaceText({ title: '리마 · 테오티와칸' })).toBe('리마')
    expect(primaryDayPlaceText({ title: '멕시코시티 · 테오티와칸' })).toBe('멕시코시티')
  })

  it('리마(페루)와 테오티우아칸/멕시코 태그는 나라가 다르다', () => {
    expect([...photoTextCountries('리마')]).toEqual(['pe'])
    expect(photoTextCountries('teotihuacan mexico aztec pyramids').has('mx')).toBe(true)
    expect(photoCountryConflictsPrimaryDay('리마', 'teotihuacan mexico aztec pyramids')).toBe(true)
    expect(photoCountryConflictsPrimaryDay('멕시코시티', 'teotihuacan mexico aztec pyramids')).toBe(false)
    expect(photoCountryConflictsPrimaryDay('멕시코시티', 'Iguazu Falls waterfall panorama')).toBe(true)
  })

  it('아틀리스코·푸에블라는 멕시코시티 일차에 없는 도시다', () => {
    expect(photoMetaHasOffDayCity('멕시코시티 Mexico City Zocalo cathedral square', 'mexico to travel puebla atlixco')).toBe(true)
    expect(photoMetaHasOffDayCity('치첸이사 Chichen Itza', 'chichen itza mexico pyramid')).toBe(false)
    expect(photoMetaHasOffDayCity('멕시코시티 · 테오티와칸 Teotihuacan pyramids Mexico ancient ruins', 'teotihuacan mexico aztec pyramids')).toBe(false)
  })

  it('리마 · 테오티와칸 일차는 테오티우아칸 검색어를 만들지 않는다', () => {
    const r = buildPixabaySlotQueries(tourRows[3]!, { destinationText: '중남미', maxDay: 20, allRows: tourRows })
    expect(r.queries.every((q) => !/teotihuacan/i.test(q.q) && !/teotihuacan/i.test(q.sight))).toBe(true)
  })

  it('멕시코시티 일차의 이과수 검색어, 쿠스코 일차의 산티아고 검색어를 버린다', () => {
    const d1 = buildPixabaySlotQueries(tourRows[0]!, { destinationText: '중남미', maxDay: 20, allRows: tourRows })
    expect(d1.queries.every((q) => !/iguazu/i.test(q.q) && !/iguazu/i.test(q.sight))).toBe(true)
    const d5 = buildPixabaySlotQueries(tourRows[4]!, { destinationText: '중남미', maxDay: 20, allRows: tourRows })
    expect(d5.queries.every((q) => !/santiago/i.test(q.q) && !/santiago/i.test(q.sight))).toBe(true)
  })

  it('슬롯 글에 테오티와칸이 있어도 리마 일차에서는 그 사진을 고르지 않는다', () => {
    const q = { q: 'Teotihuacan pyramids ancient ruins', sight: 'Teotihuacan pyramids Mexico ancient ruins', cityTerms: [] }
    const r = pickPixabayForSlotQuery([teo], q, {
      productId: 'cmx6ob2ud1ylyrparydw4t8fr',
      slotText: '리마 · 테오티와칸 리마 - 테오티와칸 중남미',
      primaryPlace: '리마',
    })
    expect(r.pick).toBeNull()
    expect(r.rejected.country_mismatch).toBeGreaterThan(0)
  })

  it('한 상품 안 같은 Pixabay 원본은 둘째 칸에서 거절한다', () => {
    const q = { q: 'City Zocalo cathedral square', sight: 'Mexico City Zocalo cathedral square', cityTerms: [] }
    const first = pickPixabayForSlotQuery([atl], q, { productId: 'p', slotText: '멕시코시티', primaryPlace: '멕시코시티' })
    // 아틀리스코는 도시 불일치로 이미 거절될 수 있다. 중복만 따로 보려면 치첸 사진을 두 번.
    const chiQ = { q: 'Chichen Itza', sight: 'Chichen Itza', cityTerms: [] }
    const ok = pickPixabayForSlotQuery([chi], chiQ, { productId: 'p', slotText: '치첸이사', primaryPlace: '치첸이사' })
    expect(ok.pick?.id).toBe('pb-1025099')
    const dup = pickPixabayForSlotQuery([chi], chiQ, {
      productId: 'p',
      slotText: '치첸이사',
      primaryPlace: '치첸이사',
      usedSourceIds: collectUsedPixabaySourceIds([
        { imageSource: { externalId: 'pb-1025099', originalLink: chi.originalLink } },
      ]),
    })
    expect(dup.pick).toBeNull()
    expect(dup.rejected.duplicate_source).toBe(1)
    expect(normalizePixabaySourceId('https://pixabay.com/photos/mexico-to-travel-puebla-atlixco-4181231/')).toBe('pb-4181231')
    expect(first.pick).toBeNull()
    expect(first.rejected.off_day_city).toBeGreaterThan(0)
  })
})
