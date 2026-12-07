import { describe, expect, it } from 'vitest'
import { parseHanjintourFlightsFromEventDetail } from '@/lib/flight-parser-hanjintour'
import { extractHanjintourContent } from '@/lib/parse2/hanjintour/content'
import { hanjintourFlightsToSpec } from '@/lib/parse2/hanjintour/parse'

// #234 옛 경로(writeHanjinFlight)가 저장하던 flightStructured 칸을 새 파서(parse.ts 항공 spec·content.ts 항공)가 전부 만드는지 — KW41B17 저장 원문 값(2026-12-07 서버 수집)
const detail = {
  deptDt: '26.12.13 (일) ', rthcDt: '26.12.20 (일) ',
  dpfcArlnNm: '대한항공', dpfcFltschNm: 'KE907', dpfcDprtArptCd: 'ICN', dpfcDestArptCd: 'LHR', dpfcDprtArptCtyNm: '서울', dpfcDestArptCtyNm: '런던',
  dpfcDprtTofHr: '10', dpfcDprtTofMi: '55', dpfcDestArvlHr: '17', dpfcDestArvlMi: '20', dpfcFlygRqurTm: '14', dpfcFlygRqurMi: '25',
  rthcArlnNm: '대한항공', rthcFltschNm: 'KE902', rthcDprtArptCd: 'CDG', rthcDestArptCd: 'ICN', rthcDprtArptCtyNm: '파리', rthcDestArptCtyNm: '서울',
  rthcDprtTofHr: '21', rthcDprtTofMi: '00', rthcDestArvlHr: '17', rthcDestArvlMi: '20', rthcFlygRqurTm: '12', rthcFlygRqurMi: '20',
}
const body = { detail }

describe('한진 항공: 옛 flightStructured 칸을 새 파서가 전부 만든다(빠짐 0)', () => {
  const old = parseHanjintourFlightsFromEventDetail(body)!
  const legs = (['outbound', 'inbound'] as const).map((k) => old[k]!)

  it('옛 칸이 원문 값으로 채워져 있다(기준선)', () => {
    expect(old.airlineName).toBe('대한항공')
    expect(legs[0]).toMatchObject({ flightNo: 'KE907', departureDate: '2026-12-13', departureTime: '10:55', arrivalTime: '17:20', departureAirport: '인천공항', departureAirportCode: 'ICN', arrivalAirport: '런던', arrivalAirportCode: 'LHR', durationText: '약 14시간 25분' })
    expect(legs[1]).toMatchObject({ flightNo: 'KE902', departureTime: '21:00', arrivalDate: '2026-12-20', arrivalTime: '17:20', departureAirport: '파리', departureAirportCode: 'CDG', arrivalAirport: '인천공항', arrivalAirportCode: 'ICN', durationText: '약 12시간 20분' })
  })

  it('parse.ts 항공 spec: 편명·항공사·출도착 공항(이름+코드)·출도착 일시·소요가 모두 값', () => {
    const f = hanjintourFlightsToSpec(old, { raw: 'api:event-detail', path: 'E' }, JSON.stringify(body))
    for (const [side, leg] of [['out', old.outbound!], ['back', old.inbound!]] as const) {
      const g = f[side]
      if (!('value' in g)) throw new Error(`${side} 값 없음`)
      const v = g.value
      expect(v.flightNo).toMatchObject({ value: leg.flightNo })
      expect(v.airline).toMatchObject({ value: '대한항공' })
      expect(v.depAirport).toMatchObject({ value: `${leg.departureAirport}(${leg.departureAirportCode})` })
      expect(v.arrAirport).toMatchObject({ value: `${leg.arrivalAirport}(${leg.arrivalAirportCode})` })
      expect(v.duration).toMatchObject({ value: leg.durationText })
    }
    const out = (f.out as { value: { depAt: unknown; arrAt: unknown } }).value
    const back = (f.back as { value: { depAt: unknown; arrAt: unknown } }).value
    expect(out.depAt).toMatchObject({ value: '2026-12-13 10:55' })
    expect(out.arrAt).toMatchObject({ value: '17:20' })
    expect(back.depAt).toMatchObject({ value: '21:00' })
    expect(back.arrAt).toMatchObject({ value: '2026-12-20 17:20' })
  })

  it('content.ts 항공: 옛 구간 칸 10개씩 전부(이름·코드·날짜·시각·소요)', () => {
    const c = extractHanjintourContent({ eventDetail: body })
    if (!('value' in c.flight)) throw new Error('flight 값 없음')
    const { out, in: back } = c.flight.value
    expect(out).toEqual({ airline: '대한항공', flightNo: 'KE907', depAirport: 'ICN', arrAirport: 'LHR', depTime: '10:55', arrTime: '17:20', depAirportName: '인천공항', arrAirportName: '런던', depDate: '2026-12-13', arrDate: null, durationText: '약 14시간 25분' })
    expect(back).toEqual({ airline: '대한항공', flightNo: 'KE902', depAirport: 'CDG', arrAirport: 'ICN', depTime: '21:00', arrTime: '17:20', depAirportName: '파리', arrAirportName: '인천공항', depDate: null, arrDate: '2026-12-20', durationText: '약 12시간 20분' })
  })
})
