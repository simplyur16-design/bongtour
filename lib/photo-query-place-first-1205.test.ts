/**
 * 설명문 imageKeyword('Nha Trang beach Vietnam turquoise sea')도 장소명부터(봉실장 20:20 · 사장님 12/05 18:12, 13:45 영어·현지어 기준).
 * 검색어는 공식 표기 'Nha Trang Beach'(베트남 관광청), 명소 판정은 'Nha Trang beach' + 도시 낱말 — 설명 낱말(turquoise·sea)을 필수로 두지 않는다.
 * 품질 가드·원본 페이지 필수·다른 도시 거부는 그대로.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/pexels-pause', () => ({ isPexelsPaused: () => true, PEXELS_PAUSED_UNTIL_MS: Number.MAX_SAFE_INTEGER }))

import { acquireVerifiedPhoto, type AcquireDeps, type AcquireInput } from '@/lib/photo-autofill-acquire'
import { PublicPhotoUsage, type AutofillCandidate } from '@/lib/photo-autofill-gate'
import { placeNameOfSightKeyword, sightSearchQueries, sightSearchQueriesWithNative } from '@/lib/photo-autofill-sight'

describe('placeNameOfSightKeyword — 설명문에서 장소명만', () => {
  it('끝의 나라·설명 낱말을 뗀다', () => {
    expect(placeNameOfSightKeyword('Nha Trang beach Vietnam turquoise sea')).toBe('Nha Trang beach')
    expect(placeNameOfSightKeyword('Nha Trang Beach Vietnam')).toBe('Nha Trang Beach')
    expect(placeNameOfSightKeyword('Omar Ali Saifuddien Mosque Brunei')).toBe('Omar Ali Saifuddien Mosque')
  })
  it('장소 종류 낱말이 안 남으면(도시·고유명만) 원문 그대로 — 도시명 단독 검색으로 바뀌지 않는다', () => {
    expect(placeNameOfSightKeyword('Beppu Hot Spring')).toBe('Beppu Hot Spring')
    expect(placeNameOfSightKeyword('Vang Vieng zipline jungle')).toBe('Vang Vieng zipline jungle')
    expect(placeNameOfSightKeyword('Tokushima Bizan cable car view')).toBe('Tokushima Bizan cable car view')
  })
  it('바꿀 것이 없거나 한글·현지어 표기는 그대로', () => {
    expect(placeNameOfSightKeyword('Kumamoto Castle')).toBe('Kumamoto Castle')
    expect(placeNameOfSightKeyword('나트랑 해변')).toBe('나트랑 해변')
    expect(placeNameOfSightKeyword('清水寺')).toBe('清水寺')
  })
})

describe('검색어: 공식 표기 Nha Trang Beach (도시명 단독·도시 덧붙이기 금지는 유지)', () => {
  it('설명문이어도 검색어는 장소명 하나, 한글 없음', () => {
    expect(sightSearchQueries('Nha Trang beach Vietnam turquoise sea')).toEqual(['Nha Trang Beach'])
    expect(sightSearchQueries('Nha Trang Beach')).toEqual(['Nha Trang Beach'])
    for (const q of sightSearchQueriesWithNative('Nha Trang beach Vietnam turquoise sea')) expect(q).not.toMatch(/[가-힣]/)
    expect(sightSearchQueries('Nha Trang')).toEqual([])
  })
})

const input: AcquireInput = {
  productId: 'p-nt',
  kind: 'day',
  day: 2,
  maxDay: 5,
  sights: ['Nha Trang beach Vietnam turquoise sea'],
  dayFacts: {
    title: '소이아일랜드 · 루이지애나',
    routeText: '소이아일랜드 - 나트랑 럭셔리 호핑 - 나트랑 혼땀 아일랜드 머드온천',
    description: '소이아일랜드와 나트랑 럭셔리 호핑을 둘러봅니다.',
    imageKeyword: 'Nha Trang beach Vietnam',
    imageKeyword2: 'Nha Trang Beach Vietnam Turquoise Sea',
  },
  cityTerms: ['Nha Trang'],
  destinationText: '나트랑 Nha Trang',
  usage: new PublicPhotoUsage(),
  origin: 'autofill',
}

function pb(id: string, tags: string[], slug: string): AutofillCandidate {
  const page = `https://pixabay.com/photos/${slug}-${id}/`
  return { id, source: 'Pixabay', url: `https://pixabay.com/get/${id}.jpg`, width: 1920, height: 1280, photographer: 'u', originalLink: page, pageUrl: page, altText: tags.join(' '), tags }
}

function deps(cands: AutofillCandidate[], calls: string[]): AcquireDeps {
  return {
    stockStopped: () => false,
    pause: async () => {},
    lookupPool: async () => [],
    lookupOwned: async () => [],
    search: async (tier, q) => {
      calls.push(`${tier}:${q}`)
      return tier === 'pixabay' ? cands : []
    },
    searchCc0: async (q) => {
      calls.push(`cc0:${q}`)
      return []
    },
    isMonochrome: async () => false,
    commit: async (c) => ({ ok: true, url: c.url, bytes: 150_000, width: 1800, source: c.source, photographer: String(c.photographer ?? ''), originalLink: String(c.originalLink ?? ''), externalId: c.id }),
    now: () => new Date('2026-12-05T11:40:00.000Z'),
  }
}

describe('acquire: 설명문 키워드 칸도 장소가 맞는 Pixabay 사진을 받는다', () => {
  it('nha trang·beach 태그 사진은 채운다(검색어 Nha Trang Beach, 원본 페이지·라이선스·검색어 기록)', async () => {
    const calls: string[] = []
    const r = await acquireVerifiedPhoto(input, deps([pb('301', ['nha trang', 'vietnam', 'beach'], 'nha-trang-vietnam-beach')], calls))
    expect(calls[0]).toBe('pixabay:Nha Trang Beach')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.photo).toMatchObject({ via: 'pixabay', query: 'Nha Trang Beach', originalLink: 'https://pixabay.com/photos/nha-trang-vietnam-beach-301/', license: 'Pixabay Content License' })
  })
  it('도시 낱말 없는 바다 사진(beach·turquoise·sea)은 그대로 거른다', async () => {
    const r = await acquireVerifiedPhoto(input, deps([pb('302', ['beach', 'turquoise', 'sea'], 'beach-turquoise-sea')], []))
    expect(r.ok).toBe(false)
  })
  it('인물 주제·원본 페이지 없는 사진은 그대로 거른다', async () => {
    const person = pb('303', ['nha trang', 'beach', 'woman', 'portrait'], 'woman-nha-trang-beach')
    const noPage: AutofillCandidate = { ...pb('304', ['nha trang', 'vietnam', 'beach'], 'x'), originalLink: '', pageUrl: '' }
    const r = await acquireVerifiedPhoto(input, deps([person, noPage], []))
    expect(r.ok).toBe(false)
  })
})

describe('풀 조회도 장소명으로(설명문 imageKeyword)', () => {
  it('설명문이면 풀을 원문뿐 아니라 장소명으로도 조회한다', async () => {
    const asked: string[] = []
    const base = {
      stockStopped: () => true,
      pause: async () => {},
      search: async () => [],
      isMonochrome: async () => false,
      commit: async (c: never) => ({ ok: true as const, url: (c as { url: string }).url, bytes: 150_000, width: 1800, source: 'Pexels', photographer: '', originalLink: '', externalId: 'x' }),
      lookupPool: async (q: string) => (asked.push(q), []),
    }
    const mk = (kw: string) => ({
      productId: 'p', kind: 'day' as const, day: 2, sights: [kw],
      dayFacts: { title: '나트랑', routeText: '나트랑', description: '해변', imageKeyword: kw, imageKeyword2: null },
      cityTerms: ['nha trang'], destinationText: '나트랑 nha trang', usage: new PublicPhotoUsage(), origin: 'autofill' as const,
    })
    await acquireVerifiedPhoto(mk('Nha Trang beach Vietnam turquoise sea') as never, base as never)
    expect(asked).toContain('Nha Trang beach Vietnam turquoise sea')
    expect(asked).toContain('Nha Trang beach')
  })
})
