import { describe, expect, it } from 'vitest'
import { LIST_CARD_AUDIT_ITEMS, summarizeListCardAudit } from '@/lib/fix-all-1212-audit-list-cards'
import { buildOverseasListEntries, type OverseasListProductRow } from '@/lib/overseas-country-city-nights-list'

const row = (id: string, o: Partial<OverseasListProductRow>): OverseasListProductRow => ({ id, slug: id, title: id, duration: null, tripNights: null, tripDays: null, listingKind: 'travel', productType: 'travel', originSource: 'hanatour', primaryDestination: null, destination: null, cityKey: null, countryKey: null, scheduleDayCount: null, ...o })

describe('전체 검사 목록 카드 항목(fix-all-1212-audit)', () => {
  it('항목 5가지를 센다(작은 글씨·블록 나라·사진 장소·같은 사진·사진 없음)', () => {
    const entries = buildOverseasListEntries([row('a', { title: '오사카 3박 4일', duration: '3박 4일', tripNights: 3, tripDays: 4, primaryDestination: '오사카', countryKey: 'japan' })])
    const a = summarizeListCardAudit([{ id: 'a', title: '오사카 3박 4일', originSource: 'hanatour', duration: '3박 4일', effectivePricePerPersonKrw: 1, browseCountry: '일본' }], entries)
    expect(Object.keys(a.total).sort()).toEqual([...LIST_CARD_AUDIT_ITEMS].sort())
    expect(a.cards).toBe(1)
    expect(a.total.listNoPhoto).toBe(1)
  })
})
