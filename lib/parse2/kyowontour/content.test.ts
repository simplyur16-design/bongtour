import { describe, expect, it } from 'vitest'
import {
  CSP302_CORE_TAB1_DETAIL_FIXTURE,
  CSP302_OPT_SHOP_TAB7_DETAIL_FIXTURE,
  CSP302_RESERVATION_TAB3_DETAIL_FIXTURE,
  CSP302_SCHEDULE_TAB2_DETAIL_FIXTURE,
} from '@/lib/kyowontour-tour-event-tab-data'
import { hasValue, reasonOf } from '../common/spec'
import { parseKyowontourContent } from './content'

// 기존 실측 고정 데이터(CSP302260621KE01, lib/kyowontour-tour-event-tab-data.ts) — 사진 주소 없음. 공급사·DB 호출 0.
const tabs = { core: CSP302_CORE_TAB1_DETAIL_FIXTURE, schedule: CSP302_SCHEDULE_TAB2_DETAIL_FIXTURE, reservation: CSP302_RESERVATION_TAB3_DETAIL_FIXTURE, optShop: CSP302_OPT_SHOP_TAB7_DETAIL_FIXTURE }

describe('parse2 교원 내용 뼈대(CSP302 실측 고정 데이터)', () => {
  const c = parseKyowontourContent(tabs)
  it('일차 식사·호텔을 탭 2 에서 읽는다(식사 "-" 는 값 없음)', () => {
    expect(c.days.map((d) => d.day)).toEqual([1, 2])
    const d1 = c.days[0]!
    expect(reasonOf(d1.breakfast)).toBe('NOT_IN_RAW')
    expect(hasValue(d1.lunch) && d1.lunch.value).toBe('기내식')
    expect(hasValue(d1.dinner) && d1.dinner.value).toBe('현지식(중식)')
    expect(hasValue(d1.hotelName) && d1.hotelName.value).toBe('쿤밍 4성급 호텔')
    const d2 = c.days[1]!
    expect(hasValue(d2.breakfast) && d2.breakfast.value).toBe('호텔식')
    expect(hasValue(d2.hotelName) && d2.hotelName.value).toBe('리장 호텔')
  })
  it('포함·불포함·1인실(금액 원문 그대로)·가이드 경비는 불포함 쪽', () => {
    expect(hasValue(c.included) && c.included.value.length).toBeGreaterThan(0)
    expect(hasValue(c.excluded) && c.excluded.value.length).toBeGreaterThan(0)
    expect(hasValue(c.singleRoom.surcharge) && c.singleRoom.surcharge.value.amount).toBe(210000)
    expect(c.singleRoom.inExcluded).toBe(true)
    expect(c.singleRoom.includedWrongLines).toBe(0)
  })
  it('선택관광·쇼핑·예약 안내·미팅·핵심 포인트', () => {
    expect(hasValue(c.optionalTours.count)).toBe(true)
    expect(hasValue(c.shopping.count)).toBe(true)
    expect(hasValue(c.notices.reservationNotice)).toBe(true)
    expect(hasValue(c.notices.meeting) && c.notices.meeting.value).toContain('인천')
    expect(hasValue(c.notices.highlight) && c.notices.highlight.value).toContain('옥룡설산')
  })
  it('1207 빠짐 수정: 상세 HTML 이 없으면 그 칸은 RAW_NOT_STORED(재수집 대상), 인솔자만 파서 빈 칸(fail) 유지', () => {
    for (const g of [c.notices.minimumDeparture, c.notices.childAgeBasis, c.notices.currentBooked!, c.notices.remainingSeats!]) {
      expect(reasonOf(g)).toBe('RAW_NOT_STORED')
    }
    expect(reasonOf(c.notices.guideLeader)).toBe('RAW_HAS_VALUE_PARSED_EMPTY')
  })
  it('1207 빠짐 수정: 호텔 등급·요약은 일정 호텔 행에서 읽는다(성급 표기 4성급)', () => {
    expect(hasValue(c.days[0]!.hotelGrade) && c.days[0]!.hotelGrade.value).toBe('4성')
    expect(hasValue(c.notices.hotelSummary) && c.notices.hotelSummary.value).toContain('쿤밍')
  })
  it('원문이 저장돼 있지 않으면 RAW_NOT_STORED', () => {
    const e = parseKyowontourContent({ core: null, schedule: null, reservation: null, optShop: null })
    expect(e.days).toEqual([])
    expect(reasonOf(e.included)).toBe('RAW_NOT_STORED')
    expect(reasonOf(e.optionalTours.count)).toBe('RAW_NOT_STORED')
    expect(reasonOf(e.notices.reservationNotice)).toBe('RAW_NOT_STORED')
  })
  it('공급사 사진 주소 0', () => {
    expect(JSON.stringify(c)).not.toMatch(/https?:\/\/|\.(jpe?g|png|webp)/i)
  })
})
