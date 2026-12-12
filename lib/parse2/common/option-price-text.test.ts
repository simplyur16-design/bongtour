import { describe, expect, it } from 'vitest'
import fx from './__fixtures__/option-price-1212.json'
import { readOptionalTourPriceFromDescription, readOptionalTourPriceFromPriceField, readOptionalTourPriceFromRow } from './option-price-text'
import { parseYbtourContentFromStored } from '@/lib/parse2/ybtour/content'
import { parseHanatourContentFromStored } from '@/lib/parse2/hanatour/content'
import { parseVerygoodContentFromText } from '@/lib/parse2/verygoodtour/content'
import { hasValue } from './spec'

/** 사장님 12/12 12:03 "파셔에서 현지 옵션관광 가격 못가져오고있는데?" — 저장 원문(DB 12/12 발췌)만으로 확인 */
describe('선택관광 금액 원문 읽기(글자 그대로, 추정 없음)', () => {
  it('요금 칸: 통화 붙은 금액만, 통화는 적힌 것만', () => {
    expect(readOptionalTourPriceFromPriceField('130유로')).toEqual({ amount: 130, currency: 'EUR', text: '130유로' })
    expect(readOptionalTourPriceFromPriceField('$30')).toEqual({ amount: 30, currency: null, text: '$30' })
    expect(readOptionalTourPriceFromPriceField('AUD$70')).toMatchObject({ amount: 70, currency: 'AUD' })
    expect(readOptionalTourPriceFromPriceField('9만원(1인당, 성인/소아 동일)')).toMatchObject({ amount: 90000, currency: 'KRW', text: '9만원' })
    expect(readOptionalTourPriceFromPriceField('현지 문의')).toBeNull()
  })
  it('설명 글: 요금 표시 뒤 금액만 — 팁·표시 없는 숫자는 읽지 않음', () => {
    expect(readOptionalTourPriceFromDescription('선택관광 상세 소요시간 약 30분 1인요금 60 EUR 대체일정')).toMatchObject({ amount: 60, currency: 'EUR' })
    expect(readOptionalTourPriceFromDescription('※ 매너팁 별도 지불(모든 마사지 동일) 60분-USD2 / 90분-USD3')).toBeNull()
    expect(readOptionalTourPriceFromDescription('118개의 인공섬과 자연섬')).toBeNull()
    expect(readOptionalTourPriceFromDescription('정원과 공원 3곳 2,000원 상당')).toBeNull()
    expect(readOptionalTourPriceFromRow([null], ['(인솔자 동행) 60유로'])).toBeNull()
  })
})

