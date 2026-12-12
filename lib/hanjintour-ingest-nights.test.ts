import { describe, expect, it } from 'vitest'
import listFixture from '@/lib/__fixtures__/hanjintour/list-1000002293.json'
import { type HanjintourClient } from '@/lib/hanjintour-http'
import { hanjintourListingDuration, parseHanjintourDisplayList } from '@/lib/hanjintour-parse'
import { extractTripNightsFromSource } from '@/lib/register-trip-nights-source'
import { runHanjintourIngestPending } from '../scripts/hanjintour-ingest-pending'

/**
 * nights-from-hanjin-list-1212 — 사장님 12/12 21:11 「원문에 박수가 없는 이유는?」
 * 저장 원문(목록 응답 사본 list-1000002293.json, KWCAU0003 trPrdLodgNody 8·trPrdNody 10)의 박·일이
 * 등록 본문 duration 으로 넘어가고, 박 수 뽑기가 그 글자로 정해지는지 본다(공급사 요청 0, 모의 client).
 */
function client(): HanjintourClient {
  const call = async (part: string) => {
    if (part === 'gnb') {
      return {
        gnbMenuListVoList: [
          { dspCtgNo: 'P', uprDspCtgNo: '', tmplFlnm: '', dspCtgPath: '패키지여행', ctgLvVal: 1 },
          { dspCtgNo: 'L1', uprDspCtgNo: 'P', tmplFlnm: '/dp/display/displayList', dspCtgPath: '패키지여행>유럽>코카서스', ctgLvVal: 3 },
        ],
      }
    }
    if (part === 'list') return listFixture
    if (part === 'calendar') return { result: true, eventCalendarList: [{ evtNo: 'OP1', tofDe: '20270321', adltFare: 4990000, tktrrDstgNm: '예약가능' }] }
    if (part === 'event') return { result: true, eventList: [] }
    if (part === 'schedule') return { result: true, eventScheduleDayList: [], tripList: [], descList: [], lodgList: [] }
    throw new Error(part)
  }
  return { call, log: [], isBlocked: () => false, callCount: () => 0 } as unknown as HanjintourClient
}

describe('한진 목록 박·일 → 등록 본문 duration', () => {
  it('저장 목록 원문 KWCAU0003: trPrdLodgNody 8 · trPrdNody 10 → 「8박 10일」', () => {
    const { items } = parseHanjintourDisplayList(listFixture)
    const it0 = items.find((x) => x.gdsNo === 'KWCAU0003')!
    expect([it0.nights, it0.days]).toEqual([8, 10])
    expect(hanjintourListingDuration(it0)).toBe('8박 10일')
  })

  it('박·일 중 하나라도 없거나 박 ≥ 일이면 짓지 않는다', () => {
    expect(hanjintourListingDuration({ nights: null, days: 10 })).toBeNull()
    expect(hanjintourListingDuration({ nights: 8, days: null })).toBeNull()
    expect(hanjintourListingDuration({ nights: 10, days: 10 })).toBeNull()
    expect(hanjintourListingDuration({ nights: 0, days: 1 })).toBeNull()
  })

  it('수집 → 등록 본문에 duration 이 실리고, 박 수 뽑기가 duration 으로 8박을 정한다', async () => {
    const bodies: Array<Record<string, unknown>> = []
    const summary = await runHanjintourIngestPending({
      client: client(),
      loadExistingRows: async () => [],
      apply: true,
      limit: 5,
      now: new Date('2026-12-12T00:00:00Z'),
      register: async (body) => {
        bodies.push(body as Record<string, unknown>)
        return { body: { success: true } }
      },
    })
    expect(summary.applied).toBe(1)
    expect(bodies[0]?.gdsNo).toBe('KWCAU0003')
    expect(bodies[0]?.duration).toBe('8박 10일')
    const title = String(bodies[0]?.title ?? '')
    expect(title).not.toMatch(/\d+박/) // 제목에는 박이 없다 — 예전에는 여기서 박 수가 비었다
    const r = extractTripNightsFromSource({ title, duration: String(bodies[0]?.duration) })
    expect(r).toMatchObject({ ok: true, nights: 8, days: 10, basis: 'duration' })
  })
})
