/**
 * '그 외'(국가 미분류·권역만) 0건 검사 — 사장님 2026-12-12 12:58. 2026-12-12 DB 기준 미분류였던 해외 상품 25개(피지·루마니아·브루나이 포함).
 * 원문으로도 한 나라 칸에 못 넣는 상품만 코드와 이유로 허용한다. REGRESSION-FREEZE[stored-country-fallback-1212]
 */
import { describe, expect, it } from 'vitest'
import rows from './__fixtures__/overseas-unclassified-1212.products.json'
import { matchProductToOverseasNode } from './match-overseas-product'

const CANNOT_PLACE: Record<string, string> = {
  KW21815: '일본 철도 종단(왓카나이~니시오야마) — 일본 전 지방을 지나 한 지방 칸으로 정할 수 없음(일본 권역에는 들어감)',
}

describe("'그 외' 분류 0건", () => {
  it('미분류였던 상품이 모두 나라·지역 칸으로 들어간다', () => {
    const bad: string[] = []
    for (const r of rows as any[]) {
      const m = matchProductToOverseasNode({ ...r, title: r.title ?? '' })
      if (!m || m.scope === 'group') if (!CANNOT_PLACE[r.originCode]) bad.push(r.originCode + ' ' + r.title)
    }
    expect(bad).toEqual([])
  })
  it('피지는 대양주, 루마니아는 유럽(동유럽), 반다르세리베가완은 브루나이', () => {
    const t = (title: string, extra: Record<string, unknown> = {}) => matchProductToOverseasNode({ title, originSource: 'hanjintour', ...extra })
    expect(t('피지 8일 소피텔리조트')?.countryKey).toBe('fiji')
    expect(t('피지 8일 소피텔리조트')?.groupKey).toBe('guam-au-nz')
    expect(t('루마니아/불가리아 9일')?.countryKey).toBe('romania')
    expect(t('루마니아/불가리아 9일')?.groupKey).toBe('europe-me-africa')
    const b = t('반다르세리베가완 엠파이어호텔 5일') as any
    expect(b?.countryKey).toBe('malaysia-brunei')
    expect(b?.leafKey).toBe('brunei')
  })
  it('저장 나라가 여러 칸에 걸리면 고르지 않는다(짐작 금지)', () => {
    const m = matchProductToOverseasNode({ title: '철도 여행 8일', originSource: 'hanjintour', country: '일본', countryKey: 'japan' })
    expect(m?.scope === 'country' && m.countryKey === 'jp-kanto').toBe(false)
  })
})
