/**
 * PhotoPool(이미 우리 저장소에 있는 Pixabay 사진)에서 칸에 맞는 사진을 고른다. 순수 함수(DB·네트워크 없음).
 * 규칙(사장님: 애매하면 쓰지 않는다): 사진 설명(명소명+Pixabay 페이지 slug)에 칸 키워드의 핵심 단어가 모두 있어야 하고,
 * 사람·초상 단어가 없고, 상품 나라가 아닌 나라·명소 표지가 없어야 한다. 키워드가 없는 칸은 도시 일치(B_city)만 '검토용'으로 표시하고 자동 채택하지 않는다.
 */
import { COUNTRY_MARKERS, PERSON_TAGS } from '@/lib/pixabay-product-photo'

export type PoolRow = { id: string; cityName: string; attractionName: string; source: string; filePath: string; photographer: string | null; sourceUrl: string | null }
export type SlotQuery = { keyword: string | null; destination: string | null; countryKey: string | null; excludePoolIds?: ReadonlySet<string> }
export type PoolMatch = { tier: 'A_keyword' | 'B_city'; row: PoolRow; pixabayId: string | null; tags: string }

const STOP = new Set(['view', 'temple', 'beach', 'night', 'city', 'park', 'mountain', 'tour', 'island', 'bridge', 'hotel', 'street', 'town', 'lake', 'castle', 'river', 'square', 'bay', 'sunset', 'market', 'national', 'garden', 'palace', 'cathedral', 'church', 'tower', 'airport', 'resort', 'village', 'coast', 'hot', 'springs'])
const norm = (s: string) => ' ' + s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' '
const toks = (s: string) => new Set((s.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !STOP.has(w)))

export function poolSlug(sourceUrl: string | null): { slug: string; pixabayId: string | null } {
  try {
    const last = decodeURIComponent((sourceUrl ?? '').split('/photos/')[1] ?? '').replace(/\/$/, '')
    const m = last.match(/-(\d+)$/)
    return { slug: last.replace(/-\d+$/, '').replace(/-/g, ' '), pixabayId: m ? m[1] : null }
  } catch { return { slug: '', pixabayId: null } }
}

export function foreignCountryMarkers(text: string): string[] {
  const hay = norm(text)
  return Object.entries(COUNTRY_MARKERS).filter(([, ms]) => ms.some((m) => hay.includes(norm(m)))).map(([c]) => c)
}

export function matchPoolForSlot(rows: readonly PoolRow[], q: SlotQuery): PoolMatch | null {
  const kt = toks(q.keyword ?? '')
  let b: PoolMatch | null = null
  for (const row of rows) {
    if (q.excludePoolIds?.has(row.id)) continue
    const { slug, pixabayId } = poolSlug(row.sourceUrl)
    const text = `${row.attractionName} ${slug}`
    if ([...(slug.toLowerCase().match(/[a-z]+/g) ?? [])].some((w) => PERSON_TAGS.has(w))) continue
    const foreign = foreignCountryMarkers(text).filter((c) => c !== q.countryKey)
    if (foreign.length && q.countryKey) continue
    if (kt.size > 0) {
      const pt = toks(text)
      if ([...kt].every((w) => pt.has(w))) return { tier: 'A_keyword', row, pixabayId, tags: slug }
    } else if (!b && q.destination && row.cityName.includes(q.destination) && q.countryKey && foreign.length === 0) {
      b = { tier: 'B_city', row, pixabayId, tags: slug }
    }
  }
  return b
}
