import { describe, expect, it } from 'vitest'
import { overseasListCountryLabel } from '@/lib/overseas-country-city-nights-list'

const it0 = { id: 'x', title: 't', originSource: 'hanatour', duration: null, effectivePricePerPersonKrw: null }
describe('나라 칸 이름에 여러 곳 이은 칸 이름을 쓰지 않는다(12/12 규칙 3)', () => {
  it('산동 · 칭다오 · … 는 중국', () => {
    expect(overseasListCountryLabel({ ...it0, browseCountry: null, countryRowLabel: '산동 · 칭다오 · 연태 · 제남 · 위해', primaryDestination: null })).toBe('중국')
  })
  it('저장 나라가 있으면 그 나라', () => {
    expect(overseasListCountryLabel({ ...it0, browseCountry: '태국', countryRowLabel: '시즈오카 · 이즈(아타미)' })).toBe('태국')
  })
  it('한 곳짜리 칸 이름은 그대로', () => {
    expect(overseasListCountryLabel({ ...it0, browseCountry: null, countryRowLabel: '대만' })).toBe('대만')
  })
})
