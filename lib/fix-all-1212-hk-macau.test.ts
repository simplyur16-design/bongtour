import { describe, expect, it } from 'vitest'
import { countryMainStayPlan, hkMacauPlan } from '@/lib/fix-all-1212'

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

describe('나라 판정(규칙 2·3) — 저장 나라에서 묵지 않으면 가장 많이 묵는 나라, 실제로 가면 저장 나라 그대로', () => {
  it('말레이시아 저장인데 마나도(인도네시아)만 묵음 → 인도네시아(마지막 날 경유지 쿠알라룸푸르는 방문 아님)', () => {
    const c = countryMainStayPlan({ countryKey: 'malaysia', title: '에어텔 5일', schedule: sch('마나도', '마나도', '마나도', '마나도', '쿠알라룸푸르'), itineraryDays: [] } as never)
    expect(c?.best).toBe('indonesia')
    expect(c?.decided).toBe(true)
  })
  it('스위스 저장·서유럽 3국(제목에 루체른) → 그대로(다나라 상품은 저장 나라)', () => {
    expect(countryMainStayPlan({ countryKey: 'switzerland', title: '서유럽 3개국 10일 #루체른', schedule: sch('인천 - 파리', '파리', '밀라노', '로마', '로마', '귀국'), itineraryDays: [] } as never)).toBeNull()
  })
})
