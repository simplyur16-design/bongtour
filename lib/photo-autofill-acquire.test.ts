import { describe, expect, it } from 'vitest'
import { acquireVerifiedPhoto, type AcquireDeps, type AcquireInput } from '@/lib/photo-autofill-acquire'
import { AUTOFILL_MAX_CANDIDATES_PER_SLOT, buildPublicPhotoUsage, PublicPhotoUsage, type AutofillCandidate } from '@/lib/photo-autofill-gate'

function cand(id: string, over: Partial<AutofillCandidate> = {}): AutofillCandidate {
  return {
    id,
    source: 'Pexels',
    url: `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg`,
    width: 4000,
    height: 2600,
    photographer: 'Jane Doe',
    originalLink: `https://www.pexels.com/photo/blue-mosque-in-istanbul-${id}/`,
    altText: 'Blue Mosque in Istanbul at sunset',
    tags: [],
    ...over,
  }
}

type Call = { type: 'search' | 'commit' | 'pause' | 'pool' | 'cc0' | 'generate'; tier?: string; query?: string; id?: string }

function makeDeps(opts: {
  results?: (tier: string, query: string, n: number) => AutofillCandidate[] | Error
  stopped?: (tier: string) => boolean
  pool?: (sight: string, cityTerms: readonly string[]) => AutofillCandidate[]
  cc0?: (query: string) => AutofillCandidate[] | Error
  generate?: () => AutofillCandidate | null
  commit?: (c: AutofillCandidate) => { ok: true; bytes: number; width: number } | { ok: false; reason: string }
}) {
  const calls: Call[] = []
  let inFlight = 0
  let maxInFlight = 0
  let searchCount = 0
  const track = async <T,>(fn: () => T | Promise<T>): Promise<T> => {
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    try {
      await Promise.resolve()
      return await fn()
    } finally {
      inFlight--
    }
  }
  const deps: AcquireDeps = {
    stockStopped: (tier) => opts.stopped?.(tier) ?? false,
    pause: async () => {
      calls.push({ type: 'pause' })
    },
    search: async (tier, query, n) =>
      track(() => {
        calls.push({ type: 'search', tier, query })
        searchCount++
        const r = opts.results ? opts.results(tier, query, searchCount) : []
        if (r instanceof Error) throw r
        return r
      }),
    commit: async (c) =>
      track(() => {
        calls.push({ type: 'commit', id: c.id })
        const r = opts.commit?.(c) ?? { ok: true as const, bytes: c.storedBytes ?? 150_000, width: c.width || 1800 }
        if (!r.ok) return r
        return {
          ok: true as const,
          url: c.source === 'PhotoPool' ? c.url : `https://cdn.example.com/photo-pool/${c.id}.webp`,
          bytes: r.bytes,
          width: r.width,
          source: c.source,
          photographer: c.photographer ?? '',
          originalLink: c.originalLink ?? '',
          externalId: c.id,
        }
      }),
  }
  if (opts.pool) {
    deps.lookupPool = async (sight, cityTerms) => {
      calls.push({ type: 'pool', query: sight })
      return opts.pool!(sight, cityTerms)
    }
  }
  if (opts.cc0) {
    deps.searchCc0 = async (query) => {
      calls.push({ type: 'cc0', query })
      const r = opts.cc0!(query)
      if (r instanceof Error) throw r
      return r
    }
  }
  if (opts.generate) {
    deps.generate = async () => {
      calls.push({ type: 'generate' })
      return opts.generate!()
    }
  }
  return { deps, calls, stats: () => ({ maxInFlight, searchCount }) }
}

const base = (over: Partial<AcquireInput> = {}): AcquireInput => ({
  productId: 'p-new',
  kind: 'day',
  day: 2,
  dayFacts: { title: '이스탄불', routeText: '이스탄불 - 블루모스크 - 그랜드바자르', description: null, imageKeyword: null, imageKeyword2: null },
  cityTerms: ['istanbul'],
  destinationText: '이스탄불 터키 istanbul',
  usage: new PublicPhotoUsage(),
  origin: 'autofill',
  ...over,
})

