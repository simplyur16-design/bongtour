import { describe, expect, it } from 'vitest'
import { isNonCityCardLabel } from '@/lib/similar-itinerary-compare-citykey-group'
import { resolveProductListGroupPlace } from '@/lib/similar-itinerary-compare-product-place'

describe('카드 이름은 도시(나라 이름·여러 곳 이은 이름·도시 미정은 도시 아님)', () => {
  it('도시 아닌 이름', () => {
    expect(isNonCityCardLabel('스위스')).toBe(true)
    expect(isNonCityCardLabel('호주/뉴질랜드')).toBe(true)
    expect(isNonCityCardLabel('산동 · 칭다오 · 연태')).toBe(true)
    expect(isNonCityCardLabel('도시 미정')).toBe(true)
    expect(isNonCityCardLabel('')).toBe(true)
  })
  it('도시 이름(도시 국가 포함)', () => {
    expect(isNonCityCardLabel('오사카')).toBe(false)
    expect(isNonCityCardLabel('싱가포르')).toBe(false)
    expect(isNonCityCardLabel('홍콩')).toBe(false)
  })
  it('도시 cityKey 가 있으면 나라 단위 leaf 보다 cityKey 도시로 묶는다', () => {
    const g = resolveProductListGroupPlace({ primaryDestination: '일본', destination: '일본', title: '일본 일주 5일', cityKey: 'osaka' } as never)
    expect(g?.label).toBe('오사카')
  })
})
