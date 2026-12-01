/**
 * REGRESSION-FREEZE[trip-duration-hashtag-leak]: 해시태그 누수 duration + 제목 머리 일수 ≠ 원문 일정 일수 → 일정 일수 — manifest
 * 사장님 2026-12-01 21:43 '카이로는 원문확인하라.' — pkg-yb-0034(노랑풍선 FEP1009) 원문 상품명 「이집트 일주 9일 …」(2026-12-01 21:56 KST 1회 요청 og:title),
 * DB 일정 9일(1일차 인천-이스탄불-카이로 … 9일차 이스탄불-인천), DB duration 「2박 3일」(=#후르가다 2박3일), DB 제목 「이집트 일주 10일 EK …」.
 */
import { describe, expect, it } from 'vitest'
import { deriveTripNightsDays, resolvePublicTripDurationLabel } from '@/lib/derive-trip-nights-days'
import { resolvePublicBrowseCardTitle } from '@/lib/bongtour-product-display-title-ssot'

const YB0034 = {
  title: '이집트 일주 10일 EK #국내선1회 #후르가다 2박3일 #나일크루즈 #월드체인호텔 #인솔자동행',
  duration: '2박 3일',
  destination: '카이로',
  primaryDestination: '카이로',
  countryKey: 'egypt',
}

describe('pkg-yb-0034 카이로 — 원문 일정 9일', () => {
  it('일정 일수가 있으면 9일(박수는 지어내지 않음)', () => {
    expect(deriveTripNightsDays({ ...YB0034, scheduleDayCount: 9 })).toEqual({ tripNights: null, tripDays: 9, label: '9일' })
    expect(resolvePublicTripDurationLabel({ ...YB0034, scheduleDayCount: 9 })).toBe('9일')
  })
  it('일정 일수가 없으면 기존대로 제목 머리 10일(해시태그 2박3일 누수 금지)', () => {
    expect(deriveTripNightsDays(YB0034).label).toBe('10일')
  })
  it('카드 제목도 9일', () => {
    const r = resolvePublicBrowseCardTitle({ ...YB0034, scheduleDayCount: 9 }, YB0034.title)
    expect(r.cardTitle).toMatch(/9일$/)
    expect(r.cardTitle).not.toMatch(/10일|2박/)
  })
  it('제목 머리와 일정이 같으면 그대로(이탈리아 9일·일정 9일)', () => {
    expect(
      deriveTripNightsDays({ title: '이탈리아 정통일주 9일#5성급1박 #친퀘테레', duration: '7박 9일', scheduleDayCount: 9 }).label,
    ).toBe('7박 9일')
  })
})
