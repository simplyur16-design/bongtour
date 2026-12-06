import { describe, expect, it } from 'vitest'
import calendar from '@/lib/__fixtures__/hanjintour/calendar-KWWEU0048.json'
import event from '@/lib/__fixtures__/hanjintour/event-KWWEU0048-20270321.json'
import schedule from '@/lib/__fixtures__/hanjintour/schedule-OP202703210460.json'
import gnb from '@/lib/__fixtures__/hanjintour/gnb-subset.json'
import { HanjintourBlockedError } from '@/lib/hanjintour-http'
import { fetchHanjintourCalendar, fetchHanjintourEventList, fetchHanjintourSchedule, fetchHanjintourDisplayList, fetchHanjintourGnbMenu } from '@/lib/hanjintour-api'
import { hanjinWalkStopReason } from '@/lib/hanjintour-ingest-stop'
import { createHanjintourScreenClient, HanjintourScreenMissingError } from '@/lib/hanjintour-screen/screen-client'
import type { HanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import type { HanjintourScreenNetworkRow, HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

const row = (path: string, json: unknown, extra: Partial<HanjintourScreenNetworkRow> = {}): HanjintourScreenNetworkRow => ({
  at: '2026-12-06T13:00:00.000Z', method: 'POST', status: 200, path, query: null, requestBody: null, json, ...extra,
})
const P = '/api/v1/dp/display'
function rawOf(gdsNo: string, network: HanjintourScreenNetworkRow[], stop: HanjintourScreenRaw['stop'] = null): HanjintourScreenRaw {
  return {
    kind: 'hanjintour-screen', version: 1, gdsNo, evtNo: null, url: 'u', finalUrl: 'u', mainStatus: 200, collectedAt: 'c', userAgent: 'ua',
    pageHtml: null, pageText: null, modalText: null, modalHtml: null, months: [], scheduleText: null, network, log: [], failures: [], stop,
  }
}
function fakeSession(raws: Record<string, HanjintourScreenRaw>, visits: Record<string, HanjintourScreenNetworkRow[]> = {}) {
  let stopped: HanjintourScreenRaw['stop'] = null
  const opened: string[] = []
  const collected: Array<{ gdsNo: string; dspCtgNo?: string | null }> = []
  const s = {
    async collect(o: { gdsNo: string; dspCtgNo?: string | null }) {
      opened.push(o.gdsNo)
      collected.push({ gdsNo: o.gdsNo, dspCtgNo: o.dspCtgNo })
      const r = raws[o.gdsNo]!
      if (r.stop) stopped = r.stop
      return r
    },
    async visit(url: string) {
      opened.push(url)
      return { network: visits[url] ?? [], pageText: 'x', finalUrl: url, stop: stopped }
    },
    stopped: () => stopped,
    actionCount: () => 0,
    async close() {},
  }
  return { session: s as unknown as HanjintourScreenSession, opened, collected }
}
const win = { startDate: '20261206', endDate: '20281205' }
const MAIN = 'https://i.hanjintravel.com/'
const LIST = (dsp: string, site = '1000000470') => `https://i.hanjintravel.com/dp/display/displayList?siteNo=${site}&dspCtgNo=${dsp}`
const listRow = (dsp: string, gdsNos: string[]) =>
  row(P, { goodsList: gdsNos.map((g) => ({ gdsNo: g, gdsNm: `상품 ${g}` })), totalCnt: gdsNos.length }, { requestBody: JSON.stringify({ dspCtgNo: dsp }) })

describe('화면 방식 한진 클라이언트(정기 수집 흐름 그대로)', () => {
  it('상세 화면 1회로 달력·행사·일정을 화면이 받은 JSON 그대로 돌려줌 + 원문 저장', async () => {
    const saved: HanjintourScreenRaw[] = []
    const net = [
      row(`${P}/calendar`, calendar),
      row(`${P}/event`, event, { requestBody: JSON.stringify({ gdsNo: 'KWWEU0048', date: '20270321' }) }),
      row(`${P}/schedule`, schedule, { method: 'GET', query: 'evtNo=OP202703210460' }),
    ]
    const { session, opened, collected } = fakeSession({ KWWEU0048: rawOf('KWWEU0048', net) }, { [LIST('1000002293')]: [listRow('1000002293', ['KWWEU0048'])] })
    const c = createHanjintourScreenClient({ session, rawSink: async (r) => void saved.push(r) })
    await fetchHanjintourDisplayList(c, { dspCtgNo: '1000002293', ...win, start: 0, size: 100 })
    expect(await fetchHanjintourCalendar(c, { gdsNo: 'KWWEU0048', ...win })).toEqual(calendar)
    expect(await fetchHanjintourEventList(c, { gdsNo: 'KWWEU0048', date: '20270321', ...win })).toEqual(event)
    expect(await fetchHanjintourSchedule(c, 'OP202703210460')).toEqual(schedule)
    expect(opened).toEqual([LIST('1000002293'), 'KWWEU0048'])
    // 상세 주소의 분류 번호는 목록 화면이 받은 목록 JSON 에서 온 값
    expect(collected).toEqual([{ gdsNo: 'KWWEU0048', dspCtgNo: '1000002293' }])
    expect(saved).toHaveLength(1)
    expect(c.callCount()).toBe(2)
    await expect(fetchHanjintourEventList(c, { gdsNo: 'KWWEU0048', date: '20270404', ...win })).rejects.toBeInstanceOf(HanjintourScreenMissingError)
  })

  it('메인 화면 gnb, 목록 첫 쪽만(다음 쪽은 목록 끝)', async () => {
    const { session } = fakeSession({}, {
      [MAIN]: [row('/api/v1/main/gnb-menu/1000000010', gnb, { method: 'GET' })],
      // 화면이 받은 메뉴의 siteNo 로 목록 주소를 만든다
      [LIST('1000002293', '1000000010')]: [row(P, { list: [] }, { requestBody: '{"dspCtgNo":"1000002293"}' })],
    })
    const c = createHanjintourScreenClient({ session })
    expect(await fetchHanjintourGnbMenu(c)).toEqual(gnb)
    expect(await fetchHanjintourDisplayList(c, { dspCtgNo: '1000002293', ...win, start: 0, size: 100 })).toEqual({ list: [] })
    const e = await fetchHanjintourDisplayList(c, { dspCtgNo: '1000002293', ...win, start: 100, size: 100 }).catch((x) => x)
    expect(e).toBeInstanceOf(HanjintourScreenMissingError)
    expect(hanjinWalkStopReason(e)).toBeNull()
  })

  it('화면 막힘(403·차단 페이지)이면 HanjintourBlockedError → 기존 멈춤 사유로 멈추고 이후 호출도 바로 멈춤', async () => {
    const { session, opened } = fakeSession(
      { KW1: rawOf('KW1', [], { reason: 'block_page', url: 'u', at: 'a' }) },
      { [LIST('1000002293')]: [listRow('1000002293', ['KW1', 'KW2'])] },
    )
    const c = createHanjintourScreenClient({ session })
    await fetchHanjintourDisplayList(c, { dspCtgNo: '1000002293', ...win, start: 0, size: 100 })
    const e = await fetchHanjintourCalendar(c, { gdsNo: 'KW1', ...win }).catch((x) => x)
    expect(e).toBeInstanceOf(HanjintourBlockedError)
    expect(hanjinWalkStopReason(e)).not.toBeNull()
    expect(c.isBlocked()).toBe(true)
    await expect(fetchHanjintourCalendar(c, { gdsNo: 'KW2', ...win })).rejects.toBeInstanceOf(HanjintourBlockedError)
    expect(opened).toEqual([LIST('1000002293'), 'KW1'])
  })

  it('목록 화면에서 보지 못한 상품은 상세를 열지 않고 dsp_ctg_not_found 로 그 상품만 넘김(추측 금지)', async () => {
    const { session, opened } = fakeSession({ KW9: rawOf('KW9', []) })
    const c = createHanjintourScreenClient({ session })
    const e = await fetchHanjintourCalendar(c, { gdsNo: 'KW9', ...win }).catch((x) => x)
    expect(e).toBeInstanceOf(HanjintourScreenMissingError)
    expect(String(e.message)).toContain('dsp_ctg_not_found')
    expect(hanjinWalkStopReason(e)).toBeNull()
    expect(opened).toEqual([])
  })
})
