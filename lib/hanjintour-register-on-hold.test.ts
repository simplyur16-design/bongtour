import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyHanjintourPendingPlan, planHanjintourPendingEnqueue } from '@/lib/hanjintour-register'
import { hanjintourEventDetailFlight } from '@/lib/hanjintour-event-flight'

// 저장 원문: 한진 KW31236 행사 상세(2026-12-12 수집, 현지조인·항공미포함) — 공급사 요청 없음
const raw = JSON.parse(readFileSync('tests/fixtures/hanjintour-kw31236-event-detail.json', 'utf8')) as { detail: { evtNm: string } }
const EVT = 'OP20261214174'

function plan() {
  return planHanjintourPendingEnqueue({
    gdsNo: 'KW31236',
    title: raw.detail.evtNm,
    categoryPaths: [['미주', '미국']],
    existingRows: [],
    todayIso: '2026-12-12',
    days: [{ day: 1, cities: ['라스베가스'], spots: [], descriptions: ['현지 합류'], hotels: [], meals: { breakfast: null, lunch: null, dinner: null } }],
    departures: [{ evtNo: EVT, date: '2026-12-14', rawDate: '20261214', status: '예약가능', adultPrice: 590000 }],
    eventFlight: hanjintourEventDetailFlight(raw, EVT),
  })
}

function db(status: string) {
  const calls: string[] = []
  return {
    calls,
    brand: { upsert: async () => { calls.push('brand'); return { id: 'b', brandKey: 'hanjintour', displayName: '한진관광' } } },
    product: {
      findUnique: async () => ({ id: 'p1', registrationStatus: status, schedule: null, travelScope: 'overseas', listingKind: null, productType: null }),
      update: async () => { calls.push('product.update'); return { id: 'p1' } },
      create: async () => { calls.push('product.create'); return { id: 'p1' } },
    },
    productDeparture: { upsert: async () => { calls.push('departure.upsert'); return {} } },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(undefined),
  }
}

describe('한진 등록: 보류(on_hold) 상품은 건너뜀', () => {
  it('KW31236(현지조인, 항공 원문 없음) 계획은 만들어지되, 기존 상태가 on_hold면 아무것도 쓰지 않는다', async () => {
    const p = plan()
    expect(p.ok).toBe(true)
    expect(hanjintourEventDetailFlight(raw, EVT)).toBeNull()
    const d = db('on_hold')
    expect(await applyHanjintourPendingPlan(d as never, p)).toEqual({ ok: false, reason: 'on_hold' })
    expect(d.calls).toEqual([])
  })

  it('registered 는 그대로 already_public 으로 건너뜀', async () => {
    const d = db('registered')
    expect(await applyHanjintourPendingPlan(d as never, plan())).toEqual({ ok: false, reason: 'already_public' })
    expect(d.calls).toEqual([])
  })
})
