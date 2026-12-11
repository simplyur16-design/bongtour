import { describe, expect, it } from 'vitest'
import { evaluatePixabayHit, findPixabayPhotosForProduct, MemoryPixabayCache, pickPixabayPhotos } from '@/lib/pixabay-product-photo'
import { testPhotoApiGate } from '@/lib/photo-api-gate-testing'

const okinawa = { cityKo: '오키나와', countryKo: '일본' }
const base = { id: 1, type: 'photo', imageWidth: 4000, imageHeight: 2600, fullHDURL: 'https://pixabay.com/get/x_1920.jpg', pageURL: 'https://pixabay.com/photos/okinawa-beach-1/', likes: 10, downloads: 100 }

describe('pixabay product photo acceptance', () => {
  it('accepts Okinawa photo', () => {
    expect(evaluatePixabayHit({ ...base, tags: 'okinawa, beach, sea' }, okinawa).ok).toBe(true)
  })
  it('rejects pyramids for a Japan product', () => {
    const r = evaluatePixabayHit({ ...base, tags: 'pyramids, giza, egypt, desert' }, okinawa)
    expect(r).toEqual({ ok: false, reason: 'wrong_place' })
  })
  it('rejects person-main, low width, no HD url, blur; allows logo/sign', () => {
    expect(evaluatePixabayHit({ ...base, tags: 'okinawa, woman, portrait' }, okinawa)).toEqual({ ok: false, reason: 'person_main' })
    // 12-11 ③: 해상도는 사장님 기준 밖 — 낮아도 거르지 않는다
    expect(evaluatePixabayHit({ ...base, imageWidth: 1000, tags: 'okinawa' }, okinawa).ok).toBe(true)
    expect(evaluatePixabayHit({ ...base, fullHDURL: undefined, largeImageURL: undefined, tags: 'okinawa' }, okinawa)).toEqual({ ok: false, reason: 'no_hd_url' })
    expect(evaluatePixabayHit({ ...base, tags: 'okinawa, blurry' }, okinawa)).toEqual({ ok: false, reason: 'quality_tag' })
    expect(evaluatePixabayHit({ ...base, tags: 'okinawa, shop, sign, logo' }, okinawa).ok).toBe(true)
  })
  it('ambiguous (no place tag) is rejected, never loose fallback', () => {
    expect(evaluatePixabayHit({ ...base, tags: 'beach, sea', pageURL: 'https://pixabay.com/photos/beach-1/' }, okinawa)).toEqual({ ok: false, reason: 'no_place_match' })
  })
  it('ranks by popularity', () => {
    const a = { ...base, id: 1, tags: 'okinawa', likes: 1, downloads: 1 }
    const b = { ...base, id: 2, tags: 'okinawa', likes: 50, downloads: 9 }
    expect(pickPixabayPhotos([a, b], okinawa, 2).map((p) => p.record.providerPhotoId)).toEqual(['2', '1'])
  })
  it('caches: same query is fetched once; 429 stops', async () => {
    let n = 0
    const fetchImpl = (async () => { n++; return { ok: true, status: 200, headers: new Headers(), json: async () => ({ hits: [{ ...base, tags: 'okinawa' }] }) } }) as unknown as typeof fetch
    const cache = new MemoryPixabayCache()
    const deps = { key: 'k', cache, fetchImpl, sleep: async () => {}, gate: testPhotoApiGate() }
    expect((await findPixabayPhotosForProduct(okinawa, 1, deps)).length).toBe(1)
    await findPixabayPhotosForProduct(okinawa, 1, deps)
    expect(n).toBe(1)
  })
  it('no key => no call', async () => {
    expect(await findPixabayPhotosForProduct(okinawa, 1, { key: '' })).toEqual([])
  })
})

import { isPexelsPaused } from '@/lib/pexels-pause'
describe('pexels pause', () => {
  it('paused before 12/21 KST, released after', () => {
    expect(isPexelsPaused(Date.parse('2026-12-10T00:00:00+09:00'))).toBe(true)
    expect(isPexelsPaused(Date.parse('2026-12-21T00:00:01+09:00'))).toBe(false)
  })
})
