import { describe, expect, it, vi, beforeEach } from 'vitest'

const uploads: Array<{ objectKey: string; body: string }> = []
let storageOn = true
vi.mock('@/lib/object-storage', () => ({
  isObjectStorageConfigured: () => storageOn,
  uploadStorageObjectPrivate: async (p: { objectKey: string; body: Buffer }) => {
    uploads.push({ objectKey: p.objectKey, body: p.body.toString('utf8') })
    return { objectKey: p.objectKey, bucket: 'b' }
  },
}))

const cacheCalls: Array<{ keys: string[]; revalidate: unknown }> = []
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown, keys: string[], opts: { revalidate?: unknown }) => {
    cacheCalls.push({ keys, revalidate: opts?.revalidate })
    return fn
  },
}))

const findFirst = vi.fn()
vi.mock('@/lib/prisma', () => ({ prisma: { product: { findFirst: (...a: unknown[]) => findFirst(...a) } } }))
const loadShelf = vi.fn()
vi.mock('@/lib/similar-itinerary-detail-shelf', () => ({ loadSimilarItineraryDetailShelf: (...a: unknown[]) => loadShelf(...a) }))

import {
  DETAIL_STAGE_TIMING_MAX_PER_WINDOW,
  DETAIL_STAGE_TIMING_PREFIX,
  flushDetailStageSamples,
  recordDetailStageSample,
  sanitizeDetailStageSample,
  takeDetailStageSamplesForTest,
} from '@/lib/product-detail-stage-timing'
import { loadSimilarItineraryDetailShelfCached, SIMILAR_SHELF_CACHE_SECONDS } from '@/lib/similar-itinerary-detail-shelf-cached'

beforeEach(() => {
  uploads.length = 0
  storageOn = true
  takeDetailStageSamplesForTest()
})

describe('detail-speed-stream-1208 단계별 시간 표본', () => {
  it('숫자·허용된 이름만 남기고 이상한 키·값은 버린다', () => {
    const s = sanitizeDetailStageSample({
      kind: 'page',
      key: 'cmwr6ckm6004iatvyfyedxn4b',
      ms: { resolve: 12.4, product: -1, 'bad key': 3, fit: Number.NaN, airlineWait: 7 },
      note: 'slim',
    })
    expect(s).toEqual({ kind: 'page', key: 'cmwr6ckm6004iatvyfyedxn4b', ms: { resolve: 12, airlineWait: 7 }, note: 'slim' })
    expect(sanitizeDetailStageSample({ kind: 'page', key: 'a b/../c', ms: {} })).toBeNull()
    expect(sanitizeDetailStageSample({ kind: 'view', key: 'x', ms: {}, note: 'Bearer abc.def' })?.note).toBeUndefined()
  })

  it('창당 최대 개수를 넘으면 세기만 하고 버린다', () => {
    const now = new Date()
    for (let i = 0; i < DETAIL_STAGE_TIMING_MAX_PER_WINDOW + 5; i++) recordDetailStageSample({ kind: 'view', key: 'p1', ms: { model: i } }, now)
    const t = takeDetailStageSamplesForTest()
    expect(t.samples).toHaveLength(DETAIL_STAGE_TIMING_MAX_PER_WINDOW)
    expect(t.dropped).toBe(5)
  })

  it('비공개 저장소 detail-stage-timing-1208/<날짜>/ 로 한 번에 쓰고, 저장소가 없으면 쓰지 않는다', async () => {
    const now = new Date('2026-12-08T03:00:00.000Z')
    recordDetailStageSample({ kind: 'page', key: 'p1', ms: { resolve: 5 } }, new Date())
    const key = await flushDetailStageSamples(now)
    expect(key).toBe(`${DETAIL_STAGE_TIMING_PREFIX}/2026-12-08/2026-12-08T03-00-00-000Z.json`)
    expect(uploads).toHaveLength(1)
    const body = JSON.parse(uploads[0].body)
    expect(body.count).toBe(1)
    expect(Object.keys(body.samples[0]).sort()).toEqual(['at', 'key', 'kind', 'ms'])
    expect(await flushDetailStageSamples(now)).toBeNull()

    storageOn = false
    recordDetailStageSample({ kind: 'page', key: 'p2', ms: { resolve: 5 } }, now)
    await new Promise((r) => setTimeout(r, 0))
    expect(await flushDetailStageSamples(now)).toBeNull()
    expect(uploads).toHaveLength(1)
  })

  it('10분이 지나면 기록하는 김에 알아서 한 번 쓴다', async () => {
    recordDetailStageSample({ kind: 'page', key: 'p3', ms: { resolve: 1 } }, new Date('2027-01-01T00:00:00.000Z'))
    await new Promise((r) => setTimeout(r, 0))
    expect(uploads).toHaveLength(1)
    expect(takeDetailStageSamplesForTest().samples).toHaveLength(0)
  })
})

describe('detail-speed-stream-1208 비슷한 일정 10분 캐시', () => {
  it('상품 id 별 캐시 키·600초, 등록 상품만 같은 계산 함수로 만든다', async () => {
    findFirst.mockResolvedValueOnce({ id: 'p1', slug: 's1', listingKind: null, productType: 'travel' })
    loadShelf.mockResolvedValueOnce({ cards: [] })
    const shelf = await loadSimilarItineraryDetailShelfCached('p1')
    expect(shelf).toEqual({ cards: [] })
    expect(cacheCalls.at(-1)).toEqual({ keys: ['similar-itinerary-detail-shelf-1208', 'p1'], revalidate: SIMILAR_SHELF_CACHE_SECONDS })
    expect(SIMILAR_SHELF_CACHE_SECONDS).toBe(600)
    expect(findFirst.mock.calls.at(-1)?.[0]).toMatchObject({ where: { id: 'p1', registrationStatus: 'registered' } })
    expect(loadShelf).toHaveBeenCalledWith({ id: 'p1', slug: 's1', listingKind: null, productType: 'travel' })

    findFirst.mockResolvedValueOnce(null)
    expect(await loadSimilarItineraryDetailShelfCached('draft1')).toBeNull()
    expect(loadShelf).toHaveBeenCalledTimes(1)
  })
})
