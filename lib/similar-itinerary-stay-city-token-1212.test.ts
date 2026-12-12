/**
 * 머무는 도시 토큰 — 2026-12-12 사장님 승인 「장소 사전도 고쳐서」.
 * 실제 저장 일정 글자(2026-12-12 DB 읽기): pkg-yb-0180·pkg-hn-0375·pkg-hn-0374·한진 클락(cmwhteiz…).
 */
import { describe, expect, it } from 'vitest'
import { deriveStayCitySequence } from '@/lib/similar-itinerary-group-criteria'
import {
  compareHomeTabOfDestination,
  resolveComparePlaceClusterFromHay,
  resolveStayCityClusterFromToken,
} from '@/lib/similar-itinerary-compare-cluster'

const row = (day: number, routeText: string, cities: string[] | null = null) => ({ day, routeText, cities })

describe('머무는 도시 토큰 — 도시가 아닌 말은 도시로 받지 않음', () => {
  it('활동어(테마 탭 leaf) 다이빙은 도시가 아니다 — 같은 토큰의 도시는 그대로', () => {
    expect(resolveStayCityClusterFromToken('체험 다이빙')).toBeNull()
    expect(resolveStayCityClusterFromToken('[선택관광] 체험 다이빙 · 어메이징쇼')).toBeNull()
    expect(resolveStayCityClusterFromToken('보홀 다이빙 포인트맵')?.label).toBe('보홀')
  })

  it('「리틀 ○○」 명소 별명은 그 도시가 아니다', () => {
    expect(resolveStayCityClusterFromToken('시라오 가든(리틀 암스테르담)')).toBeNull()
    expect(resolveStayCityClusterFromToken('little amsterdam')).toBeNull()
    expect(resolveStayCityClusterFromToken('암스테르담')?.label).toBe('네덜란드')
  })

  it('상품 권역 밖 도시(필리핀 상품의 Perth)는 받지 않고, 권역을 모르면 거르지 않는다', () => {
    const sea = compareHomeTabOfDestination('필리핀')
    expect(sea).toBe('southeast-asia')
    expect(compareHomeTabOfDestination('세부')).toBe('southeast-asia')
    expect(resolveStayCityClusterFromToken('Perth Kings Park skyline', sea)).toBeNull()
    expect(resolveStayCityClusterFromToken('클락', sea)?.label).toBe('클락')
    expect(resolveStayCityClusterFromToken('Perth Kings Park skyline', null)?.label).toBe('호주/뉴질랜드')
    expect(compareHomeTabOfDestination('')).toBeNull()
    expect(compareHomeTabOfDestination('다이빙')).toBeNull()
  })

  it('목적지·제목 비교용 resolveComparePlaceClusterFromHay 는 바뀌지 않음(테마 상품 비교 유지)', () => {
    expect(resolveComparePlaceClusterFromHay('다이빙')?.label).toBe('다이빙')
    expect(resolveComparePlaceClusterFromHay('퍼스')?.label).toBe('호주/뉴질랜드')
  })

  it('실제 일정: 보라카이 2일차 「보라카이 - 체험 다이빙 - 휴먼드론」 → 보라카이', () => {
    const s = deriveStayCitySequence({
      destinationHay: '보라카이 · 보라카이',
      scheduleRows: [row(1, '인천 - 칼리보 - 보라카이 - 디몰'), row(2, '보라카이 - 체험 다이빙 - 휴먼드론'), row(3, '보라카이 - 아일랜드 호핑투어'), row(4, '보라카이 - 칼리보 - 인천')],
    })
    expect(s.seq).toEqual(['보라카이'])
    expect(s.resolvedRatio).toBe(1)
  })

  it('실제 일정: 세부 4일차 「시라오 가든(리틀 암스테르담)」 → 일차 도시 칸의 세부', () => {
    const s = deriveStayCitySequence({
      destinationHay: '세부 · 세부',
      scheduleRows: [row(1, '세부'), row(4, '만타유판 폭포 - 레아 신전 - 시라오 가든(리틀 암스테르담) - 탑스 힐')],
      itineraryDays: [{ day: 4, city: '모알보알 - 세부' }],
      tripDays: 4,
    })
    expect(s.seq).toEqual(['세부'])
  })

  it('실제 일정: 한진 클락 1·5일차 「Perth Kings Park skyline」 → 호주로 잡지 않음', () => {
    const s = deriveStayCitySequence({
      destinationHay: '필리핀 · 필리핀',
      scheduleRows: [row(1, 'Perth Kings Park skyline', []), row(2, '클락', ['클락']), row(3, '클락', ['클락']), row(4, '클락', ['클락']), row(5, 'Perth Kings Park skyline', [])],
    })
    expect(s.seq).toEqual(['클락'])
  })
})
