/**
 * 02:00 창 신규 수집 — 비교 묶음 빈자리 우선(순서만) + 상한·공급사 순서·간격 그대로 (2026-12-12)
 */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildRegisterIngestCompareGapScores,
  compareGapSlotKey,
  prioritizeRegisterIngestSlotsByCompareGap,
  type CompareGapProductRow,
} from '@/lib/register-ingest-compare-gap-score'
import {
  REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS,
  REGISTER_PRE_PHOTO_INGEST_MAX_SLOTS_PER_SUPPLIER_PER_RUN,
  REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER,
  registerPrePhotoIngestMaxSlotsPerSupplier,
} from '@/lib/register-pre-photo-ingest-geo-slots'
import {
  pickNextRegisterPrePhotoIngestNightSupplier,
  pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown,
} from '@/lib/register-pre-photo-ingest-night-window'
import { registerIngestNightMaxTotal } from '@/lib/register-listing-ingest-cron-gate'
import { PRICE_WINDOW_SUPPLIER_ORDER, PRICE_WINDOW_GAP_BY_SUPPLIER } from '@/lib/price-window-0200'

const reg = (o: Partial<CompareGapProductRow>): CompareGapProductRow => ({
  originSource: 'hanatour',
  originUrl: null,
  registrationStatus: 'registered',
  countryKey: 'japan',
  cityKey: 'osaka',
  destination: null,
  listingKind: null,
  productType: null,
  sportsThemeTag: [],
  priceFrom: 500000,
  tripNights: 3,
  ...o,
})

describe('compare gap score', () => {
  it('같은 도시·박수에 가격 있는 공개 상품 2개 미만 묶음 수를 센다', () => {
    const scores = buildRegisterIngestCompareGapScores([
      reg({ cityKey: 'osaka', tripNights: 2 }), // 오사카 2박: 1개 → 빈자리
      reg({ cityKey: 'osaka', tripNights: 3 }),
      reg({ cityKey: 'osaka', tripNights: 3 }), // 오사카 3박: 2개 → 참
      reg({ cityKey: 'fukuoka', tripNights: 2, priceFrom: null }), // 가격 없음 → 빈자리
      reg({ cityKey: 'fukuoka', tripNights: 2, registrationStatus: 'pending' }), // 대기는 묶음에 안 셈
      reg({ cityKey: 'tokyo', tripNights: 3 }),
      reg({ cityKey: 'tokyo', tripNights: 3 }),
      reg({ cityKey: 'sapporo', tripNights: null, duration: '3박4일' }), // duration 으로 박수
    ])
    expect(scores.get(compareGapSlotKey('package', 'japan', 'osaka'))).toBe(1)
    expect(scores.get(compareGapSlotKey('package', 'japan', 'fukuoka'))).toBe(1)
    expect(scores.get(compareGapSlotKey('package', 'japan', 'tokyo'))).toBeUndefined()
    expect(scores.get(compareGapSlotKey('package', 'japan', 'sapporo'))).toBe(1)
  })

  it('순서만 바꾼다 — 길이·구성 그대로, 같은 점수는 원래(날짜 회전) 순서', () => {
    const slots = ['tokyo', 'osaka', 'kyoto', 'fukuoka', 'nagoya'].map((c) => ({ lane: 'package' as const, countryKey: 'japan', cityKey: c }))
    const scores = new Map([
      [compareGapSlotKey('package', 'japan', 'fukuoka'), 2],
      [compareGapSlotKey('package', 'japan', 'osaka'), 1],
    ])
    const out = prioritizeRegisterIngestSlotsByCompareGap(slots, scores)
    expect(out.map((s) => s.cityKey)).toEqual(['fukuoka', 'osaka', 'tokyo', 'kyoto', 'nagoya'])
    expect(out).toHaveLength(slots.length)
    expect(new Set(out)).toEqual(new Set(slots))
  })
})

describe('02:00 caps unchanged', () => {
  const saved = { ...process.env }
  afterEach(() => {
    process.env = { ...saved }
  })

  it('공급사당 15 · 밤 총 105 · 칸 24', () => {
    delete process.env.REGISTER_INGEST_NIGHT_MAX_TOTAL
    delete process.env.REGISTER_PRE_PHOTO_INGEST_MAX_SLOTS_PER_SUPPLIER
    expect(REGISTER_PRE_PHOTO_INGEST_PER_SUPPLIER).toBe(15)
    expect(registerIngestNightMaxTotal()).toBe(105)
    process.env.REGISTER_INGEST_NIGHT_MAX_TOTAL = '999'
    expect(registerIngestNightMaxTotal()).toBe(105)
    expect(REGISTER_PRE_PHOTO_INGEST_MAX_SLOTS_PER_SUPPLIER_PER_RUN).toBe(24)
    expect(registerPrePhotoIngestMaxSlotsPerSupplier()).toBe(24)
  })

  it('공급사 순서 그대로(빈자리 점수로 바뀌지 않음)', () => {
    expect([...REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS]).toEqual(['hanatour', 'modetour', 'ybtour', 'verygoodtour', 'kyowontour', 'lottetour'])
    const first = REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS[0]!
    expect(pickNextRegisterPrePhotoIngestNightSupplier({})).toBe(first)
    expect(pickNextRegisterPrePhotoIngestNightSupplier({ [first]: 15 })).toBe(REGISTER_PRE_PHOTO_INGEST_ACTIVE_SUPPLIERS[1])
    expect(pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown({}, {}, Date.now())).toBe(first)
    expect([...PRICE_WINDOW_SUPPLIER_ORDER]).toEqual(['hanatour', 'modetour', 'verygoodtour', 'ybtour', 'lottetour', 'kyowontour', 'hanjintour'])
  })

  it('요청 간격 5초 이상 그대로, 수집 코드의 상한·멈춤 지점 그대로', () => {
    for (const g of Object.values(PRICE_WINDOW_GAP_BY_SUPPLIER)) expect(g.minMs).toBeGreaterThanOrEqual(4_000)
    for (const [k, g] of Object.entries(PRICE_WINDOW_GAP_BY_SUPPLIER)) if (k !== 'hanjintour') expect(g.minMs).toBeGreaterThanOrEqual(5_000)
    const ingest = readFileSync('lib/register-pre-photo-listing-ingest.ts', 'utf8')
    expect(ingest).toContain('Math.min(mine.length, maxListingPages)')
    expect(ingest).toContain('if ((result.bySupplier[supplier] ?? 0) >= perSupplier) break')
    expect(ingest).toContain('selected.push(...ordered.slice(0, take))')
    // 빈자리 우선은 지방출발·테마 앞 칸 뒤, 지역 칸 안에서만
    expect(ingest).toMatch(/prependHomepageCategoryIngestSlots\(\s*supplier,\s*orderRegisterPrePhotoIngestSlotsForSupplier\(\s*supplier,\s*prioritizeRegisterIngestSlotsByCompareGap\(/)
    const pw = readFileSync('lib/price-window-0200.ts', 'utf8')
    expect(pw).toContain("stopScope: 'supplier'")
  })
})
