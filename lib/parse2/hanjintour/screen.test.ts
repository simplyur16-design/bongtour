import { describe, expect, it } from 'vitest'
import calendar from '@/lib/__fixtures__/hanjintour/calendar-KWWEU0048.json'
import event from '@/lib/__fixtures__/hanjintour/event-KWWEU0048-20270321.json'
import schedule from '@/lib/__fixtures__/hanjintour/schedule-OP202703210460.json'
import { parseHanjintourApiToSpec } from '@/lib/parse2/hanjintour/parse'
import { hanjintourCardStatusRaw, parseHanjintourScreenRawToSpec, screenNetworkToApiRaw } from '@/lib/parse2/hanjintour/screen'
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
