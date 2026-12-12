import { describe, expect, it } from 'vitest'
import { hasValue } from '@/lib/parse2/common/spec'
import { extractHanjintourContent } from '@/lib/parse2/hanjintour/content'

const detail = {
  gdsNo: 'KW41B17',
  catePath: '메인 > 패키지여행 > 유럽/아프리카/중동 > 서유럽 > 영국',
  displayCountries: [{ rgnKrnm: '프랑스' }, { rgnKrnm: '영국' }, { rgnKrnm: '대한민국' }],
  minNope: 4,
  trPrdNody: 8,
  trPrdLodgNody: 6,
  gdsItrd1Val: '🚨 4명 출발 가능',
  gdsCorePntKyftCntn: '최소 4명 출발 가능한 상품\n정해진 식당이 아닌 현지 맛집',
  dpfcArlnNm: '대한항공', dpfcFltschNm: 'KE907', dpfcDprtArptCd: 'ICN', dpfcDestArptCd: 'LHR', dpfcDprtTofHr: '10', dpfcDprtTofMi: '55', dpfcDestArvlHr: '17', dpfcDestArvlMi: '20',
  rthcArlnNm: '대한항공', rthcFltschNm: 'KE902', rthcDprtArptCd: 'CDG', rthcDestArptCd: 'ICN', rthcDprtTofHr: '21', rthcDprtTofMi: '00', rthcDestArvlHr: '17', rthcDestArvlMi: '20',
}

describe('한진 상품 단위 내용 칸(공급사명·유형·지역·박일·설명·항공)은 event-detail 원문에서만', () => {
  const c = extractHanjintourContent({ eventDetail: { detail } })
  it('값이 원문 그대로 나온다', () => {
    expect(c.supplierName).toMatchObject({ value: '한진관광' })
    expect(c.productType).toMatchObject({ value: '패키지여행' })
    expect(c.region).toMatchObject({ value: { path: ['유럽/아프리카/중동', '서유럽', '영국'], countries: ['프랑스', '영국'] } })
    expect(c.minPax).toMatchObject({ value: 4 })
    expect(c.period).toMatchObject({ value: { days: 8, nights: 6 } })
    // 12/12: 핵심 포인트(gdsCorePntKyftCntn)는 소개 글과 섞지 않고 keyPoints 칸으로 따로 — 줄은 하나도 빠지지 않는다
    expect(c.descriptionRaw).toMatchObject({ value: ['🚨 4명 출발 가능'] })
    expect(c.keyPoints).toMatchObject({ value: ['최소 4명 출발 가능한 상품', '정해진 식당이 아닌 현지 맛집'] })
    expect([...(c.descriptionRaw as { value: string[] }).value, ...(c.keyPoints as { value: string[] }).value]).toHaveLength(3)
    expect(c.flight).toMatchObject({
      value: { out: { airline: '대한항공', flightNo: 'KE907', depAirport: 'ICN', arrAirport: 'LHR', depTime: '10:55', arrTime: '17:20' }, in: { flightNo: 'KE902', depTime: '21:00' } },
    })
  })
  it('원문이 없으면 RAW_NOT_STORED, 칸이 비면 NOT_IN_RAW(추측 없음)', () => {
    const none = extractHanjintourContent({})
    for (const g of [none.supplierName, none.productType, none.region, none.period, none.descriptionRaw, none.keyPoints, none.flight]) expect(hasValue(g)).toBe(false)
    expect(none.productType).toMatchObject({ reason: 'RAW_NOT_STORED' })
    const empty = extractHanjintourContent({ eventDetail: { detail: { gdsNo: 'X' } } })
    expect(empty.productType).toMatchObject({ reason: 'NOT_IN_RAW' })
    expect(empty.flight).toMatchObject({ reason: 'NOT_IN_RAW' })
  })
})
