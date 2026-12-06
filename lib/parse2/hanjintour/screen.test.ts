import { describe, expect, it } from 'vitest'
import calendar from '@/lib/__fixtures__/hanjintour/calendar-KWWEU0048.json'
import event from '@/lib/__fixtures__/hanjintour/event-KWWEU0048-20270321.json'
import schedule from '@/lib/__fixtures__/hanjintour/schedule-OP202703210460.json'
import { parseHanjintourApiToSpec } from '@/lib/parse2/hanjintour/parse'
import { hanjintourCardStatusRaw, parseHanjintourScreenFlightNos, parseHanjintourScreenRawToSpec, parseHanjintourSidebarFares, screenNetworkToApiRaw } from '@/lib/parse2/hanjintour/screen'
import { hasValue } from '@/lib/parse2/common/spec'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'
import type { HanjintourDepartureCardSnapshot } from '@/lib/hanjintour-screen/legacy/hanjintour-types'

const TODAY = '2026-12-06'
const P = '/api/v1/dp/display'
const base = (over: Partial<HanjintourScreenRaw>): HanjintourScreenRaw => ({
  kind: 'hanjintour-screen', version: 1, gdsNo: 'KWWEU0048', evtNo: null, url: 'u', finalUrl: 'u', mainStatus: 200, collectedAt: 'c', userAgent: 'ua',
  pageHtml: null, pageText: null, modalText: null, modalHtml: null, months: [], scheduleText: null, network: [], log: [], failures: [], stop: null, ...over,
})
const net = [
  { at: 'a', method: 'POST', status: 200, path: `${P}/calendar`, query: null, requestBody: null, json: calendar },
  { at: 'a', method: 'POST', status: 200, path: `${P}/event`, query: null, requestBody: JSON.stringify({ date: '20270321' }), json: event },
  { at: 'a', method: 'GET', status: 200, path: `${P}/schedule`, query: 'evtNo=OP202703210460', requestBody: null, json: schedule },
]
const card = (date: string, price: number | null, text: string) =>
  ({ selected_departure_date: date, listed_price: price, raw_card_text: text }) as unknown as HanjintourDepartureCardSnapshot

describe('parse2 한진 화면 원문 → 공통 규격', () => {
  it('화면이 받은 JSON 이 있으면 기존 API 해석과 같은 결과(가격 원문 그대로)', () => {
    const raw = base({ network: net })
    const api = screenNetworkToApiRaw(raw, '제목')!
    expect(Object.keys(api.eventLists!)).toEqual(['2027-03-21'])
    const want = parseHanjintourApiToSpec({ gdsNo: 'KWWEU0048', title: '제목', calendar, eventLists: { '2027-03-21': event }, schedule }, TODAY)
    const got = parseHanjintourScreenRawToSpec(raw, { title: '제목', todayIso: TODAY, rawKey: 'hanjintour/KWWEU0048/x.json' })
    expect(got.source).toBe('screen-json')
    expect(got.product.departures).toEqual(want.departures)
    expect(got.product.days).toEqual(want.days)
    expect(got.product.raws.every((r) => r.startsWith('screen:hanjintour/KWWEU0048/x.json|'))).toBe(true)
  })

  it('옛 등록 경로(hanjintour-register.ts:138 carrierName)가 저장하던 출발일별 항공사·evtNo·상태·성인·아동·유아를 화면이 받은 JSON 에서 전부 만든다', () => {
    const raw = base({ network: net })
    const got = parseHanjintourScreenRawToSpec(raw, { title: '제목', todayIso: TODAY }).product
    const ev = (event as { eventList: { evtNo: string; dpfcArlnNm?: string; chldFare?: unknown; infntFare?: unknown; tktrrDstgNm?: string }[] }).eventList
    const withEvent = ev.filter((e) => e.evtNo && e.dpfcArlnNm)
    expect(withEvent.length).toBeGreaterThan(0)
    for (const e of withEvent) {
      const d = got.departures.find((x) => x.eventCode === e.evtNo)!
      expect(d, e.evtNo).toBeTruthy()
      // 항공사: 행사 목록 응답 값 그대로
      expect(d.airline).toMatchObject({ value: e.dpfcArlnNm })
      // 상태·성인은 달력, 아동·유아는 행사 목록 — 칸이 비어 있지 않거나(값) 원문에 없음(NOT_IN_RAW)이어야 하고, 저장 안 함(RAW_NOT_STORED)이면 안 된다
      expect(hasValue(d.status)).toBe(true)
      expect(hasValue(d.adult)).toBe(true)
      for (const k of ['child', 'infant'] as const) {
        const g = d[k]
        expect(hasValue(g) || (g as { reason?: string }).reason === 'NOT_IN_RAW', `${e.evtNo} ${k}`).toBe(true)
      }
    }
    // 행사 목록을 안 받은 출발일(누르지 않은 날짜)은 옛 경로(첫 출발일만 조회)와 같이 RAW_NOT_STORED 사유가 붙는다
    const other = got.departures.find((x) => !withEvent.some((e) => e.evtNo === x.eventCode))
    if (other) expect((other.airline as { reason?: string }).reason).toBe('RAW_NOT_STORED')
  })

  it('카드 가격이 JSON 성인가와 다르면 domMismatch 로 알림(덮어쓰지 않음)', () => {
    const first = (calendar as { eventCalendarList: { tofDe: string; adltFare: number }[] }).eventCalendarList[0]!
    const iso = `${first.tofDe.slice(0, 4)}-${first.tofDe.slice(4, 6)}-${first.tofDe.slice(6, 8)}`
    const ok = parseHanjintourScreenRawToSpec(
      base({ network: net, months: [{ ym: null, calendarText: null, clicks: [{ label: '', iso, cellPrice: null, listAfterText: null, cards: [card(iso, first.adltFare, '예약가능')] }] }] }),
      { title: 't', todayIso: TODAY },
    )
    expect(ok.domMismatch).toEqual([])
    const bad = parseHanjintourScreenRawToSpec(
      base({ network: net, months: [{ ym: null, calendarText: null, clicks: [{ label: '', iso, cellPrice: null, listAfterText: null, cards: [card(iso, 1, '예약가능')] }] }] }),
      { title: 't', todayIso: TODAY },
    )
    expect(bad.domMismatch).toEqual([{ date: iso, dom: 1, json: first.adltFare }])
    expect(bad.product.departures.find((d) => d.date === iso && hasValue(d.adult))!.adult).toMatchObject({ value: first.adltFare })
  })

  it('JSON 이 없으면 화면 글자만: 카드 가격·상태 그대로, 아동·유아·항공은 이유와 함께 비움', () => {
    const got = parseHanjintourScreenRawToSpec(
      base({
        months: [{ ym: '2026-12', calendarText: null, clicks: [{ label: '', iso: '2026-12-20', cellPrice: null, listAfterText: null, cards: [card('2026-12-20', 3596000, '출발확정 대한항공 3,596,000원'), card('2026-12-27', null, '가격 없음')] }] }],
      }),
      { title: '미동부 10일', todayIso: TODAY },
    )
    expect(got.source).toBe('screen-dom')
    const [a, b] = got.product.departures
    expect(a!.adult).toMatchObject({ value: 3596000 })
    expect(a!.status).toMatchObject({ value: { raw: '출발확정' } })
    expect(a!.child).toMatchObject({ reason: 'NOT_IN_RAW' })
    expect(b!.adult).toMatchObject({ reason: 'RAW_HAS_VALUE_PARSED_EMPTY' })
    expect(got.product.flightsReason).toBe('RAW_NOT_STORED')
    expect(hanjintourCardStatusRaw('마감 임박 아님')).toBe('마감')
  })
})

