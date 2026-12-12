import { describe, expect, it } from 'vitest'
import { extractHanjintourContent } from './content'

// 저장 원문(NCloud hanjintour, 12/12) optionalList·optionalSubList 발췌 — 이름·요금 글만
const schedule = {
  optionalList: [
    { cntsStsngOptnNo: 'CSO0000195', optrNm: '만봉호 유람선', optrDesc: '만봉호를 유람선 탑승하고 관광 하십니다.' },
    { cntsStsngOptnNo: 'CSO0000999', optrNm: '금액 없는 관광', optrDesc: '' },
  ],
  optionalSubList: [
    { cntsStsngOptnNo: 'CSO0000195', optrArtclNm: '만봉호 유람선', curcd: 'CUR_002', adltCst: 50, optrFare: '50 USD(미국 달러)' },
    { cntsStsngOptnNo: 'CSO0000219', optrArtclNm: '발+전신마사지', curcd: 'CUR_002', adltCst: 50, optrFare: '50 USD(미국 달러)' },
  ],
}

describe('한진 선택관광 — optionalSubList 요금 글 그대로(12/12)', () => {
  it('금액·통화는 요금 글에 적힌 그대로, priceText 원문 보존, 금액 없는 머리 행은 금액 비움', () => {
    const c = extractHanjintourContent({ schedule, eventDetail: { detail: { gdsNo: 'X', hasOptr: true } } } as never)
    expect(c.optionalTours).toMatchObject({
      value: [
        { name: '만봉호 유람선', price: 50, currency: 'USD', priceText: '50 USD(미국 달러)' },
        { name: '발+전신마사지', price: 50, currency: 'USD', priceText: '50 USD(미국 달러)' },
        { name: '금액 없는 관광', price: null, currency: null },
      ],
    })
  })
})