describe('공급사 파서 — 저장 원문에 금액이 있으면 빠짐 0', () => {
  it('노랑풍선: 저장 금액 칸 비고 priceText 만 있는 행', () => {
    const c = parseYbtourContentFromStored({ code: fx.ybtour.code, optstruct: JSON.stringify(fx.ybtour.optstruct), hasopt: true, ss: {} } as never)
    const rows = c.optionalTours.rows
    expect(rows.length).toBe(fx.ybtour.optstruct.length)
    for (const [i, r] of rows.entries()) {
      expect(hasValue(r.adult)).toBe(true)
      expect(r.priceText).toBe(fx.ybtour.optstruct[i]!.priceText)
    }
    expect(rows[0]!.adult).toMatchObject({ value: 130 })
    expect(rows[0]!.currency).toMatchObject({ value: 'EUR' })
  })
  it('하나투어: 설명 글 금액(성인/아동 USD 65·1시간 USD 20) — 저장 금액이 있으면 저장값 유지', () => {
    for (const p of fx.hanatour) {
      const c = parseHanatourContentFromStored({ code: p.code, optstruct: JSON.stringify(p.optstruct), hasopt: true, ss: {} } as never)
      p.optstruct.forEach((s: Record<string, unknown>, i: number) => {
        const stored = (s.priceAdult ?? s.adultPrice) as number | null
        const r = c.optionalTours.rows[i]!
        if (typeof stored === 'number' && stored > 0) expect(r.adult).toMatchObject({ value: stored })
        const desc = String(s.description ?? '')
        if (/요금\s*-\s*성인\/아동\s*USD\s*\d+/.test(desc)) expect(hasValue(r.adult)).toBe(true)
      })
    }
    const ar = parseHanatourContentFromStored({ code: 'ARP201261225TWA', optstruct: JSON.stringify(fx.hanatour[0]!.optstruct), hasopt: true, ss: {} } as never)
    const massage = ar.optionalTours.rows.find((r) => r.name === '전신마사지')!
    expect(massage.adult).toMatchObject({ value: 20 })
    expect(massage.currency).toMatchObject({ value: 'USD' })
  })
  it('참좋은여행: 비용 칸 \'$20/인\'·\'320유로 약30-40분\'·\'$40(만12세이상)/인\' 모두 금액 읽음', () => {
    for (const p of fx.verygoodtour) {
      const c = parseVerygoodContentFromText({ text: p.text, optstruct: p.optstruct, ss: {} })
      expect(c.optionalTours.rows.length).toBeGreaterThan(0)
      for (const r of c.optionalTours.rows) expect(hasValue(r.adult)).toBe(true)
    }
    const lao = parseVerygoodContentFromText({ text: fx.verygoodtour[0]!.text, optstruct: fx.verygoodtour[0]!.optstruct, ss: {} })
    expect(lao.optionalTours.rows[0]!.adult).toMatchObject({ value: 20 })
    const tr = parseVerygoodContentFromText({ text: fx.verygoodtour[2]!.text, optstruct: fx.verygoodtour[2]!.optstruct, ss: {} })
    expect(tr.optionalTours.rows[0]!.adult).toMatchObject({ value: 320 })
    expect(tr.optionalTours.rows[0]!.currency).toMatchObject({ value: 'EUR' })
  })
})

describe('요금 칸 금액 여러 개 (노랑 해양스포츠 12/12)', () => {
  it('적힌 금액을 순서대로 전부 읽고 첫 금액·문구는 그대로', () => {
    const r = readOptionalTourPriceFromPriceField('5분/$20, $30, $80')
    expect(r?.amount).toBe(20)
    expect(r?.amounts?.map((a) => a.amount)).toEqual([20, 30, 80])
    expect(r?.amounts?.map((a) => a.text)).toEqual(['$20', '$30', '$80'])
    expect(r?.amounts?.every((a) => a.currency === null)).toBe(true)
  })
  it('금액 하나면 amounts 없음', () => {
    expect(readOptionalTourPriceFromPriceField('130유로')?.amounts).toBeUndefined()
  })
})

describe('요금 변경 문구 — 바뀐 금액(12/12 앤텔로프 캐년)', () => {
  it("'기존 $75 -> 변경 $85' 는 85, 문구 그대로, '$'만이라 통화는 정하지 않음", () => {
    const raw = '앤텔로프 캐년에서 나바호 원주민(Native American) 투어 가이드와 함께 약 1시간 가량 앤텔로프 캐년의 구석 구석을 둘러봅니다. ※현지인 가이드팁 별도 : U$2 / 1인 **2026년 3월 입장부터 기존 $75 -> 변경 $85로 요금 인상되었습니다.'
    const r = readOptionalTourPriceFromDescription(raw)
    expect(r?.amount).toBe(85)
    expect(r?.text).toBe('기존 $75 -> 변경 $85')
    expect(r?.currency).toBeNull()
  })
})


describe('노랑 요금 칸 금액 여러 개 → 파서 출력(12/12)', () => {
  it('저장 금액이 있어도 없어도 priceAmounts 에 전부, priceText 는 요금 칸 원문 그대로', () => {
    const optstruct = JSON.stringify([
      { tourName: '해양스포츠', adultPrice: 20, currency: 'USD', priceText: '5분/$20, $30, $80' },
      { tourName: '해양스포츠2', adultPrice: 0, priceText: '5분/$20, $30, $80' },
    ])
    const rows = parseYbtourContentFromStored({ code: 'X', optstruct, hasopt: true, ss: {} } as never).optionalTours.rows
    for (const r of rows) {
      expect(r.priceAmounts?.map((a) => a.amount)).toEqual([20, 30, 80])
      expect(r.priceText).toBe('5분/$20, $30, $80')
    }
  })
})

