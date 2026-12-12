import { describe, expect, it } from 'vitest'
import fx from '@/lib/__fixtures__/supplier7-ncloud-lotte-kyowon-1212.json'
import { normalizeSupplier7Raw, SUPPLIER7_ADAPTERS } from '@/lib/register-supplier7-raw'
import { lottetourKeyPointsFromBasicHtml, lottetourOptionalToursFromText, lottetourNcloudContent } from '@/lib/parse2/lottetour/ncloud-content'
import { kyowonKeyPointsText } from '@/lib/parse2/kyowontour/content'

const lotte = fx.lottetour as Record<string, Record<string, string>>
const kyowon = fx.kyowontour as Record<string, unknown>

describe('롯데 저장 원문 → 핵심 포인트·선택관광 (lottetour-ncloud-content-1212)', () => {
  it('저장 원문 4개 모두 핵심 POINT 를 [관광] 머리와 원문 글자 그대로 읽는다', () => {
    expect(Object.keys(lotte).length).toBe(4)
    for (const [code, j] of Object.entries(lotte)) {
      const kp = lottetourKeyPointsFromBasicHtml(j.basicAjaxHtml)
      expect(kp, code).toBeTruthy()
      expect(kp!.startsWith('[관광]\n'), code).toBe(true)
      expect(kp).not.toMatch(/<[a-z]/i)
    }
    expect(lottetourKeyPointsFromBasicHtml(lotte['D01A261221RS003'].basicAjaxHtml)).toContain('[식사]')
    expect(lottetourKeyPointsFromBasicHtml(lotte['D01A261221RS003'].basicAjaxHtml)).toContain('아다치 미술관')
  })
  it('NO옵션 상품 4개는 선택관광 안내문만 있어 항목 0 (지어내지 않음)', () => {
    for (const j of Object.values(lotte)) expect(lottetourNcloudContent(j).optionalTours).toEqual([])
  })
  it('저장 DB 원문 모양(E01A260723KE001·E04A270412EK000): 이름·통화·금액을 적힌 그대로', () => {
    const text = [
      '선택관광은 상품가격에 불포함 입니다.',
      '베니스 수상택시 선택관광 상세 소요시간 약 30분 1인요금 60 EUR 대체일정 근처 자유시간 가이드 N 베니스 본섬 내부운하를 따라 … 상세보기',
      '로마 벤츠투어 선택관광 상세 소요시간 약 3시간 1인요금 70 EUR 대체일정 도보로 로마 시내 관광 가이드 N … 상세보기',
      '산토리니 선셋 크루즈 선택관광 상세 소요시간 약 5시간 소요 1인요금 €200 대체일정 자유시간 가이드 … 상세보기',
      '요금미정 투어 선택관광 상세 소요시간 약 1시간 1인요금 현지문의 상세보기',
    ].join('\n')
    expect(lottetourOptionalToursFromText(text)).toEqual([
      { name: '베니스 수상택시', adultPrice: 60, currency: 'EUR', priceText: '1인요금 60 EUR' },
      { name: '로마 벤츠투어', adultPrice: 70, currency: 'EUR', priceText: '1인요금 70 EUR' },
      { name: '산토리니 선셋 크루즈', adultPrice: 200, currency: 'EUR', priceText: '1인요금 €200' },
      { name: '요금미정 투어', adultPrice: null, currency: null, priceText: null },
    ])
  })
  it('공통 경로 어댑터: 롯데 원문 → product.highlightPointsRaw·박/일', () => {
    expect(SUPPLIER7_ADAPTERS.has('lottetour')).toBe(true)
    const raw = normalizeSupplier7Raw('lottetour', 'D01A261221RS003', lotte['D01A261221RS003'])
    expect(raw?.product.highlightPointsRaw).toContain('[관광]')
    expect(raw?.product.optionalToursStructured).toBeUndefined()
  })
})

describe('교원 탭1 point[] → 핵심 포인트 제목+본문 (key-points-kyowon-body-1212)', () => {
  it('제목 — 본문, 본문이 같거나 없으면 제목만', () => {
    expect(kyowonKeyPointsText([{ title: '마드리드 왕궁', body: '바로크식의 아름다운 왕궁' }, { title: '10대 맛체험', body: '10대 맛체험' }, { title: 'A', body: '' }])).toBe('마드리드 왕궁 — 바로크식의 아름다운 왕궁\n10대 맛체험\nA')
  })
  it('공통 경로 어댑터: 교원 저장 원문 → highlightPointsRaw (본문 포함)', () => {
    expect(SUPPLIER7_ADAPTERS.has('kyowontour')).toBe(true)
    for (const [code, j] of Object.entries(kyowon)) {
      const raw = normalizeSupplier7Raw('kyowontour', code, j)
      expect(raw?.product.highlightPointsRaw, code).toContain(' — ')
    }
  })
  it('탭이 없는 모양은 null(BAD_RAW_SHAPE)', () => {
    expect(normalizeSupplier7Raw('kyowontour', 'X', { tourCode: 'X' })).toBeNull()
  })
})
