import { describe, expect, it } from 'vitest'
import detailFixture from '@/lib/__fixtures__/hanjintour/event-detail-KWJPN0197-OP202612040732.json'
import { HanjintourBlockedError, type HanjintourClient } from '@/lib/hanjintour-http'
import { hanjintourEventDetailFlight } from '@/lib/hanjintour-event-flight'
import { hanjintourFlightWrite, planHanjintourPendingEnqueue } from '@/lib/hanjintour-register'
import { runHanjintourIngestPending } from '../scripts/hanjintour-ingest-pending'

/** hanjin-event-flight-1212 — 저장 원문(행사 상세 사본 KWJPN0197 / OP202612040732)만, 공급사 요청 0 */
const EVT = 'OP202612040732'

describe('한진 행사 상세 → 출발 행 항공 칸', () => {
  it('저장 원문에서 편명·공항·가는 편 출발·오는 편 도착 시각을 글자 그대로', () => {
    expect(hanjintourEventDetailFlight(detailFixture, EVT)).toEqual({
      evtNo: EVT,
      carrierName: '대한항공',
      outboundFlightNo: 'KE2189',
      outboundDepartureAirport: 'ICN',
      outboundArrivalAirport: 'KMQ',
      outboundDepartureAt: '2026-12-04 07:50',
      inboundFlightNo: 'KE2190',
      inboundDepartureAirport: 'KMQ',
      inboundArrivalAirport: 'ICN',
      inboundArrivalAt: '2026-12-07 12:25',
    })
  })

  it('원문에 항공 칸이 없으면 null(짓지 않음)', () => {
    expect(hanjintourEventDetailFlight({ result: true, detail: {} }, EVT)).toBeNull()
  })

  it('등록 계획: 같은 evtNo 출발 행에만 항공 칸, DB 칸으로 바꿀 때 빈 값은 쓰지 않음', () => {
    const flight = hanjintourEventDetailFlight(detailFixture, EVT)
    const plan = planHanjintourPendingEnqueue({
      gdsNo: 'KWJPN0197',
      title: '가나자와 4일',
      categoryPaths: [['패키지여행', '일본', '호쿠리쿠']],
      departures: [
        { evtNo: EVT, date: '2026-12-04', rawDate: '20261204', status: '예약가능', adultPrice: 1000000 },
        { evtNo: 'OP2', date: '2026-12-11', rawDate: '20261211', status: '예약가능', adultPrice: 1000000 },
      ],
      existingRows: [],
      todayIso: '2026-11-30',
      eventFlight: flight,
    })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.departures.find((d) => d.evtNo === EVT)?.flight?.outboundFlightNo).toBe('KE2189')
    expect(plan.departures.find((d) => d.evtNo === 'OP2')?.flight).toBeNull()
    const w = hanjintourFlightWrite(flight)
    expect(w.outboundFlightNo).toBe('KE2189')
    expect(w.inboundFlightNo).toBe('KE2190')
    expect(w.outboundDepartureAt).toBeInstanceOf(Date)
    // 원문 벽시계 시각 그대로(서버 시간대 무관, 모두투어 저장과 같은 방식)
    expect((w.outboundDepartureAt as Date).toISOString()).toBe('2026-12-04T07:50:00.000Z')
    expect(w.inboundArrivalAt).toBeInstanceOf(Date)
    expect('outboundArrivalAt' in w).toBe(false) // 원문에 날짜 없는 시각은 짓지 않음
    expect(hanjintourFlightWrite(null)).toEqual({})
  })
})

function client(opts: { detail: () => unknown }): HanjintourClient & { parts: string[] } {
  const parts: string[] = []
  const call = async (part: string) => {
    parts.push(part)
    if (part === 'gnb') return { gnbMenuListVoList: [{ dspCtgNo: 'P', uprDspCtgNo: '', tmplFlnm: '', dspCtgPath: '패키지여행', ctgLvVal: 1 }, { dspCtgNo: 'L1', uprDspCtgNo: 'P', tmplFlnm: '/dp/display/displayList', dspCtgPath: '패키지여행>일본>호쿠리쿠', ctgLvVal: 3 }] }
    if (part === 'list') return { result: true, goodsList: [{ gdsNo: 'KWJPN0197', gdsNm: '가나자와 4일' }, { gdsNo: 'KWJPN0198', gdsNm: '가나자와 5일' }], totalCnt: 2 }
    if (part === 'calendar') return { result: true, eventCalendarList: [{ evtNo: EVT, tofDe: '20261204', adltFare: 1000000, tktrrDstgNm: '예약가능' }] }
    if (part === 'event') return { result: true, eventList: [] }
    if (part === 'schedule') return { result: true, eventScheduleDayList: [], tripList: [], descList: [], lodgList: [] }
    if (part === 'event-detail') return opts.detail()
    throw new Error(part)
  }
  return { call, log: [], isBlocked: () => false, callCount: () => 0, parts } as unknown as HanjintourClient & { parts: string[] }
}

describe('수집 단계: 상품마다 행사 상세 1번, 403 은 즉시 멈춤', () => {
  it('등록 본문에 eventFlight 가 실리고 상품당 event-detail 1회', async () => {
    const c = client({ detail: () => detailFixture })
    const bodies: Array<Record<string, unknown>> = []
    const s = await runHanjintourIngestPending({ client: c, loadExistingRows: async () => [], apply: true, limit: 5, now: new Date('2026-11-30T00:00:00Z'), register: async (b) => { bodies.push(b as Record<string, unknown>); return { body: { success: true } } } })
    expect(s.applied).toBe(2)
    expect(c.parts.filter((p) => p === 'event-detail')).toHaveLength(2)
    expect((bodies[0]?.eventFlight as { outboundFlightNo?: string })?.outboundFlightNo).toBe('KE2189')
  })

  it('행사 상세가 403 이면 그 자리에서 수집을 멈춘다(재요청 없음)', async () => {
    const c = client({ detail: () => { throw new HanjintourBlockedError(403, 'event-detail') } })
    const s = await runHanjintourIngestPending({ client: c, loadExistingRows: async () => [], apply: true, limit: 5, now: new Date('2026-11-30T00:00:00Z'), register: async () => ({ body: { success: true } }) })
    expect(s.stoppedReason).toBe('blocked_403')
    expect(c.parts.filter((p) => p === 'event-detail')).toHaveLength(1)
    expect(s.applied).toBe(0)
  })

  it('그 밖의 행사 상세 실패는 항공 칸만 비우고 상품은 계속', async () => {
    const c = client({ detail: () => { throw new Error('boom') } })
    const bodies: Array<Record<string, unknown>> = []
    const s = await runHanjintourIngestPending({ client: c, loadExistingRows: async () => [], apply: true, limit: 5, now: new Date('2026-11-30T00:00:00Z'), register: async (b) => { bodies.push(b as Record<string, unknown>); return { body: { success: true } } } })
    expect(s.applied).toBe(2)
    expect(bodies[0]?.eventFlight).toBeNull()
  })
})
