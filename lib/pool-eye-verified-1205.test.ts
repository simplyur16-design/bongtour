/**
 * 사장님 2026-12-05 22:47 '누가 원본페이지가 없는 사진을 쓰지않는다고 정했니' — 가진 풀 사진은 원본 주소가 비어도 후보.
 * 다만 풀 이름표가 틀린 행이 있어(Uzu-no-michi=교토 야사카 탑) 원본 주소 없는 행은 눈 확인 표에 오른 것만 쓴다.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/pexels-pause', () => ({ isPexelsPaused: () => true, PEXELS_PAUSED_UNTIL_MS: Number.MAX_SAFE_INTEGER }))

import { acquireVerifiedPhoto, type AcquireDeps, type AcquireInput } from '@/lib/photo-autofill-acquire'
import { PublicPhotoUsage, type AutofillCandidate } from '@/lib/photo-autofill-gate'
import { POOL_EYE_VERIFIED_1205, poolEyeVerifiedText, poolRowEvidence } from '@/lib/photo-pool-eye-verified-1205'

const NT_ID = 'cmr4xoesh00rgndf872tvks2s'
const UZU_ID = 'cmpzcxkv700t2xa1yjk8ol3cu' // 눈으로 보니 교토 야사카 탑 — 표에 올리지 않는다

describe('원본 주소 없는 풀 행의 증거', () => {
  it('원본 주소 slug 가 있으면 그것(눈 확인 표 불필요)', () => {
    expect(poolRowEvidence({ id: 'x', source: 'Pexels', sourceUrl: 'https://www.pexels.com/photo/relaxing-day-at-nha-trang-beach-vietnam-38446409/', attractionName: 'Nha Trang Beach' })).toEqual({
      evidence: 'relaxing day at nha trang beach vietnam',
      eyeVerified: false,
    })
  })
  it('원본 주소가 없고 눈 확인 표에 있으면 확인한 장소 글(풀 이름표 아님)', () => {
    expect(poolRowEvidence({ id: NT_ID, source: 'pexels', sourceUrl: null, attractionName: 'Nha Trang Beach' })).toEqual({ evidence: 'nha trang beach', eyeVerified: true })
    expect(poolEyeVerifiedText(NT_ID)).toBe('nha trang beach')
  })
  it('원본 주소도 없고 표에도 없으면(이름표 틀린 행 포함) 후보가 아니다', () => {
    expect(POOL_EYE_VERIFIED_1205[UZU_ID]).toBeUndefined()
    expect(poolRowEvidence({ id: UZU_ID, source: 'pexels', sourceUrl: null, attractionName: 'Uzu-no-michi' })).toBeNull()
    expect(poolRowEvidence({ id: 'unknown', source: 'pexels', sourceUrl: '', attractionName: 'Kawasan Falls' })).toBeNull()
  })
})

const input: AcquireInput = {
  productId: 'p-1',
  kind: 'day',
  day: 2,
  sights: ['Nha Trang Beach'],
  dayFacts: { title: '나트랑 해변', routeText: '나트랑 해변', description: '해변에서 쉽니다.', imageKeyword: 'Nha Trang Beach', imageKeyword2: null },
  cityTerms: ['nha trang'],
  destinationText: '나트랑 nha trang',
  usage: new PublicPhotoUsage(),
  origin: 'autofill',
}
function deps(over: Partial<AcquireDeps>, calls: string[]): AcquireDeps {
  return {
    stockStopped: () => true,
    pause: async () => {},
    search: async (tier, q) => (calls.push(`${tier}:${q}`), []),
    searchCc0: async (q) => (calls.push(`cc0:${q}`), []),
    isMonochrome: async () => false,
    commit: async (c) => ({ ok: true, url: c.url, bytes: 150_000, width: 1800, source: c.source === 'PhotoPool' ? String(c.poolOriginSource) : c.source, photographer: String(c.photographer ?? ''), originalLink: String(c.originalLink ?? ''), externalId: c.id }),
    now: () => new Date('2026-12-05T14:00:00.000Z'),
    ...over,
  }
}
const pooled = (evidence: string): AutofillCandidate => ({
  id: NT_ID,
  source: 'PhotoPool',
  poolOriginSource: 'Pexels',
  url: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/nt.webp',
  width: 1280,
  height: 853,
  photographer: 'Pexels 풀 보관본',
  originalLink: null as never,
  altText: evidence,
  title: null,
  storedBytes: 150_000,
})

describe('눈 확인한 원본 주소 없는 풀 사진을 채움에 쓴다', () => {
  it('외부 검색 없이 via pool 로 채우고, 출처 이름·작가·검색어·시각을 남긴다(원본 주소는 빈 값)', async () => {
    const calls: string[] = []
    const r = await acquireVerifiedPhoto(input, deps({ lookupPool: async () => [pooled(poolRowEvidence({ id: NT_ID, source: 'pexels', sourceUrl: null })!.evidence)] }, calls))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.photo).toMatchObject({ via: 'pool', source: 'Pexels', originalLink: '', photographer: 'Pexels 풀 보관본', license: 'Pexels License', query: expect.stringContaining('Nha Trang'), filledAt: '2026-12-05T14:00:00.000Z' })
    expect(calls).toEqual([])
  })
  it('다른 장소로 확인된 글이면 관문이 버린다(가드 그대로)', async () => {
    const calls: string[] = []
    const r = await acquireVerifiedPhoto(input, deps({ lookupPool: async () => [pooled('kyoto yasaka pagoda')] }, calls))
    expect(r.ok).toBe(false)
  })
})

describe('눈으로 보고 뺀 사진', () => {
  it('원본 주소가 있어도 사람이 주인공인 사진(Pexels 32856473)은 풀·가진 사진 모두에서 뺀다', async () => {
    const { isEyeRejectedPhoto } = await import('@/lib/photo-pool-eye-verified-1205')
    const url = 'https://www.pexels.com/photo/crowded-beach-scene-with-sunbathers-in-nha-trang-32856473/'
    expect(isEyeRejectedPhoto({ sourceUrl: url })).toBe(true)
    expect(isEyeRejectedPhoto({ externalId: '32856473' })).toBe(true)
    expect(isEyeRejectedPhoto({ sourceUrl: 'https://www.pexels.com/photo/relaxing-day-at-nha-trang-beach-vietnam-38446409/' })).toBe(false)
    expect(poolRowEvidence({ id: 'z', source: 'Pexels', sourceUrl: url, attractionName: 'Nha Trang' })).toBeNull()
    const { buildOwnedPhotoIndex } = await import('@/lib/photo-owned-reuse-1205')
    const idx = buildOwnedPhotoIndex([{ id: 'o', schedule: JSON.stringify([{ imageUrl: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/c.webp', imageSource: { source: 'Pexels', originalLink: url, externalId: '32856473', sight: 'Nha Trang Beach', sightMatch: 'nha trang beach' } }]) }])
    expect(idx).toHaveLength(0)
  })
})
