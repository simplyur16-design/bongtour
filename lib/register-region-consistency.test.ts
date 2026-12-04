/**
 * REGRESSION-FREEZE[ingest-region-guard-1204]: region_mismatch 판정(R1~R6) — 시험 모드 기본값 고정
 */
import { describe, expect, it } from 'vitest'
import {
  evaluateRegionConsistency,
  REGION_MISMATCH_GATE_ENFORCE,
  scheduleJsonToRegionText,
  type RegionConsistencyInput,
} from '@/lib/register-region-consistency'

const base = (over: Partial<RegionConsistencyInput>): RegionConsistencyInput => ({
  title: '괌 5일',
  primaryDestination: '괌',
  countryKey: 'guam',
  countryTagKeys: ['guam'],
  titleDestCountryKeys: [],
  pdCountryKeys: [],
  currentDetectedCountryKeys: [],
  ...over,
})

describe('register-region-consistency', () => {
  it('시험 모드가 코드 기본값이다(보류 전환은 명시적 변경이 필요)', () => {
    expect(REGION_MISMATCH_GATE_ENFORCE).toBe(false)
  })

  it('정상: 제목 나라 = countryKey = 태그', () => {
    expect(evaluateRegionConsistency(base({})).ok).toBe(true)
  })

  it('R1: 나라·태그가 모두 없으면 보류 대상(사람 확인)', () => {
    const r = evaluateRegionConsistency(base({ title: '런던 8일', primaryDestination: null, countryKey: null, countryTagKeys: [] }))
    expect(r.rules).toContain('R1_empty_country')
    expect(r.fixable).toBe(false)
  })

  it('R1 예외: 국내 상품(철원 당일)은 나라가 없어도 통과', () => {
    const r = evaluateRegionConsistency(
      base({ title: '[연합상품]철원 당일 #한탄강물윗길트레킹', primaryDestination: '한탄강 물윗길 · 고석정 외', countryKey: null, countryTagKeys: [] }),
    )
    expect(r.ok).toBe(true)
  })

  it('R2: 제목·목적지 나라가 countryKey 와 다르면', () => {
    const r = evaluateRegionConsistency(
      base({ countryKey: 'united-arab-emirates', countryTagKeys: ['united-arab-emirates', 'egypt'], titleDestCountryKeys: ['egypt', 'jordan'] }),
    )
    expect(r.rules).toContain('R2_title_dest_country_not_ck')
  })

  it('R4: countryKey 가 태그에 없다(KL 에어텔 greece+chile 만 태그)', () => {
    const r = evaluateRegionConsistency(
      base({ title: '쿠알라룸푸르 3박5일', primaryDestination: '쿠알라룸푸르', countryKey: 'malaysia', countryTagKeys: ['greece', 'chile'] }),
    )
    expect(r.rules).toContain('R4_ck_not_in_tags')
  })

  it('R6: 제목·목적지·현재 감지 어디에도 없는 추가 태그(괌 상품의 spain)', () => {
    const r = evaluateRegionConsistency(
      base({ countryTagKeys: ['guam', 'spain'], currentDetectedCountryKeys: ['guam', 'united-states'], titleDestCountryKeys: [] }),
    )
    expect(r.rules).toEqual(['R6_extra_tag_without_evidence'])
    expect(r.fixable).toBe(true)
    expect(r.detail.join()).toContain('spain')
  })

  it('정당한 다국가 태그(서유럽 3개국)는 R6 이 아니다', () => {
    const r = evaluateRegionConsistency(
      base({
        title: '서유럽 3개국 10일',
        primaryDestination: '스위스',
        countryKey: 'switzerland',
        countryTagKeys: ['switzerland', 'france', 'italy'],
        titleDestCountryKeys: [],
        currentDetectedCountryKeys: ['switzerland', 'france', 'italy'],
      }),
    )
    expect(r.ok).toBe(true)
  })

  it('홍콩/마카오: hong-kong 태그가 있으면 R3 통과, 없어도 macau 가 ck 라서 pd(홍콩) 불일치만 R3', () => {
    const withHk = evaluateRegionConsistency(
      base({ title: '홍콩/마카오 4일', primaryDestination: '홍콩', countryKey: 'macau', countryTagKeys: ['macau', 'hong-kong'], pdCountryKeys: ['hong-kong', 'china'], titleDestCountryKeys: ['hong-kong', 'macau'] }),
    )
    expect(withHk.ok).toBe(true)
    const noHk = evaluateRegionConsistency(
      base({ title: '홍콩/마카오 4일', primaryDestination: '홍콩', countryKey: 'macau', countryTagKeys: ['macau'], pdCountryKeys: ['hong-kong', 'china'], titleDestCountryKeys: ['hong-kong', 'macau'] }),
    )
    expect(noHk.rules).toContain('R3_pd_country_not_in_tags')
  })

  it('scheduleJsonToRegionText: 일차 제목·경로·설명을 합친다, 파싱 실패는 빈 문자열', () => {
    expect(scheduleJsonToRegionText(JSON.stringify([{ title: '카이로', routeText: 'A - B', description: '설명' }]))).toBe('카이로 A - B 설명')
    expect(scheduleJsonToRegionText('not json')).toBe('')
    expect(scheduleJsonToRegionText(null)).toBe('')
  })
})
