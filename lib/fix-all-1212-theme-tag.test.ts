/**
 * 골프는 테마(사장님 2026-12-12 17:42) — 제목 테마어인데 테마 태그 빈 칸인 기존 상품(저장 데이터 한진 14건)은 fix-all-1212 가
 * 새 상품 등록과 같은 함수(inferSportsThemeTagsFromListingHaystack)로 빈 칸만 채운다. 이미 있는 테마 태그는 그대로.
 * REGRESSION-FREEZE[niagara-border-1212]
 */
import { describe, expect, it } from 'vitest'
import rows from './__fixtures__/niagara-border-1212.products.json'
import { auditOverseasProducts } from './fix-all-1212-audit'
import { planFixAll } from './fix-all-1212'

const base = () => structuredClone((rows as any[])[0])

describe('fix-all-1212 테마 태그 빈 칸', () => {
  it('제목 골프 · 태그 빈 칸 → golf 채움, 검사 themeTagMissing 1 → 0', () => {
    const p = { ...base(), title: '태국 골프 5일# 명문 골프장 3색# 54홀', sportsThemeTag: [] }
    expect(auditOverseasProducts([p]).total.themeTagMissing).toBe(1)
    const plan = planFixAll(p, null)
    expect(plan.fields).toContain('themeTag')
    expect(plan.data.sportsThemeTag).toEqual(['golf'])
    expect(auditOverseasProducts([{ ...p, ...plan.data }]).total.themeTagMissing).toBe(0)
  })
  it('이미 테마 태그가 있으면 바꾸지 않는다 · 안 읽었으면(undefined) 손대지 않는다', () => {
    const a = planFixAll({ ...base(), title: '태국 골프 5일', sportsThemeTag: ['running'] }, null)
    expect(a.fields).not.toContain('themeTag')
    const b = planFixAll({ ...base(), title: '태국 골프 5일' }, null)
    expect(b.fields).not.toContain('themeTag')
  })
})
