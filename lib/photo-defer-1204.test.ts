import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HealPhotoFillRun, isPixabayRateLimitStatus } from '@/lib/heal-photo-fill-budget'

const jobSrc = readFileSync(resolve(__dirname, 'register-auto-photo-register-job.ts'), 'utf8')

describe('12:30 pixabay-defer rate_limited after one search', () => {
  it('search API 429/403 still defers the rest of the run', () => {
    const run = new HealPhotoFillRun()
    run.noteHttpStatus(429)
    expect(run.deferred).toBe('rate_limited')
    expect(run.canStartProduct()).toBe(false)
    expect(isPixabayRateLimitStatus(403)).toBe(true)
  })

  it('image download 429 defers the run; 403/404 skip the slot only and all 4xx are logged', () => {
    // 12:30: 검색 1회 200·remaining 99 뒤 풀 저장 성공, 이후 47상품이 slots 로그로 rate_limited.
    // 검색 한도(헤더 0·API 429)가 아니라 largeImageURL 내려받기 상태가 회차 전체를 세운 경로.
    // 404/403까지 회차를 세우면 안 되지만, 이미지 CDN 429를 칸만 건너뛰면 같은 URL을 폭주한다.
    expect(jobSrc).toMatch(/pixabay-image-skip/)
    expect(jobSrc).toMatch(/noteHttpStatus\(429\)/)
    expect(jobSrc).not.toMatch(/noteHttpStatus\(img\.status\)/)
    expect(jobSrc).toMatch(/source: 'image'/)
    const run = new HealPhotoFillRun()
    run.noteHttpStatus(403)
    expect(run.deferred).toBe('rate_limited')
    // 이미지 403은 잡 소스에서 noteHttpStatus를 호출하지 않는다(위 regex). 429만 회차 중단.
    const fresh = new HealPhotoFillRun()
    expect(fresh.deferred).toBeNull()
    expect(fresh.canStartProduct()).toBe(true)
  })

  it('keeps waitForNextCall before search and 80/min cap', () => {
    expect(jobSrc).toMatch(/if \(!\(await pixabayFillRun\.waitForNextCall\(\)\)\) break/)
    expect(jobSrc).toMatch(/searchPixabayCandidates\(attempt\.q, 10\)/)
    const capSrc = readFileSync(resolve(__dirname, 'heal-photo-fill-budget.ts'), 'utf8')
    expect(capSrc).toMatch(/HEAL_PIXABAY_PACE_PER_MINUTE = 80/)
  })
})
