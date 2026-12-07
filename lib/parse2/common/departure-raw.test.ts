/** REGRESSION-FREEZE[departure-raw-cells-1207]: 저장 원문 전체에서 출발공항 추출 — manifest */
import { describe, expect, it } from 'vitest'
import { deriveDepartureFromRawCells, rawCellsFromStructuredSignals, rawCellsFromRegisterParsed } from '@/lib/parse2/common/departure-raw'

const sd = (day: number, description: string, title = '', routeText = '') => ({ day, title, routeText, description })

describe('deriveDepartureFromRawCells', () => {
  it('항공 구간 칸 routeRaw 첫 구간의 출발지를 읽는다(편명 제거, 청주 출발은 청주)', () => {
    const a = deriveDepartureFromRawCells(rawCellsFromStructuredSignals({ routeRaw: '7C2605 인천 국제공항 → 코타키나발루 국제공항 / 7C2606 코타키나발루 국제공항 → 인천 국제공항' }), {})
    expect(a).toMatchObject({ airport: 'incheon', kind: 'raw', cell: 'rawMeta.structuredSignals.routeRaw' })
    const b = deriveDepartureFromRawCells(rawCellsFromStructuredSignals({ routeRaw: '청주 → 다낭 / 다낭 → 청주' }), {})
    expect(b).toMatchObject({ airport: 'cheongju', kind: 'raw' })
    const c = deriveDepartureFromRawCells(rawCellsFromStructuredSignals({ routeRaw: 'KE921 부산 → 리스본 / KE914 마드리드 → 부산' }), {})
    expect(c?.airport).toBe('busan')
  })

  it('출발일 카드·집결 안내 칸의 한국 공항 + 미팅·집결·출발', () => {
    const h = deriveDepartureFromRawCells([{ cell: 'ProductDeparture[0].meetingInfoRaw', text: '07:30 김해국제공항 3층 국제선 A카운터 미팅' }], {})
    expect(h).toMatchObject({ airport: 'busan', kind: 'raw', cell: 'ProductDeparture[0].meetingInfoRaw' })
  })

  it("제목의 'OO출발'을 읽는다", () => {
    expect(deriveDepartureFromRawCells([], { title: '[부산출발] 다낭 4일' })).toMatchObject({ airport: 'busan', kind: 'raw', cell: 'Product.title' })
    expect(deriveDepartureFromRawCells([], { title: '규슈 3일 #주말출발' })?.kind).not.toBe('raw')
  })

  it('일차1 원문 문장 "[07:25] 인천국제공항 출발"은 근거, 귀국일 "인천국제공항 도착"은 근거가 아니다', () => {
    const a = deriveDepartureFromRawCells([], { scheduleDays: [sd(1, '[07:25] 인천국제공항 출발 [09:15] 고마츠 공항 도착')] })
    expect(a).toMatchObject({ airport: 'incheon', kind: 'raw' })
    const b = deriveDepartureFromRawCells([], { scheduleDays: [sd(2, '인천국제공항 도착 후 해산')] })
    expect(b?.kind).not.toBe('raw')
  })

  it('우리가 만든 템플릿 문장 "인천에서 출발해 X에 도착합니다"는 직접 근거가 아니다(기본 규칙으로만)', () => {
    const r = deriveDepartureFromRawCells([], { scheduleDays: [sd(1, '인천에서 출발해 뉴욕에서 도착합니다.')], airline: '대한항공' })
    expect(r).toMatchObject({ airport: 'incheon', kind: 'default-rule', cell: 'Product.airline' })
  })

  it('항공편 단서가 전혀 없으면(현지조인·항공미포함) 값을 만들지 않는다', () => {
    expect(deriveDepartureFromRawCells([], { title: '[현지조인] 미서부 4일 #항공미포함', scheduleDays: [sd(1, '로컬조인 집결지에서 미팅')] })).toBeNull()
  })

  it('편명만 있는 일정(메모 문장)은 기본 규칙(인천 메인)으로 표시된다', () => {
    const r = deriveDepartureFromRawCells([], { scheduleDays: [sd(1, '주요 일정: 오타루 ※ 항공스케줄은 KE769 [13:00] 출발편으로 변경될 수 있습니다.')] })
    expect(r).toMatchObject({ airport: 'incheon', kind: 'default-rule' })
  })

  it('rawCells 변환: structuredSignals 의 항공·집결 칸과 가는편 출발공항만 모은다', () => {
    const cells = rawCellsFromStructuredSignals({ routeRaw: 'A', hotelNames: ['x'], flightStructured: { outbound: { departureAirport: '인천', flightNo: 'KE1' } }, meetingInfoRaw: 'm' })
    expect(cells.map((c) => c.cell)).toEqual([
      'rawMeta.structuredSignals.routeRaw',
      'rawMeta.structuredSignals.meetingInfoRaw',
      'rawMeta.structuredSignals.flightStructured.outbound.departureAirport',
    ])
    expect(rawCellsFromRegisterParsed({ routeRaw: 'x', other: 'y', meetingPoint: 'z' }).map((c) => c.cell)).toEqual(['parsed.routeRaw', 'parsed.meetingPoint'])
  })
})
