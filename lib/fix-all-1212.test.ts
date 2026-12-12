import { describe, expect, it } from 'vitest'
import rowsJson from './__fixtures__/fix-all-1212.products.json'
import { FIX_ALL_1212, FIX_ALL_1212_DELETE, dollarCurrencyForCountry, runFixAll1212, type FixAllDeps } from './fix-all-1212'

const rows = rowsJson as any[]
function deps(over: Partial<FixAllDeps> = {}) {
  const log: string[] = []
  const d: FixAllDeps = {
    listProducts: async () => rows.map((r) => ({ id: r.id, originSource: r.originSource, originCode: r.originCode })),
    loadProduct: async (id) => structuredClone(rows.find((r) => r.id === id)),
    listRaw: async () => new Map(), readRaw: async () => null, hasAdapter: () => false, normalizeRaw: () => null,
    backup: async (id) => { log.push('backup:' + id) },
    write: async (p, plan) => { log.push('write:' + p.originCode + ':' + Object.keys(plan.data).sort().join(',')); return 1 },
    loadForDelete: async (id) => ({ id }),
    deleteOne: async (id, s, c) => { log.push('delete:' + s + ':' + c); return 1 },
    now: () => new Date('2026-12-12T04:00:00Z'),
    ...over,
  }
  return { d, log }
}

describe('fix-all-1212 서버 작업', () => {
  it('요청 행 이름', () => {
    expect(FIX_ALL_1212.requestKey).toBe('fix-all-1212:request')
  })
  it('dry-run 은 백업·쓰기·삭제 0', async () => {
    const { d, log } = deps()
    const r = await runFixAll1212(d, { dryRun: true })
    expect(log).toEqual([])
    expect(r.results.every((x) => x.status === 'dry_run' || x.status === 'nothing')).toBe(true)
  })
  it('삭제는 정확히 AKP616261212003 1건만, 백업 뒤', async () => {
    const { d, log } = deps()
    const r = await runFixAll1212(d)
    const dels = log.filter((l) => l.startsWith('delete:'))
    expect(dels).toEqual(['delete:hanatour:AKP616261212003'])
    const akp = rows.find((x) => x.originCode === FIX_ALL_1212_DELETE.originCode)!
    expect(log.indexOf('backup:' + akp.id)).toBeLessThan(log.indexOf(dels[0]!))
    expect(r.results.find((x) => x.code === 'AKP616261212003')!.status).toBe('deleted')
  })
  it('삭제 수가 1이 아니면 deleted 로 기록하지 않음', async () => {
    const { d } = deps({ deleteOne: async () => 0 })
    const r = await runFixAll1212(d)
    expect(r.results.find((x) => x.code === 'AKP616261212003')!.status).toBe('delete_refused')
  })
  it('백업 실패면 쓰지 않음', async () => {
    const { d, log } = deps({ backup: async () => { throw new Error('ncloud') } })
    const r = await runFixAll1212(d)
    expect(log.filter((l) => l.startsWith('write:') || l.startsWith('delete:'))).toEqual([])
    expect(r.results.some((x) => x.status === 'backup_failed')).toBe(true)
  })
  it('당일투어 내리기는 규칙(0박1일·당일)으로 — 새로 들어온 CXX72026120100E 도 내림, 삭제는 AKP616 만', async () => {
    const { d, log } = deps()
    await runFixAll1212(d)
    expect(log.some((l) => l.startsWith('write:HHX790261015001:') && l.includes('registrationStatus'))).toBe(true)
    expect(log.some((l) => l.startsWith('write:CXX72026120100E:') && l.includes('registrationStatus'))).toBe(true)
    expect(log.some((l) => l.startsWith('write:AKP616261212003:'))).toBe(false)
  })
  it('쓰는 칸은 정해진 칸만', async () => {
    const { d, log } = deps()
    await runFixAll1212(d)
    const allowed = new Set(['tripNights', 'tripDays', 'optionalToursStructured', 'hasOptionalTours', 'highlightPointsRaw', 'departureAirportLabel', 'localDepartureTag', 'country', 'countryKey', 'primaryDestination', 'registrationStatus', 'autoUnpublishedReason', 'cityKey', 'destination'])
    for (const l of log.filter((x) => x.startsWith('write:'))) for (const k of l.split(':')[2]!.split(',')) expect(allowed.has(k), k).toBe(true)
  })
  it('달러는 달러 쓰는 나라만', () => {
    expect(dollarCurrencyForCountry('united-states')).toBe('USD')
    expect(dollarCurrencyForCountry(null)).toBeNull()
    expect(dollarCurrencyForCountry('japan')).toBeNull()
  })
})
