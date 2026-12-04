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

  it('image download 429 skips only that slot (16:10 policy); 403/404 skip the slot; all 4xx are logged', () => {
    // 12:30·14:30·15:30: 검색 4회 200 뒤 내려받기 429 하나가 회차 전체를 세웠다.
    // 사장님 16:10: 요청 사이 1~2초 간격을 두고, 429면 그 칸만 건너뛴다(연속 3번이면 폭주 방지로 회차만 멈춤).
    expect(jobSrc).toMatch(/pixabay-image-skip/)
    expect(jobSrc).toMatch(/noteImage429\(\)/)
    expect(jobSrc).not.toMatch(/noteHttpStatus\(img\.status\)/)
    expect(jobSrc).not.toMatch(/noteHttpStatus\(429\)/)
    expect(jobSrc).toMatch(/source: 'image'/)
    const run = new HealPhotoFillRun()
    run.noteHttpStatus(403)
    expect(run.deferred).toBe('rate_limited')
    const fresh = new HealPhotoFillRun()
    expect(fresh.deferred).toBeNull()
    expect(fresh.canStartProduct()).toBe(true)
    expect(fresh.noteImage429()).toBe('skip_slot')
    expect(fresh.deferred).toBeNull()
  })

  it('keeps waitForNextCall before search and 80/min cap', () => {
    expect(jobSrc).toMatch(/if \(!\(await pixabayFillRun\.waitForNextCall\(\)\)\) break/)
    expect(jobSrc).toMatch(/searchPixabayCandidates\(attempt\.q, 10\)/)
    const capSrc = readFileSync(resolve(__dirname, 'heal-photo-fill-budget.ts'), 'utf8')
    expect(capSrc).toMatch(/HEAL_PIXABAY_PACE_PER_MINUTE = 80/)
  })
})
