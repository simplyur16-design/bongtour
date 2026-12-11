import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AutofillCandidate } from '@/lib/photo-autofill-gate'
import {
  PIXABAY_API_KEY_ENV,
  __resetPixabayCacheForTest,
  filterPixabayCandidatesForRegister,
  loadPixabayQueryCacheFromFile,
  searchPixabayCandidates,
} from '@/lib/pixabay-service'
import { testPhotoApiGate } from '@/lib/photo-api-gate-testing'

describe('pixabay query cache and person filter', () => {
  const dirs: string[] = []
  afterEach(() => {
    __resetPixabayCacheForTest()
    for (const d of dirs) rmSync(d, { recursive: true, force: true })
    dirs.length = 0
  })

  it('persists query results to disk so a later run does not re-call fetch', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-cache-'))
    dirs.push(dir)
    const cachePath = join(dir, 'cache.json')
    let calls = 0
    const fetchImpl = (async () => {
      calls += 1
      return new Response(
        JSON.stringify({
          hits: [
            {
              id: 11,
              type: 'photo',
              largeImageURL: 'https://example.com/hoian.jpg',
              imageWidth: 1600,
              imageHeight: 900,
              pageURL: 'https://pixabay.com/photos/hoi-an-old-town-11/',
              tags: 'hoi an, vietnam, lanterns',
              user: 'ann',
            },
          ],
        }),
        { status: 200, headers: { 'x-ratelimit-remaining': '50', 'x-ratelimit-reset': '10' } },
      )
    }) as typeof fetch
    const env = { [PIXABAY_API_KEY_ENV]: 'test-key-not-logged' }
    const first = await searchPixabayCandidates('hoi an', 5, { env, fetchImpl, cachePath, gate: testPhotoApiGate() })
    expect(first.length).toBeGreaterThan(0)
    expect(calls).toBe(1)
    __resetPixabayCacheForTest()
    expect(loadPixabayQueryCacheFromFile(cachePath)).toBeGreaterThan(0)
    // 새 관문(관문 보관 없음)으로 불러도 파일 보관으로 다시 부르지 않는다
    const second = await searchPixabayCandidates('hoi an', 5, { env, fetchImpl, cachePath, gate: testPhotoApiGate() })
    expect(second).toHaveLength(first.length)
    expect(calls).toBe(1)
  })

  it('drops candidates whose main subject is a person', () => {
    const rows: AutofillCandidate[] = [
      { id: 'pb-1', source: 'Pixabay', url: 'https://x/a.jpg', width: 1600, height: 900, title: 'Hoi An lanterns', tags: ['hoi an', 'vietnam'] },
      { id: 'pb-2', source: 'Pixabay', url: 'https://x/b.jpg', width: 1600, height: 900, title: 'a woman standing on the beach', tags: ['portrait', 'woman'] },
    ]
    expect(filterPixabayCandidatesForRegister(rows).map((r) => r.id)).toEqual(['pb-1'])
  })
})
