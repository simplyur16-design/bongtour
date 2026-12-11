/**
 * 출발공항 칸 채우기(departure-airport-fill-1211) — 7곳 실제 저장 원문 샘플(DB SELECT 로 뽑아 줄임, 전화번호 가림)로 확인.
 * 샘플: lib/__fixtures__/departure-airport-fill-1211.samples.json (공급사별 원문에 공항이 있는 상품·없는 상품)
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { planDepartureAirport, type FillProduct, type RawContent } from '@/lib/register-supplier7-fill'
import { DEPARTURE_AIRPORT_FILL_1211, buildDepFillTable, processDepartureAirportProduct, runDepartureAirportFill, type DepFillDeps, type DepFillWriteData } from '@/lib/departure-airport-fill-1211'

type Sample = {
  id: string; src: string; code: string; title: string; ot: string | null; rt: string | null; airline: string | null; duration: string | null
  lk: string | null; pt: string | null; lab: string | null; tag: string[]; faj: string | null; ss: Record<string, unknown> | null
  deps: Array<Record<string, string | null>>; sch: Array<Record<string, unknown>>; idays: Array<Record<string, unknown>>
  expect: { patch: { departureAirportLabel: string; localDepartureTag?: string[] } | null; reason: string }
}
const SAMPLES: Sample[] = JSON.parse(readFileSync('lib/__fixtures__/departure-airport-fill-1211.samples.json', 'utf8'))

function toFill(r: Sample): FillProduct {
  return {
    id: r.id, originSource: r.src, originCode: r.code, registrationStatus: 'registered', travelScope: 'overseas', listingKind: r.lk, productType: r.pt,
    title: r.title, originalTitle: r.ot, rawTitle: r.rt, airline: r.airline, duration: r.duration,
    schedule: r.sch.length ? JSON.stringify(r.sch) : null, rawMeta: r.ss ? JSON.stringify({ structuredSignals: r.ss }) : null, flightAdminJson: r.faj,
    departureAirportLabel: r.lab, localDepartureTag: r.tag,
    departures: r.deps.map((d) => ({ outboundDepartureAirport: d.a, outboundFlightNo: d.f, meetingInfoRaw: d.mi, meetingPointRaw: d.mp, boardingPlace: d.bp, departureTimeText: d.dt, transportSegmentRaw: d.ts, carrierName: d.c })),
    itineraryDays: r.idays.map((d) => ({ day: Number(d.day), summaryTextRaw: (d.sum as string) ?? null, city: (d.city as string) ?? null, hotelText: (d.hotel as string) ?? null })),
  }
}
const sample = (id: string) => SAMPLES.find((s) => s.id === id)!

describe('출발공항 — 7곳 실제 저장 원문 샘플', () => {
  it('7곳 모두 샘플이 있다', () => {
    expect(new Set(SAMPLES.map((s) => s.src))).toEqual(new Set(['hanatour', 'hanjintour', 'ybtour', 'modetour', 'verygoodtour', 'kyowontour', 'lottetour']))
  })

  it.each(SAMPLES.map((s) => [s.src, s.id, s] as const))('%s %s — 저장 원문 그대로 판정', (_src, _id, s) => {
    const r = planDepartureAirport(toFill(s))
    expect(r.patch).toEqual(s.expect.patch)
    expect(r.reason).toBe(s.expect.reason)
  })

  it('원문에 인천이 적힌 상품은 incheon(태그 없음 = 메인), 김포는 gimpo, 부산은 busan+태그', () => {
    expect(planDepartureAirport(toFill(sample('cmnwmxdr002vxkvo61oja34fg'))).patch).toEqual({ departureAirportLabel: 'incheon' }) // 하나 routeRaw 'CZ0314 인천 국제공항 → …'
    expect(planDepartureAirport(toFill(sample('cmx16ap6l03lh5per4e9rsqlg'))).patch).toEqual({ departureAirportLabel: 'gimpo' }) // 모두 출발일 '김포'
    expect(planDepartureAirport(toFill(sample('cmtg3a2u7029bt0fpl07hi1lh'))).patch).toEqual({ departureAirportLabel: 'busan', localDepartureTag: ['busan'] }) // 롯데 제목 '부산[TW]'
  })

  it('원문에 한국 공항 표기가 없으면(항공사만) 인천으로 짐작하지 않는다', () => {
    for (const id of ['cmnwn0c4c02wbkvo6ax4ilfeh', 'cmwhsl0180002fbfnjqt7638e', 'cmnt8ue12008k11jjrt38m0a2', 'cmrou1icv0006lf6xrv30iwve']) {
      const r = planDepartureAirport(toFill(sample(id)))
      expect(r.patch).toBeNull()
      expect(r.reason).toBe('DEFAULT_INCHEON_NOT_STORED')
    }
    // 현지 출발(항공 미포함) 상품은 빈 칸 그대로
    expect(planDepartureAirport(toFill(sample('cmv3m9znd009qj5xkk0ph7jrw'))).patch).toBeNull()
  })

  it('한진: DB 에 없으면 NCloud 저장 원문의 가는편 출발공항(dpfcDprtArptCd)으로 채운다', () => {
    const p = toFill(sample('cmwhspzjf01gwfbfnblstbiyt'))
    expect(planDepartureAirport(p).patch).toBeNull()
    const raw: RawContent = { source: 'hanjintour', product: { airline: '대한항공', outboundDepartureAirport: '인천공항 (ICN)' }, days: [] }
    const r = planDepartureAirport(p, raw)
    expect(r.patch).toEqual({ departureAirportLabel: 'incheon' })
    expect(r.basis).toContain('NCloud.hanjintour.outboundDepartureAirport')
  })

  it('한진 원문 변환기는 가는편 출발공항 칸을 넘긴다(정적)', () => {
    const s = readFileSync('lib/register-supplier7-raw.ts', 'utf8')
    expect(s).toContain('outboundDepartureAirport:')
    expect(s).toContain('content.flight.value.out.depAirport')
  })
})

// ---------------------------------------------------------------- 작업(가짜 DB·NCloud)
function fakeDeps(products: FillProduct[], opts: { rawByCode?: Record<string, RawContent>; writeCount?: number } = {}) {
  const db = new Map(products.map((p) => [p.id, structuredClone(p)]))
  const log: string[] = []
  const deps: DepFillDeps = {
    listProducts: async () => products.map((p) => ({ id: p.id, originSource: p.originSource, originCode: p.originCode })),
    loadProduct: async (id) => structuredClone(db.get(id) ?? null),
    listRaw: async (s) => new Map(Object.keys(opts.rawByCode ?? {}).filter(() => s === 'hanjintour').map((c) => [c, [`hanjintour/${c}/a.json`]])),
    readRaw: async (k) => (log.push(`readRaw:${k}`), { code: k.split('/')[1] }),
    hasAdapter: (s) => s === 'hanjintour' || s === 'modetour' || s === 'ybtour',
    normalizeRaw: (_s, code) => opts.rawByCode?.[code] ?? null,
    backup: async (id, data) => void log.push(`backup:${id}:${JSON.stringify(data)}`),
    write: async (id, data: DepFillWriteData) => {
      log.push(`write:${id}:${JSON.stringify(data)}`)
      const n = opts.writeCount ?? 1
      if (n === 1) Object.assign(db.get(id)!, data)
      return n
    },
    now: () => new Date('2026-12-11T12:00:00Z'),
  }
  return { deps, db, log }
}

describe('출발공항 채우기 작업', () => {
  const inc = toFill(sample('cmnwmxdr002vxkvo61oja34fg'))
  const def = toFill(sample('cmnwn0c4c02wbkvo6ax4ilfeh'))
  const tagged = { ...toFill(sample('cmnwq7tau0308kvo6g7vbwg86')), id: 'tagged', localDepartureTag: ['busan'] }

  it('요청 행 키는 따로 — 배포만으로는 돌지 않는다(요청 행이 있어야 함)', () => {
    expect(DEPARTURE_AIRPORT_FILL_1211.requestKey).toBe('departure-airport-fill-1211:request')
    const tick = readFileSync('lib/departure-airport-fill-1211-tick.ts', 'utf8')
    expect(tick).toContain("if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }")
  })

  it('백업 먼저, 그다음 빈 칸만 쓰고, 다시 읽어 확인한다', async () => {
    const { deps, log, db } = fakeDeps([inc, def, tagged])
    const { results, table } = await runDepartureAirportFill(deps)
    expect(results.map((r) => r.status)).toEqual(['written', 'blank_kept', 'not_blank'])
    expect(log[0]).toMatch(/^backup:cmnwmxdr002vxkvo61oja34fg:.*"departureAirportLabel":null/)
    expect(log[1]).toBe('write:cmnwmxdr002vxkvo61oja34fg:{"departureAirportLabel":"incheon"}')
    expect(log.filter((l) => l.startsWith('write:'))).toHaveLength(1)
    expect(db.get(inc.id)!.departureAirportLabel).toBe('incheon')
    expect(db.get(def.id)!.departureAirportLabel).toBeNull()
    expect(db.get('tagged')!.localDepartureTag).toEqual(['busan'])
    expect(table.filled).toEqual({ hanatour: { incheon: 1 } })
    expect(table.kept).toEqual({ hanatour: { DEFAULT_INCHEON_NOT_STORED: 1 } })
    expect(table.needsSupplierRequest).toBe(1)
  })

  it('다시 돌려도 이미 채운 상품은 건너뛴다(멱등)', async () => {
    const { deps, log } = fakeDeps([inc])
    await runDepartureAirportFill(deps)
    const again = await runDepartureAirportFill(deps)
    expect(again.results[0]!.status).toBe('not_blank')
    expect(log.filter((l) => l.startsWith('write:'))).toHaveLength(1)
  })

  it('쓰는 순간 빈 칸이 아니면(쓴 행 0) 쓰지 않은 것으로 남긴다', async () => {
    const { deps } = fakeDeps([inc], { writeCount: 0 })
    const { results } = await runDepartureAirportFill(deps)
    expect(results[0]!.status).toBe('write_skipped')
  })

  it('dry-run 은 백업·쓰기 0', async () => {
    const { deps, log } = fakeDeps([inc, def])
    const { results } = await runDepartureAirportFill(deps, { dryRun: true })
    expect(results.map((r) => [r.status, r.airport ?? null])).toEqual([['dry_run', 'incheon'], ['blank_kept', null]])
    expect(log.filter((l) => l.startsWith('backup:') || l.startsWith('write:'))).toEqual([])
  })

  it('한진은 NCloud 저장 원문을 DB 로 못 정할 때만 읽는다', async () => {
    const hj = toFill(sample('cmwhspzjf01gwfbfnblstbiyt'))
    const hjDb = toFill(sample('cmwhsl89c0019fbfngb3aqfzv'))
    const raw: RawContent = { source: 'hanjintour', product: { outboundDepartureAirport: '인천공항 (ICN)' }, days: [] }
    const { deps, log } = fakeDeps([hj, hjDb], { rawByCode: { [hj.originCode]: raw, [hjDb.originCode]: raw } })
    const { results } = await runDepartureAirportFill(deps)
    expect(results.map((r) => [r.status, r.airport, r.usedNcloudRaw])).toEqual([['written', 'incheon', true], ['written', 'incheon', false]])
    expect(log.filter((l) => l.startsWith('readRaw:'))).toEqual([`readRaw:hanjintour/${hj.originCode}/a.json`])
  })

  it('표: 공급사×공항, 공급사×사유', () => {
    const t = buildDepFillTable([
      { id: 'a', src: 'ybtour', code: 'x', status: 'written', airport: 'incheon' },
      { id: 'b', src: 'ybtour', code: 'y', status: 'blank_kept', reason: 'DEFAULT_INCHEON_NOT_STORED' },
      { id: 'c', src: 'lottetour', code: 'z', status: 'dry_run', airport: 'busan' },
    ])
    expect(t.filled).toEqual({ ybtour: { incheon: 1 }, lottetour: { busan: 1 } })
    expect(t.kept).toEqual({ ybtour: { DEFAULT_INCHEON_NOT_STORED: 1 } })
  })

  it('작업 모듈에는 네트워크 호출·삭제가 없다(정적)', () => {
    for (const f of ['lib/departure-airport-fill-1211.ts', 'lib/departure-airport-fill-1211-tick.ts']) {
      const s = readFileSync(f, 'utf8')
      for (const bad of ['fetch(', 'playwright', '.delete(', 'deleteMany(', 'removeStorageObject', 'title:', 'priceFrom']) expect(s).not.toContain(bad)
    }
  })

  it('processDepartureAirportProduct: 7곳 밖 공급사는 건너뛴다', async () => {
    const { deps } = fakeDeps([])
    expect(await processDepartureAirportProduct(deps, { id: 'x', originSource: 'naeiltour', originCode: 'n' }, new Map())).toBeNull()
  })
})
