import { describe, expect, it } from 'vitest'
import { isOneDayLocalTour } from './register-ingest-reject-day-tour'

// 12/12 DB 해외 0박1일 14개 제목 일부(실제 값)와 다일 상품 안의 「1일 자유」 제목
describe('1일 현지 투어 판정(12/12)', () => {
  it('0박1일·당일·1일 투어는 제외 대상', () => {
    expect(isOneDayLocalTour({ title: '교토 1일 버스투어 #오사카출발 #후시미이나리신사', duration: '0박 1일' })).toBe(true)
    expect(isOneDayLocalTour({ title: '[출발확정] 푸꾸옥 1일 입장권 #빈펄 사파리ONLY', duration: '0박 1일' })).toBe(true)
    expect(isOneDayLocalTour({ title: '리장(여강) 1일  #당일투어 호도협 미니트래킹', duration: null })).toBe(false)
    expect(isOneDayLocalTour({ title: '[후쿠오카 출발] 유후인/벳푸/다자이후 규슈 1일 투어 #일일버스투어' })).toBe(true)
    expect(isOneDayLocalTour({ title: '[연합상품]철원 당일 #한탄강물윗길트레킹' })).toBe(true)
    expect(isOneDayLocalTour({ title: 'X', tripNights: 0, tripDays: 1 })).toBe(true)
  })
  it('다일 상품 안의 하루는 1일 투어가 아님', () => {
    expect(isOneDayLocalTour({ title: '[관광+특식+1일 자유+온천/휴양] 미야코지마 5일 (브리즈베이 마리나)', duration: '5일' })).toBe(false)
    expect(isOneDayLocalTour({ title: '체코/오스트리아 2국 9일 #프라하 1일 자유시간', duration: '7박 9일' })).toBe(false)
    expect(isOneDayLocalTour({ title: '시드니 6일 #1일', duration: '4박 6일' })).toBe(false)
  })
})
