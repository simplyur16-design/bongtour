import { describe, expect, it } from 'vitest'
import fx from './__fixtures__/fix-all-1212-supplier7.json'
import { fixAllItinCtx, planFixAll } from '@/lib/fix-all-1212'

type Row = Record<string, unknown> & { originSource: string; originCode: string; expect: { fields: string[]; countryKey: unknown; cityKey: unknown; tripNights: unknown; departureAirportLabel: unknown } }
const rows = (fx as { rows: Row[] }).rows

describe('7개 공급사 저장 원문 → fix-all 판정(나라·도시·박·출발공항)이 미리보기와 같다', () => {
  it('7개 공급사가 다 있다', () => {
    expect(new Set(rows.map((r) => r.originSource))).toEqual(new Set(['hanatour', 'modetour', 'verygoodtour', 'ybtour', 'hanjintour', 'kyowontour', 'lottetour']))
  })
  const ctx = fixAllItinCtx()
  for (const r of rows) {
    it(r.originSource + ' ' + r.originCode, () => {
      const p = { rawMeta: null, flightAdminJson: null, departures: [], ...r } as never
      const pl = planFixAll(p, null, ctx)
      const get = (k: string) => (k in pl.data ? (pl.data as Record<string, unknown>)[k] : (r as Record<string, unknown>)[k])
      expect([...pl.fields].sort()).toEqual(r.expect.fields)
      expect(get('countryKey')).toEqual(r.expect.countryKey)
      expect(get('cityKey')).toEqual(r.expect.cityKey)
      expect(get('tripNights')).toEqual(r.expect.tripNights)
      expect(get('departureAirportLabel')).toEqual(r.expect.departureAirportLabel)
    })
  }
})
