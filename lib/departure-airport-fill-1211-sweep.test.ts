/**
 * 02:00 한진 가격 sweep 안의 출발공항 채우기 — 추가 요청 0(이미 받은 화면 원문만), 빈 칸만, 백업 후 쓰기, 실패해도 수집은 계속.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

const uploads: Array<{ objectKey: string; body: Buffer }> = []
vi.mock('@/lib/object-storage', () => ({
  uploadStorageObjectPrivate: vi.fn(async (a: { objectKey: string; body: Buffer }) => void uploads.push(a)),
}))

import { fillDepartureAirportFromWindowRaw } from '@/lib/departure-airport-fill-1211-sweep'
import { sweepDueHanjintourProducts, type HanjinPriceSession } from '@/lib/hanjintour-price-sweep'
import type { HanjintourScreenNetworkRow, HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

const P = '/api/v1/dp/display'
const net = (path: string, json: unknown): HanjintourScreenNetworkRow => ({ method: 'GET', status: 200, path: `${P}/${path}`, query: 'evtNo=E1', requestBody: null, json, at: '' }) as unknown as HanjintourScreenNetworkRow
const screenRaw = (network: HanjintourScreenNetworkRow[]): HanjintourScreenRaw =>
  ({ kind: 'hanjintour-screen', version: 1, gdsNo: 'KW1', evtNo: 'E1', url: '', finalUrl: null, mainStatus: 200, collectedAt: '', userAgent: '', pageHtml: null, pageText: null, modalText: null, modalHtml: null, months: [], scheduleText: null, network, log: [], failures: [], stop: null }) as never
// 한진 event-detail 의 가는편 칸(저장 원문 KW28191 과 같은 칸 이름: dpfcFltschNm·dpfcDprtArptCd·dpfcDprtArptCtyNm)
const detail = (code: string | null, name: string | null) => ({ detail: { gdsNo: 'KW1', dpfcArlnNm: '대한항공', dpfcFltschNm: 'KE723', dpfcDprtArptCd: code, dpfcDprtArptCtyNm: name, dpfcDestArptCd: 'KIX', dpfcDestArptCtyNm: '오사카' } })

function fakePrisma(row: Record<string, unknown>, writeCount = 1) {
  const state = { ...row }
  const updateMany = vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
    Object.assign(state, data)
    return { count: writeCount }
  })
  const tx = { product: { findUnique: vi.fn(async () => ({ ...state, departures: [] })), updateMany } }
  const prisma = {
    product: { findUnique: vi.fn(async () => ({ ...state, departures: [], itineraryDays: [], fitMaster: null })) },
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  }
  return { prisma: prisma as never, updateMany, state }
}
const BASE = { id: 'p1', originSource: 'hanjintour', originCode: 'KW1', registrationStatus: 'registered', travelScope: 'overseas', title: '오사카 3일', departureAirportLabel: null, localDepartureTag: [], schedule: null, rawMeta: null }

describe('한진 02:00 sweep — 출발공항 채우기', () => {
  it('받은 event-detail 의 가는편 출발공항(ICN)으로 빈 칸을 채운다: 백업 먼저, 라벨만(태그 없음)', async () => {
    uploads.length = 0
    const { prisma, updateMany } = fakePrisma(BASE)
    const r = await fillDepartureAirportFromWindowRaw(prisma, { id: 'p1', originSource: 'hanjintour', originCode: 'KW1' }, screenRaw([net('event-detail', detail('ICN', '인천'))]), new Date('2026-12-11T17:00:00Z'))
    expect(r).toMatchObject({ status: 'written', airport: 'incheon', usedNcloudRaw: true })
    expect(uploads.map((u) => u.objectKey)).toEqual(['departure-airport-fill-1211/0200-2026-12-12/backup/p1.json'])
    expect(JSON.parse(uploads[0]!.body.toString())).toMatchObject({ id: 'p1', departureAirportLabel: null, localDepartureTag: [] })
    expect(updateMany).toHaveBeenCalledTimes(1)
    expect((updateMany.mock.calls[0] as unknown as [{ data: unknown }])[0].data).toEqual({ departureAirportLabel: 'incheon' })
  })

  it('이미 값이 있으면 건드리지 않고, 원문에 공항이 없으면 빈 칸 그대로(인천 짐작 0)', async () => {
    uploads.length = 0
    const filled = fakePrisma({ ...BASE, departureAirportLabel: 'incheon' })
    expect(await fillDepartureAirportFromWindowRaw(filled.prisma, { id: 'p1', originSource: 'hanjintour', originCode: 'KW1' }, screenRaw([net('event-detail', detail('ICN', '인천'))]))).toMatchObject({ status: 'not_blank' })
    expect(filled.updateMany).not.toHaveBeenCalled()
    const none = fakePrisma(BASE)
    const r = await fillDepartureAirportFromWindowRaw(none.prisma, { id: 'p1', originSource: 'hanjintour', originCode: 'KW1' }, screenRaw([net('event-detail', detail(null, null))]))
    expect(r?.status).toBe('blank_kept')
    expect(none.updateMany).not.toHaveBeenCalled()
    expect(uploads).toEqual([])
  })

  it('쓴 행 수가 1이 아니면 되돌리고 쓰지 않은 것으로 남긴다', async () => {
    const { prisma } = fakePrisma(BASE, 2)
    const r = await fillDepartureAirportFromWindowRaw(prisma, { id: 'p1', originSource: 'hanjintour', originCode: 'KW1' }, screenRaw([net('event-detail', detail('ICN', '인천'))]))
    expect(r?.status).toBe('write_skipped')
  })

  it('예외는 던지지 않는다(수집을 막지 않음)', async () => {
    const bad = { product: { findUnique: vi.fn(async () => { throw new Error('db down') }) } } as never
    expect(await fillDepartureAirportFromWindowRaw(bad, { id: 'p1', originSource: 'hanjintour', originCode: 'KW1' }, screenRaw([]))).toBeNull()
  })
})

describe('가격 sweep 연결', () => {
  const calRow = (gds: string): HanjintourScreenNetworkRow => ({ method: 'POST', status: 200, path: `${P}/calendar`, query: '', requestBody: JSON.stringify({ gdsNo: gds }), json: { eventCalendarList: [{ evtNo: 'E1', tofDe: '20990110', tktrrDstgNm: '예약가능', adltFare: 1_000_000 }] }, at: '' }) as unknown as HanjintourScreenNetworkRow
  const mkDb = () =>
    ({
      product: { findMany: vi.fn(async () => [{ id: 'p1', originCode: 'KW1', title: '오사카', destination: null, primaryDestination: null, country: '일본', city: '오사카' }]), update: vi.fn(async () => ({})) },
      productDeparture: { findFirst: vi.fn(async () => ({ supplierDepartureCodeCandidate: 'E1' })), upsert: vi.fn(async () => ({})) },
    }) as never
  const sess = (r: HanjintourScreenRaw): HanjinPriceSession => ({ collect: vi.fn(async () => r) as never, visit: vi.fn() as never, stopped: vi.fn(() => null) as never, close: vi.fn(async () => {}) as never })
  const okCat = async () => ({ ok: true as const, source: { dspCtgNo: '99', listUrl: '', at: '', leafPath: [] } })

  it('가격을 쓴 상품만, 방금 받은 같은 원문으로 채우기를 부른다(collect 는 상품당 1번 그대로)', async () => {
    const r1 = screenRaw([calRow('KW1'), net('event-detail', detail('ICN', '인천'))])
    const fill = vi.fn(async () => null)
    const session = sess(r1)
    await sweepDueHanjintourProducts(mkDb(), { limit: 5 }, { session, resolveCategory: okCat, recompute: async () => null, fillDepartureAirport: fill })
    expect(session.collect).toHaveBeenCalledTimes(1)
    expect(fill).toHaveBeenCalledWith({ id: 'p1', originCode: 'KW1' }, r1)
    // 달력이 없는 수집 실패는 채우지 않는다
    const fill2 = vi.fn(async () => null)
    await sweepDueHanjintourProducts(mkDb(), { limit: 5 }, { session: sess(screenRaw([])), resolveCategory: okCat, recompute: async () => null, fillDepartureAirport: fill2 })
    expect(fill2).not.toHaveBeenCalled()
  })

  it('채우기가 실패해도 수집 결과는 그대로', async () => {
    const r1 = screenRaw([calRow('KW1')])
    const res = await sweepDueHanjintourProducts(mkDb(), { limit: 5 }, { session: sess(r1), resolveCategory: okCat, recompute: async () => null, fillDepartureAirport: async () => { throw new Error('x') } })
    expect(res).toMatchObject({ written: 1, collectFailures: 0 })
  })

  it('정적: 추가 요청 코드 없음(fetch·playwright·삭제 없음)', () => {
    const s = readFileSync('lib/departure-airport-fill-1211-sweep.ts', 'utf8')
    for (const bad of ['fetch(', 'playwright', '.delete(', 'deleteMany(', 'collect(']) expect(s).not.toContain(bad)
  })
})
