import { describe, expect, it } from 'vitest'
import { parseHanjintourFlightLine, parseHanjintourFlightsFromDayTexts } from '@/lib/parse2/hanjintour/flights-text'

// 2026-12-06 대기 43건 저장 일정의 실제 문장(기존 BOARD_RE가 못 읽거나 방향을 뒤집던 형태)
describe('parse2 한진 일정 문장 항공', () => {
  it.each([
    ['▣ KE 928편으로 [22:00] 밀라노 출발 - 인천 향발 (약 11시간 40분 소요)', 'KE928', '밀라노', '인천', '22:00'],
    ['_@@_ 대한항공 KE908편 탑승 후 런던 출발', 'KE908', '런던', null, null],
    ['[20:00] 부다페스트 국제공항 출발 / 인천 향발 (KE964편, 약 10시간 10분 소요)', 'KE964', '부다페스트 국제공항', '인천', '20:00'],
    ['[15:55] 독일항공 LH718편의 인천 향발 항공 탑승', 'LH718', null, '인천', '15:55'],
    ['[11:40] 독일항공 LH719편 탑승하여 독일 뮌헨으로 출발', 'LH719', null, '독일 뮌헨', '11:40'],
    ['_@@_ 대한항공 KE902편으로 파리에서 출발 [20:35] (약 11시간 55분 소요)', 'KE902', '파리', null, '20:35'],
    ['[10:40] 대한항공 KE937편으로 인천 국제공항 출발 (약 13시간 소요)', 'KE937', '인천 국제공항', null, '10:40'],
  ])('%s', (line, no, from, to, time) => {
    const l = parseHanjintourFlightLine(line, 1)!
    expect([l.flightNo, l.from, l.to, l.time]).toEqual([no, from, to, time])
  })

  it('런던 출발·인천 향발은 가는편이 아니라 오는편(기존 파서는 KE908을 가는편으로 넣음)', () => {
    const r = parseHanjintourFlightsFromDayTexts(
      [
        { day: 1, text: '인천 출발 후 런던 도착' },
        { day: 9, text: '_@@_ 대한항공 KE908편으로 런던 히드로 공항 출발, 인천 향발 (약 12시간 40분 소요)' },
      ],
      10,
    )
    expect(r.out).toBeNull()
    expect(r.back?.flightNo).toBe('KE908')
  })

  it('외국↔외국 구간은 현지 연결편, ※ 안내 문장 편명은 값으로 쓰지 않음', () => {
    const r = parseHanjintourFlightsFromDayTexts(
      [
        { day: 1, text: '[10:40] 대한항공 KE937편으로 인천 국제공항 출발\n※ KE901편으로 변경될 수 있습니다.' },
        { day: 5, text: '▣ [21:35] 에어프랑스 AF7314편으로 파리 출발 / 니스 향발' },
        { day: 8, text: '▣ [18:40] 대한항공 KE938편으로 비엔나 공항 출발' },
      ],
      9,
    )
    expect(r.out?.flightNo).toBe('KE937')
    expect(r.back?.flightNo).toBe('KE938')
    expect(r.connecting.map((c) => c.flightNo)).toEqual(['AF7314'])
    expect(r.notes).toHaveLength(1)
  })
})
