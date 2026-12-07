import { describe, expect, it } from 'vitest'
import { finalizeModetourProductPriceTable } from '@/lib/register-modetour-price'

/**
 * 모두투어 PC 본문 세로 가격표 회귀(2026-12-08 fit-mt-0008·0019·0042 유아 칸 오염).
 * 표 밖 본문의 우편번호·전화번호 끝자리가 유아 칸에 들어가면 안 된다. 번호는 모양만 같은 가짜 값.
 */
const head = (tiers: string[]) =>
  ['상품가격', '구분', '', ...tiers.flatMap((t) => [t, ''])].join('\n')

const amount = (won: string, fuel: string, tax?: string) =>
  [won, '', `· 유류할증료 ${fuel} 포함`, '', ...(tax ? [`· 제세공과금 ${tax} 포함`, ''] : [])].join('\n')

const tail = [
  '- 해당 상품은 개별 항공권 운영상품으로 예약시점에 따라 항공료 추가비용이 발생할 수 있습니다.',
  '',
  '선택경비',
  '- 1인 객실 사용시 추가요금이 발생됩니다. (1인 객실 추가 사용료 300,000원)',
  '',
  '#비오스 언덕',
  '주소 : 〒 900-1234',
  '전화/팩스 : TEL.000-000-0000',
  '*HOTEL : Sample Hotel',
  'TEL : +81-00-000-5678',
  '현지 비상연락처 001-000-000-4321',
].join('\n')

describe('finalizeModetourProductPriceTable — 세로 가격표 끝에서 멈춤', () => {
  it('칸 4·금액 3(fit-mt-0008 모양): 남는 유아 칸은 비우고 우편번호·전화번호를 넣지 않는다', () => {
    const body = [
      head(['성인', '(만 12세 이상)', '아동 Extra Bed', '(만 12세 미만)', '아동 No Bed', '(만 12세 미만)', '유아', '(만 2세 미만)']),
      '상품가격',
      '',
      amount('889,000원', '118,400원', '45,000원'),
      amount('882,000원', '118,400원', '38,000원'),
      amount('100,000원', '0원'),
      tail,
    ].join('\n')
    const t = finalizeModetourProductPriceTable(null, body)
    expect(t).toEqual({
      adultPrice: 889000,
      childExtraBedPrice: 882000,
      childNoBedPrice: 100000,
      infantPrice: null,
    })
  })

  it('칸 3(성인·아동 Extra Bed·유아)·금액 3(fit-mt-0019 모양): 유아는 표의 3번째 금액', () => {
    const body = [
      head(['성인', '(만 12세 이상)', '아동 Extra Bed', '(만 12세 미만)', '유아', '(만 2세 미만)']),
      '상품가격',
      '',
      amount('499,000원', '86,000원', '33,900원'),
      amount('499,000원', '86,000원', '33,900원'),
      amount('79,000원', '0원'),
      tail,
    ].join('\n')
    const t = finalizeModetourProductPriceTable(null, body)
    expect(t?.adultPrice).toBe(499000)
    expect(t?.childExtraBedPrice).toBe(499000)
    expect(t?.infantPrice).toBe(79000)
  })

  it('칸 3(성인·아동 No Bed·유아)·금액 3(fit-mt-0042 모양): 유아는 표의 3번째 금액', () => {
    const body = [
      head(['성인', '(만 12세 이상)', '아동 No Bed', '(만 12세 미만)', '유아', '(만 2세 미만)']),
      '상품가격',
      '',
      amount('968,000원', '237,000원', '56,000원'),
      amount('680,200원', '237,000원', '56,000원'),
      amount('150,000원', '0원'),
      tail,
    ].join('\n')
    const t = finalizeModetourProductPriceTable(null, body)
    expect(t?.adultPrice).toBe(968000)
    expect(t?.childNoBedPrice).toBe(680200)
    expect(t?.infantPrice).toBe(150000)
  })

  it('칸 4·금액 4 정상 표는 그대로 4칸 모두 채운다', () => {
    const body = [
      head(['성인', '(만 12세 이상)', '아동 Extra Bed', '(만 12세 미만)', '아동 No Bed', '(만 12세 미만)', '유아', '(만 2세 미만)']),
      '상품가격',
      '',
      amount('1,290,000원', '120,000원', '50,000원'),
      amount('1,190,000원', '120,000원', '50,000원'),
      amount('1,090,000원', '120,000원', '50,000원'),
      amount('200,000원', '0원'),
      tail,
    ].join('\n')
    expect(finalizeModetourProductPriceTable(null, body)).toEqual({
      adultPrice: 1290000,
      childExtraBedPrice: 1190000,
      childNoBedPrice: 1090000,
      infantPrice: 200000,
    })
  })
  it('유아 금액이 1인 객실 추가 사용료와 같아도 표 금액이면 유지(성인가로 채우지 않음)', () => {
    const body = [
      head(['성인', '(만 12세 이상)', '아동 Extra Bed', '(만 12세 미만)', '유아', '(만 2세 미만)']),
      '상품가격',
      '',
      amount('699,000원', '158,800원', '0원'),
      amount('699,000원', '158,800원', '0원'),
      amount('100,000원', '0원'),
      '-',
      '선택경비',
      '- 1인 객실 사용시 추가요금이 발생됩니다. (1인 객실 추가 사용료 100,000원)',
    ].join('\n')
    const t = finalizeModetourProductPriceTable(null, body)
    expect(t?.adultPrice).toBe(699000)
    expect(t?.infantPrice).toBe(100000)
  })
})
