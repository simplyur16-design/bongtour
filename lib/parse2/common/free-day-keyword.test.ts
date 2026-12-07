import { describe, expect, it } from 'vitest'
import { isFreeLeisureDayText, pickFreeDayExampleImageKeyword, scoreOptionalTourNameForExampleKeyword } from './free-day-keyword'
import { applyItineraryPlaceKeywordsToRows } from './register-keywords'
import { extractDayPlaces } from './places'

describe('자유관광일 예시 키워드 — 옛 lib/hanatour-schedule-image-keyword.ts:166-213 이전', () => {
  it('자유일 판정(옛 :166-174 와 같은 조건)', () => {
    expect(isFreeLeisureDayText('전 일정 자유 시간으로 시내를 자유롭게 관광할 수 있습니다')).toBe(true)
    expect(isFreeLeisureDayText('자유 시간')).toBe(true)
    expect(isFreeLeisureDayText('자유 시간 후 국립공원 방문')).toBe(false)
    expect(isFreeLeisureDayText('시내 관광')).toBe(false)
  })
  it('선택관광 점수: 섬·투어 가점, 마사지·라운지 감점(옛 :176-184)', () => {
    expect(scoreOptionalTourNameForExampleKeyword('사피섬 스노클링')).toBeGreaterThan(scoreOptionalTourNameForExampleKeyword('발마사지'))
    expect(scoreOptionalTourNameForExampleKeyword('발마사지')).toBeLessThan(0)
  })
  it('이미 쓴 키워드는 건너뛰고, 앞 자유일 수만큼 다음 후보(옛 :186-213)', () => {
    const names = ['KK 스타 라운지', '마누칸 섬 호핑투어', '사피섬 스노클링', '발마사지']
    const first = pickFreeDayExampleImageKeyword({ optionalTourNames: names, freeDayIndex: 0, productDestination: '말레이시아 코타키나발루' })
    expect(first).toBeTruthy()
    expect(first).not.toMatch(/[가-힣]/)
    const used = new Set([first.toLowerCase().replace(/[^a-z0-9가-힣]+/g, '')])
    const next = pickFreeDayExampleImageKeyword({ optionalTourNames: names, freeDayIndex: 0, usedKeys: used, productDestination: '말레이시아 코타키나발루' })
    expect(next).not.toBe(first)
    expect(pickFreeDayExampleImageKeyword({ optionalTourNames: [], freeDayIndex: 0 })).toBe('')
  })
})

describe('등록 흐름 — 코타키나발루 AYP295 live gate 와 같은 입력(공급사 요청 없음)', () => {
  const rows = [
    { day: 1, title: '인천 - 국제공항', description: '인천 출발 코타키나발루 도착', routeText: '코타키나발루' },
    { day: 2, title: '아일랜드 투어 및 선셋 반딧불 투어', description: '스노클링과 반딧불 투어', routeText: '코타키나발루 - 아일랜드 - 선셋 반딧불' },
    { day: 3, title: '전 일정 자유 시간', description: '전 일정 자유 시간으로 시내를 자유롭게 관광할 수 있습니다', routeText: '코타키나발루' },
    { day: 4, title: '시내 관광 및 KK 스타라운지', description: '이슬람 사원 등 시내 관광', routeText: '코타키나발루 - KK 스타라운지' },
    { day: 5, title: '인천 국제공항 도착', description: '코타키나발루 출발 인천 도착', routeText: '코타키나발루' },
  ]
  const raw = new Map([[2, '코타키나발루 - 아일랜드 투어 - 선셋 반딧불 투어']])
  it('자유일(3일차)은 선택관광 예시, 2일차는 정리 전 구간으로 두 명소', () => {
    const out = applyItineraryPlaceKeywordsToRows(rows, { rawRouteTextByDay: raw, optionalTourNames: ['KK 스타 라운지', '마누칸 섬 호핑투어', '사피섬 스노클링', '발마사지'], productDestination: '말레이시아 코타키나발루' })
    expect(out[2]!.imageKeyword).toBeTruthy()
    expect(out[2]!.imageKeyword2).toBeNull()
    expect(out[1]!.imageKeyword).toMatch(/Island Hopping/i)
    expect(out[1]!.imageKeyword2).toMatch(/Fireflies/i)
  })
  it('선택관광 이름이 없으면 자유일 예시를 만들지 않는다(제목·상품명으로 채우지 않음)', () => {
    const out = applyItineraryPlaceKeywordsToRows(rows, { rawRouteTextByDay: raw })
    expect(out[2]!.imageKeyword).not.toMatch(/Sapi|Manukan|Island/i)
  })
  it("'아일랜드'(섬 투어 잘린 구간)를 나라 아일랜드로 읽지 않는다 — 실제 도시가 나라를 넘는 날은 그대로", () => {
    const S = { raw: 'test' } as never
    const items = ['코타키나발루', '아일랜드', '선셋 반딧불'].map((name) => ({ name, text: null }))
    const p = extractDayPlaces({ day: 2, items, routeText: null, prevCity: null, countryKey: { reason: 'NOT_IN_RAW' } as never, S }).places
    expect(p.map((x) => ('value' in x.city ? x.city.value : null))).toEqual(['코타키나발루', '코타키나발루', '코타키나발루'])
  })
})
