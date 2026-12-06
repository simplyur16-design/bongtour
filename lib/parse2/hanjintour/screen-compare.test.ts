import { describe, expect, it } from 'vitest'
import calendar from '@/lib/__fixtures__/hanjintour/calendar-KWWEU0048.json'
import event from '@/lib/__fixtures__/hanjintour/event-KWWEU0048-20270321.json'
import { parseHanjintourApiToSpec } from '@/lib/parse2/hanjintour/parse'
import { buildHanjinScreenCompare, hanjinScreenCompareMarkdown } from '@/lib/parse2/hanjintour/screen-compare'
import { hasValue } from '@/lib/parse2/common/spec'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

const TODAY = '2026-12-06'
const P = '/api/v1/dp/display'
const raw: HanjintourScreenRaw = {
  kind: 'hanjintour-screen', version: 1, gdsNo: 'KWWEU0048', evtNo: null, url: 'u', finalUrl: 'u', mainStatus: 200, collectedAt: 'c', userAgent: 'ua',
  pageHtml: null, pageText: null, modalText: null, modalHtml: null, months: [], scheduleText: null, log: [], failures: [], stop: null,
  network: [
    { at: 'a', method: 'POST', status: 200, path: `${P}/calendar`, query: null, requestBody: null, json: calendar },
    { at: 'a', method: 'POST', status: 200, path: `${P}/event`, query: null, requestBody: JSON.stringify({ date: '20270321' }), json: event },
  ],
}

describe('한진 화면 vs DB 비교표', () => {
  const spec = parseHanjintourApiToSpec({ gdsNo: 'KWWEU0048', title: 't', calendar, eventLists: { '2027-03-21': event } }, TODAY)
  const dbSame = spec.departures.map((d) => ({
    departureDate: d.date,
    adultPrice: hasValue(d.adult) ? d.adult.value : null,
    childBedPrice: hasValue(d.child) ? d.child.value : null,
    infantPrice: hasValue(d.infant) ? d.infant.value : null,
    statusRaw: hasValue(d.status) ? d.status.value.raw : null,
  }))

  it('같은 값이면 출발일 수가 맞고 차이 0(항공은 둘 다 없음)', () => {
    const c = buildHanjinScreenCompare(raw, { departures: dbSame, flight: null, title: 't', todayIso: TODAY })
    expect(c.source).toBe('screen-json')
    expect(c.departureCount.screen).toBe(spec.departures.length)
    expect(c.departureCount).toMatchObject({ db: spec.departures.length, screenOnly: 0, dbOnly: 0 })
    expect(c.differences).toBe(0)
  })

  it('DB 성인가가 다르거나 DB에만 있는 출발일·항공 편명 차이는 건별로 셈(값은 바꾸지 않음)', () => {
    const changed = dbSame.map((r, i) => (i === 0 ? { ...r, adultPrice: (r.adultPrice ?? 0) + 1 } : r))
    const last = dbSame[dbSame.length - 1]!
    const c = buildHanjinScreenCompare(raw, {
      departures: [...changed, { ...last, departureDate: '2099-01-01' }, { ...last, departureDate: last.departureDate }],
      flight: { out: 'KE901', back: null },
      title: 't',
      todayIso: TODAY,
    })
    expect(c.rows[0]!.adult.same).toBe(false)
    expect(c.departureCount.dbOnly).toBe(0) // 화면 범위 밖(2099)은 비교 안 함
    expect(c.flight.out).toEqual({ screen: null, db: 'KE901', same: false })
    expect(c.differences).toBe(2)
    expect(hanjinScreenCompareMarkdown(c)).toContain('≠')
  })
})
