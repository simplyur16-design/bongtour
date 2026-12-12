import { describe, expect, it } from 'vitest'
import { departureAirportDisplay } from '@/lib/similar-itinerary-airport-label'
import { selectVisibleCompareRows } from '@/lib/similar-itinerary-compare-visible'

describe('departureAirportDisplay — 저장된 칸 그대로, 모르면 정보 없음(인천으로 짐작하지 않음)', () => {
  it('지방출발 태그', () => expect(departureAirportDisplay({ localDepartureTag: ['busan'] })).toBe('부산(김해)'))
  it('공항 라벨', () => expect(departureAirportDisplay({ departureAirportLabel: 'incheon' })).toBe('인천'))
  it('출발일 행이 여러 공항이면 모두', () => expect(departureAirportDisplay({ departureAirports: ['incheon', 'busan'] })).toBe('인천·부산(김해)'))
  it('아무 칸도 없으면 정보 없음', () => expect(departureAirportDisplay({})).toBe('정보 없음'))
})

describe('selectVisibleCompareRows rowKey', () => {
  const mk = (id: string, airport: string, krw: number) => ({ id, slug: id, supplierKey: 'hanatour', supplierLabel: '하나투어', weekAdultKrw: krw, airport })
  it('기본은 공급사당 1줄', () => {
    expect(selectVisibleCompareRows([mk('a', '인천', 2), mk('b', '부산', 1)]).map((r) => r.id)).toEqual(['b'])
  })
  it('rowKey 로 공급사+출발공항당 1줄', () => {
    const out = selectVisibleCompareRows([mk('a', '인천', 2), mk('b', '부산', 1), mk('c', '인천', 3)], { rowKey: (r) => r.supplierKey + '|' + r.airport })
    expect(out.map((r) => r.id).sort()).toEqual(['a', 'b'])
  })
})
