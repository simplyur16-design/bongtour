import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  HealPhotoFillRun,
  PIXABAY_IMAGE_429_CONSECUTIVE_STOP,
  PIXABAY_IMAGE_429_COOLDOWN_MS,
  PIXABAY_REQUEST_GAP_MAX_MS,
  PIXABAY_REQUEST_GAP_MIN_MS,
} from '@/lib/heal-photo-fill-budget'

function fakeClock(start = 1_000_000) {
  let now = start
  const sleeps: number[] = []
  return {
    sleeps,
    clock: {
      now: () => now,
      sleep: async (ms: number) => {
        sleeps.push(ms)
        now += ms
      },
    },
    advance: (ms: number) => {
      now += ms
    },
    get now() {
      return now
    },
  }
}

const jobSrc = readFileSync(resolve(__dirname, 'register-auto-photo-register-job.ts'), 'utf8')

describe('Pixabay 요청 간격 1.2~1.8초 (사장님 16:10)', () => {
  it('상수는 1.2~1.8초이고 분당 80회 상한과 함께 쓴다', () => {
    expect(PIXABAY_REQUEST_GAP_MIN_MS).toBe(1200)
    expect(PIXABAY_REQUEST_GAP_MAX_MS).toBe(1800)
  })

  it('검색 직후 내려받기도 간격을 기다린다(연달아 나가지 않는다)', async () => {
    const t = fakeClock()
    const run = new HealPhotoFillRun(t.clock, 10, 80, { random: () => 0 })
    expect(await run.waitForNextCall()).toBe(true) // 첫 요청은 기다리지 않음
    expect(t.sleeps).toEqual([])
    expect(await run.waitForImageDownload()).toBe(true)
    expect(t.sleeps).toEqual([1200])
  })

  it('간격의 위쪽 끝은 1.8초, 이미 지난 시간은 빼고 기다린다', async () => {
    const t = fakeClock()
    const run = new HealPhotoFillRun(t.clock, 10, 80, { random: () => 1 })
    await run.waitForNextCall()
    t.advance(500)
    await run.waitForImageDownload()
    expect(t.sleeps).toEqual([1300])
  })

  it('요청 10번(검색·내려받기 섞음)의 시작 간격은 모두 1.2초 이상 1.8초 이하(기다린 경우)', async () => {
    const t = fakeClock()
    const run = new HealPhotoFillRun(t.clock, 10, 80)
    const starts: number[] = []
    for (let i = 0; i < 10; i++) {
      await (i % 2 === 0 ? run.waitForNextCall() : run.waitForImageDownload())
      starts.push(t.now)
    }
    for (let i = 1; i < starts.length; i++) {
      const d = starts[i] - starts[i - 1]
      expect(d).toBeGreaterThanOrEqual(PIXABAY_REQUEST_GAP_MIN_MS)
      expect(d).toBeLessThanOrEqual(PIXABAY_REQUEST_GAP_MAX_MS)
    }
  })

  it('간격을 지키면 한 분에 많아야 50번이라 80회 상한을 넘지 않는다', async () => {
    const t = fakeClock()
    const run = new HealPhotoFillRun(t.clock, 10, 80)
    const starts: number[] = []
    for (let i = 0; i < 200; i++) {
      await run.waitForNextCall()
      starts.push(t.now)
    }
    for (let i = 0; i + 80 < starts.length; i++) expect(starts[i + 80] - starts[i]).toBeGreaterThanOrEqual(60_000)
  })

  it('작업 소스: 내려받기 fetch 앞에 waitForImageDownload, 검색 앞에 waitForNextCall', () => {
    const start = jobSrc.indexOf('for (const slot of stillOpen)')
    const block = jobSrc.slice(start, jobSrc.indexOf('if (filled > 0)', start))
    expect(block.indexOf('await pixabayFillRun.waitForImageDownload()')).toBeGreaterThan(0)
    expect(block.indexOf('await pixabayFillRun.waitForImageDownload()')).toBeLessThan(block.indexOf('await f(pick.url'))
    expect(block.indexOf('await pixabayFillRun.waitForNextCall()')).toBeLessThan(block.indexOf('await searchPixabayCandidates'))
  })
})

describe('429면 그 칸만 건너뛰고 폭주하지 않는다', () => {
  it('내려받기 429 한 번은 회차를 멈추지 않는다(skip_slot)', () => {
    const run = new HealPhotoFillRun()
    run.noteProductStarted()
    expect(run.noteImage429()).toBe('skip_slot')
    expect(run.deferred).toBeNull()
    expect(run.canStartProduct()).toBe(true)
    expect(run.imageSlotsSkippedBy429).toBe(1)
  })

  it('429 뒤 다음 요청은 쿨다운만큼 더 기다린다', async () => {
    const t = fakeClock()
    const run = new HealPhotoFillRun(t.clock, 10, 80, { random: () => 0 })
    await run.waitForNextCall()
    run.noteImage429()
    await run.waitForNextCall()
    expect(t.sleeps).toEqual([PIXABAY_IMAGE_429_COOLDOWN_MS])
  })

  it('429가 연속 3번이면 회차를 멈추고, 내려받기 성공이 끼면 연속 횟수를 0으로 돌린다', () => {
    const a = new HealPhotoFillRun()
    expect(PIXABAY_IMAGE_429_CONSECUTIVE_STOP).toBe(3)
    expect(a.noteImage429()).toBe('skip_slot')
    expect(a.noteImage429()).toBe('skip_slot')
    expect(a.noteImage429()).toBe('stop_run')
    expect(a.deferred).toBe('rate_limited')
    expect(a.canStartProduct()).toBe(false)

    const b = new HealPhotoFillRun()
    b.noteImage429()
    b.noteImage429()
    b.noteImageNot429()
    expect(b.noteImage429()).toBe('skip_slot')
    expect(b.deferred).toBeNull()
  })

  it('연속 429 카운터는 내려받기 성공 시에만 초기화한다(403/404/5xx에는 초기화 안 함, 문과장 16:43)', () => {
    const run = new HealPhotoFillRun()
    expect(run.noteImage429()).toBe('skip_slot')
    expect(run.noteImage429()).toBe('skip_slot')
    // 403/404/5xx 는 noteImageNot429를 부르지 않은 것과 같다 — 카운터 유지
    expect(run.noteImage429()).toBe('stop_run')
    expect(run.deferred).toBe('rate_limited')

    const jobSrc = readFileSync(resolve(__dirname, 'register-auto-photo-register-job.ts'), 'utf8')
    expect(jobSrc).toMatch(/if \(img\.ok\) pixabayFillRun\.noteImageNot429\(\)/)
    expect(jobSrc).not.toMatch(/if \(img\.status !== 429\) pixabayFillRun\.noteImageNot429\(\)/)
  })

  it('멈춘 회차는 더 기다리지도 요청하지도 않는다', async () => {
    const t = fakeClock()
    const run = new HealPhotoFillRun(t.clock, 10, 80)
    run.noteImage429()
    run.noteImage429()
    run.noteImage429()
    expect(await run.waitForImageDownload()).toBe(false)
    expect(t.sleeps).toEqual([])
  })

  it('작업 소스: 429는 slot-skip 로그 뒤 continue(보류 유지), stop_run일 때만 break', () => {
    const start = jobSrc.indexOf('pixabay-slot-skip-429')
    expect(start).toBeGreaterThan(0)
    const seg = jobSrc.slice(start - 200, start + 900)
    expect(seg).toContain("act === 'stop_run'")
    expect(seg).toContain('continue')
    expect(seg).not.toContain('noteHttpStatus(429)')
  })
})