describe('acquireVerifiedPhoto: 방문지 검증 채택', () => {
  it('통과 후보를 올리고 근거(sight/matched)를 돌려준다', async () => {
    const { deps } = makeDeps({ results: (tier) => (tier === 'pexels' ? [cand('1')] : []) })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.photo.sight.toLowerCase()).toContain('blue mosque')
      expect(r.photo.matched).toBeTruthy()
      expect(r.photo.externalId).toBe('1')
    }
  })

  it('Pexels → Pixabay 순서, 검색은 순차(동시 호출 없음)·호출 전 pause, Unsplash 호출 없음(R03-26)', async () => {
    const { deps, calls, stats } = makeDeps({ results: () => [] })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(false)
    const searches = calls.filter((c) => c.type === 'search')
    expect(searches[0]!.tier).toBe('pexels')
    expect(searches[1]!.tier).toBe('pixabay')
    expect(searches.every((c) => c.tier !== 'unsplash')).toBe(true)
    expect(stats().maxInFlight).toBe(1)
    calls.forEach((c, i) => {
      if (c.type === 'search') expect(calls[i - 1]?.type).toBe('pause')
    })
  })

  // REGRESSION-FREEZE[photo-source-order-1127]: 사장님 20:13·20:16(R03-25·R03-26) 풀 → Pexels → Pixabay → Openverse. AI 생성 금지. Unsplash 호출 없음 — manifest
  it('Pexels 가 비면 Pixabay 후보를 채택하고 생성·Unsplash 는 부르지 않는다', async () => {
    const { deps, calls } = makeDeps({
      results: (tier) => (tier === 'pixabay' ? [cand('pb1', { source: 'Pixabay', url: 'https://pixabay.com/get/blue-mosque-1.jpg', originalLink: 'https://pixabay.com/photos/blue-mosque-istanbul-1/' })] : []),
      cc0: () => [],
      generate: () => cand('g0', { source: 'AI 생성', altText: 'Blue Mosque in Istanbul' }),
    })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.photo.source).toBe('Pixabay')
    expect(calls.some((c) => c.type === 'search' && c.tier === 'unsplash')).toBe(false)
    expect(calls.some((c) => c.type === 'generate')).toBe(false)
  })

  it('CC0 후보가 맞으면 Unsplash 를 부르지 않고 CC0 를 채택한다(한도 아낌)', async () => {
    const { deps, calls } = makeDeps({
      results: () => [],
      cc0: () => [cand('c0', { source: 'CC0', url: 'https://openverse.org/image/c0.jpg', originalLink: 'https://openverse.org/image/c0', altText: 'Blue Mosque in Istanbul' })],
      generate: () => cand('g0', { source: 'AI 생성', altText: 'Blue Mosque in Istanbul' }),
    })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.photo.source).toBe('CC0')
    expect(calls.some((c) => c.type === 'search' && c.tier === 'unsplash')).toBe(false)
    expect(calls.some((c) => c.type === 'generate')).toBe(false)
  })

  it('Pexels·Unsplash 가 비면 CC0 를 채택하고 생성은 부르지 않는다', async () => {
    const { deps, calls } = makeDeps({
      results: () => [],
      cc0: () => [cand('c0', { source: 'CC0', url: 'https://openverse.org/image/a.jpg', originalLink: 'https://openverse.org/image/a', altText: 'Blue Mosque in Istanbul' })],
      generate: () => cand('g0', { source: 'AI 생성' }),
    })
    const r = await acquireVerifiedPhoto(base({ sights: ['Blue Mosque'] }), deps)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.photo.source).toBe('CC0')
    expect(calls.some((c) => c.type === 'generate')).toBe(false)
    const searchIdx = calls.map((c) => c.type)
    expect(searchIdx.indexOf('search')).toBeLessThan(searchIdx.indexOf('cc0'))
  })

  it('실사진 출처를 다 돌고도 못 찾으면 빈칸(no_real_photo)이고 생성은 부르지 않는다', async () => {
    const { deps, calls } = makeDeps({ results: () => [], cc0: () => [], generate: () => cand('g1', { source: 'AI 생성', altText: 'Blue Mosque in Istanbul' }) })
    const r = await acquireVerifiedPhoto(base({ sights: ['Blue Mosque'] }), deps)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.exception.reason).not.toBe('생성 대상')
      expect(String(r.exception.detail ?? '') + String(r.exception.reason ?? '')).toMatch(/no_real_photo|no_candidates/)
    }
    expect(calls.some((c) => c.type === 'generate')).toBe(false)
  })

  // REGRESSION-FREEZE[photo-api-gate-1211]: 재시도 0(사장님 12/11 15:00) — manifest
  it('읽기 실패는 다시 부르지 않고(재시도 0) 그 출처를 _error 로 남긴다', async () => {
    const { deps, stats } = makeDeps({ results: () => new Error('boom'), cc0: () => new Error('boom') })
    const r = await acquireVerifiedPhoto(base({ sights: ['Blue Mosque'] }), deps)
    expect(r.ok).toBe(false)
    // 검색어 1개('Blue Mosque' — 사장님 08:56 도시 덧붙임 금지, place-dict-1128) × 출처 2개(Pexels·Pixabay, R03-26 Unsplash 제외) × 1번(재시도 없음)
    expect(stats().searchCount).toBe(1 * 2)
    if (!r.ok) {
      expect(r.exception.detail).toContain('pexels_error')
      expect(r.exception.detail).toContain('pixabay_error')
      expect(r.exception.detail).toContain('cc0_error')
    }
  })

  it('Pixabay 한도(중단)는 그 칸의 예외 사유로 남기고 계속 진행. Unsplash 한도는 자동 경로에서 더 이상 쓰지 않는다(R03-26)', async () => {
    const { deps, calls } = makeDeps({ results: () => [], stopped: (t) => t === 'pixabay' || t === 'unsplash' })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(false)
    expect(calls.some((c) => c.type === 'search' && c.tier === 'unsplash')).toBe(false)
    if (!r.ok) {
      expect(r.skipped).toBe(false)
      expect(r.exception.reason).toBe('pixabay_limit')
    }
  })

  it('후보는 칸당 5개까지만 검토하고, 못 고치면 candidate_cap 예외', async () => {
    const list = ['1', '2', '3', '4', '5', '6', '7'].map((id) => cand(id))
    // 12-11 ③: 저장본 용량은 거절 사유가 아니므로, 못 고치는 상황은 저장 실패로 재현한다
    const { deps, calls } = makeDeps({ results: (tier) => (tier === 'pexels' ? list : []), commit: () => ({ ok: false, reason: 'upload_failed' }) })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(false)
    expect(calls.filter((c) => c.type === 'commit').length).toBe(AUTOFILL_MAX_CANDIDATES_PER_SLOT)
    if (!r.ok) expect(r.exception.reason).toBe('candidate_cap')
  })

  // 12-11 ③: 용량은 저장 목표(대표 200KB·일차 400KB, 저장 단계에서 줄임)일 뿐 사장님 기준 밖 — 저장본 용량·해상도로 버리지 않는다
  it('12-11 ③: 저장본 용량·해상도로 버리지 않고 첫 통과 후보를 채택', async () => {
    const sizes: Record<string, number> = { '1': 450_000, '2': 120_000 }
    const { deps } = makeDeps({ results: (tier) => (tier === 'pexels' ? [cand('1'), cand('2')] : []), commit: (c) => ({ ok: true, bytes: sizes[c.id]!, width: 900 }) })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.photo.externalId).toBe('1')
  })

  it('12-11 ③: 대표도 저장본 용량으로 버리지 않는다', async () => {
    const { deps } = makeDeps({ results: (tier) => (tier === 'pexels' ? [cand('1')] : []), commit: () => ({ ok: true, bytes: 250_000, width: 1800 }) })
    const r = await acquireVerifiedPhoto(base({ kind: 'cover', day: null, sights: ['Blue Mosque'] }), deps)
    expect(r.ok).toBe(true)
  })

  it('일차 사진은 다른 상품이 쓰는 같은 파일이어도 채택한다', async () => {
    const usage = buildPublicPhotoUsage([{ productId: 'p-public', bgImageUrl: null, schedule: JSON.stringify([{ day: 1, imageUrl: cand('1').url, imageSource: { externalId: '1' } }]) }])
    const { deps } = makeDeps({ results: (tier) => (tier === 'pexels' ? [cand('1'), cand('2')] : []) })
    const r = await acquireVerifiedPhoto(base({ usage }), deps)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.photo.externalId).toBe('1')
  })

  it('대표는 다른 상품이 쓰는 사진을 되도록 피하지만, 그 후보뿐이면 채택한다(R03-12)', async () => {
    const usage = buildPublicPhotoUsage([{ productId: 'p-public', bgImageUrl: cand('1').url, bgImageExternalId: '1', bgImageSourceUrl: cand('1').originalLink }])
    const both = makeDeps({ results: (tier) => (tier === 'pexels' ? [cand('1'), cand('2')] : []) })
    const prefer = await acquireVerifiedPhoto(base({ kind: 'cover', day: null, sights: ['Blue Mosque'], usage }), both.deps)
    expect(prefer.ok).toBe(true)
    if (prefer.ok) expect(prefer.photo.externalId).toBe('2')
    const only = makeDeps({ results: (tier) => (tier === 'pexels' ? [cand('1')] : []) })
    const r = await acquireVerifiedPhoto(base({ kind: 'cover', day: null, sights: ['Blue Mosque'], usage }), only.deps)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.photo.externalId).toBe('1')
  })

  it('사진 풀에 같은 방문지가 있으면 그 URL을 쓰고 검색하지 않는다', async () => {
    const pooled = cand('pool-1', {
      source: 'PhotoPool',
      url: 'https://cdn.example.com/photo-pool/blue-mosque.webp',
      width: 1800,
      height: 1200,
      storedBytes: 120_000,
      altText: 'Blue Mosque in Istanbul',
    })
    const { deps, stats, calls } = makeDeps({ pool: () => [pooled], results: () => [cand('9')] })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.photo.url).toBe(pooled.url)
      expect(r.photo.source).toBe('PhotoPool')
    }
    expect(stats().searchCount).toBe(0)
    expect(calls.some((c) => c.type === 'pool')).toBe(true)
  })

  it('도시 이름만 맞는 풀 사진과 인물 풀 사진은 버리고 새로 찾는다', async () => {
    const cityOnly = cand('city', { source: 'PhotoPool', url: 'https://cdn.example.com/photo-pool/city.webp', altText: 'Istanbul skyline', originalLink: 'https://www.pexels.com/photo/istanbul-city/', storedBytes: 100_000, width: 1800, height: 1200 })
    const person = cand('person', { source: 'PhotoPool', url: 'https://cdn.example.com/photo-pool/person.webp', altText: 'A woman standing in front of the Blue Mosque in Istanbul', storedBytes: 100_000, width: 1800, height: 1200 })
    const { deps, stats } = makeDeps({ pool: () => [cityOnly, person], results: (tier) => (tier === 'pexels' ? [cand('2')] : []) })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.photo.externalId).toBe('2')
    expect(stats().searchCount).toBeGreaterThan(0)
  })

  it('같은 상품이 이미 쓴 사진(exclude)은 다시 고르지 않는다', async () => {
    const { deps } = makeDeps({ results: (tier) => (tier === 'pexels' ? [cand('1'), cand('2')] : []) })
    const r = await acquireVerifiedPhoto(base({ exclude: new Set(['id:1']) }), deps)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.photo.externalId).toBe('2')
  })

  it('출국일(인천 출발-방콕 도착)은 첫 목적지 대표명소로 검색하고 빈칸 건너뛰지 않는다', async () => {
    const { deps, stats } = makeDeps({ results: () => [cand('1')] })
    const r = await acquireVerifiedPhoto(
      base({
        day: 1,
        dayFacts: { title: '인천 출발', routeText: '인천 출발 - 방콕 도착', description: null, imageKeyword: null, imageKeyword2: null },
        destinationText: '방콕 bangkok',
        cityTerms: ['bangkok'],
      }),
      deps,
    )
    expect(r.skipped).not.toBe(true)
    expect(stats().searchCount).toBeGreaterThan(0)
    void r
  })

  it('후보가 모두 이름 불일치면 탈락 사유가 예외에 남는다', async () => {
    const { deps } = makeDeps({ results: (tier) => (tier === 'pexels' ? [cand('1', { altText: 'Plate of food', originalLink: 'https://www.pexels.com/photo/plate-of-food-1/' })] : []) })
    const r = await acquireVerifiedPhoto(base(), deps)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.skipped).toBe(false)
      expect(r.exception.reason).toBe('no_sight_match')
      expect(r.exception.productId).toBe('p-new')
      expect(r.exception.day).toBe(2)
    }
  })
})
