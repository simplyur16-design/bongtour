/**
 * 2026-12-05 17:30 회차 '50상품에 2장' 교정(사장님 18:12·18:18, R03-28).
 * ① 가진 사진(풀 → 다른 상품 일정의 같은 방문지 저장본) 먼저 ② 남는 칸만 Pixabay·Openverse CC0·PDM.
 * Pixabay 장소 관문이 목적지 사전에 없는 도시의 자기 나라 표지를 '다른 나라'로 버리던 문제, 원본 페이지 없는 사진 금지, 내부 출처 기록.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/pexels-pause', () => ({ isPexelsPaused: () => true, PEXELS_PAUSED_UNTIL_MS: Number.MAX_SAFE_INTEGER }))

import { acquireVerifiedPhoto, candidateOriginalLink, isPhotoPageLink, photoLicenseOf, type AcquireDeps, type AcquireInput } from '@/lib/photo-autofill-acquire'
import { PublicPhotoUsage, type AutofillCandidate } from '@/lib/photo-autofill-gate'
import { filterPixabayCandidatesByPlace, landmarkWordsInHay, productCountryMarkerKey } from '@/lib/pixabay-product-photo'
import { pixabayPlace } from '@/lib/photo-autofill-live-deps'
import { buildOwnedPhotoIndex, ownedCandidatesForSight } from '@/lib/photo-owned-reuse-1205'

const NCLOUD = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/'

function pxCand(id: string, tags: string[], page = `https://pixabay.com/photos/kumamoto-castle-japan-${id}/`): AutofillCandidate {
  return { id, source: 'Pixabay', url: `https://pixabay.com/get/${id}.jpg`, width: 1920, height: 1280, photographer: 'user1', originalLink: page, pageUrl: page, altText: tags.join(' '), tags }
}

describe('Pixabay 장소 관문: 상품 나라 키(countryKey)', () => {
  it('목적지 사전에 없는 도시(구마모토)도 자기 나라 태그(japan)를 다른 나라로 버리지 않는다', () => {
    const c = pxCand('101', ['kumamoto castle', 'japan', 'castle'])
    expect(filterPixabayCandidatesByPlace([c], pixabayPlace('구마모토', 'Kumamoto Castle'))).toHaveLength(0) // 고치기 전 동작(나라 모름 → japan 표지가 블랙리스트)
    expect(filterPixabayCandidatesByPlace([c], pixabayPlace('구마모토', 'Kumamoto Castle', 'japan'))).toHaveLength(1)
  })
  it('다른 나라 표지(이집트 피라미드)는 그대로 버린다', () => {
    const c = pxCand('102', ['kumamoto castle', 'pyramid', 'egypt'])
    expect(filterPixabayCandidatesByPlace([c], pixabayPlace('구마모토', 'Kumamoto Castle', 'japan'))).toHaveLength(0)
  })
  it('나라 이름만 맞는 사진(명소 없음)은 통과하지 못한다 — 일치 용어에 나라를 넣지 않음', () => {
    const c = pxCand('103', ['japan', 'temple', 'autumn'], 'https://pixabay.com/photos/temple-japan-103/')
    expect(filterPixabayCandidatesByPlace([c], pixabayPlace('구마모토', 'Kumamoto Castle', 'japan'))).toHaveLength(0)
  })
  it('사람·화질 가드는 그대로', () => {
    expect(filterPixabayCandidatesByPlace([pxCand('104', ['kumamoto castle', 'japan', 'woman'])], pixabayPlace('구마모토', 'Kumamoto Castle', 'japan'))).toHaveLength(0)
    expect(filterPixabayCandidatesByPlace([pxCand('105', ['kumamoto castle', 'japan', 'blurry'])], pixabayPlace('구마모토', 'Kumamoto Castle', 'japan'))).toHaveLength(0)
  })
  it('태그가 쪼개진 명소 이름(nha trang, vietnam, beach)도 낱말이 모두 있으면 일치 — 고유 낱말 없이 일반 낱말만 맞으면 불일치', () => {
    const nt = pxCand('106', ['nha trang', 'vietnam', 'beach', 'coconut'], 'https://pixabay.com/photos/nha-trang-vietnam-beach-coconut-106/')
    expect(filterPixabayCandidatesByPlace([nt], pixabayPlace('나트랑', 'Nha Trang Beach'))).toHaveLength(0) // 고치기 전: 나라 모름 + 이름 통째 일치만
    expect(filterPixabayCandidatesByPlace([nt], pixabayPlace('나트랑', 'Nha Trang Beach', 'vietnam'))).toHaveLength(1)
    expect(landmarkWordsInHay(' marble mountains quarry ', 'marble mountains')).toBe(true)
    const quarry = pxCand('107', ['marble', 'mountains', 'italy', 'quarry'], 'https://pixabay.com/photos/marble-mountains-italy-107/')
    expect(filterPixabayCandidatesByPlace([quarry], pixabayPlace('다낭', 'Marble Mountains', 'vietnam'))).toHaveLength(0) // 다른 나라 표지
    expect(landmarkWordsInHay(' beach park sea ', 'beach park')).toBe(false) // 일반 낱말만
    expect(landmarkWordsInHay(' nha vietnam beach ', 'nha trang beach')).toBe(false) // 낱말 하나 빠짐
  })
  it('countryKey 별칭(united-states·guam→usa)과 모르는 값(null)', () => {
    expect(productCountryMarkerKey('vietnam')).toBe('vietnam')
    expect(productCountryMarkerKey('united-states')).toBe('usa')
    expect(productCountryMarkerKey('guam')).toBe('usa')
    expect(productCountryMarkerKey('latin-caribbean')).toBeNull()
    expect(productCountryMarkerKey(null)).toBeNull()
  })
})

describe('원본 페이지 주소', () => {
  it('도메인만 있는 자리 표시 값은 원본 페이지가 아니다', () => {
    expect(isPhotoPageLink('https://www.pexels.com')).toBe(false)
    expect(isPhotoPageLink('https://www.pexels.com/')).toBe(false)
    expect(isPhotoPageLink('')).toBe(false)
    expect(isPhotoPageLink('https://www.pexels.com/photo/16705976/')).toBe(true)
    expect(candidateOriginalLink({ originalLink: '', pageUrl: 'https://pixabay.com/photos/x-1/' })).toBe('https://pixabay.com/photos/x-1/')
  })
  it('라이선스 이름', () => {
    expect(photoLicenseOf('Pexels')).toBe('Pexels License')
    expect(photoLicenseOf('Pixabay')).toBe('Pixabay Content License')
    expect(photoLicenseOf('CC0', { description: 'Public Domain Mark' })).toBe('Public Domain Mark')
    expect(photoLicenseOf('PhotoPool', { poolOriginSource: 'Pixabay' })).toBe('Pixabay Content License')
  })
})

const sched = (rows: Array<Record<string, unknown>>) => JSON.stringify(rows)
const ownedRows = [
  {
    id: 'other-1',
    schedule: sched([
      { day: 1, imageUrl: `${NCLOUD}kumamoto_castle_pixabay__a.webp`, imageSource: { source: 'Pixabay', photographer: 'u', originalLink: 'https://pixabay.com/photos/kumamoto-castle-japan-777/', externalId: 'pb-777', sight: 'Kumamoto Castle', sightMatch: 'kumamoto castle' } },
      { day: 2, imageUrl: `${NCLOUD}u.webp`, imageSource: { source: 'Unsplash', photographer: 'x', originalLink: 'https://unsplash.com/photos/abc', sight: 'Kumamoto Castle', sightMatch: 'kumamoto castle' } },
      { day: 3, imageUrl: `${NCLOUD}w.webp`, imageSource: { source: 'CC0', photographer: 'x', originalLink: 'https://commons.wikimedia.org/wiki/File:K.jpg', sight: 'Kumamoto Castle', sightMatch: 'kumamoto castle' } },
      { day: 4, imageUrl: `${NCLOUD}nolink.webp`, imageSource: { source: 'Pexels', photographer: 'x', originalLink: 'https://www.pexels.com', sight: 'Kumamoto Castle', sightMatch: 'kumamoto castle' } },
      { day: 5, imageUrl: `${NCLOUD}nosight.webp`, imageSource: { source: 'Pexels', photographer: 'x', originalLink: 'https://www.pexels.com/photo/castle-1/' } },
      { day: 6, imageUrl: 'https://images.pexels.com/photos/1/x.jpeg', imageSource: { source: 'Pexels', photographer: 'x', originalLink: 'https://www.pexels.com/photo/kumamoto-castle-2/', sight: 'Kumamoto Castle', sightMatch: 'kumamoto castle' } },
      { day: 7, imageUrl: `${NCLOUD}aso.webp`, imageSource: { source: 'Pexels', photographer: 'p', originalLink: 'https://www.pexels.com/photo/mount-aso-3/', externalId: '3', sight: 'Mount Aso', sightMatch: 'aso' } },
    ]),
  },
]

describe('가진 사진 목록(다른 상품 일정의 같은 방문지 저장본)', () => {
  // 12/05 22:47 사장님 '누가 원본페이지가 없는 사진을 쓰지않는다고 정했니' — 가진 사진은 원본 페이지가 비어도(도메인만 있는 자리 표시 포함) 방문지 근거가 있으면 후보. 표기 불필요 출처·방문지 근거 조건은 그대로.
  it('우리 저장소·출처 표기 불필요·방문지 근거가 있는 칸만 넣는다(원본 페이지는 비어도 됨)', () => {
    const idx = buildOwnedPhotoIndex(ownedRows)
    expect(idx.map((e) => e.url).sort()).toEqual([`${NCLOUD}aso.webp`, `${NCLOUD}kumamoto_castle_pixabay__a.webp`, `${NCLOUD}nolink.webp`].sort())
    expect(idx.find((e) => e.url.endsWith('nolink.webp'))).toMatchObject({ origin: 'Pexels', originalLink: '' })
  })
  it('같은 방문지만 후보로 돌려준다', () => {
    const idx = buildOwnedPhotoIndex(ownedRows)
    const c = ownedCandidatesForSight(idx, 'Kumamoto Castle')
    expect(c).toHaveLength(2)
    expect(c[0]).toMatchObject({ source: 'PhotoPool', poolOriginSource: 'Pixabay', originalLink: 'https://pixabay.com/photos/kumamoto-castle-japan-777/' })
    expect(c[1]).toMatchObject({ source: 'PhotoPool', poolOriginSource: 'Pexels', originalLink: '' })
    expect(ownedCandidatesForSight(idx, 'Osaka Castle')).toHaveLength(0)
  })
})

const input: AcquireInput = {
  productId: 'p-1',
  kind: 'day',
  day: 2,
  sights: ['Kumamoto Castle'],
  dayFacts: { title: '구마모토성', routeText: '구마모토성 - 스이젠지', description: '구마모토성을 둘러봅니다.', imageKeyword: 'Kumamoto Castle', imageKeyword2: null },
  cityTerms: ['kumamoto'],
  destinationText: '구마모토 kumamoto',
  usage: new PublicPhotoUsage(),
  origin: 'autofill',
}

function baseDeps(over: Partial<AcquireDeps>, calls: string[]): AcquireDeps {
  return {
    stockStopped: () => false,
    pause: async () => {},
    search: async (tier, q) => {
      calls.push(`${tier}:${q}`)
      return []
    },
    searchCc0: async (q) => {
      calls.push(`cc0:${q}`)
      return []
    },
    isMonochrome: async () => false,
    commit: async (c) => ({ ok: true, url: c.url, bytes: 150_000, width: 1800, source: c.source === 'PhotoPool' ? String(c.poolOriginSource) : c.source, photographer: String(c.photographer ?? ''), originalLink: String(c.originalLink ?? ''), externalId: c.id }),
    now: () => new Date('2026-12-05T10:00:00.000Z'),
    ...over,
  }
}

describe('채움 순서: ① 가진 사진 → ② 새 검색', () => {
  it('풀에 없으면 다른 상품의 같은 방문지 저장본을 먼저 쓰고 외부 검색은 하지 않는다', async () => {
    const calls: string[] = []
    const idx = buildOwnedPhotoIndex(ownedRows)
    const owned = ownedCandidatesForSight(idx, 'Kumamoto Castle').map((c) => ({ ...c, width: 1800, height: 1200, storedBytes: 150_000 }))
    const r = await acquireVerifiedPhoto(input, baseDeps({ lookupPool: async () => [], lookupOwned: async () => owned }, calls))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.photo.via).toBe('owned')
    expect(calls).toEqual([])
    // 내부 기록: 출처·라이선스·원본 페이지·작가·검색어·넣은 시각
    expect(r.photo).toMatchObject({
      source: 'Pixabay',
      license: 'Pixabay Content License',
      originalLink: 'https://pixabay.com/photos/kumamoto-castle-japan-777/',
      photographer: 'u',
      query: 'Kumamoto Castle',
      filledAt: '2026-12-05T10:00:00.000Z',
    })
  })
  it('원본 페이지가 없는 가진 풀 사진도 쓴다(출처 이름·작가는 기록, 원본 주소는 빈 값) — 22:47 사장님', async () => {
    const calls: string[] = []
    const noLink: AutofillCandidate = { id: 'pool-x', source: 'PhotoPool', poolOriginSource: 'Pexels', url: `${NCLOUD}kumamoto_castle_x.webp`, width: 1800, height: 1200, photographer: 'Pexels 스톡이미지', originalLink: '', altText: 'kumamoto castle', storedBytes: 150_000 }
    const r = await acquireVerifiedPhoto(input, baseDeps({ lookupPool: async () => [noLink], lookupOwned: async () => [] }, calls))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.photo).toMatchObject({ via: 'pool', source: 'Pexels', originalLink: '', photographer: 'Pexels 스톡이미지', license: 'Pexels License' })
    expect(calls).toEqual([])
  })
  it('새로 가져오는 사진(Pixabay)은 원본 페이지가 없으면 여전히 거부한다', async () => {
    const calls: string[] = []
    const pb = pxCand('301', ['kumamoto castle', 'japan'], '')
    const r = await acquireVerifiedPhoto(input, baseDeps({ lookupPool: async () => [], lookupOwned: async () => [], search: async (t) => (t === 'pixabay' ? [pb] : []) }, calls))
    expect(r.ok).toBe(false)
    expect(r.tried.some((t) => t.id === '301' && t.reasons.includes('no_original_link'))).toBe(true)
  })
  it('Pexels 일시중지 중에도 Pixabay 다음 Openverse(cc0·pdm) 단계를 건너뛰지 않는다', async () => {
    const calls: string[] = []
    const r = await acquireVerifiedPhoto(input, baseDeps({ lookupPool: async () => [], lookupOwned: async () => [] }, calls))
    expect(r.ok).toBe(false)
    expect(calls.some((c) => c.startsWith('pixabay:'))).toBe(true)
    expect(calls.some((c) => c.startsWith('cc0:'))).toBe(true)
    expect(calls.some((c) => c.startsWith('pexels:'))).toBe(false)
    const firstCc0 = calls.findIndex((c) => c.startsWith('cc0:'))
    const lastPixabay = calls.map((c) => c.startsWith('pixabay:')).lastIndexOf(true)
    expect(lastPixabay).toBeLessThan(firstCc0)
  })
  it('저장 단계가 원본 주소를 비워 돌려줘도 후보의 원본 페이지를 기록한다', async () => {
    const calls: string[] = []
    const pb = pxCand('201', ['kumamoto castle', 'japan'])
    const r = await acquireVerifiedPhoto(
      input,
      baseDeps({ lookupPool: async () => [], lookupOwned: async () => [], search: async (t) => (t === 'pixabay' ? [pb] : []), commit: async (c) => ({ ok: true, url: `${NCLOUD}${c.id}.webp`, bytes: 150_000, width: 1800, source: 'Pixabay', photographer: '', originalLink: '', externalId: c.id }) }, calls),
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.photo).toMatchObject({ originalLink: pb.originalLink, photographer: 'user1', license: 'Pixabay Content License', via: 'pixabay' })
  })
})

describe('자동 채움 경로 연결(정적)', () => {
  const route = fs.readFileSync(path.join(process.cwd(), 'app/api/travel/process-images/route.ts'), 'utf8')
  it('상품 나라 키·가진 사진 찾기를 넘기고, 넣은 칸에 라이선스·검색어·넣은 시각을 남긴다', () => {
    expect(route).toContain('countryKey: (product as { countryKey?: string | null }).countryKey ?? null')
    expect(route).toContain('lookupOwned: createOwnedPhotoLookup(')
    expect(route).toContain('...(photo.license ? { license: photo.license } : {}),')
    expect(route).toContain('...(photo.query ? { query: photo.query } : {}),')
    expect(route).toContain('...(photo.filledAt ? { filledAt: photo.filledAt } : {}),')
  })
  it('다시 쓸 때 기존 칸의 방문지 근거·내부 기록을 지우지 않는다', () => {
    expect(route).toContain('...keptImageSourceMeta(item.imageSource as Record<string, unknown>),')
    expect(route).toContain("const KEPT_IMAGE_SOURCE_META_KEYS = ['cityMatch', 'sight', 'sightMatch', 'license', 'query', 'filledAt', 'via'] as const")
  })
})
