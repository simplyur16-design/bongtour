/**
 * 속도 패치: 이미지 확인만 동시 6개, Pixabay는 기존 80회/분 순차 페이스를 유지.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HEAL_PIXABAY_PACE_PER_MINUTE } from '@/lib/heal-photo-fill-budget'
import {
  PROBE_STORED_IMAGE_CONCURRENCY,
  mapWithConcurrency,
} from '@/lib/photo-run-order-cap-1129'

describe('이미지 확인 동시성', () => {
  it('기본 동시성은 6이고, 한 번에 6개를 넘기지 않는다', async () => {
    expect(PROBE_STORED_IMAGE_CONCURRENCY).toBe(6)
    let inflight = 0
    let maxInflight = 0
    const items = Array.from({ length: 13 }, (_, i) => i)
    const started: number[][] = []
    await mapWithConcurrency(items, async (n) => {
      inflight++
      maxInflight = Math.max(maxInflight, inflight)
      started.push([n, inflight])
      await new Promise((r) => setTimeout(r, 20))
      inflight--
      return n
    })
    expect(maxInflight).toBe(6)
    expect(started.filter(([, inf]) => inf === 6).length).toBeGreaterThan(0)
  })
})

describe('작업 소스: Pixabay 페이스는 동시 확인과 분리', () => {
  it('searchPixabayCandidates는 슬롯 루프에서 하나씩, waitForNextCall 뒤에만 호출한다', () => {
    const job = readFileSync(new URL('./register-auto-photo-register-job.ts', import.meta.url), 'utf8')
    expect(HEAL_PIXABAY_PACE_PER_MINUTE).toBe(80)
    expect(job).toContain('new HealPhotoFillRun(')
    expect(job).toContain('if (!(await pixabayFillRun.waitForNextCall())) break')
    expect(job).toContain('await searchPixabayCandidates(attempt.q, 10)')
    expect(job).toContain('p._count.itineraryDays > 0')
    expect(job).toContain('await probeManyInto(probes,')
    expect(job).toContain('shouldSkipStageForOverallCap(nowMs(), loopDeadlineAtMs)')

    const pixabayStart = job.indexOf('for (const slot of stillOpen)')
    expect(pixabayStart).toBeGreaterThan(0)
    const pixabayBlock = job.slice(pixabayStart, job.indexOf('if (filled > 0)', pixabayStart))
    expect(pixabayBlock).toContain('await pixabayFillRun.waitForNextCall()')
    expect(pixabayBlock).toContain('await searchPixabayCandidates')
    // 검색어가 칸마다 최대 2개여도 호출 직전마다 페이스(waitForNextCall)를 먼저 기다린다.
    expect(pixabayBlock.indexOf('await pixabayFillRun.waitForNextCall()')).toBeLessThan(pixabayBlock.indexOf('await searchPixabayCandidates'))
    expect(pixabayBlock).not.toContain('Promise.all')
    expect(pixabayBlock).not.toContain('mapWithConcurrency')
    expect(pixabayBlock).not.toContain('probeManyInto')

    const probeFn = job.slice(job.indexOf('async function probeManyInto'), job.indexOf('export async function runAutoPhotoRegisterJob'))
    expect(probeFn).toContain('probeStoredImage')
    expect(probeFn).not.toContain('searchPixabayCandidates')
    expect(probeFn).not.toContain('pixabayFillRun')
  })
})
