import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import {
  REHOST_RESULT_ERROR_KEY,
  REHOST_RESULT_OK_KEY,
  REHOST_RUN_STATE_KEY,
  tickRehostImagesCron,
} from '@/lib/instrumentation-rehost-images-cron'

const prodEnv = { NODE_ENV: 'production', DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db' } as unknown as NodeJS.ProcessEnv

describe('03:30 재호스팅 — 같은 프로세스에서 러너 직접 실행 + DB 회차 기록 (rehost-in-process-1205)', () => {
  it('러너를 apply 로 부르고 시작·정상 종료 시각을 남긴다', async () => {
    const saved: Array<[string, Date, Date | null]> = []
    const runner = vi.fn(async () => ({ scanned: 5, changed: 2, failed: 0, elapsedMs: 1000 }))
    let t = 0
    const r = await tickRehostImagesCron({
      env: prodEnv,
      runner,
      now: () => new Date(Date.UTC(2026, 11, 5, 18, 30, t++)),
      saveState: async (k, s, f) => {
        saved.push([k, s, f])
      },
    })
    expect(r).toBe('ok')
    expect(runner).toHaveBeenCalledWith({ apply: true, pageSize: 200, concurrency: 1 })
    expect(saved.map((x) => x[0])).toEqual([REHOST_RUN_STATE_KEY, REHOST_RESULT_OK_KEY, REHOST_RUN_STATE_KEY])
    expect(saved[0]![2]).toBeNull()
    expect(saved[2]![2]).not.toBeNull()
  })

  it('러너 예외는 error 행으로 남기고 cron 을 죽이지 않는다', async () => {
    const saved: string[] = []
    const r = await tickRehostImagesCron({
      env: prodEnv,
      runner: async () => {
        throw new Error('Object Storage(NCLOUD_*)가 설정되지 않았습니다.')
      },
      saveState: async (k) => {
        saved.push(k)
      },
    })
    expect(r).toBe('error')
    expect(saved).toEqual([REHOST_RUN_STATE_KEY, REHOST_RESULT_ERROR_KEY, REHOST_RUN_STATE_KEY])
  })

  it('dry-run env 면 apply=false, 운영이 아니면 돌지 않는다', async () => {
    const runner = vi.fn(async () => ({ scanned: 0, changed: 0, failed: 0, elapsedMs: 0 }))
    await tickRehostImagesCron({ env: { ...prodEnv, REHOST_IMAGES_CRON_DRY_RUN: '1' } as never, runner, saveState: async () => {} })
    expect(runner).toHaveBeenCalledWith({ apply: false, pageSize: 200, concurrency: 1 })
    const r = await tickRehostImagesCron({ env: { NODE_ENV: 'development' } as never, runner, saveState: async () => {} })
    expect(r).toBe('skipped')
    expect(runner).toHaveBeenCalledTimes(1)
  })

  it('기록 저장이 실패해도 재호스팅은 진행된다', async () => {
    const runner = vi.fn(async () => ({ scanned: 1, changed: 1, failed: 0, elapsedMs: 10 }))
    const r = await tickRehostImagesCron({
      env: prodEnv,
      runner,
      saveState: async () => {
        throw new Error('db down')
      },
    })
    expect(r).toBe('ok')
    expect(runner).toHaveBeenCalledTimes(1)
  })

  it('자식 프로세스(npx tsx) 실행 경로가 없다', () => {
    const src = fs.readFileSync('lib/instrumentation-rehost-images-cron.ts', 'utf8')
    expect(src).not.toMatch(/child_process|spawn\(/)
    expect(src).toContain("import('@/lib/rehost-all-external-cdn-runner')")
  })
})
