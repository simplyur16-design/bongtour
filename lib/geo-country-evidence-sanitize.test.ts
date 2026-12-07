import { describe, expect, it } from 'vitest'
import {
  blankTransitHubTerms,
  lineHasHubCityTour,
  sanitizeScheduleTextForCountryDetection,
  stripFigurativeGeoPhrases,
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

// REGRESSION-FREEZE[ingest-region-guard-1204]: 비유·수식 표현은 패턴으로(일정 본문 전용)
describe('stripFigurativeGeoPhrases / sanitizeScheduleTextForCountryDetection — 패턴형 비유', () => {
  it('작은/미니 + 지명, X식·X풍, X의 낭만을 지운다', () => {
    const out = stripFigurativeGeoPhrases(
      '다낭에서 만나는 작은 산토리니 / 미니 파리 / 프랑스식 정원 / 이탈리아풍 건물 / 야생의 신비와 이탈리아의 낭만',
    )
    expect(out).not.toMatch(/산토리니|파리|프랑스|이탈리아/)
  })
  it('실제 방문 표기(산토리니 2박·파리 시내·로마 콜로세움)는 남긴다', () => {
    const out = stripFigurativeGeoPhrases('산토리니 2박 / 파리 시내 관광 / 로마 콜로세움 / 한식 / 조식 후')
    expect(out).toContain('산토리니 2박')
    expect(out).toContain('파리 시내')
    expect(out).toContain('로마 콜로세움')
  })
  it('나라 이름이 붙은 광장·요새, 그리스도 교회, 산티아고 요새, 아테네오는 방문이 아니다', () => {
    const out = stripFigurativeGeoPhrases('말라카 - 네덜란드 광장 - 산티아고 요새 - 그리스도 교회 / 엘 아테네오 서점')
    expect(out).not.toMatch(/네덜란드|산티아고|그리스|아테네/)
    expect(out).toContain('말라카')
  })
  it('제목·목적지에는 적용하지 않는다(stripNonVisitGeoPhrases 는 그대로)', () => {
    expect(stripNonVisitGeoPhrases('파리의 낭만 5일')).toContain('파리')
    expect(sanitizeScheduleTextForCountryDetection('다낭의 작은 산토리니와 호이안') ?? '').not.toContain('산토리니')
  })
})

describe('장소 이름 속 나라·도시 이름 · 호텔 이름 (2026-12-07 태그 오류 4건: pkg-hn-0345·0349·0026, pkg-vg-0056)', () => {
  it('pkg-vg-0056: 「라페루즈」 속 페루를 지운다(시드니 → peru 오태깅)', () => {
    const out = stripNonVisitGeoPhrases('시드니와 라페루즈를 둘러봅니다. 라페루즈 (La Perouse) 내용보기')
    expect(out).not.toMatch(/페루|Perouse/i)
    expect(out).toContain('시드니')
    // 실제 페루는 남긴다
    expect(stripNonVisitGeoPhrases('페루 리마 · 마추픽추 관광')).toContain('페루')
  })

  it('pkg-hn-0026: 「산티아고 요새」「네덜란드 광장」「방콕의 키오산로드」를 지운다(말라카 → chile·netherlands·thailand 오태깅)', () => {
    const out = stripNonVisitGeoPhrases(
      '말라카 네덜란드 광장, 산티아고 요새, 존커 스트리트. 말라카에서 가장 유명한 시장 골목으로 방콕의 키오산로드와 같이 늘 북적입니다.',
    )
    expect(out).not.toMatch(/네덜란드|산티아고|방콕/)
    expect(out).toContain('말라카')
    expect(out).toContain('존커 스트리트')
    // 실제 방문 표기는 남긴다
    expect(stripNonVisitGeoPhrases('칠레 산티아고 시내 관광')).toContain('산티아고')
    expect(stripNonVisitGeoPhrases('암스테르담 · 네덜란드 일주')).toContain('네덜란드')
    expect(stripNonVisitGeoPhrases('방콕 카오산로드 야시장')).toContain('방콕')
  })

  it('pkg-hn-0345·0349: 호텔 이름 하바나(한글·영문, 제목 해시태그·일정 호텔 칸)가 다시 들어오지 않는다', () => {
    const out = stripNonVisitGeoPhrases(
      '나트랑 자유여행 5일 #하바나호텔/디럭스오션뷰 / 프리미어 하바나 호텔 / Premier Havana Hotel / 프리미어 하바나호텔',
    )
    expect(out).not.toMatch(/하바나|havana/i)
    expect(out).toContain('나트랑')
  })
})
