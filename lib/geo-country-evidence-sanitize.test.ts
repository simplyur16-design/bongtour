import { describe, expect, it } from 'vitest'
import {
  blankTransitHubTerms,
  lineHasHubCityTour,
  sanitizeScheduleTextForCountryDetection,
  stripNonVisitGeoPhrases,
} from '@/lib/geo-country-evidence-sanitize'

describe('stripNonVisitGeoPhrases (오분류 상품에서 확인한 비방문 지명 표현)', () => {
  it('스페인 계단·로마의 휴일·로마 문명·밀라노 노천·프랑스 식민지를 지운다', () => {
    const out = stripNonVisitGeoPhrases(
      '로마의 휴일의 스페인 계단 · 로마 문명의 꽃 에페소 · 밀라노 노천 카페 · 프랑스 식민지 시대 성당',
    )
    expect(out).not.toMatch(/스페인|로마|밀라노|프랑스/)
    expect(out).toContain('에페소')
  })

  it('하바나 호텔(한글·영문)·스페인 광장·몽골리안·바쿠테·터키 항공을 지운다', () => {
    const out = stripNonVisitGeoPhrases(
      '#하바나호텔 / Premier Havana Hotel / 사랑의 절벽과 스페인 광장 / 몽골리안 BBQ / 송파 바쿠테 / 터키 항공은',
    )
    expect(out).not.toMatch(/하바나|havana|스페인|몽골|바쿠|터키/i)
  })

  it('「#비즈니스」「썬라이즈」「크라이스트처치 내부관람」 속 지명 오매칭을 지운다', () => {
    const out = stripNonVisitGeoPhrases('호주 6일 #비즈니스석 #썬라이즈 골프 #크라이스트처치 내부관람')
    expect(out).not.toMatch(/니스|이즈|크라이스트처치/)
    expect(stripNonVisitGeoPhrases('크라이스트처치 시내 관광')).toContain('크라이스트처치')
    expect(stripNonVisitGeoPhrases('니스 해변 산책')).toContain('니스')
  })

  it('「찾은 후에」「도착 후에」의 후에만 지우고 지명 후에(Hue)는 남긴다', () => {
    expect(stripNonVisitGeoPhrases('수하물 찾은 후에 해산')).not.toContain('후에')
    expect(stripNonVisitGeoPhrases('공항 도착 후에 이동')).not.toContain('후에')
    expect(stripNonVisitGeoPhrases('다낭 - 후에 왕궁 관광')).toContain('후에')
  })

  it('실제 방문 표기(로마 시내·스페인 바르셀로나·하바나 시내)는 남긴다', () => {
    const out = stripNonVisitGeoPhrases('로마 시내 관광 / 스페인 바르셀로나 / 하바나 시내 관광')
    expect(out).toContain('로마 시내')
    expect(out).toContain('스페인 바르셀로나')
    expect(out).toContain('하바나 시내')
  })
})

describe('sanitizeScheduleTextForCountryDetection', () => {
  it('빈 입력은 null', () => {
    expect(sanitizeScheduleTextForCountryDetection('')).toBeNull()
    expect(sanitizeScheduleTextForCountryDetection(null)).toBeNull()
  })

  it('경유 토막과 비방문 표현을 함께 지운다', () => {
    const out = sanitizeScheduleTextForCountryDetection('싱가포르를 경유하여 인천 도착\n로마의 휴일의 스페인 계단 관광') ?? ''
    expect(out).not.toContain('싱가포르')
    expect(out).not.toContain('스페인')
  })
})

describe('blankTransitHubTerms', () => {
  it('환승 허브 표기(한글·영문)를 지운다', () => {
    const out = blankTransitHubTerms('이스탄불 시내 관광 · 두바이 경유 · Doha 공항 · 도하에서 환승')
    expect(out).not.toMatch(/이스탄불|두바이|doha|도하/i)
  })

  it('일반어 속 「도하」(인도하는)는 지우지 않는다', () => {
    expect(blankTransitHubTerms('가이드가 인도하는 길')).toContain('인도하는')
    expect(blankTransitHubTerms('도하는 길')).toContain('도하는')
  })
})

describe('lineHasHubCityTour', () => {
  it('허브 표기와 시내관광·명소가 같은 줄에 있을 때만 참', () => {
    expect(lineHasHubCityTour('두바이 시내관광 · 부르즈 할리파')).toBe(true)
    expect(lineHasHubCityTour('이스탄불 블루모스크 · 아야소피아')).toBe(true)
    expect(lineHasHubCityTour('아부다비와 리스본을 둘러봅니다')).toBe(false)
    expect(lineHasHubCityTour('03:40 두바이 - 08:40 두바이 국제공항 출발 *EK139편 - 프라하')).toBe(false)
    expect(lineHasHubCityTour('프라하 시내관광')).toBe(false)
  })
})
