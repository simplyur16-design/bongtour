import { describe, expect, it } from 'vitest'
import { isAiPhotoUrl, photoPlaceVerdict } from '@/lib/overseas-list-card-checks'
import { storedPhotosOfProduct } from '@/lib/overseas-list-photos'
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

describe('AI·Gemini 사진 금지(봉실장 12/13 01:1x, 사장님 21:08) — 모든 후보 경로 공통', () => {
  const G1 = PP + encodeURIComponent('연태_연태_3_Gemini__mvykoxqs.webp')
  const G2 = PP + encodeURIComponent('마나도_마나도_2_Gemini__mvzc94rq.webp')
  it('파일 이름: 연태·마나도 Gemini 사진은 AI 사진, 도시 이름이 맞아도 장소 검사에서 aiPhoto', () => {
    expect(isAiPhotoUrl(G1)).toBe(true)
    expect(isAiPhotoUrl(G2)).toBe(true)
    expect(photoPlaceVerdict(G1, '연태')).toEqual({ ok: false, why: 'aiPhoto' })
    expect(photoPlaceVerdict(G2, '마나도', null, null)).toEqual({ ok: false, why: 'aiPhoto' })
    expect(isAiPhotoUrl(PP + 'Okinawa_Kokusai_PhotoPool__mwq4bguo.webp')).toBe(false)
    expect(isAiPhotoUrl(PP + 'Pattaya_Pexels__mpv22ai2.webp')).toBe(false)
  })
  it('저장 출처 기록: 파일 이름에 Gemini 가 없어도 bgImageSource·일차 imageSource.source·imageCandidateOrigin 에 AI 표시가 있으면 ai', () => {
    const f = PP + 'Pattaya_Pexels__rec1.webp'
    const sched = JSON.stringify([
      { imageUrl: f, imageSource: { source: 'Gemini', photographer: null } },
      { imageUrl: PP + 'Pattaya_Pexels__rec2.webp', imageCandidateOrigin: 'hero-gemini' },
      { imageUrl: PP + 'Pattaya_Pexels__rec3.webp', imageSource: { source: 'gemini_manual' } },
      { imageUrl: PP + 'Pattaya_Pexels__ok4.webp', imageSource: { source: 'Pexels', photographer: 'Pexels' }, imageCandidateOrigin: 'itinerary_hero' },
    ])
    const ph = storedPhotosOfProduct({ bgImageUrl: PP + 'Pattaya_Pexels__bg1.webp', bgImageSource: 'gemini_auto', schedule: sched })
    expect(ph.map((p) => !!p.ai)).toEqual([true, true, true, true, false])
    expect(storedPhotosOfProduct({ bgImageUrl: PP + 'Pattaya_Pexels__bg2.webp', bgImageSourceType: 'ai-generated', schedule: null })[0]!.ai).toBe(true)
    expect(storedPhotosOfProduct({ bgImageUrl: PP + 'Pattaya_Pexels__bg3.webp', bgImageSource: 'pexels', schedule: null })[0]!.ai).toBeUndefined()
  })
  it('목록 경로: 기록에만 AI 표시가 있는 상품 사진은 대표사진이 아니고, 같은 주소의 카탈로그 대표로도 안 들어오며, 파일 이름이 Gemini 인 카탈로그 대표도 아님', () => {
    const url = PP + 'Pattaya_Pexels__hero1.webp'
    const src = 'https://pixabay.com/photos/pattaya-beach-sea-123456/'
    const rows = [row('p', { title: '파타야 3박5일', duration: '3박 5일', tripNights: 3, tripDays: 5, primaryDestination: '파타야', countryKey: 'thailand', photos: [{ url, meta: null, source: src, ai: true }] } as never)]
    const g = PP + encodeURIComponent('연태_연태_3_Gemini__mvykoxqs.webp')
    const cat = [
      { id: 'p', title: '파타야 3박5일', originSource: 'hanatour', duration: '3박 5일', effectivePricePerPersonKrw: 1, browseCountry: '태국', coverImageUrl: url },
      { id: 'y', title: '연태 2박3일', originSource: 'hanatour', duration: '2박 3일', effectivePricePerPersonKrw: 1, browseCountry: '중국', coverImageUrl: g },
    ]
    const entries = buildOverseasListEntries([...rows, row('y', { title: '연태 2박3일', duration: '2박 3일', tripNights: 2, tripDays: 3, primaryDestination: '연태', countryKey: 'china' })])
    const cards = buildOverseasCountryCityNightsView(cat, entries).flatMap((b) => b.cards)
    expect(cards.find((c) => c.city === '파타야')!.coverUrl).toBeNull()
    expect(cards.find((c) => c.city === '연태')!.coverUrl).toBeNull()
  })
  it('저장 사진 붙이기: ai 표시·Gemini 이름 사진은 원본 주소가 있어도 안 붙는다', () => {
    const e = { id: 'x', city: '미야코지마' } as unknown as OverseasListEntry
    const n = attachPoolPhotosToEntries([e], [
      { url: PP + 'Miyakojima_Pixabay__a1.webp', meta: null, source: 'https://pixabay.com/photos/miyakojima-beach-100001/', ai: true },
      { url: PP + 'Miyakojima_Gemini__a2.webp', meta: null, source: 'https://pixabay.com/photos/miyakojima-beach-100002/' },
    ])
    expect(n).toBe(0)
  })
})
