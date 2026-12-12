import { describe, expect, it } from 'vitest'
import { attachPoolPhotosToEntries, buildOverseasCountryCityNightsView, buildOverseasListEntries, type OverseasListEntry, type OverseasListProductRow } from '@/lib/overseas-country-city-nights-list'

const PP = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/'
const row = (id: string, o: Partial<OverseasListProductRow>): OverseasListProductRow => ({ id, slug: id, title: id, duration: null, tripNights: null, tripDays: null, listingKind: 'travel', productType: 'travel', originSource: 'hanatour', primaryDestination: null, destination: null, cityKey: null, countryKey: null, scheduleDayCount: null, ...o })
const ROCK = 'https://www.pexels.com/photo/brown-rock-formation-above-body-of-water-1717863/'

describe('미야코지마 버섯바위(봉실장 12/12 23:55): 출처 있는 상품 사진을 카탈로그 대표 주소보다 먼저 본다', () => {
  it('같은 주소의 카탈로그 대표(출처 없음)가 있어도 원본 제목 검사가 돌아 다른 곳 사진은 대표사진이 아니다', () => {
    const url = PP + 'Miyakojima_Pexels__rocktest1.webp'
    const rows = [row('m', { title: '미야코지마 3박4일', duration: '3박 4일', tripNights: 3, tripDays: 4, primaryDestination: '미야코지마', countryKey: 'japan', photos: [{ url, meta: null, source: ROCK }] } as never)]
    const cat = [{ id: 'm', title: '미야코지마 3박4일', originSource: 'hanatour', duration: '3박 4일', effectivePricePerPersonKrw: 1, browseCountry: '일본', coverImageUrl: url }]
    const cards = buildOverseasCountryCityNightsView(cat, buildOverseasListEntries(rows)).flatMap((b) => b.cards)
    const c = cards.find((x) => x.city === '미야코지마')
    expect(c).toBeTruthy()
    expect(c!.coverUrl).not.toBe(url)
  })
  it('원본 제목이 미야코지마를 말하는 사진은 그대로 대표사진', () => {
    const url = PP + 'Miyakojima_Pixabay__beachtest1.webp'
    const src = 'https://pixabay.com/photos/miyakojima-beach-sea-123456/'
    const rows = [row('m', { title: '미야코지마 3박4일', duration: '3박 4일', tripNights: 3, tripDays: 4, primaryDestination: '미야코지마', countryKey: 'japan', photos: [{ url, meta: null, source: src }] } as never)]
    const cat = [{ id: 'm', title: '미야코지마 3박4일', originSource: 'hanatour', duration: '3박 4일', effectivePricePerPersonKrw: 1, browseCountry: '일본', coverImageUrl: url }]
    const c = buildOverseasCountryCityNightsView(cat, buildOverseasListEntries(rows)).flatMap((b) => b.cards).find((x) => x.city === '미야코지마')
    expect(c!.coverUrl).toBe(url)
  })
})

describe('attachPoolPhotosToEntries — 저장 사진 ① (사진 없는 항목만)', () => {
  const entry = (city: string, photos?: OverseasListEntry['photos']) => ({ productId: city, city, photos } as unknown as OverseasListEntry)
  it('카드 도시와 맞는 것만, Gemini·원본 주소 없음·내용 불일치 목록·같은 주소·같은 내용 지문은 빼고 최대 3장', () => {
    const e = entry('미야코지마')
    const good = (n: string, hash: string) => ({ url: PP + 'Miyakojima_Pixabay__' + n + '.webp', meta: null, source: 'https://pixabay.com/photos/miyakojima-island-beach-' + n + '00001/', hash })
    const pool = [
      { url: PP + 'Miyakojima_Gemini__g1.webp', meta: null, source: 'https://pixabay.com/photos/miyakojima-beach-100001/' },
      { url: PP + 'Miyakojima_Pixabay__nosrc.webp', meta: null, source: null },
      { url: PP + 'Miyakojima_Pexels__1717863.webp', meta: null, source: 'https://pixabay.com/photos/miyakojima-rock-100002/' },
      { url: PP + 'Prague_Pixabay__p1.webp', meta: null, source: 'https://pixabay.com/photos/prague-old-town-100003/' },
      { url: PP + 'Miyakojima_Pixabay__rock2.webp', meta: null, source: ROCK },
      good('a', 'ffffffff00000000'),
      good('a', 'ffffffff00000000'),
      good('b', 'ffffffff00000001'),
      good('c', '0000ffff0000ffff'),
      good('d', '00ff00ff00ff00ff'),
      good('e', 'f0f0f0f0f0f0f0f0'),
    ]
    const n = attachPoolPhotosToEntries([e], pool)
    expect(n).toBe(1)
    expect(e.photos!.map((p) => p.url)).toEqual([good('a', '').url, good('c', '').url, good('d', '').url])
  })
  it('이미 사진이 있는 항목·도시 없는 항목은 건드리지 않는다', () => {
    const has = entry('미야코지마', [{ url: PP + 'x.webp', meta: null }])
    const none = { productId: 'n', city: null } as unknown as OverseasListEntry
    expect(attachPoolPhotosToEntries([has, none], [{ url: PP + 'Miyakojima_Pixabay__z.webp', meta: null, source: 'https://pixabay.com/photos/miyakojima-sea-100009/' }])).toBe(0)
    expect(has.photos!.length).toBe(1)
  })
})
