import { describe, expect, it } from 'vitest'
import { hasValue, reasonOf } from '@/lib/parse2/common/spec'
import { parseModetourContentFromStored } from './content'
import { modetourStayFallback, parseModetourStoredToSpec } from './parse'
import { modetourCleanPlaceName, modetourRawGuideFee, modetourRawToContentRow, modetourRawToStoredRow, type ModetourRawBundle } from './raw'

const TODAY = '2026-12-07'
const g = (x: unknown) => (x && typeof x === 'object' && 'value' in (x as object) ? (x as { value: unknown }).value : `∅${reasonOf(x as never)}`)

/** 원문 묶음 축약본(1207 수집 러너 저장 형식 — EEP333KEPPP0SV·AHP4017CDDP0SQ·CSA201CZN3P0SQ 원문에서 줄만 옮김, 사진 칸 없음) */
const bundle: ModetourRawBundle = {
  originUrl: 'https://www.modetour.com/package/1',
  detail: {
    productName: '동유럽 3국 9일', travelPeriod: '2박 3일', transportName: '대한항공',
    addFareSingleRoom: 600000, localRequiredExpenseOrNot: 'Y', localRequiredExpense: 90, localRequiredExpenseCall: 'EUR',
    includedNote: '왕복항공료<br>호텔 숙박', unincludedNote: '개인 경비', shoppingTimes: 0, optionalTourOrNot: 'N', minimumDepartureNumberOfPeople: 15,
    meetingPlace2: '<b>인천공항 1터미널</b>', meetingTime: '07:50',
  },
  schedule: {
    result: {
      scheduleItemList: [
        {
          first: 1, placeHeader: ['인천'], scheduleHotel: '총 2개의 예정 호텔이 있습니다.',
          ortherActions: [
            { itiServiceCode: 'SSCFRS', itiPlaceName: '일정 한눈에 보기 - 동유럽', cityName: '비엔나', countryName: '오스트리아' },
            { itiServiceCode: 'SSCETC', serviceWITHSummary: '프라하 도착' },
          ],
          listHotelPlace: [
            { itiPlaceName: 'UNO PRAGUE (★★★★)', cityName: '프라하', countryName: '체코공화국' },
            { itiPlaceName: 'HOTEL DVORAK (★★★★)', cityName: '체스케부데요비체', countryName: '체코공화국' },
          ],
          listMealPlace: [{ itiServiceCode: 'SSCML2', itiSummaryDes: '기내식 2회' }],
        },
        {
          first: 2, placeHeader: ['체스키크룸로프', '잘츠부르크'],
          ortherActions: [
            { itiServiceCode: 'SSCETC', serviceWITHSummary: '체스키크룸로프로 이동 [약 2시간 소요]' },
            { itiServiceCode: 'SSCSPT', itiPlaceName: '체스키크룸로프 성', cityName: '체스키크룸로프', countryName: '체코공화국' },
            // 식사 카드의 cityName 은 그날 도시가 아니다(원문: '중식 : 스비치코바 | 비엔나')
            { itiServiceCode: 'SSCFRS', itiPlaceName: '중식 : 스비치코바', cityName: '비엔나', countryName: '오스트리아' },
            { itiServiceCode: 'SSCETC', serviceWITHSummary: '잘츠부르크로 이동 [약 2시간 소요]' },
            { itiServiceCode: 'SSCSPT', itiPlaceName: '모차르트 생가 [외관]', cityName: '잘츠부르크', countryName: '오스트리아' },
            { itiServiceCode: 'SSCSTK', itiPlaceName: '[선택관광] 야경투어', cityName: '잘츠부르크' },
          ],
          listHotelPlace: [{ itiPlaceName: 'Hotel Moisl (★★★★)', cityName: '압테나우', countryName: '오스트리아' }],
          listMealPlace: [
            { itiServiceCode: 'SSCML1', itiSummaryDes: '호텔식' },
            { itiServiceCode: 'SSCML2', itiSummaryDes: '스비치코바' },
            { itiServiceCode: 'SSCML3', itiSummaryDes: '파스타' },
          ],
        },
        { first: 3, placeHeader: ['인천'], ortherActions: [{ itiServiceCode: 'SSCETC', serviceWITHSummary: '인천국제공항 도착 후 해산' }] },
      ],
    },
  },
  keyPoint: { hotels: [], leaderStatus: '없음' },
  optionalTours: [],
  shopping: [],
  flightRoutes: [],
}

