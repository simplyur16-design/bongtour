import { describe, expect, it } from 'vitest'
import { hasValue, reasonOf } from '../common/spec'
import { deriveKyowontourDayStay, dictCityOf, moveArrivalCity } from './day-stay'

describe('교원 일차 도시 — 이동 도착 도시·나라명 금지 (ESP513 2·4일차 사례)', () => {
  it("'포르투갈 제 2의 도시 『포르투』로 이동' → 포르투(나라명 포르투갈 아님)", () => {
    expect(moveArrivalCity('포르투갈 제 2의 도시 『포르투』로 이동 [약 5시간 30분 소요]')).toBe('포르투')
  })
  it("'아부다비 공항으로 이동' → 거점 이동이라 도시 아님(null)", () => {
    expect(moveArrivalCity('아부다비 공항으로 이동 [약 1시간 30분 소요]')).toBeNull()
  })
  it("'A > B로 이동' 은 도착 B, 출발 A 가 아니다 (원문은 &gt; 엔티티)", () => {
    expect(moveArrivalCity('하롱베이 &gt; 하노이로 이동 (약 3시간 30분)')).toBe('하노이')
  })
  it("'인천공항에서 두바이로 이동' → 출발 공항 말고 도착 두바이", () => {
    expect(moveArrivalCity('인천공항에서 두바이로 이동')).toBe('두바이')
  })
  it('나라명만 있으면 도시 없음', () => {
    expect(dictCityOf('포르투갈')).toBeNull()
    expect(dictCityOf('스페인의 고도')).toBeNull()
  })
  it('호텔 행 도시가 이동 도착보다 먼저(숙박 도시 우선)', () => {
    const s = deriveKyowontourDayStay(
      [
        { day: 3, step: 1, type: '직접입력', nameKo: '톨레도로 이동', address: null },
        { day: 3, step: 2, type: '호텔', nameKo: '더 펄 호이안 리조트', address: null },
      ],
      3,
    )
    expect(hasValue(s.city) && s.city.value).toBe('호이안')
  })
  it('도시 단서가 없으면 전날을 이어받지 않고 NOT_IN_RAW', () => {
    const s = deriveKyowontourDayStay([{ day: 12, step: 1, type: '직접입력', nameKo: '인천 국제공항 도착', address: null }], 12)
    expect(reasonOf(s.city)).toBe('NOT_IN_RAW')
  })
})
