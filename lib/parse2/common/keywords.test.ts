import { describe, expect, it } from 'vitest'
import { assignDayKeywords, isAirportOrHubPlace, placeKeywordText } from './keywords'
import { applyItineraryPlaceKeywordsToRows } from './register-keywords'
import { storedDaysToSpec } from './stored'

const P = (name: string, city?: string | null) => ({ name, city: city ?? null, countryLabel: '베트남' })

describe('assignDayKeywords — 일정 장소에서만(R1~R6)', () => {
  it('R1 공항·국내 거점·호텔·식당은 후보가 아니다', () => {
    const out = assignDayKeywords([
      { day: 1, places: [P('인천국제공항'), P('호텔 노보텔'), P('맛집 거리'), P('호안끼엠 호수', '하노이')] },
      { day: 2, places: [P('사파 광장', '사파')] },
    ])
    expect(out[0]!.imageKeyword).toBe('호안끼엠 호수 하노이 베트남')
    expect(isAirportOrHubPlace('부산')).toBe(true)
    expect(isAirportOrHubPlace('신치토세 공항')).toBe(true)
    expect(isAirportOrHubPlace('델리')).toBe(false)
  })

  it('R2·R3 중간일: 여행 전체에서 안 쓴 첫 장소가 1순위, 다음 안 쓴 장소가 2순위(출발·귀국은 2순위 없음)', () => {
    const out = assignDayKeywords([
      { day: 1, places: [P('A사원'), P('B시장')] },
      { day: 2, places: [P('A사원'), P('C박물관'), P('D공원')] },
      { day: 3, places: [P('E다리'), P('F성당')] },
    ])
    expect(out[0]).toMatchObject({ imageKeyword: 'A사원 베트남', imageKeyword2: null })
    expect(out[1]).toMatchObject({ imageKeyword: 'C박물관 베트남', imageKeyword2: 'D공원 베트남' })
    expect(out[2]!.imageKeyword2).toBeNull()
  })

  it('R2 전부 이미 썼으면 첫 장소(귀국일 soft-dup — 비우지 않는다)', () => {
    const out = assignDayKeywords([
      { day: 1, places: [P('A사원')] },
      { day: 2, places: [P('B시장')] },
      { day: 3, places: [P('A사원')] },
    ])
    expect(out[2]!.imageKeyword).toBe('A사원 베트남')
  })

  it('R5 방문지 없는 귀국일은 인접일의 안 쓴 방문지를 빌리고, 공항 키워드는 쓰지 않는다', () => {
    const out = assignDayKeywords([
      { day: 1, places: [P('A사원'), P('B시장')] },
      { day: 2, places: [P('C박물관')] },
      { day: 3, places: [P('인천')] },
    ])
    expect(out[2]!.imageKeyword).toBe('B시장 베트남')
  })

  it('R6 방문지가 전혀 없고 도시만 있으면 그 도시, 장소가 없으면 비운다(제목·상품명으로 채우지 않는다)', () => {
    const out = assignDayKeywords([
      { day: 1, places: [{ name: '하노이', city: '하노이', countryLabel: '베트남', isCity: true }] },
      { day: 2, places: [] },
    ])
    expect(out[0]!.imageKeyword).toBe('하노이 베트남')
    expect(out[1]).toMatchObject({ imageKeyword: null, imageKeyword2: null })
  })

  it('영문 변환기가 있으면 영문 지명, 없으면 장소명+도시+나라', () => {
    expect(placeKeywordText(P('호안끼엠 호수', '하노이'), () => 'Hoan Kiem Lake')).toBe('Hoan Kiem Lake')
    expect(placeKeywordText(P('호안끼엠 호수', '하노이'))).toBe('호안끼엠 호수 하노이 베트남')
  })
})

describe('applyItineraryPlaceKeywordsToRows — title·description·LLM 키워드를 읽지 않는다', () => {
  it('routeText 장소만 쓰고 입력 키워드·제목·설명은 무시한다', () => {
    const rows = [
      { day: 1, routeText: '인천', title: '시드니 오페라하우스 관광', description: 'Paris Eiffel Tower', imageKeyword: 'Paris Eiffel Tower', imageKeyword2: 'Louvre' },
      { day: 2, routeText: '한기둥 사원 - 호안끼엠 호수', title: '에펠탑', description: '', imageKeyword: 'Eiffel', imageKeyword2: null },
      { day: 3, routeText: '', title: '시드니', description: '시드니 오페라하우스', imageKeyword: '', imageKeyword2: null },
    ]
    const out = applyItineraryPlaceKeywordsToRows(rows)
    const all = out.map((r) => `${r.imageKeyword} ${r.imageKeyword2}`).join(' ')
    expect(all).not.toMatch(/Paris|Eiffel|Louvre|Sydney|Opera|시드니|에펠/i)
    expect(out[1]!.imageKeyword).toBeTruthy()
    expect(out[2]!.imageKeyword).toBe('')
  })

  it('supplierOriginal.items(방문지·도시 줄)가 있으면 그것을 우선한다', () => {
    const out = applyItineraryPlaceKeywordsToRows(
      [{ day: 1, routeText: '엉뚱한 요약', supplierOriginal: { items: [{ name: '호안끼엠 호수', text: null }] } }],
      { countryKey: 'vietnam' },
    )
    expect(out[0]!.imageKeyword).toMatch(/Hoan Kiem|호안끼엠/)
  })
})

describe('storedDaysToSpec — 새 파서가 imageKeyword·imageKeyword2를 일정 장소에서 낸다', () => {
  it('저장된 일정 한 행에서 장소 키워드를 만든다', () => {
    const days = storedDaysToSpec(
      [
        { day: 1, title: '도착', routeText: '인천', supplierOriginal: { items: [{ name: '인천', text: null }] } },
        { day: 2, title: '하노이', routeText: '한기둥 사원 - 호안끼엠 호수', supplierOriginal: { items: [{ name: '한기둥 사원', text: null }, { name: '호안끼엠 호수', text: null }] } },
        { day: 3, title: '귀국', routeText: '인천', supplierOriginal: { items: [{ name: '인천', text: null }] } },
      ] as never,
      [],
      'vietnam',
    )
    const d2 = days.find((d) => d.day === 2)!
    expect(d2.imageKeyword && 'value' in d2.imageKeyword).toBe(true)
    expect(d2.imageKeyword2 && 'value' in d2.imageKeyword2).toBe(true)
    expect(days.find((d) => d.day === 1)!.imageKeyword).toMatchObject({ reason: 'NOT_IN_RAW' })
  })
})