describe('parse2 modetour — 1207 원문 묶음 → 새 파서', () => {
  const row = modetourRawToStoredRow(bundle, { code: 'EEP333KEPPP0SV', countryKey: 'austria', travelScope: 'overseas' })
  const p = parseModetourStoredToSpec(row, TODAY)

  it('방문지 도시는 원문 cityName, 식사 카드·선택관광 카드는 방문지가 아님, [외관] 꼬리표는 장소명에서 뗌', () => {
    const d2 = p.days.find((d) => d.day === 2)!
    expect(d2.places.map((x) => `${g(x.name)}|${g(x.city)}|${g(x.country)}`)).toEqual(['체스키크룸로프 성|체스키크룸로프|czech', '모차르트 생가|잘츠부르크|austria'])
    expect(g(d2.stay.city)).toBe('잘츠부르크')
    expect(g(d2.stay.country)).toBe('오스트리아')
  })

  it('출발일: 숙박 후보 도시가 둘(같은 나라) → 도시 AMBIGUOUS_IN_RAW, 나라는 원문 나라(체코공화국→체코)', () => {
    const d1 = p.days.find((d) => d.day === 1)!
    expect(reasonOf(d1.stay.city)).toBe('AMBIGUOUS_IN_RAW')
    expect(g(d1.stay.country)).toBe('체코')
    expect(d1.places).toEqual([])
  })

  it('마지막 날 머리 도시가 한국 출발지뿐 → 귀국 도시', () => {
    const d3 = p.days.find((d) => d.day === 3)!
    expect(g(d3.stay.city)).toBe('인천')
    expect(g(d3.stay.country)).toBe('대한민국')
  })

  it('보조 규칙: 숙박 후보 도시 1개 / 도시국가 / 일차 머리 도시 / 첫날 도착 공항', () => {
    expect(g(modetourStayFallback({ day: 2, isLast: false, hotels: [{ city: '발리', country: '인도네시아' }], header: ['발리'] })!.city)).toBe('발리')
    const hk = modetourStayFallback({ day: 1, isLast: false, hotels: [{ city: '신계', country: '홍콩' }, { city: '구룡(九龍)', country: '홍콩' }], header: ['인천'] })!
    expect([g(hk.city), g(hk.country)]).toEqual(['홍콩', '홍콩'])
    expect(g(modetourStayFallback({ day: 2, isLast: false, hotels: [{ city: null, country: null }], header: ['상해'] })!.city)).toBe('상해')
    expect(g(modetourStayFallback({ day: 1, isLast: false, hotels: [], header: ['인천'], outArrival: '상해-푸동' })!.city)).toBe('상해')
    expect(modetourStayFallback({ day: 2, isLast: false, hotels: [], header: ['인천'] })).toBeNull()
  })

  it('내용: 식사는 원문 칸 그대로, 1인실은 원문 addFareSingleRoom, 가이드 경비는 원문 통화', () => {
    const c = parseModetourContentFromStored(modetourRawToContentRow(bundle, 'EEP333KEPPP0SV'))
    const d2 = c.days.find((d) => d.day === 2)!
    expect([g(d2.breakfast), g(d2.lunch), g(d2.dinner)]).toEqual(['호텔식', '스비치코바', '파스타'])
    expect(reasonOf(c.days.find((d) => d.day === 1)!.breakfast)).toBe('NOT_IN_RAW')
    expect(hasValue(c.singleRoom.surcharge) && c.singleRoom.surcharge.value.amount).toBe(600000)
    expect(g(c.notices.minimumDeparture)).toBe('최소 15명')
    expect(String(g(c.notices.meeting))).toContain('인천공항 1터미널')
    expect(modetourRawGuideFee(bundle)).toEqual({ amount: 90, currency: 'EUR' })
  })

  it('장소명 꼬리표', () => {
    expect(modetourCleanPlaceName('국회의사당 [조망]')).toBe('국회의사당')
    expect(modetourCleanPlaceName('쉔부른궁전 [내부관람]')).toBe('쉔부른궁전')
    expect(modetourCleanPlaceName('빅토리아 피크')).toBe('빅토리아 피크')
  })
})

describe('모두투어 원문 호텔 주소·등급·아동 나이 기준 (1207 칸표 빠짐 26건)', () => {
  const hb: ModetourRawBundle = {
    detail: { productName: '후쿠오카 3일', unincludedNote: '가이드/기사 경비 1인당 3,000엔 현지지불 (성인/아동 동일, 유아(만2세 미만) 제외)<br>개인 경비' },
    schedule: {
      result: {
        scheduleItemList: [
          {
            first: 1, placeHeader: ['프라하'], scheduleHotel: '총 2개의 예정 호텔이 있습니다.',
            listHotelPlace: [
              { itiPlaceName: 'UNO PRAGUE (★★★★)', cityName: '프라하', countryName: '체코', address: 'Praha 1' },
              { itiPlaceName: 'HOTEL DVORAK(★★★)', cityName: '체스케부데요비체', countryName: '체코', address: 'České Budějovice 1' },
            ],
          },
          {
            first: 2, placeHeader: ['유후인'],
            listHotelPlace: [{ itiPlaceName: '아마가세 우키하 호텔(온천호텔급)', cityName: '히타', countryName: '일본', address: 'Hita, Oita', rating: '★★★★' }],
          },
          { first: 3, placeHeader: ['인천'], scheduleHotel: '' },
        ],
      },
    },
  }
  const c = parseModetourContentFromStored(modetourRawToContentRow(hb, 'T1'))
  it('호텔 주소: 원문 listHotelPlace.address 를 후보 순서로 가져온다', () => {
    expect(g(c.days[0]!.hotelAddress)).toBe('Praha 1 / České Budějovice 1')
    expect(g(c.days[1]!.hotelAddress)).toBe('Hita, Oita')
    expect(reasonOf(c.days[2]!.hotelAddress as never)).toBe('NOT_IN_RAW')
  })
  it('호텔 등급: 호텔명의 ★ 개수, 없으면 원문 rating 의 ★ 를 읽는다', () => {
    expect(g(c.days[0]!.hotelGrade)).toBe('4성 / 3성')
    expect(g(c.days[1]!.hotelGrade)).toBe('4성')
  })
  it('아동 나이 기준: 불포함 줄의 「유아(만2세 미만)」 원문 문구를 가져온다', () => {
    expect(g(c.notices.childAgeBasis)).toBe('유아(만2세 미만)')
    // 보험·호텔 안내의 '만 19세 미만의 미성년자' 같은 문구는 아동 기준이 아니다
    const none = parseModetourContentFromStored(modetourRawToContentRow({ detail: { noticeNote: '만 19세 미만의 미성년자끼리의 여행계약' } }, 'T2'))
    expect(hasValue(none.notices.childAgeBasis)).toBe(false)
  })
})
