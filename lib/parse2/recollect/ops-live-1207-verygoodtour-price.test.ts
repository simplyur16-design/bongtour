import { describe, expect, it } from 'vitest'
import { verygoodPriceFirstDepartureUtc } from '@/lib/parse2/recollect/ops-live-1207-verygoodtour-price'

describe('verygoodPriceFirstDepartureUtc — 당일(한국) 출발 제외', () => {
  it('12/7 05:57 KST(= 12/6 20:57Z) → 12/8 00:00Z 부터, 12/7 당일 출발은 빠진다', () => {
    const t = verygoodPriceFirstDepartureUtc(new Date('2026-12-06T20:57:00.000Z'))
    expect(t.toISOString()).toBe('2026-12-08T00:00:00.000Z')
    expect(new Date('2026-12-07T00:00:00.000Z').getTime()).toBeLessThan(t.getTime())
  })
  it('한국 날짜가 바뀌는 경계: 12/7 00:30 KST(= 12/6 15:30Z) 도 12/8 부터', () => {
    expect(verygoodPriceFirstDepartureUtc(new Date('2026-12-06T15:30:00.000Z')).toISOString()).toBe('2026-12-08T00:00:00.000Z')
  })
  it('월말 넘김: 12/31 23:59 KST → 1/1 부터', () => {
    expect(verygoodPriceFirstDepartureUtc(new Date('2026-12-31T14:59:00.000Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z')
  })
})
