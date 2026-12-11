/**
 * 자동힐링 출발공항 고침(departure-airport-selfheal-fix-1211) — 사장님 2026-12-11 21:26
 * 「인천으로 채우는 건 인천 이때 채우는 거고 지방은 지방대로 채워야지」, 21:33 「자동힐링이 제대로 안되고 있는거지 코드 그냥둘거야?」
 * 실제 저장 원문 샘플 13개(DB SELECT): lib/__fixtures__/departure-airport-selfheal-fix-1211.samples.json
 *  - incheon8: 원문은 인천인데 지방출발 검색 슬롯으로 태그만 붙고 라벨이 빈 8개(태그 지우기 전 값)
 *  - conflict5: 제목은 [부산출발]/[대구출발], 일정 1일차는 인천 — 라벨·태그가 이미 같은 값(이번에 건드리지 않음)
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { blankCells, buildWriteData, planDepartureAirport, planFill, type FillProduct } from '@/lib/register-supplier7-fill'
import { alignLocalDepartureTagsToAirport } from '@/lib/register-parse2-geo'
import { localDepartureSlotTagConfirmedByRaw } from '@/lib/register-pre-photo-ingest-geo-slots'

type Sample = {
  id: string; src: string; code: string; title: string; ot: string | null; rt: string | null; airline: string | null; duration: string | null
  lk: string | null; pt: string | null; lab: string | null; tag: string[]; faj: string | null; ss: Record<string, unknown> | null
  deps: Array<Record<string, string | null>>; sch: Array<Record<string, unknown>> | null; idays: Array<Record<string, unknown>> | null
  group: 'incheon8' | 'conflict5'
}
const SAMPLES: Sample[] = JSON.parse(readFileSync('lib/__fixtures__/departure-airport-selfheal-fix-1211.samples.json', 'utf8'))

function toFill(r: Sample): FillProduct {
  return {
    id: r.id, originSource: r.src, originCode: r.code, registrationStatus: 'registered', travelScope: 'overseas', listingKind: r.lk, productType: r.pt,
    title: r.title, originalTitle: r.ot, rawTitle: r.rt, airline: r.airline, duration: r.duration,
    schedule: r.sch?.length ? JSON.stringify(r.sch) : null, rawMeta: r.ss ? JSON.stringify({ structuredSignals: r.ss }) : null, flightAdminJson: r.faj,
    departureAirportLabel: r.lab, localDepartureTag: r.tag,
    departures: (r.deps ?? []).map((d) => ({ outboundDepartureAirport: d.a, outboundFlightNo: d.f, meetingInfoRaw: d.mi, meetingPointRaw: d.mp, boardingPlace: d.bp, departureTimeText: d.dt, transportSegmentRaw: d.ts, carrierName: d.c })),
    itineraryDays: (r.idays ?? []).map((d) => ({ day: Number(d.day), summaryTextRaw: (d.sum as string) ?? null, city: (d.city as string) ?? null, hotelText: (d.hotel as string) ?? null })),
  } as FillProduct
}
const EIGHT = SAMPLES.filter((s) => s.group === 'incheon8')
const FIVE = SAMPLES.filter((s) => s.group === 'conflict5')

describe('자동힐링 출발공항 — 실제 원문 13개', () => {
  it('샘플 수: 인천 원문 8 + 충돌 5', () => {
    expect(EIGHT).toHaveLength(8)
    expect(FIVE).toHaveLength(5)
  })

  it.each(EIGHT.map((s) => [s.code, s] as const))('%s — 원문 인천: 라벨 인천, 지방출발 태그 없음', (_c, s) => {
    const p = toFill(s)
    expect(p.localDepartureTag!.length).toBeGreaterThan(0)
    // 기존 판정(세 칸 모두 빈 칸)은 그대로 false — 그래서 예전엔 라벨이 빈 채로 남았다
    expect(blankCells(p).departureAirport).toBe(false)
    expect(blankCells(p).departureAirportLabel).toBe(true)
    const plan = planFill(p, null, 'none', new Date('2026-12-11T12:00:00Z'))
    expect(plan.product.departureAirportLabel).toBe('incheon')
    expect(plan.product.localDepartureTag).toEqual([])
    const w = buildWriteData(p, plan, s.src)
    expect(w.data.departureAirportLabel).toBe('incheon')
    expect(w.data.localDepartureTag).toEqual([])
    expect(w.cells).toContain('departureAirportLabel')
    expect(planDepartureAirport(p).basis ?? '').toMatch(/인천/)
  })

  it.each(FIVE.map((s) => [s.code, s] as const))('%s — 라벨이 있으면 자동힐링이 출발공항 칸을 건드리지 않는다', (_c, s) => {
    const p = toFill(s)
    expect(p.localDepartureTag).toEqual([p.departureAirportLabel])
    expect(blankCells(p).departureAirport).toBe(false)
    expect(blankCells(p).departureAirportLabel).toBe(false)
    const plan = planFill(p, null, 'none', new Date('2026-12-11T12:00:00Z'))
    expect(plan.product.departureAirportLabel).toBeUndefined()
    expect(plan.product.localDepartureTag).toBeUndefined()
    // 새 파서 출력도 라벨과 태그가 같은 값
    const f = planDepartureAirport(p).patch
    if (f?.localDepartureTag) expect(f.localDepartureTag).toEqual([f.departureAirportLabel])
  })

  it('지방출발 검색 슬롯: 검색어만으로 태그를 붙이지 않고 원문 공항이 그 지방일 때만', () => {
    for (const s of EIGHT) {
      const word = s.tag[0] === 'daegu' ? '대구출발' : '부산출발'
      // 등록 확인이 원문에서 인천을 저장한 상태 → 태그 없음
      expect(localDepartureSlotTagConfirmedByRaw(word, { departureAirportLabel: 'incheon', localDepartureTag: [] })).toBeNull()
      // 원문 공항을 모르면 태그 없음
      expect(localDepartureSlotTagConfirmedByRaw(word, { departureAirportLabel: null, localDepartureTag: [] })).toBeNull()
    }
    expect(localDepartureSlotTagConfirmedByRaw('부산출발', { departureAirportLabel: 'busan', localDepartureTag: [] })).toBe('busan')
    expect(localDepartureSlotTagConfirmedByRaw('부산출발', { departureAirportLabel: 'busan', localDepartureTag: ['busan'] })).toBeNull()
    expect(localDepartureSlotTagConfirmedByRaw('대구출발', { departureAirportLabel: 'busan', localDepartureTag: ['busan'] })).toBeNull()
    expect(localDepartureSlotTagConfirmedByRaw('일본', { departureAirportLabel: 'busan', localDepartureTag: [] })).toBeNull()
  })

  it('태그는 출발공항 값과 같다: 인천·김포 → 없음, 지방 → 그 지방', () => {
    expect(alignLocalDepartureTagsToAirport('incheon', ['busan'])).toEqual([])
    expect(alignLocalDepartureTagsToAirport('gimpo', ['daegu'])).toEqual([])
    expect(alignLocalDepartureTagsToAirport('busan', [])).toEqual(['busan'])
    expect(alignLocalDepartureTagsToAirport('busan', ['daegu'])).toEqual(['busan'])
    expect(alignLocalDepartureTagsToAirport('busan', ['busan', 'daegu'])).toEqual(['busan', 'daegu'])
    expect(alignLocalDepartureTagsToAirport('jeju', [])).toEqual(['jeju'])
    expect(alignLocalDepartureTagsToAirport(null, ['busan'])).toEqual(['busan'])
  })
})
