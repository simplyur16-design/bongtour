/** CI 전체 검사 — 저장 데이터 고정본(2026-12-12 DB)으로 같은 항목을 본다. 채우기 뒤 박·'그 외'·당일투어·국내가 다시 생기면 실패 */
import { describe, expect, it } from 'vitest'
import prodRows from './__fixtures__/fix-all-1212.products.json'
import uncRows from './__fixtures__/overseas-unclassified-1212.products.json'
import { auditOverseasProducts, AUDIT_ITEMS } from './fix-all-1212-audit'
import { planFixAll } from './fix-all-1212'

const asProduct = (r: any) => ({ departures: [], itineraryDays: [], schedule: null, registrationStatus: 'registered', travelScope: 'overseas', ...r })

describe('fix-all-1212 전체 검사(CI, 저장 데이터)', () => {
  it('항목 목록이 고정돼 있다', () => {
    expect(AUDIT_ITEMS).toEqual(['nights', 'departureAirport', 'optionalTourPrice', 'keyPoints', 'austriaMainCountry', 'unclassified', 'dayTour', 'domestic', 'countryContradictsItinerary', 'countryEmpty'])
  })
  it("'그 외' 0건(원문으로도 못 정한 KW21815 만 예외)", () => {
    const r = auditOverseasProducts((uncRows as any[]).map(asProduct))
    expect(r.rows.filter((x) => x.item === 'unclassified').map((x) => x.code)).toEqual(['KW21815'])
  })
  it('채우기 계획을 적용하면 박 빠짐 0 · 당일투어·국내는 내리기/삭제 대상으로 잡힌다', () => {
    const after = (prodRows as any[]).map((r) => {
      const p = structuredClone(r)
      const plan = planFixAll(p, null)
      if (plan.deleteProduct) return null
      return { ...p, ...plan.data }
    }).filter(Boolean) as any[]
    const r = auditOverseasProducts(after)
    expect(r.total.nights).toBe(0)
    expect(r.total.dayTour).toBe(0)
    expect(r.total.domestic).toBe(0)
    expect(r.total.countryContradictsItinerary).toBe(0)
    expect(r.total.countryEmpty).toBe(0)
  })
})
