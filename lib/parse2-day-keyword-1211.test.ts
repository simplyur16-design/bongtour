/**
 * 2026-12-11 ④: 일차 키워드 출처 = 새 파서 일차별 장소(사전 영어 이름). 검사는 그대로 쓰고 완화하지 않는다.
 */
import { describe, expect, it } from 'vitest'
import { applyParse2PlaceKeywords, parse2DayKeywordCandidates } from '@/lib/parse2-day-keyword-1211'
import { val, why } from '@/lib/parse2/common/spec'

const S = { raw: 't' }
const place = (name: string, city: string, country = 'france') => ({ name: val(name, S), city: val(city, S), country: val(country, S) })

describe('parse2DayKeywordCandidates', () => {
  it('명소 이름을 사전 영어 이름으로, 그다음 그날 도시', () => {
    const c = parse2DayKeywordCandidates({ places: [place('에펠탑', '파리')] })
    expect(c.length).toBeGreaterThan(0)
    expect(c.some((k) => /eiffel/i.test(k))).toBe(true)
    expect(c.some((k) => /paris/i.test(k))).toBe(true)
    expect(c.findIndex((k) => /eiffel/i.test(k))).toBeLessThan(c.findIndex((k) => /^paris/i.test(k)))
  })
  it('장소가 없으면 후보 없음(지어내지 않음)', () => {
    expect(parse2DayKeywordCandidates({ places: [] })).toEqual([])
    expect(parse2DayKeywordCandidates({ places: [{ name: why('NOT_IN_RAW'), city: why('NOT_IN_RAW'), country: why('NOT_IN_RAW') }] })).toEqual([])
  })
})

describe('applyParse2PlaceKeywords', () => {
  const stored = [
    { day: 1, title: '인천 출발 → 파리', routeText: '인천 파리', description: '' },
    { day: 2, title: '파리 시내관광', routeText: '파리 에펠탑 루브르박물관', description: '에펠탑과 루브르박물관을 봅니다.' },
  ]
  const rows = [
    { day: 1, imageKeyword: 'Incheon Airport', imageKeyword2: null },
    { day: 2, imageKeyword: 'Hotel lobby', imageKeyword2: 'Old keyword' },
  ]
  it('그날 검사 사유가 없는 첫 후보를 고르고, 바꾼 날은 imageKeyword2 를 비운다', () => {
    const verify = (rs: typeof rows) => (/hotel/i.test(String(rs[1]!.imageKeyword)) ? ['day2_keyword_lodging_or_non_landmark'] : [])
    const r = applyParse2PlaceKeywords(rows, stored, { countryKey: 'france', productTitle: '파리 5일', verifyIssues: verify })
    expect(r.changedDays).toContain(2)
    expect(r.rows[1]!.imageKeyword).not.toMatch(/hotel/i)
    expect(r.rows[1]!.imageKeyword2).toBeNull()
  })
  it('통과하는 후보가 없어도 검사를 건너뛰지 않는다 — 첫 후보를 넣고 사유는 그대로 남는다', () => {
    const always = () => ['day2_keyword_not_on_own_route']
    const r = applyParse2PlaceKeywords(rows, stored, { countryKey: 'france', productTitle: '파리 5일', verifyIssues: always })
    expect(r.rows[1]!.imageKeyword).toBeTruthy()
    expect(always()).toEqual(['day2_keyword_not_on_own_route'])
  })
  it('새 파서가 장소를 못 읽은 날은 기존 키워드를 둔다', () => {
    const r = applyParse2PlaceKeywords(rows, [{ day: 1, title: null, routeText: null, description: null }] as never, { countryKey: 'france', productTitle: 'x', verifyIssues: () => [] })
    expect(r.rows[1]!.imageKeyword).toBe('Hotel lobby')
    expect(r.changedDays).not.toContain(2)
  })
})
