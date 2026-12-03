import { describe, expect, it } from 'vitest'
import { pickHanjintourCalendarDeparture } from '@/lib/heal-refetch-supplier-flights'

describe('pickHanjintourCalendarDeparture', () => {
  const cal = [
    { date: '2026-11-01', evtNo: 'OP-NOV' },
    { date: '2026-12-10', evtNo: 'OP-DEC10' },
    { date: '2026-12-20', evtNo: 'OP-DEC20' },
    { date: '2027-01-05', evtNo: 'OP-JAN' },
  ]

  it('prefers a calendar row whose date is on the product', () => {
    const picked = pickHanjintourCalendarDeparture(cal, '2026-12-04', ['2026-12-20', '2027-03-01'])
    expect(picked?.evtNo).toBe('OP-DEC20')
  })

  it('falls back to the nearest upcoming calendar date when the product date is not listed', () => {
    const picked = pickHanjintourCalendarDeparture(cal, '2026-12-04', ['2026-12-15'])
    expect(picked?.evtNo).toBe('OP-DEC10')
  })

  it('without a preferred date, uses the nearest upcoming departure', () => {
    const picked = pickHanjintourCalendarDeparture(cal, '2026-12-04')
    expect(picked?.evtNo).toBe('OP-DEC10')
  })
})
