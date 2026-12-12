/**
 * 도시를 못 정한 카드 이름 — 나라 이름 하나 / 여러 나라면 메가메뉴 묶음 이름. 화면 칸 이름·'·' 이은 이름 금지.
 * 예시 값은 2026-12-12 저장 칸(DB 읽기) 그대로.
 */
import { describe, expect, it } from 'vitest'
import { overseasListAreaLabel, overseasListCountryKeysOf } from '@/lib/overseas-list-area-label'
import { buildOverseasCountryCityNightsView, buildOverseasListEntries, type OverseasListProductRow } from '@/lib/overseas-country-city-nights-list'

const row = (o: Partial<OverseasListProductRow>): OverseasListProductRow => ({
  id: 'r1', slug: null, title: '상품', duration: null, tripNights: null, tripDays: null, listingKind: 'travel', productType: 'travel',
  originSource: 'verygoodtour', primaryDestination: null, destination: null, cityKey: null, countryKey: null, scheduleDayCount: null, ...o,
})

describe('overseasListAreaLabel', () => {
  it('브루나이: 목적지 칸 「반다르 세리 베가완 · 나이트 · 더 엠파이어 컨트리 클럽」 → 사전 나라 이름 「브루나이」', () => {
    const r = { primaryDestination: '반다르 세리 베가완 · 나이트 · 더 엠파이어 컨트리 클럽', destination: '반다르 세리 베가완 · 나이트 · 더 엠파이어 컨트리 클럽', countryKey: null }
    expect(overseasListCountryKeysOf(r)).toEqual(['brunei'])
    expect(overseasListAreaLabel(r)).toBe('브루나이')
  })
  it('여러 나라(우즈베키스탄·카자흐스탄·키르기스스탄) → 메가메뉴 묶음 이름 「중앙아시아」', () => {
    expect(overseasListAreaLabel({ primaryDestination: '우즈베키스탄', destination: '우즈베키스탄 · 카자흐스탄 · 키르기스스탄', countryKey: 'uzbekistan' })).toBe('중앙아시아')
  })
  it('도시를 못 정한 나라 하나 → 나라 이름(화면 칸 이름 아님)', () => {
    expect(overseasListAreaLabel({ primaryDestination: '가가와 · 유메타운 마루가메점 외 13도시', destination: '가가와 · 유메타운 마루가메점 외 13도시', countryKey: 'japan' })).toBe('일본')
    expect(overseasListAreaLabel({ primaryDestination: '중국', destination: '중국', countryKey: 'china' })).toBe('중국')
    expect(overseasListAreaLabel({ primaryDestination: null, destination: '그리스', countryKey: 'greece' })).toBe('그리스')
  })
  it('사전에 없으면 지어내지 않는다', () => {
    expect(overseasListAreaLabel({ primaryDestination: '어딘가', destination: '어딘가', countryKey: null })).toBeNull()
  })
})

describe('카드 이름 — 도시가 없으면 나라 이름, 화면 칸 이름·이은 이름 금지', () => {
  it('브루나이 상품 카드는 「브루나이 4박5일」(나라 줄 이름이 칸 이름이어도)', () => {
    const e = buildOverseasListEntries([
      row({ id: 'b1', title: '7성급 엠파이어호텔 3박+시내 특급호텔 1박 5일', duration: '4박 5일', tripNights: 4, tripDays: 5, primaryDestination: '반다르 세리 베가완 · 나이트 · 더 엠파이어 컨트리 클럽', destination: '반다르 세리 베가완 · 나이트 · 더 엠파이어 컨트리 클럽' }),
      row({ id: 't1', originSource: 'hanatour', title: '다카마츠 3일', duration: '2박 3일', tripNights: 2, tripDays: 3, primaryDestination: '다카마츠 중앙 상점가 · 리츠린 공원 외', destination: '다카마츠 중앙 상점가 · 리츠린 공원 외', countryKey: 'japan' }),
    ])
    const item = (id: string, countryRowLabel: string) => ({ id, title: id, originSource: 'verygoodtour', duration: null, effectivePricePerPersonKrw: null, countryRowLabel, browseCountry: null })
    const labels = buildOverseasCountryCityNightsView([item('b1', '반다르 세리 베가완 · 나이트 · 더 엠파이어 컨트리 클럽'), item('t1', '다카마츠 · 나오시마')], e)
      .flatMap((b) => b.cards.map((c) => c.label))
    const t1City = e.find((x) => x.id === 't1')!.city
    expect(labels).toContain('브루나이 4박5일')
    expect(labels).toContain(t1City ? t1City + ' 2박3일' : '일본 2박3일')
    for (const l of labels) expect(l).not.toMatch(/·/)
  })
})
