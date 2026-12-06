import { describe, expect, it } from 'vitest'
import fixture from '@/lib/parse2/hanjintour/__fixtures__/screen-raw-KW41B17-trim.json'
import { hasValue } from '@/lib/parse2/common/spec'
import { extractHanjintourContent, hanjinMealText } from '@/lib/parse2/hanjintour/content'
import { buildHanjinContentCompare, cardDepartureIso, hanjintourContentRawFromScreen, screenSummaryWord } from '@/lib/parse2/hanjintour/screen-content-compare'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

const raw = fixture as unknown as HanjintourScreenRaw

describe('한진 내용 칸 추출 (KW41B17 저장 원문, 연락처 제거본)', () => {
  const c = extractHanjintourContent(hanjintourContentRawFromScreen(raw))
  it('포함·불포함·추가요금은 서로 다른 칸이고 독실료는 추가요금 칸에만 있다', () => {
    expect(hasValue(c.included) && c.included.value).toHaveLength(5)
    expect(hasValue(c.excluded) && c.excluded.value).toHaveLength(4)
    expect(hasValue(c.singleRoom) && c.singleRoom.value).toEqual({ amount: 1200000, currency: 'KRW', placement: 'extra_charge' })
    expect(c.singleRoomMisplaced).toEqual({ inIncluded: false, inExcluded: false })
  })
  it('가이드 경비·호텔 등급은 원문 글자 그대로', () => {
    expect(hasValue(c.guideFee) && c.guideFee.value.adult).toBe('110 EUR(유로)')
    expect(hasValue(c.hotelGrade) && c.hotelGrade.value).toContain('4성급')
  })
  it('선택관광·쇼핑은 목록이 비고 hasOptr=false 이면 0건 값, 화면 글자도 없음', () => {
    expect(hasValue(c.optionalTours) && c.optionalTours.value).toEqual([])
    expect(hasValue(c.shopping) && c.shopping.value.count).toBe(0)
    expect(screenSummaryWord(raw.pageText ?? '', '쇼핑')).toBe('없음')
    expect(screenSummaryWord(raw.pageText ?? '', '선택관광')).toBe('없음')
  })
  it('일차 8개, 식사는 조·중·석 따로, 코드만 있는 칸은 코드를 뜻으로 바꾸지 않는다', () => {
    expect(c.days.map((d) => d.day)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(hasValue(c.days[0]!.lunch) && c.days[0]!.lunch.value).toBe('기내식')
    expect(hasValue(c.days[0]!.breakfast)).toBe(false)
    expect(hanjinMealText('ML_TP_015', '')).toEqual({ reason: 'NOT_IN_RAW', detail: '글자 빈칸(화면도 빈칸), 코드 ML_TP_015' })
    expect(c.days[0]!.hotels).toMatchObject({ value: [{ nameKr: '홀리데이 인 런던 - 웨스트' }] })
  })
  it('원문이 없으면 사유 RAW_NOT_STORED, 선택관광 목록 모양을 모르면 fail 사유', () => {
    const none = extractHanjintourContent({})
    expect('reason' in none.included && none.included.reason).toBe('RAW_NOT_STORED')
    const hasOptr = extractHanjintourContent({ eventDetail: { detail: { hasOptr: true } }, schedule: { optionalList: null } })
    expect('reason' in hasOptr.optionalTours && hasOptr.optionalTours.reason).toBe('RAW_HAS_VALUE_PARSED_EMPTY')
    const filled = extractHanjintourContent({ eventDetail: { detail: { hasOptr: true } }, schedule: { optionalList: [{ x: 1 }] } })
    expect('reason' in filled.optionalTours && filled.optionalTours.reason).toBe('RAW_HAS_VALUE_PARSED_EMPTY')
  })
  it('독실 줄이 포함 목록에 섞이면 오배치로 잡는다', () => {
    const r = extractHanjintourContent({ eventDetail: { detail: { inclMtrCntn: '왕복항공료\n독실사용료 0원' } } })
    expect(r.singleRoomMisplaced.inIncluded).toBe(true)
  })
})

describe('한진 내용 칸 확인표 틀', () => {
  it('화면 글자에 API 값이 모두 있고 DB 가 비어 있으면 db_empty, 실패 0', () => {
    const t = buildHanjinContentCompare(raw)
    const withApi = t.cells.filter((x) => x.api != null)
    const missing = withApi.filter((x) => x.inScreenText === false)
    // 호텔 등급·식사 요약·핵심 포인트 비고는 원문상 숨은 탭 글자라 pageHtml 이 있어야 화면 글자로 잡힌다(이 시험 원문엔 pageHtml 없음)
    expect(missing.map((x) => x.field).sort()).toEqual(['식사 요약(상품 단위)', '호텔 등급(상품 단위 글자)', '유의사항(핵심 포인트 비고)'].sort())
    expect(t.cells.filter((x) => x.verdict === 'diff')).toHaveLength(0)
    expect(t.cells.find((x) => x.field === '8일차 중식')?.apiReason).toContain('ML_TP_900')
  })
  it('DB 값이 API 와 다르면 diff', () => {
    const t = buildHanjinContentCompare(raw, { includedText: '다른 값', days: [{ day: 2, body: null, hotel: null, breakfast: '호텔식', lunch: null, dinner: null }] })
    expect(t.cells.find((x) => x.field === '포함사항')?.verdict).toBe('diff')
    expect(t.cells.find((x) => x.field === '2일차 조식')?.verdict).toBe('same')
  })
  it('눌린 날짜와 카드 출발일이 다르면 잡고, 20·27일 칸을 따로 보고한다', () => {
    expect(cardDepartureIso('마감 26.12.13 (일) 10:55 ~ 26.12.20 (일)')).toBe('2026-12-13')
    const card = (iso: string, text: string) => ({ label: 'x', iso, cellPrice: null, listAfterText: null, cards: [{ raw_card_text: text }] })
    const r = {
      ...raw,
      months: [{ ym: '2026-12', calendarText: null, clicks: [card('2026-12-20', '26.12.20 (일) 10:55'), card('2026-12-27', '26.12.13 (일) 10:55')] }],
    } as unknown as HanjintourScreenRaw
    const t = buildHanjinContentCompare(r)
    expect(t.cardDates.map((x) => x.same)).toEqual([true, false])
    expect(t.focusDays).toEqual({ '20': 'ok', '27': 'mismatch' })
    expect(buildHanjinContentCompare(raw).focusDays).toEqual({ '20': 'not_clicked', '27': 'not_clicked' })
  })
})
