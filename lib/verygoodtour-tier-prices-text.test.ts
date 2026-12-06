import { describe, expect, it } from 'vitest'
import { htmlToVerygoodPlainText, parseVerygoodTierPricesFromText } from '@/lib/verygoodtour-tier-prices-text'
import { parseVerygoodProCodeDetailMetaFromHtml } from '@/lib/verygoodtour-procode-detail-meta'

// 원문 조각: 저장 본문(AGP9523-261129TW06·APP1982-2612037C35, PackageDetail HTML 을 태그 제거한 텍스트) 그대로
const AGP9523 =
  '상품가격 성인 749,000 원 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 유류할증료 247,000 원 포함 아동 749,000 원 0 1 2 3 4 5 6 7 8 9 10 유류할증료 247,000 원 포함 유아 100,000 원 0 1 2 3 4 5 6 7 8 9 10 유류할증료 0 원 포함 * 객실 1인 1실 사용 시 : 400,000 원 총 금액 749,000 원 무이자할부'

describe('참좋은 상세 상품가격 표 → 성인·아동·유아 원문 금액', () => {
  it('성인·아동·유아를 라벨 바로 뒤 금액으로 읽고, 유류할증료·1인1실·총 금액은 안 읽는다', () => {
    expect(parseVerygoodTierPricesFromText(AGP9523)).toEqual({ adult: 749000, child: 749000, infant: 100000 })
  })
  it('아동만 있고 유아가 없으면 유아 null(대체값 없음)', () => {
    expect(parseVerygoodTierPricesFromText('상품가격 성인 599,000 원 아동 599,000 원 * 객실 1인 1실 사용 시 : 100,000 원 총 금액 599,000 원')).toEqual({
      adult: 599000,
      child: 599000,
      infant: null,
    })
  })
  it('상품가격 표가 없으면 null', () => {
    expect(parseVerygoodTierPricesFromText('유아용 유동식 반입 가능 100,000 원')).toBeNull()
  })
  it('HTML 태그 사이에 금액이 나뉘어 있어도 같은 값', () => {
    const html = `<div class="price"><h4>상품가격</h4><dl><dt>성인</dt><dd><strong>1,849,000</strong>원</dd></dl>
      <dl><dt>아동</dt><dd><strong>1,399,000</strong>원</dd></dl><dl><dt>유아</dt><dd><strong>100,000</strong>원</dd></dl>
      <p>총 금액 1,849,000 원</p></div>`
    expect(parseVerygoodTierPricesFromText(htmlToVerygoodPlainText(html))).toEqual({ adult: 1849000, child: 1399000, infant: 100000 })
  })
})

describe('ProCode 상세 메타: 유아가 빈칸 원인 수정(productJson 은 성인가만)', () => {
  it('productJson 성인가 + 상품가격 표 아동·유아', () => {
    const html = `
      var productJson = {
        "product_code": "AGP9523-261129TW06",
        "airline": "트리니티항공",
        "minimum_booking_count": 6,
        "departure_status": "출발확정",
        "booking_status": "예약가능",
        "price": 749000
      };
      <div>${AGP9523.replace(/ /g, ' </span><span>')}</div>`
    expect(parseVerygoodProCodeDetailMetaFromHtml('AGP9523-261129TW06', html)).toMatchObject({
      adultPrice: 749000,
      childPrice: 749000,
      infantPrice: 100000,
    })
  })
  it('표가 없으면 아동·유아 null (기존 필드는 그대로)', () => {
    const html = `var productJson = {"product_code":"X-2606243N5D","booking_status":"예약가능","price":652000};`
    expect(parseVerygoodProCodeDetailMetaFromHtml('X-2606243N5D', html)).toMatchObject({
      adultPrice: 652000,
      childPrice: null,
      infantPrice: null,
    })
  })
})
