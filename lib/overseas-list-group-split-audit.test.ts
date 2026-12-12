/**
 * 최종 검사 「목록 묶음 쪼개짐」 = 0 — 저장 칸 사본(lib/__fixtures__/overseas-list-group-split/stored-rows-1212.json)으로 확인.
 * 같은 나라에 같은 라벨(도시+박일) 카드가 2장 이상이면 실패.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  auditOverseasListGroupSplits,
  buildOverseasListEntries,
  type OverseasListCatalogItem,
  type OverseasListProductRow,
} from '@/lib/overseas-country-city-nights-list'

const fx = JSON.parse(readFileSync(join(__dirname, '__fixtures__/overseas-list-group-split/stored-rows-1212.json'), 'utf8')) as {
  rows: OverseasListProductRow[]
  catalog: OverseasListCatalogItem[]
  nightsDryrun: Record<string, [number, number]>
}

describe('auditOverseasListGroupSplits — 목록 묶음 쪼개짐 0', () => {
  it('저장된 칸 그대로: 쪼개진 묶음 0', () => {
    const r = auditOverseasListGroupSplits(fx.catalog, buildOverseasListEntries(fx.rows))
    expect(r.splits).toEqual([])
    expect(r.count).toBe(0)
  })

  it('박 리필 뒤(원문 박 추출 드라이런 값): 쪼개진 묶음 0, 니가타·프랑스령 폴리네시아도 한 카드', () => {
    const rows = fx.rows.map((r) => {
      const n = fx.nightsDryrun[r.id]
      return n ? { ...r, tripNights: n[0], tripDays: n[1] } : r
    })
    const entries = buildOverseasListEntries(rows)
    const r = auditOverseasListGroupSplits(fx.catalog, entries)
    expect(r.splits).toEqual([])
    const niigata = entries.filter((e) => e.placeKey === 'ck:niigata' && e.lengthLabel === '3박4일')
    expect(niigata.length).toBeGreaterThanOrEqual(2)
    expect(new Set(niigata.map((e) => e.city))).toEqual(new Set(['니가타']))
  })

  it('쪼개짐이 있으면 잡아낸다(같은 라벨 카드 2장)', () => {
    const rows = fx.rows.slice(0, 1).map((r) => ({ ...r, tripNights: 3, tripDays: 4, duration: '3박 4일' }))
    const a = rows[0]!
    // 도시는 같게 보이지만 묶음 키가 다른 두 상품(예전 「삿포로 3박4일」 2장 상황) — 한쪽은 도시 못 정함 → 나라 줄 이름 단독 카드
    const b: OverseasListProductRow = { ...a, id: a.id + '-b', primaryDestination: '일본', destination: '일본', title: '어딘가 4일', cityKey: null }
    const entries = buildOverseasListEntries([a, b])
    const city = entries[0]!.city
    const catalog = [
      { ...fx.catalog.find((c) => c.id === a.id)!, countryRowLabel: city },
      { ...fx.catalog.find((c) => c.id === a.id)!, id: b.id, countryRowLabel: city },
    ]
    const r = auditOverseasListGroupSplits(catalog, entries)
    expect(r.count).toBe(1)
    expect(r.splits[0]!.cardCount).toBe(2)
  })
})
