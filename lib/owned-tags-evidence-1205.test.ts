/**
 * 2026-12-05 22:0x 사장님 21:58 '기존에 있는것 쓰라고'(봉실장 전달): 다른 상품 일정에 이미 들어간 Pixabay 저장본 중
 * sightMatch 는 없지만 검색 결과 자체 설명(title·tags)이 남은 사진(DB 조회: 434장)을 가진 사진으로 쓴다.
 * 판정 글에 방문지 이름표(sight)를 넣지 않고 설명·원본 주소 slug 만 쓴다 — 관문은 그대로(완화 없음).
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/pexels-pause', () => ({ isPexelsPaused: () => true, PEXELS_PAUSED_UNTIL_MS: Number.MAX_SAFE_INTEGER }))

import { acquireVerifiedPhoto, type AcquireDeps, type AcquireInput } from '@/lib/photo-autofill-acquire'
import { PublicPhotoUsage } from '@/lib/photo-autofill-gate'
import { buildOwnedPhotoIndex, ownedCandidatesForSight, ownedEvidenceTextOf } from '@/lib/photo-owned-reuse-1205'

const NCLOUD = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/'

function row(id: string, entries: unknown[]) {
  return { id, schedule: JSON.stringify(entries) }
}
const glass = {
  imageUrl: `${NCLOUD}zhangjiajie_pixabay__glass.webp`,
  imageSource: {
    source: 'Pixabay',
    sight: 'Zhangjiajie Grand Canyon Glass Bridge',
    title: 'zhangjiajie glass bridge',
    tags: ['zhangjiajie', 'glass bridge', 'chinese glass bridge', 'zhangjiajie'],
    externalId: 'pb-2658309',
    originalLink: 'https://pixabay.com/photos/zhangjiajie-glass-bridge-2658309/',
  },
}
// 이름표(sight)만 있고 설명(title·tags)도 sightMatch 도 없는 칸 — 근거 없음 → 쓰지 않는다
const labelOnly = {
  imageUrl: `${NCLOUD}zhangjiajie_pixabay__label.webp`,
  imageSource: { source: 'Pixabay', sight: 'Zhangjiajie Grand Canyon Glass Bridge', externalId: 'pb-1', originalLink: 'https://pixabay.com/photos/zhangjiajie-glass-bridge-1/' },
}
// 이름표는 맞지만 사진 자체 설명이 다른 곳(해적 해골) — 판정에서 버려져야 한다
const wrongDesc = {
  imageUrl: `${NCLOUD}nhatrang_pixabay__pirate.webp`,
  imageSource: {
    source: 'Pixabay',
    sight: 'Nha Trang Pirate Island Hopping',
    title: 'skull dark pirate books gun dead',
    tags: ['skull', 'dark', 'pirate'],
    externalId: 'pb-1193784',
    originalLink: 'https://pixabay.com/photos/skull-dark-pirate-books-gun-dead-1193784/',
  },
}
// 원본 페이지 없음 → 가진 사진이라 설명(title·tags)이 있으면 쓴다(22:47 사장님)
const noPage = { imageUrl: `${NCLOUD}x_pixabay__np.webp`, imageSource: { source: 'Pixabay', sight: 'Zhangjiajie Grand Canyon Glass Bridge', title: 'zhangjiajie glass bridge', tags: ['zhangjiajie'] } }
// 이름표만 있고 설명·원본 slug·sightMatch 모두 없음 → 장소 근거가 없어 쓰지 않는다
const noEvidence = { imageUrl: `${NCLOUD}zhangjiajie_pixabay__none.webp`, imageSource: { source: 'Pixabay', sight: 'Zhangjiajie Grand Canyon Glass Bridge', externalId: 'pb-9' } }

const rows = [row('p-a', [glass, labelOnly, wrongDesc, noPage, noEvidence])]

const input: AcquireInput = {
  productId: 'p-b',
  kind: 'day',
  day: 4,
  sights: ['Zhangjiajie Grand Canyon Glass Bridge'],
  dayFacts: { title: '장가계 대협곡', routeText: '대협곡 유리다리', description: '유리다리를 건넙니다.', imageKeyword: 'Zhangjiajie Grand Canyon Glass Bridge', imageKeyword2: null },
  cityTerms: ['zhangjiajie'],
  destinationText: '장가계 zhangjiajie',
  usage: new PublicPhotoUsage(),
  origin: 'autofill',
}
function deps(over: Partial<AcquireDeps>, calls: string[]): AcquireDeps {
  return {
    stockStopped: () => false,
    pause: async () => {},
    search: async (tier, q) => (calls.push(`${tier}:${q}`), []),
    searchCc0: async (q) => (calls.push(`cc0:${q}`), []),
    isMonochrome: async () => false,
    commit: async (c) => ({ ok: true, url: c.url, bytes: 150_000, width: 1800, source: c.source === 'PhotoPool' ? String(c.poolOriginSource) : c.source, photographer: String(c.photographer ?? ''), originalLink: String(c.originalLink ?? ''), externalId: c.id }),
    now: () => new Date('2026-12-05T13:00:00.000Z'),
    ...over,
  }
}

describe('가진 사진: sightMatch 없이 title·tags 설명이 남은 Pixabay 저장본', () => {
  it('설명 글: title + 중복 없는 tags', () => {
    expect(ownedEvidenceTextOf(glass.imageSource as never)).toBe('zhangjiajie glass bridge zhangjiajie glass bridge chinese glass bridge')
    expect(ownedEvidenceTextOf({ source: 'Pixabay' })).toBe('')
  })
  it('설명(title·tags)이나 원본 slug 가 있는 칸만 목록에 들어온다(원본 페이지는 비어도 됨, 이름표만 있는 칸은 제외)', () => {
    const idx = buildOwnedPhotoIndex(rows)
    expect(idx.map((e) => e.url).sort()).toEqual(
      [`${NCLOUD}nhatrang_pixabay__pirate.webp`, `${NCLOUD}zhangjiajie_pixabay__glass.webp`, `${NCLOUD}zhangjiajie_pixabay__label.webp`, `${NCLOUD}x_pixabay__np.webp`].sort(),
    )
    expect(idx.find((e) => e.url.endsWith('x_pixabay__np.webp'))).toMatchObject({ originalLink: '' })
  })
  it('설명 글에는 방문지 이름표를 섞지 않는다(스스로 통과 금지)', () => {
    const idx = buildOwnedPhotoIndex(rows)
    const c = ownedCandidatesForSight(idx, 'Zhangjiajie Grand Canyon Glass Bridge')
    expect(c).toHaveLength(3)
    for (const x of c) expect(x.altText).not.toContain('Grand Canyon')
    const g = c.find((x) => x.id === 'pb-2658309')!
    expect(g.altText).toContain('chinese glass bridge')
    expect(g).toMatchObject({ poolOriginSource: 'Pixabay', originalLink: 'https://pixabay.com/photos/zhangjiajie-glass-bridge-2658309/' })
  })
  it('같은 방문지 빈칸에 외부 검색 없이 채운다(via owned) + 출처·원본 페이지 기록', async () => {
    const calls: string[] = []
    const idx = buildOwnedPhotoIndex(rows)
    const owned = ownedCandidatesForSight(idx, input.sights[0]!).filter((c) => c.id === 'pb-2658309').map((c) => ({ ...c, width: 1800, height: 1200, storedBytes: 150_000 }))
    const r = await acquireVerifiedPhoto(input, deps({ lookupPool: async () => [], lookupOwned: async () => owned }, calls))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.photo.via).toBe('owned')
    expect(calls).toEqual([])
    expect(r.photo).toMatchObject({ source: 'Pixabay', originalLink: 'https://pixabay.com/photos/zhangjiajie-glass-bridge-2658309/', filledAt: '2026-12-05T13:00:00.000Z' })
  })
  it('사진 자체 설명이 다른 곳이면 관문이 그대로 버린다', async () => {
    const calls: string[] = []
    const idx = buildOwnedPhotoIndex(rows)
    const bad = ownedCandidatesForSight(idx, 'Nha Trang Pirate Island Hopping').map((c) => ({ ...c, width: 1800, height: 1200, storedBytes: 150_000 }))
    expect(bad).toHaveLength(1)
    const r = await acquireVerifiedPhoto({ ...input, sights: ['Nha Trang Pirate Island Hopping'], cityTerms: ['nha trang'], destinationText: '나트랑 nha trang' }, deps({ lookupPool: async () => [], lookupOwned: async () => bad }, calls))
    if (r.ok) expect(r.photo.via).not.toBe('owned')
    else expect(r.tried.some((t) => t.tier === 'owned' && t.outcome === 'rejected')).toBe(true)
  })
})
