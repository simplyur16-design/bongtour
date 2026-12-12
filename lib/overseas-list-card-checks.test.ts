import { describe, expect, it } from 'vitest'
import { auditOverseasListCards, cardCityCountryLabel, cardSubtitleOf, photoMatchesCardCity } from '@/lib/overseas-list-card-checks'
import { buildOverseasCountryCityNightsView, buildOverseasListEntries, type OverseasListProductRow } from '@/lib/overseas-country-city-nights-list'

const PP = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/'
const row = (id: string, o: Partial<OverseasListProductRow>): OverseasListProductRow => ({ id, slug: id, title: id, duration: null, tripNights: null, tripDays: null, listingKind: 'travel', productType: 'travel', originSource: 'hanatour', primaryDestination: null, destination: null, cityKey: null, countryKey: null, scheduleDayCount: null, ...o })

describe('목록 카드 공통 검사 3가지 (12/12 20:29)', () => {
  it('사진 장소: 첫 한글 낱말이 홍콩인 「홍콩_마카오_피크트램」은 마카오 카드 사진이 아니다', () => {
    const u = PP + encodeURIComponent('홍콩_마카오_피크트램_Tsim_Sha_Tsui_pexels__mqtdoy67.webp')
    expect(photoMatchesCardCity(u, '마카오')).toBe(false)
    // 12/12 21:43 규칙: 첫 낱말(받아 온 상품 도시)은 증거가 아니고, 검색어에 다른 도시(마카오)가 있으면 홍콩 카드에도 쓰지 않는다
    expect(photoMatchesCardCity(u, '홍콩')).toBe(false)
    expect(photoMatchesCardCity(PP + encodeURIComponent('홍콩_Tsim_Sha_Tsui_Hong_Kong_pexels__1.webp'), '홍콩')).toBe(true)
  })
  it('사진 장소: 로마자 도시 이름이 맞아야 — 니가타 O, 치앙마이 카드에 리가 사진 X, 샤먼 카드에 Guangzhou 사진 X', () => {
    expect(photoMatchesCardCity(PP + 'Niigata_Pexels__30590866.webp', '니가타')).toBe(true)
    expect(photoMatchesCardCity(PP + 'Riga_House_of_the_Blackheads_Pexels__1.webp', '치앙마이')).toBe(false)
    expect(photoMatchesCardCity(PP + encodeURIComponent('샤먼_Guangzhou_Pexels__mvwqmga8.webp'), '샤먼')).toBe(false)
    expect(photoMatchesCardCity(PP + 'Zhangye_Danxia_Pexels__27170287.webp', '내몽골')).toBe(false)
  })
  it('카드 도시 나라: 리가는 라트비아, 빌니우스는 리투아니아(북유럽 블록 아님)', () => {
    expect(cardCityCountryLabel('리가')).toBe('라트비아')
    expect(cardCityCountryLabel('빌니우스')).toBe('리투아니아')
  })
  it('작은 글씨: 박을 아는 카드는 없음, 모르면 카드 도시 + 일수', () => {
    expect(cardSubtitleOf('홍콩', '2박3일', 3)).toBeNull()
    expect(cardSubtitleOf('코펜하겐', '', 11)).toBe('코펜하겐 11일')
  })
  it('목록 경로: 묶음 이름 블록의 리가 카드는 라트비아 블록, 작은 글씨는 상품 제목이 아님, 대표사진은 카드 도시 사진만·중복 없음, 검사 0', () => {
    const rows = [
      row('a', { title: '덴마크 12일', duration: '9박 12일', tripNights: 9, tripDays: 12, primaryDestination: '리가', countryKey: 'nordic-baltic' }),
      row('b', { title: '마카오 2박 3일', duration: '2박 3일', tripNights: 2, tripDays: 3, primaryDestination: '홍콩', countryKey: 'hong-kong' }),
      row('c', { title: '마카오 3박 4일', duration: '3박 4일', tripNights: 3, tripDays: 4, primaryDestination: '마카오', countryKey: 'macau' }),
    ]
    const cat = [
      { id: 'a', title: '덴마크 12일', originSource: 'hanatour', duration: '9박 12일', effectivePricePerPersonKrw: 1, browseCountry: '북유럽', coverImageUrl: PP + 'Copenhagen_Nyhavn_Pexels__1.webp' },
      { id: 'b', title: '마카오 2박 3일', originSource: 'hanatour', duration: '2박 3일', effectivePricePerPersonKrw: 1, browseCountry: '홍콩', coverImageUrl: PP + 'Hong_Kong_Victoria_Peak_Pexels__1.webp' },
      { id: 'c', title: '마카오 3박 4일', originSource: 'hanatour', duration: '3박 4일', effectivePricePerPersonKrw: 1, browseCountry: '마카오', coverImageUrl: PP + encodeURIComponent('홍콩_마카오_피크트램_Tsim_Sha_Tsui_pexels__2.webp') },
    ]
    const blocks = buildOverseasCountryCityNightsView(cat, buildOverseasListEntries(rows))
    const by = Object.fromEntries(blocks.map((b) => [b.country, b.cards]))
    // 카드 도시가 리가로 정해지면 북유럽(묶음 이름) 블록이 아니라 라트비아 블록
    const riga = blocks.find((b) => b.cards.some((c) => c.city === '리가'))
    if (riga) expect(riga.country).toBe('라트비아')
    expect(by['홍콩']?.[0]?.title).toBeNull()
    expect(by['마카오']?.[0]?.coverUrl).toBeNull()
    const urls = blocks.flatMap((b) => b.cards.map((c) => c.coverUrl)).filter(Boolean)
    expect(new Set(urls).size).toBe(urls.length)
    const a = auditOverseasListCards(blocks)
    expect([a.subtitleNotCity.length, a.cityNotInBlock.length, a.photoNotCity.length]).toEqual([0, 0, 0])
    expect(a.noPhoto.map((x) => x.label)).toEqual(expect.arrayContaining(['마카오 3박4일']))
  })
})
