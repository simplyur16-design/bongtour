import { describe, expect, it } from 'vitest'
import { hkMacauPlan } from '@/lib/fix-all-1212'

const sch = (...r: string[]) => r.map((routeText, i) => ({ day: i + 1, routeText, title: '' }))
const P = (countryKey: string, schedule: unknown) => ({ countryKey, title: '홍콩/마카오 4일', schedule, itineraryDays: [], cityKey: null }) as never

describe('홍콩·마카오·중국 본토는 따로 — 섞이면 일정 원문에서 가장 많이 묵는 곳', () => {
  it('홍콩 2박·마카오 1박인데 저장이 마카오면 홍콩', () => {
    const h = hkMacauPlan(P('macau', sch('인천 - 홍콩', '홍콩 - 마카오', '마카오 - 홍콩', '홍콩 - 인천')))
    expect(h?.decided).toBe(true)
    expect(h?.best).toBe('hong-kong')
    expect(h?.nights).toEqual({ 'hong-kong': 2, macau: 1 })
    expect(h?.mixed).toBe(true)
  })
  it('마카오 3박 상품은 마카오 그대로', () => {
    const h = hkMacauPlan(P('macau', sch('인천 - 마카오', '마카오', '마카오', '마카오 - 인천')))
    expect(h?.best).toBe('macau')
    expect(h?.best).toBe(h?.stored)
  })
  it('묵는 곳을 모르는 날이 판정을 뒤집을 수 있으면 정하지 않는다', () => {
    const h = hkMacauPlan(P('china', sch('인천 - 출발', '이동', '마카오', '마카오 - 인천')))
    expect(h?.decided).toBe(false)
  })
  it('홍콩·마카오가 일정에 없으면 판정 안 함', () => {
    expect(hkMacauPlan(P('japan', sch('인천 - 오사카', '오사카', '오사카 - 인천')))).toBeNull()
  })
})
