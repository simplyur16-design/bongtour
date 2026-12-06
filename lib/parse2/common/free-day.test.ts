import { describe, expect, it } from 'vitest'
import { REGISTER_SCHEDULE_FREE_TIME_RE } from '@/lib/register-schedule-day-summary-finalize'
import { deriveDayStay, detectFreeDay, FREE_TIME_RE } from '@/lib/parse2/common/free-day'
import { val } from '@/lib/parse2/common/spec'

describe('parse2 free-day — 기존 규칙을 그대로 쓴다', () => {
  it('자유시간 정규식은 기존 코드(register-schedule-day-summary-finalize)와 같다', () => {
    expect(FREE_TIME_RE.source).toBe(REGISTER_SCHEDULE_FREE_TIME_RE.source)
    expect(FREE_TIME_RE.flags).toBe(REGISTER_SCHEDULE_FREE_TIME_RE.flags)
  })
  it('제목이 자유일정이면 전일 자유', () => {
    const r = detectFreeDay({ title: '자유일정', route: null, body: null, spots: [] })
    expect(r).toMatchObject({ isFree: true, scope: 'full', basis: 'title' })
  })
  it('자유식은 식사이지 자유일이 아니다', () => {
    expect(detectFreeDay({ title: '시내 관광', route: null, body: '석식은 자유식', spots: [] }).isFree).toBe(false)
  })
  it('추천일정 표시가 있으면 자유일정으로 본다(한진 KW41B17 6일차 형태)', () => {
    const r = detectFreeDay({ title: null, route: null, body: null, spots: ['자유일정', '추천일정 안내', '개별 석식 후 호텔 휴식'] })
    expect(r).toMatchObject({ isFree: true, scope: 'full', basis: 'recommended_mark' })
  })
  it('빈 입력은 자유일 아님', () => {
    expect(detectFreeDay({ title: null, route: null, body: null, spots: [] }).isFree).toBe(false)
  })
})

describe('parse2 stay — 그날 머무는 도시·나라', () => {
  it('마지막 장소의 도시와 나라', () => {
    const s = deriveDayStay([
      { name: '에펠탑', city: val('파리', 'x'), country: val('프랑스', 'x') },
    ] as never)
    expect(s.city).toMatchObject({ value: '파리' })
    expect(s.country).toMatchObject({ value: '프랑스' })
  })
  it('장소가 없으면 NOT_IN_RAW', () => {
    const s = deriveDayStay([])
    expect(s.city).toMatchObject({ reason: 'NOT_IN_RAW' })
  })
})
