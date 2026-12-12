/**
 * 나이아가라 폭포는 미국·캐나다에 걸친다 — 사장님 12/12 17:00 「캐나다 안 뉴욕 카드도 같이 고쳐」.
 * 원인: '뉴욕, 워싱턴, 나이아가라' 제목이 글자가 가장 긴 '나이아가라'(캐나다)로 잡혀 저장 나라가 캐나다 → 캐나다 목록에 뉴욕 카드.
 * REGRESSION-FREEZE[niagara-border-1212]
 */
import { describe, expect, it } from 'vitest'
import rows from './__fixtures__/niagara-border-1212.products.json'
import { auditOverseasProducts } from './fix-all-1212-audit'
import { fixAllItinCtx, planFixAll } from './fix-all-1212'
import { itineraryDayCountries } from './itinerary-country-contradiction'
import { matchProductToOverseasNode } from './match-overseas-product'

const asProduct = (r: any) => ({ departures: [], itineraryDays: [], registrationStatus: 'registered', travelScope: 'overseas', ...r })
const m = (title: string) => matchProductToOverseasNode({ title, originSource: 'hanatour' } as never)

describe('niagara-border-1212', () => {
  it('제목 매칭: 미동부 도시와 함께 적힌 나이아가라는 그 나라, 나이아가라뿐이면 캐나다(약한 근거 표시), 캐나다 근거가 있으면 캐나다', () => {
    expect(m('[부산출발] 뉴욕, 워싱턴, 나이아가라 7일')).toMatchObject({ countryKey: 'usa-east', leafKey: 'dc' })
    expect(m('뉴욕 나이아가라 5일')).toMatchObject({ countryKey: 'usa-east', leafKey: 'nyc' })
    expect(m('나이아가라 폭포 3일')).toMatchObject({ countryKey: 'canada', leafKey: 'niagara', niagaraBorderOnly: true })
    expect(m('캐나다 나이아가라 5일')).toMatchObject({ countryKey: 'canada', leafKey: 'niagara' })
    expect(m('캐나다 나이아가라 5일')?.niagaraBorderOnly).toBeUndefined()
    expect(m('토론토 나이아가라 4일')).toMatchObject({ countryKey: 'canada' })
  })
  it('일차 세기: 캐나다를 직접 가리킨 일차가 없으면 나이아가라 일차는 근거로 세지 않고, 있으면 캐나다로 센다', () => {
    const ctx = fixAllItinCtx()
    const sch = (days: string[]) => JSON.stringify(days.map((t, i) => ({ day: i + 1, title: t, routeText: t })))
    const a = itineraryDayCountries(sch(['뉴욕', '워싱턴', '나이아가라 폭포', '뉴욕']), ctx.resolve)
    expect(a.days).toEqual({ 'united-states': 3 })
    expect(a.borderDays).toBe(1)
    const b = itineraryDayCountries(sch(['뉴욕', '캐나다 나이아가라 폭포', '나이아가라 폭포', '뉴욕']), ctx.resolve)
    expect(b.days).toEqual({ 'united-states': 2, canada: 2 })
    const c = itineraryDayCountries(sch(['나이아가라 폭포', '나이아가라 폭포 크루즈']), ctx.resolve)
    expect(c.days).toEqual({ canada: 2 })
  })
  it('저장 데이터(2026-12-12 DB): NEP1015 는 전체 검사에 잡히고, 채우기 계획을 적용하면 미국으로 바뀌어 0건. 캐나다 근거가 있는 상품은 그대로', () => {
    const before = auditOverseasProducts((rows as any[]).map(asProduct))
    const codes = (r: typeof before, item: string) => r.rows.filter((x) => x.item === item).map((x) => x.code)
    expect(codes(before, 'niagaraBorderCountry')).toEqual(['NEP1015'])
    expect(codes(before, 'countryContradictsItinerary')).toEqual(['NEP1015'])
    expect(codes(before, 'canadaTagNoEvidence')).toEqual(['NEP1015'])
    const byCode = new Map<string, any>()
    const after = (rows as any[]).map((r) => {
      const p = asProduct(structuredClone(r))
      const plan = planFixAll(p, null)
      const q = { ...p, ...plan.data }
      byCode.set(r.originCode, { q: { ...q, ...(plan.tags ? { countryTags: plan.tags.after.countryTags, cityTags: plan.tags.after.cityTags } : {}) }, fields: plan.fields, plan })
      return byCode.get(r.originCode).q
    })
    const n = byCode.get('NEP1015')
    expect(n.fields).toContain('countryItinerary')
    expect(n.q.country).toBe('미국')
    expect(n.q.countryKey).toBe('united-states')
    expect(n.q.primaryDestination).toBe('뉴욕')
    // 캐나다 안 뉴욕 카드(사장님 12/12 17:00): 이 상품 태그만 미국 동부로 — 캐나다 태그·나이아가라 도시 태그 0(메가메뉴 캐나다 필터에서 빠짐)
    expect(n.fields).toContain('countryTags')
    expect(n.plan.tags.before.countryTags.map((t: any) => t.countryKey)).toEqual(['canada'])
    expect(n.plan.tags.after.countryTags).toEqual([{ countryKey: 'united-states', nodeKey: 'nyc', groupKey: 'americas', isPrimary: true, sortOrder: 0 }])
    expect(n.plan.tags.after.cityTags.map((t: any) => t.cityKey)).not.toContain('niagara')
    expect(n.q.cityKey).toBe('nyc')
    for (const c of ['HEP141260803YPM', 'HCU133270107KE1', 'HCP187270105TW7']) expect(byCode.get(c).plan.tags, c).toBeUndefined()
    for (const c of ['HEP141260803YPM', 'HCU133270107KE1', 'HCP187270105TW7']) {
      expect(byCode.get(c).fields.filter((f: string) => f.startsWith('country')), c).toEqual([])
      expect(byCode.get(c).q.country, c).toBe('캐나다')
    }
    const r = auditOverseasProducts(after)
    expect(r.total.niagaraBorderCountry).toBe(0)
    expect(r.total.countryContradictsItinerary).toBe(0)
    expect(r.total.canadaTagNoEvidence).toBe(0)
  })
})
