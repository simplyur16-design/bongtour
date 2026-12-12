/**
 * 사장님 12/12 15:55 「터키 튀르키에 같은나라니까 통일하고 파셔에서 가져올때 튀르키예로해야지」
 * 7곳 공통 등록 경로(planParse2Geo)는 원문·마스터가 '터키'여도 나라 칸을 '튀르키예'로 만든다.
 * REGRESSION-FREEZE[country-name-canonical-1212]
 */
import { describe, expect, it } from 'vitest'
import { buildRegisterParse2Geo, planParse2Geo, type Parse2GeoMaster } from '@/lib/register-parse2-geo'
import { canonicalCountryName } from '@/lib/country-name-canonical-1212'

const sched = (rows: [string, string, string][]) => rows.map(([title, routeText, description], i) => ({ day: i + 1, title, routeText, description }))

describe('나라 이름 터키 → 튀르키예 (7곳 공통 등록 경로)', () => {
  it('canonicalCountryName: 다른 이름만 바꾸고 나머지는 그대로', () => {
    expect(canonicalCountryName('터키')).toBe('튀르키예')
    expect(canonicalCountryName('튀르키예')).toBe('튀르키예')
    expect(canonicalCountryName('일본')).toBe('일본')
    expect(canonicalCountryName('중남미 · 카리브')).toBe('중남미 · 카리브')
    expect(canonicalCountryName(null)).toBe(null)
  })
  for (const src of ['hanatour', 'modetour', 'ybtour', 'verygoodtour', 'kyowontour', 'lottetour', 'hanjintour']) {
    it(src + ': 원문 「터키」·마스터 이름 「터키」여도 Product.country·primaryDestination 은 튀르키예', () => {
      const geo = buildRegisterParse2Geo({
        originSource: src,
        originCode: 'T1',
        title: '터키 일주 8일',
        schedule: sched([
          ['인천 - 이스탄불', '인천 - 이스탄불', '도착'],
          ['이스탄불 관광', '이스탄불', '관광'],
          ['이스탄불 - 인천', '이스탄불 - 인천', '귀국'],
        ]),
      } as never)
      const master: Parse2GeoMaster = {
        countries: new Map([['turkey', { continentKey: 'europe', koreanLabel: '터키' }]]),
        cities: [{ cityKey: 'istanbul', countryKey: 'turkey', koreanLabel: '이스탄불' }],
      }
      const plan = planParse2Geo(geo, master)
      expect(plan.decided).toBe(true)
      expect(plan.product.country).toBe('튀르키예')
      expect(plan.product.primaryDestination).toBe('튀르키예')
      expect(String(plan.product.destination ?? '')).not.toBe('터키')
    })
  }
})
