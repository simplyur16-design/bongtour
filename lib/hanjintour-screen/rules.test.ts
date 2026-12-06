import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  calendarCellDedupeKey,
  cardPriceFromText,
  cardTitleFromRaw,
  cellLabel,
  classifyBlockingDialog,
  hasScheduleDayToken,
  isLoginCloseControl,
  isNextMonthControl,
  isNextMonthControlWithPlainLabel,
  isOpenDepartureModalControl,
  isPricedDayCellText,
  isScheduleExpandControl,
  nextInferredYm,
  parseIsoDate,
  scheduleBlockScore,
  scheduleTabScore,
  ymFromText,
  ymFromCalendarHeader,
  isoFromCalendarCellAttr,
  assertHanjintravelUrl,
} from '@/lib/hanjintour-screen/rules'
import { enrichHanjintourDepartureCardFromRaw } from '@/lib/hanjintour-screen/legacy/hanjintour-enrich-card-from-raw'
import type { HanjintourDepartureCardSnapshot } from '@/lib/hanjintour-screen/legacy/hanjintour-types'

const fx = (n: string) => fs.readFileSync(path.join(__dirname, '__fixtures__', n), 'utf8')
// 2026-04 옛 화면 수집 때 저장한 KW36098 모달 글자(7ac7c8e0^ DEV/fixtures/hanjintour-kw36098-after-departure-click.txt)
const AFTER_CLICK = fx('kw36098-after-departure-click.txt')
const dialog = (i: number) => AFTER_CLICK.split(/--- dialog \d+ len=\d+ ---\n/)[i + 1]!.trim()

