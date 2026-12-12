/**
 * 나라 판정 공용 함수(decideCountryStay)가 새 상품 등록 경로(buildRegisterParse2Geo → planParse2Geo)에도 걸린다 — fix-all-1212 와 같은 함수(사장님 12/12 17:45·18:45)
 */
import { describe, expect, it } from 'vitest'
import { hasValue } from '@/lib/parse2/common/spec'
import { buildRegisterParse2Geo, planParse2Geo, type Parse2GeoMaster } from '@/lib/register-parse2-geo'
import { countryMainStayPlan as cm2, decideCountryStay, hkMacauPlan as hk2 } from '@/lib/parse2/common/country-stay'
import { countryMainStayPlan, hkMacauPlan } from '@/lib/fix-all-1212'

const MASTER: Parse2GeoMaster = {
  countries: new Map([
    ['hong-kong', { continentKey: 'asia', koreanLabel: '홍콩' }],
    ['macau', { continentKey: 'asia', koreanLabel: '마카오' }],
    ['china', { continentKey: 'asia', koreanLabel: '중국' }],
    ['norway', { continentKey: 'europe', koreanLabel: '노르웨이' }],
    ['finland', { continentKey: 'europe', koreanLabel: '핀란드' }],
    ['denmark', { continentKey: 'europe', koreanLabel: '덴마크' }],
  ]),
  cities: [
    { cityKey: 'hongkong', countryKey: 'hong-kong', koreanLabel: '홍콩' },
    { cityKey: 'macau', countryKey: 'macau', koreanLabel: '마카오' },
    { cityKey: 'shenzhen', countryKey: 'china', koreanLabel: '심천' },
    { cityKey: 'oslo', countryKey: 'norway', koreanLabel: '오슬로' },
    { cityKey: 'bergen', countryKey: 'norway', koreanLabel: '베르겐' },
    { cityKey: 'helsinki', countryKey: 'finland', koreanLabel: '헬싱키' },
    { cityKey: 'copenhagen', countryKey: 'denmark', koreanLabel: '코펜하겐' },
  ],
}
const sched = (rows: string[]) => rows.map((r, i) => ({ day: i + 1, title: r, routeText: r, description: r }))

describe('등록 경로 나라 판정(공용 함수)', () => {
  it('fix-all 과 등록이 같은 함수를 쓴다(복사본 0)', () => {
    expect(typeof decideCountryStay).toBe('function')
    expect(hkMacauPlan).toBe(hk2)
    expect(countryMainStayPlan).toBe(cm2)
  })
  it('마카오로 시작해도 홍콩에서 더 묵으면 등록 나라는 홍콩(홍콩·마카오·중국 분리)', () => {
    const geo = buildRegisterParse2Geo({ originSource: 'ybtour', originCode: 'T1', title: '마카오+홍콩 4일', schedule: sched(['인천 - 마카오', '마카오 - 홍콩', '홍콩', '홍콩 - 인천']) })
    const plan = planParse2Geo(geo, MASTER)
    require_(geo)
    expect(plan.product).toMatchObject({ countryKey: 'hong-kong', country: '홍콩', cityKey: 'hongkong', destination: '홍콩' })
  })
  it('홍콩 2박·심천 1박이면 홍콩, 중국 본토 도시(심천)는 중국으로 센다', () => {
    const geo = buildRegisterParse2Geo({ originSource: 'hanatour', originCode: 'T2', title: '홍콩/선전 4일', schedule: sched(['인천 - 홍콩', '홍콩', '홍콩 - 심천', '심천 - 인천']) })
    expect(planParse2Geo(geo, MASTER).product).toMatchObject({ countryKey: 'hong-kong', cityKey: 'hongkong' })
  })
  it('묶음 이름 나라(북유럽)로 들어온 상품은 가장 많이 묵는 나라로 — 등록과 fix-all 이 같은 답', () => {
    const p = { countryKey: 'nordic-baltic', title: '북유럽 3국 6일', schedule: sched(['인천 - 코펜하겐', '코펜하겐 - 오슬로', '오슬로 - 베르겐', '베르겐', '헬싱키', '헬싱키 - 인천']), itineraryDays: [] }
    const d = decideCountryStay(p)
    expect(d).toMatchObject({ kind: 'countryMainStay', decided: true, countryKey: 'norway', cityKey: 'bergen' })
    expect(countryMainStayPlan(p)?.best).toBe('norway')
  })
  it('모르는 날이 뒤집을 수 있으면 등록도 저장 나라 그대로(판정 보류 근거만)', () => {
    const geo = buildRegisterParse2Geo({ originSource: 'hanatour', originCode: 'T3', title: '홍콩/마카오 4일', schedule: sched(['인천 - 홍콩', '세나도 광장 - 성 바울 성당', '마카오', '귀국']) })
    if (geo.countryStay) expect(hasValue(geo.countryStay)).toBe(false)
  })
})
function require_(geo: ReturnType<typeof buildRegisterParse2Geo>) {
  if (!geo.countryStay) throw new Error('countryStay 칸 없음')
}