// 사장님 2026-12-06 23:20 녹화(rec2.mp4) 화면 표기 — 상세 오른쪽 요금 칸·카드·항공편
const REC2_SIDEBAR = '출발\n26.12.18 (금) 08:25\n도착\n26.12.21 (월) 13:05\n출발일 변경\n성인\n2,290,000원\n소아\n2,290,000원\n유아\n100,000원\n총 금액\n2,290,000원'
describe('녹화 화면 표기(rec2.mp4)', () => {
  it('요금 칸: 성인/소아/유아(괄호 라벨 있어도) 화면 숫자 그대로 + 선택 출발일', () => {
    expect(parseHanjintourSidebarFares(REC2_SIDEBAR)).toEqual({ date: '2026-12-18', adult: 2290000, child: 2290000, infant: 100000 })
    expect(
      parseHanjintourSidebarFares('출발 26.12.18 (금)\n성인 (만 12세 이상) 2,290,000원\n소아 (만 12세 미만) 2,000,000원\n유아 (만 2세 미만) 100,000원'),
    ).toEqual({ date: '2026-12-18', adult: 2290000, child: 2000000, infant: 100000 })
    expect(parseHanjintourSidebarFares('가격 문의')).toEqual({ date: null, adult: null, child: null, infant: null })
  })

  it('항공편 "대한항공 KE2117편 … KE2118편" → 가는편·오는편', () => {
    expect(parseHanjintourScreenFlightNos('출발 대한항공 KE2117편 26.12.18 08:25 도착 대한항공 KE2118편 26.12.21 13:05')).toEqual({ out: 'KE2117', back: 'KE2118' })
    expect(parseHanjintourScreenFlightNos('항공 미정')).toEqual({ out: null, back: null })
  })

  it('JSON 이 없으면 카드 + 요금 칸으로 그 출발일 성인·소아·유아를 채움(다른 날짜 소아·유아는 비움)', () => {
    const got = parseHanjintourScreenRawToSpec(
      base({
        gdsNo: 'KW26142',
        evtNo: 'OP202612180692',
        pageText: REC2_SIDEBAR,
        months: [{ ym: '2026-12', calendarText: null, clicks: [{ label: '18229만', iso: '2026-12-18', cellPrice: 2290000, listAfterText: null, cards: [card('2026-12-18', 2290000, '홀적 단독 SKYPASS 바우처 고베/아와지/도쿠시마/나라 4일 26.12.18 (금) 08:25 ~ 26.12.21 (월) 13:05 3박4일 대한항공 예약인원 0명 (잔여좌석 : 15명) 예약마감 2,290,000원'), card('2026-12-19', 2290000, '예약가능 2,290,000원')] }] }],
      }),
      { title: '고베/아와지/도쿠시마/나라 4일', todayIso: TODAY },
    )
    const d18 = got.product.departures.find((d) => d.date === '2026-12-18')!
    expect(d18.adult).toMatchObject({ value: 2290000 })
    expect(d18.child).toMatchObject({ value: 2290000 })
    expect(d18.infant).toMatchObject({ value: 100000 })
    expect(d18.status).toMatchObject({ value: { raw: '예약마감' } })
    const d19 = got.product.departures.find((d) => d.date === '2026-12-19')!
    expect(d19.child).toMatchObject({ reason: 'NOT_IN_RAW' })
  })
})
