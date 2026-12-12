/** CI 전체 검사 — 저장 데이터 고정본(2026-12-12 DB)으로 같은 항목을 본다. 채우기 뒤 박·'그 외'·당일투어·국내가 다시 생기면 실패 */
import { describe, expect, it } from 'vitest'
import prodRows from './__fixtures__/fix-all-1212.products.json'
import uncRows from './__fixtures__/overseas-unclassified-1212.products.json'
import nameRows from './__fixtures__/country-names-1212.products.json'
import { auditOverseasProducts, AUDIT_ITEMS } from './fix-all-1212-audit'
import { planFixAll } from './fix-all-1212'

const asProduct = (r: any) => ({ departures: [], itineraryDays: [], schedule: null, registrationStatus: 'registered', travelScope: 'overseas', ...r })

describe('fix-all-1212 전체 검사(CI, 저장 데이터)', () => {
  it('항목 목록이 고정돼 있다', () => {
    expect(AUDIT_ITEMS).toEqual(['nights', 'departureAirport', 'optionalTourPrice', 'keyPoints', 'austriaMainCountry', 'unclassified', 'dayTour', 'domestic', 'countryContradictsItinerary', 'countryEmpty', 'countryAlias', 'countryGroupName', 'destinationName', 'countryTurkey', 'niagaraBorderCountry', 'canadaTagNoEvidence', 'themeTagMissing', 'cardCityNotCity', 'cardCityNoEvidence', 'hkMacauCountry', 'countryNotMainStay'])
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
  // 사장님 12/12 15:44 「터키·튀르키예, 묶음 이름, 브루나이 상품까지 이번에 같이 고쳐」 — 저장 데이터(2026-12-12 DB SELECT) 16개
  it('나라 칸 이름 3항목: 채우기 전엔 잡히고, 채우기 계획을 적용하면 0', () => {
    const before = auditOverseasProducts((nameRows as any[]).map(asProduct))
    const codesOf = (r: typeof before, item: string) => r.rows.filter((x) => x.item === item).map((x) => x.code).sort()
    expect(before.total.countryAlias).toBe(1)
    expect(before.total.countryGroupName).toBe(11)
    expect(before.total.destinationName).toBe(1)
    expect(before.total.countryTurkey).toBe(1)
    const byCode = new Map<string, any>()
    const after = (nameRows as any[]).map((r) => {
      const p = asProduct(structuredClone(r))
      const plan = planFixAll(p, null)
      const q = { ...p, ...plan.data }
      byCode.set(r.slug, q)
      return q
    })
    const r = auditOverseasProducts(after)
    expect(r.total.countryAlias).toBe(0)
    expect(r.total.countryGroupName).toBe(0)
    expect(r.total.destinationName).toBe(0)
    // 나라 값 '터키' 0개(사장님 12/12 15:55)
    expect(r.total.countryTurkey).toBe(0)
    expect(after.filter((x) => x.country === '터키')).toHaveLength(0)
    expect(byCode.get('pkg-lt-0091').country).toBe('튀르키예')
    for (const s of ['pkg-vg-0058', 'pkg-mt-0264', 'pkg-lt-0085', 'pkg-yb-0076', 'pkg-yb-0053', 'pkg-hn-0398', 'pkg-yb-0027']) expect(byCode.get(s).country, s).toBe('중남미')
    for (const s of ['pkg-ky-0020', 'pkg-yb-0063', 'pkg-hn-0006']) expect(byCode.get(s).country, s).toBe('북유럽')
    expect(byCode.get('pkg-lt-0043').country).toBe('아프리카')
    // 이미 짧은 이름인 칸은 그대로(아프리카·caucasus=코카서스 3국)
    for (const s of ['pkg-vg-0045', 'pkg-vg-0051']) expect(byCode.get(s).country, s).toBe('아프리카')
    expect(byCode.get('pkg-lt-0076').country).toBe('caucasus')
    const brunei = byCode.get('pkg-vg-0193')
    expect(brunei.primaryDestination).toBe('반다르 세리 베가완')
    expect(brunei.country).toBe('브루나이')
  })
})