describe('한진 화면 규칙(옛 e2e-scraper·schedule-live-fetch 그대로)', () => {
  it('출발일 변경 버튼: 80자 이하 + 글자 일치만', () => {
    expect(isOpenDepartureModalControl('출발일 변경출발일 변경')).toBe(true)
    expect(isOpenDepartureModalControl('출발일  변경')).toBe(true)
    expect(isOpenDepartureModalControl(`출발일 변경 ${'가'.repeat(80)}`)).toBe(false)
    expect(isOpenDepartureModalControl('출발일')).toBe(false)
  })

  it('막는 팝업: 로그인·90일 비밀번호 안내는 닫고, 달력 모달은 건드리지 않음 (실제 모달 글자)', () => {
    expect(classifyBlockingDialog(dialog(0), false)).toBe('login')
    expect(classifyBlockingDialog(dialog(1), false)).toBe('pwd_nudge')
    expect(classifyBlockingDialog(dialog(2), true)).toBeNull()
    expect(classifyBlockingDialog(dialog(0), true)).toBeNull()
    expect(isLoginCloseControl('닫기', '')).toBe(true)
    expect(isLoginCloseControl('로그인', '팝업 닫기')).toBe(true)
    expect(isLoginCloseControl('로그인', '')).toBe(false)
  })

  it('달력 칸: 일+만 붙은 칸만, 요일 머리·가격만 칸·~ 끝 칸 제외', () => {
    expect(isPricedDayCellText('17359만')).toBe(true)
    expect(isPricedDayCellText('17 359만')).toBe(true)
    expect(isPricedDayCellText('9 1,990,000원')).toBe(true)
    expect(isPricedDayCellText('일월화수목금토123359만')).toBe(false)
    expect(isPricedDayCellText('3,596,000원~')).toBe(false)
    expect(isPricedDayCellText('3,596,000원')).toBe(false)
    expect(isPricedDayCellText('12')).toBe(false) // 옛 verify 시나리오 6: 가격 없는 날짜 제외
    expect(isPricedDayCellText('x')).toBe(false)
    expect(calendarCellDedupeKey('17 359만', '<td>17</td>')).toBe('17|359만|<td>17</td>')
  })

  it('칸 라벨·날짜: 부모 글자 40자 이하면 부모, 17359만 → 17일', () => {
    expect(cellLabel('359만', '17359만')).toBe('17359만')
    expect(cellLabel('359만', 'x'.repeat(41))).toBe('359만')
    expect(parseIsoDate('17359만', '2026-04')).toBe('2026-04-17')
    expect(parseIsoDate('9 1,990,000원', '2026-04')).toBe('2026-04-09')
    expect(parseIsoDate('17359만', null)).toBeNull()
    expect(parseIsoDate('17 359만', '2026-04')).toBe('2026-04-17')
    expect(parseIsoDate('45 1,000원', '2026-04')).toBeNull()
  })

  it('연월: 모달 글자 "이전26.04다음" → 2026-04, YYYY.MM 우선, 클릭 뒤 글자 → 라벨 → 직전 순', () => {
    expect(ymFromText(dialog(2))).toBe('2026-04')
    expect(ymFromText('2027.03 달력')).toBe('2027-03')
    expect(ymFromText('2027년 3월')).toBe('2027-03')
    expect(nextInferredYm('2026-04', '이전26.05다음', '1359만')).toBe('2026-05')
    expect(nextInferredYm('2026-04', null, '1359만')).toBe('2026-04')
  })

  it('다음 달: aria·화살표·다음 달 + 화면의 "다음" 글자 버튼', () => {
    expect(isNextMonthControl('다음 달', '')).toBe(true)
    expect(isNextMonthControl('', '›')).toBe(true)
    expect(isNextMonthControl('', '다음')).toBe(false)
    expect(isNextMonthControlWithPlainLabel('', '다음')).toBe(true)
    expect(isNextMonthControlWithPlainLabel('', '이전')).toBe(false)
  })

  it('카드: 원 우선·만×10000, 일시·박일·항공·예약인원·잔여·마감·옵션 배지 (실제 카드 글자)', () => {
    const raw =
      '기획특가현지합류SKYPASS 바우처 마감 미동부/캐나다 7박 10일 #2인출발 #뉴욕 #나이아가라 #퀘벡 26.04.17 (금) 19:30 ~ 26.04.26 (일) 05:107박10일대한항공 예약인원 0명 (잔여좌석 : 10명) 3,596,000원'
    expect(cardPriceFromText(raw)).toBe(3596000)
    expect(cardPriceFromText('359만')).toBe(3590000)
    expect(cardTitleFromRaw('제목  나머지')).toBe('제목')
    const snap = { raw_card_text: raw, status_badges: [], option_badges: [], listed_price: null } as unknown as HanjintourDepartureCardSnapshot
    enrichHanjintourDepartureCardFromRaw(snap)
    expect(snap.departure_datetime).toBe('2026-04-17T19:30:00')
    expect(snap.return_datetime).toBe('2026-04-26T05:10:00')
    expect([snap.trip_nights, snap.trip_days]).toEqual([7, 10])
    expect([snap.airline_name, snap.airline_code]).toEqual(['대한항공', 'KE'])
    expect(snap.reservation_count).toBe(0)
    expect(snap.remaining_seats).toBe(10)
    expect(snap.status_badges).toEqual(['마감'])
    expect(snap.option_badges).toEqual(['SKYPASS 바우처', '현지합류', '기획특가'])
    expect(snap.listed_price).toBe(3596000)
  })

  it('녹화(rec2.mp4) 화면 표기: 달력 칸 "18229만"(만원 단위), 카드 "예약인원 0명 (잔여좌석 : 15명)"·3박4일·대한항공', () => {
    expect(isPricedDayCellText('18 229만')).toBe(true)
    expect(parseIsoDate('18229만', '2026-12')).toBe('2026-12-18')
    expect(cardPriceFromText('229만')).toBe(2290000)
    const raw = '홀적 단독 SKYPASS 바우처 고베/아와지/도쿠시마/나라 4일 #대한항공 26.12.18 (금) 08:25 ~ 26.12.21 (월) 13:05 3박4일 대한항공 예약인원 0명 (잔여좌석 : 15명) 2,290,000원'
    expect(cardPriceFromText(raw)).toBe(2290000)
    const snap = { raw_card_text: raw, status_badges: [], option_badges: [], listed_price: null } as unknown as HanjintourDepartureCardSnapshot
    enrichHanjintourDepartureCardFromRaw(snap)
    expect(snap.departure_datetime).toBe('2026-12-18T08:25:00')
    expect(snap.return_datetime).toBe('2026-12-21T13:05:00')
    expect([snap.trip_nights, snap.trip_days]).toEqual([3, 4])
    expect(snap.airline_name).toBe('대한항공')
    expect([snap.reservation_count, snap.remaining_seats]).toEqual([0, 15])
    expect(() => assertHanjintravelUrl('https://i.hanjintravel.com/dp/display/displayDetail?dspCtgNo=1000002826&gdsNo=KW26142&evtNo=OP202612180692')).not.toThrow()
    expect(() => assertHanjintravelUrl('https://x.i.hanjintravel.com/')).toThrow()
  })

  it('박스 실측(2026-12-06 KW41B17): 달력 머리 26.12·칸 data-date·카드 "17:206박8일"', () => {
    const modal = '닫기 런던/파리 8일(27.01.03 기준 최저가)5,262,800원~이전26.12다음일월화수목금토12345678910111213576만14'
    expect(ymFromCalendarHeader(modal)).toBe('2026-12')
    expect(ymFromText(modal)).toBe('2027-01') // 옛 식은 최저가 기준일을 읽었다 → 머리글 먼저
    expect(isoFromCalendarCellAttr('2026-12-13', null)).toBe('2026-12-13')
    expect(isoFromCalendarCellAttr(null, '2026-12-20 날짜 선택')).toBe('2026-12-20')
    expect(isoFromCalendarCellAttr(null, '다음 월로 이동')).toBeNull()
    expect(isoFromCalendarCellAttr('2026-13-01', null)).toBeNull()
    const snap = { raw_card_text: '마감 런던/파리 8일26.12.13 (일) 10:55 ~ 26.12.20 (일) 17:206박8일대한항공 예약인원 0명 (잔여좌석 : 4명) 5,762,800원', status_badges: [], option_badges: [], listed_price: null } as unknown as HanjintourDepartureCardSnapshot
    enrichHanjintourDepartureCardFromRaw(snap)
    expect([snap.trip_nights, snap.trip_days]).toEqual([6, 8])
    expect(snap.return_datetime).toBe('2026-12-20T17:20:00')
    expect([snap.reservation_count, snap.remaining_seats]).toEqual([0, 4])
  })

  it('일정 탭·펼치기·일정 블록 점수', () => {
    expect(scheduleTabScore('여행 일정')).toBe(100)
    expect(scheduleTabScore('상세 일정')).toBe(98)
    expect(scheduleTabScore('일정')).toBe(96)
    expect(scheduleTabScore('포인트일정표')).toBe(0)
    expect(scheduleTabScore('투어 일정')).toBe(68)
    expect(isScheduleExpandControl('일정 보기', 'false')).toBe(true)
    expect(isScheduleExpandControl('일정 보기', 'true')).toBe(false)
    expect(scheduleBlockScore('1일차 인천\n2일차 뉴욕')).toBe(2 * 5000 + '1일차 인천\n2일차 뉴욕'.length)
    expect(scheduleBlockScore('1일차만')).toBe(0)
    expect(scheduleBlockScore('로그인 후 1일차 2일차')).toBe(0)
    expect(hasScheduleDayToken('제 3 일차')).toBe(true)
  })

  it('주소: hanjintravel.com 만', () => {
    expect(() => assertHanjintravelUrl('https://www.hanjintravel.com/dp/display/displayDetail?gdsNo=KW1')).not.toThrow()
    expect(() => assertHanjintravelUrl('https://evil.example.com/')).toThrow()
  })
})
