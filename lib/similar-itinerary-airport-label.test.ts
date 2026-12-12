import { describe, expect, it } from 'vitest'
import { departureAirportDisplay } from '@/lib/similar-itinerary-airport-label'

describe('departureAirportDisplay — 저장된 칸 그대로, 모르면 정보 없음(인천으로 짐작하지 않음)', () => {
  it('지방출발 태그', () => expect(departureAirportDisplay({ localDepartureTag: ['busan'] })).toBe('부산(김해)'))
  it('공항 라벨', () => expect(departureAirportDisplay({ departureAirportLabel: 'incheon' })).toBe('인천'))
  it('출발일 행이 여러 공항이면 모두', () => expect(departureAirportDisplay({ departureAirports: ['incheon', 'busan'] })).toBe('인천·부산(김해)'))
  it('아무 칸도 없으면 정보 없음', () => expect(departureAirportDisplay({})).toBe('정보 없음'))
})

