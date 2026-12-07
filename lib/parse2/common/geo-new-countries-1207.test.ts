/** 사장님 2026-12-07 22:17 승인 — 타히티(프랑스령 폴리네시아)·피지·몰타·루마니아·불가리아·그린란드 추가: 장소 사전·트리 그룹·에어텔 제목 지명·동명 도시 표지 */
import { describe, expect, it } from 'vitest'
import { hasValue } from '@/lib/parse2/common/spec'
import { PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'
import { placeCountryOf } from '@/lib/parse2/common/places'
import { buildRegisterParse2Geo } from '@/lib/register-parse2-geo'
import { groupKeyForMasterCountryTag } from '@/lib/sync-product-country-tags'

const day = (n: number, city: string, spots: string[] = []) => ({ day: n, title: city, routeText: city, description: '', rawDay: { cities: city ? [city] : [], spots, hotels: [], meals: [] } })
const geoOf = (title: string, sch: unknown[], airline = '대한항공') =>
  buildRegisterParse2Geo({ originSource: 'hanjintour', originCode: 'T1', title, airline, duration: null, originUrl: null, schedule: sch })
const countryKeys = (g: ReturnType<typeof geoOf>) => (hasValue(g.countries) ? g.countries.value.map((c) => c.key) : [])

describe('새 나라 장소 사전', () => {
  it('나라 한글명(타히티는 기존 표기 규칙대로 프랑스령 폴리네시아)', () => {
    expect(PLACE_DICT_COUNTRIES['french-polynesia']).toBe('프랑스령 폴리네시아')
    expect(PLACE_DICT_COUNTRIES.fiji).toBe('피지')
    expect(PLACE_DICT_COUNTRIES.malta).toBe('몰타')
    expect(PLACE_DICT_COUNTRIES.romania).toBe('루마니아')
    expect(PLACE_DICT_COUNTRIES.bulgaria).toBe('불가리아')
    expect(PLACE_DICT_COUNTRIES.greenland).toBe('그린란드')
  })
  it('도시·명소 → 나라, 쿠크 제도는 승인 밖이라 사전에 없다', () => {
    for (const [c, k] of [['보라보라', 'french-polynesia'], ['파페에테', 'french-polynesia'], ['난디', 'fiji'], ['발레타', 'malta'], ['임디나', 'malta'], ['부쿠레슈티', 'romania'], ['소피아', 'bulgaria'], ['일룰리삿', 'greenland']] as const)
      expect(placeCountryOf(c), c).toBe(k)
    expect(placeCountryOf('라로통가')).toBeNull()
    expect(Object.keys(PLACE_DICT_COUNTRIES)).not.toContain('cook-islands')
  })
  it('트리 그룹: 유럽 5개국+발트 3국은 europe-me-africa, 타히티·피지는 guam-au-nz', () => {
    for (const k of ['lithuania', 'latvia', 'estonia', 'malta', 'romania', 'bulgaria', 'greenland']) expect(groupKeyForMasterCountryTag(k), k).toBe('europe-me-africa')
    for (const k of ['french-polynesia', 'fiji']) expect(groupKeyForMasterCountryTag(k), k).toBe('guam-au-nz')
  })
})

describe('일정에서 새 나라 읽기', () => {
  it('타히티/파페에테·보라보라 일정은 프랑스령 폴리네시아 1개국(쿠크 제도 라로통가는 세지 않는다)', () => {
    const g = geoOf('타히티, 쿡제도 크루즈 12일', [day(1, '인천'), day(2, '타히티/파페에테'), day(3, '모레아'), day(4, '라로통가'), day(5, '보라보라'), day(6, '타히티/파페에테'), day(7, '인천')])
    expect(countryKeys(g)).toEqual(['french-polynesia'])
  })
  it('난디 일정은 피지', () => {
    expect(countryKeys(geoOf('피지 8일', [day(1, '인천'), day(2, '난디', ['소피텔 리조트']), day(3, '난디', ['난디 재래시장']), day(4, '난디'), day(5, '인천')]))).toEqual(['fiji'])
  })
  it('시칠리아+몰타: 발레타·임디나가 몰타로 읽힌다', () => {
    const g = geoOf('시칠리아 몰타 9일', [day(1, '인천'), day(2, '팔레르모'), day(3, '시라쿠사'), day(4, '발레타', ['임디나']), day(5, '발레타'), day(6, '인천')])
    expect(countryKeys(g)).toContain('malta')
    expect(countryKeys(g)).toContain('italy')
  })
  it('시드니+피지: 시드니 일차의 블루마운틴·본다이비치가 호주 표지라 호주가 빠지지 않는다', () => {
    const g = geoOf('시드니 피지 8일', [day(1, '시드니'), day(2, '시드니', ['블루마운틴']), day(3, '시드니', ['본다이비치']), day(4, ''), day(5, '난디'), day(6, '난디'), day(7, '난디')])
    expect(countryKeys(g).sort()).toEqual(['australia', 'fiji'])
  })
})

describe('에어텔(항공+호텔 자유여행): 일정에 방문지가 없으면 제목의 사전 도시로 나라를 읽는다', () => {
  const air = (title: string) => geoOf(title, [{ day: 1, title: '1일차', routeText: title, description: '' }, { day: 2, title: '전일 자유일정', routeText: '전일 자유일정', description: '' }, { day: 3, title: '전일 자유일정', routeText: '전일 자유일정', description: '' }, { day: 4, title: '체크아웃', routeText: title, description: '' }], '진에어')
  it('이시가키 에어텔 → 일본·자유여행', () => {
    const g = air('이시가키 에어텔 4일 ＃클럽메드 카비라')
    expect(countryKeys(g)).toEqual(['japan'])
    expect(hasValue(g.listingKind) && g.listingKind.value).toBe('air_hotel_free')
    expect(hasValue(g.overseas) && g.overseas.value).toBe(true)
  })
  it('지명이 제목에도 없으면 만들지 않는다', () => {
    expect(countryKeys(air('클럽메드 올인클루시브 4일'))).toEqual([])
  })
  it('패키지(자유일 없음)는 제목 지명을 읽지 않는다 — 일정에서 못 읽으면 비워 둔다', () => {
    const g = geoOf('이시가키 5일', [{ day: 1, title: '인천 출발', routeText: '인천', description: '' }, { day: 2, title: '관광', routeText: '관광', description: '' }])
    expect(countryKeys(g)).toEqual([])
  })
})
