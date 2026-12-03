import { describe, expect, it } from 'vitest'
import { matchPoolForSlot, type PoolRow } from '@/lib/pixabay-pool-match'

const row = (id: string, city: string, attr: string, slug: string): PoolRow => ({ id, cityName: city, attractionName: attr, source: 'Pixabay', filePath: `https://x/${id}.webp`, photographer: 'u', sourceUrl: `https://pixabay.com/photos/${slug}-123/` })
const rows = [
  row('1', '교토', 'Kinkakuji', 'temple-kinkakuji-temple-snow'),
  row('2', '카이로', 'Giza', 'pyramids-giza-egypt-desert'),
  row('3', '교토', 'Kyoto geisha', 'kyoto-woman-geisha'),
]
describe('pixabay pool match', () => {
  it('keyword match, same country only', () => {
    expect(matchPoolForSlot(rows, { keyword: 'Kinkakuji', destination: null, countryKey: 'japan' })?.row.id).toBe('1')
  })
  it('pyramids never match a Japan slot', () => {
    expect(matchPoolForSlot(rows, { keyword: 'Giza', destination: null, countryKey: 'japan' })).toBeNull()
  })
  it('person photos are skipped', () => {
    expect(matchPoolForSlot(rows, { keyword: 'Kyoto geisha', destination: null, countryKey: 'japan' })).toBeNull()
  })
  it('no keyword → B_city only (review, not auto)', () => {
    expect(matchPoolForSlot([rows[0]!], { keyword: null, destination: '교토', countryKey: 'japan' })?.tier).toBe('B_city')
  })
  it('excluded ids are not reused', () => {
    expect(matchPoolForSlot(rows, { keyword: 'Kinkakuji', destination: null, countryKey: 'japan', excludePoolIds: new Set(['1']) })).toBeNull()
  })
  it('Laos Patuxai never matches a Vietnam slot (문과장 12/03)', () => {
    const r = [row('9', '루앙프라방', 'Patuxai', 'patuxai-monument-vientiane-laos')]
    expect(matchPoolForSlot(r, { keyword: 'Patuxai', destination: null, countryKey: 'vietnam' })).toBeNull()
  })
})
