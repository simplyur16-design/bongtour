/**
 * 사장님 12/05 23:44 "봉투어 사진 재사용만하는게 아니라 없는것은 픽사베이에서가져오는거야" (봉실장 23:45).
 * ① 가진 사진(풀·일정 저장본) → ② 그래도 빈 칸이면 Pixabay·Openverse 를 반드시 부른다.
 * 가진 사진을 칸당 검사 한도(5장)까지 보고 모두 떨어져도 새 사진 단계가 건너뛰어지지 않는다(전에는 한도에서 break).
 * 칸당 한도(5장)·품질 가드는 그대로, 가진 사진 / 새 사진을 따로 센다.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/pexels-pause', () => ({ isPexelsPaused: () => true, PEXELS_PAUSED_UNTIL_MS: Number.MAX_SAFE_INTEGER }))

import { acquireVerifiedPhoto, type AcquireDeps, type AcquireInput } from '@/lib/photo-autofill-acquire'
import { PublicPhotoUsage, type AutofillCandidate } from '@/lib/photo-autofill-gate'

const input: AcquireInput = {
  productId: 'p-kum',
  kind: 'day',
  day: 2,
  maxDay: 4,
  sights: ['Kumamoto Castle'],
  dayFacts: { title: '구마모토성', routeText: '구마모토성', description: '구마모토성을 봅니다.', imageKeyword: 'Kumamoto Castle', imageKeyword2: null },
  cityTerms: ['Kumamoto'],
  destinationText: '구마모토 Kumamoto',
  usage: new PublicPhotoUsage(),
  origin: 'autofill',
}

function cand(id: string, source: string, link: string): AutofillCandidate {
  return { id, source, url: `https://example.test/${id}.jpg`, width: 1920, height: 1280, photographer: 'u', originalLink: link, pageUrl: link, altText: 'kumamoto castle', tags: ['kumamoto', 'castle', 'japan'] }
}

function deps(calls: string[], reuse: AutofillCandidate[]): AcquireDeps {
  return {
    stockStopped: () => false,
    pause: async () => {},
    lookupPool: async () => reuse,
    lookupOwned: async () => [],
    search: async (tier, q) => {
      calls.push(`${tier}:${q}`)
      return tier === 'pixabay' ? [cand('900', 'Pixabay', 'https://pixabay.com/photos/kumamoto-castle-japan-900/')] : []
    },
    searchCc0: async (q) => {
      calls.push(`cc0:${q}`)
      return []
    },
    // 가진 사진(풀 Pexels 행)은 모두 흑백으로 떨어진다 → 검사 한도(5장)를 다 쓴다
    isMonochrome: async (c) => c.source === 'Pexels',
    commit: async (c) => ({ ok: true, url: c.url, bytes: 150_000, width: 1800, source: c.source, photographer: String(c.photographer ?? ''), originalLink: String(c.originalLink ?? ''), externalId: c.id }),
    now: () => new Date('2026-12-05T14:50:00.000Z'),
  }
}

describe('가진 사진을 한도까지 보고 떨어져도 Pixabay 를 부른다', () => {
  it('풀 후보 7장이 모두 떨어져도(한도 5장) Pixabay 검색을 하고 채운다', async () => {
    const calls: string[] = []
    const pool = Array.from({ length: 7 }, (_, i) => cand(`p${i}`, 'Pexels', `https://www.pexels.com/photo/kumamoto-castle-${1000 + i}/`))
    const r = await acquireVerifiedPhoto(input, deps(calls, pool))
    expect(calls.some((c) => c.startsWith('pixabay:'))).toBe(true)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.photo).toMatchObject({ via: 'pixabay', originalLink: 'https://pixabay.com/photos/kumamoto-castle-japan-900/' })
  })
  it('새 사진 쪽 한도(5장)는 그대로 — Pixabay 후보 7장이 모두 흑백이면 6번째부터 검사하지 않는다', async () => {
    const calls: string[] = []
    const d = deps(calls, [])
    const many = Array.from({ length: 7 }, (_, i) => cand(`px${i}`, 'Pixabay', `https://pixabay.com/photos/kumamoto-castle-japan-${500 + i}/`))
    let checked = 0
    const r = await acquireVerifiedPhoto(input, {
      ...d,
      search: async (tier) => (tier === 'pixabay' ? many : []),
      isMonochrome: async () => {
        checked++
        return true
      },
    })
    expect(r.ok).toBe(false)
    expect(checked).toBe(5)
  })
})
