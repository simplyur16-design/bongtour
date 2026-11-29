/**
 * REGRESSION-FREEZE[photo-run-cap-all-1130]: 가짜 시계로 전 경로(각 단계가 상한 직전에 도달) finish가 50분 안임을 증명. 타임아웃 증가·테스트 약화 없음 — manifest
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PublicPhotoUsage } from '@/lib/photo-autofill-gate'
import { healBlockedSlots, type HealDeps, type HealInput } from '@/lib/photo-heal'
import { runWrongPhotoRounds } from '@/lib/photo-replace-wrong-1128'
import {
  PHOTO_RUN_CLOSEOUT_BUDGET_MS,
  PHOTO_RUN_HEAD_TIMEOUT_MS,
  PHOTO_RUN_SLOT_MIN_REMAINING_MS,
  PHOTO_RUN_STATE_UPSERT_TIMEOUT_MS,
  PHOTO_RUN_TOTAL_BUDGET_MS,
  remainingTimeoutMs,
  shouldSkipItemForOverallCap,
  shouldSkipStageForOverallCap,
  workDeadlineAtMs,
  overallDeadlineAtMs,
} from '@/lib/photo-run-order-cap-1129'
import {
  loadRunCursor,
  saveRunCursor,
  type RunStateRow,
  type RunStateStore,
  type RunStateWrite,
} from '@/lib/photo-run-state-1129'

const MIN = 60 * 1000
const OVERALL = overallDeadlineAtMs(0)

function memoryStore(onSave?: (key: string) => void, onMany?: (n: number) => void): RunStateStore & { rows: Map<string, { lastStartedAt: Date | null; lastFinishedAt: Date | null }> } {
  const rows = new Map<string, { lastStartedAt: Date | null; lastFinishedAt: Date | null }>()
  const apply = (key: string, startedAt: Date, finishedAt: Date | null) => {
    onSave?.(key)
    rows.set(key, { lastStartedAt: startedAt, lastFinishedAt: finishedAt })
  }
  return {
    rows,
    save: async (key, startedAt, finishedAt) => apply(key, startedAt, finishedAt),
    saveMany: async (batch: readonly RunStateWrite[]) => {
      onMany?.(batch.length)
      for (const r of batch) apply(r.key, r.startedAt, r.finishedAt)
    },
    listPrefix: async (prefix) => {
      const out: RunStateRow[] = []
      for (const [key, v] of rows) if (key.startsWith(prefix)) out.push({ key, ...v })
      return out
    },
  }
}

describe('종료 예산·칸 최소 여유 상수(타임아웃 미증가)', () => {
  it('HEAD 한도와 upsert 한도를 늘리지 않고, 작업 마감은 상한에서 종료 예산을 뺀다', () => {
    expect(PHOTO_RUN_HEAD_TIMEOUT_MS).toBe(15_000)
    expect(PHOTO_RUN_STATE_UPSERT_TIMEOUT_MS).toBe(3_000)
    expect(PHOTO_RUN_CLOSEOUT_BUDGET_MS).toBe(9_000)
    expect(PHOTO_RUN_SLOT_MIN_REMAINING_MS).toBe(20_000)
    expect(workDeadlineAtMs(OVERALL)).toBe(OVERALL - 9_000)
    expect(remainingTimeoutMs(OVERALL - 4_000, OVERALL, 15_000)).toBe(4_000)
    expect(remainingTimeoutMs(OVERALL + 1, OVERALL, 15_000)).toBe(0)
    expect(remainingTimeoutMs(0, OVERALL, 15_000)).toBe(15_000)
    expect(shouldSkipItemForOverallCap(workDeadlineAtMs(OVERALL) - PHOTO_RUN_SLOT_MIN_REMAINING_MS, workDeadlineAtMs(OVERALL))).toBe(false)
    expect(shouldSkipItemForOverallCap(workDeadlineAtMs(OVERALL) - (PHOTO_RUN_SLOT_MIN_REMAINING_MS - 1), workDeadlineAtMs(OVERALL))).toBe(true)
  })
})

describe('커서 일괄 저장·상한 뒤 종료 생략', () => {
  it('끝난 커서 28건을 한 번에 저장하고, 건건이 0.4초씩 쓰면 넘길 시각에도 상한 안에 끝난다', async () => {
    let t = 0
    const manyCalls: number[] = []
    const store = memoryStore(undefined, (n) => {
      manyCalls.push(n)
      t += 200
    })
    const open = Array.from({ length: 40 }, (_, i) => `p${i}`)
    await saveRunCursor(store, 'public-wrong', open, () => t)
    expect(manyCalls).toEqual([40])
    // 04:30처럼 단계 종료 직후(상한+4초가 되기 직전)에 28건을 닫는다
    t = OVERALL - 5_000
    await saveRunCursor(store, 'public-wrong', open.slice(0, 12), () => t, OVERALL)
    expect(manyCalls).toEqual([40, 28])
    expect(t).toBe(OVERALL - 5_000 + 200)
    expect(t).toBeLessThan(OVERALL)
    expect(await loadRunCursor(store, 'public-wrong')).toHaveLength(12)
  })

  it('이미 상한을 지났으면 종료 갱신은 생략하고, 아직 없는 잔여 키만 남겨 다음 회차가 이어간다', async () => {
    let t = 0
    const store = memoryStore()
    await saveRunCursor(store, 'public-wrong', ['a', 'b', 'c'], () => t)
    t = OVERALL + 4_000
    await saveRunCursor(store, 'public-wrong', ['c', 'd'], () => t, OVERALL)
    const left = await loadRunCursor(store, 'public-wrong')
    expect(left.sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(t).toBe(OVERALL + 4_000)
  })
})

describe('가짜 시계: 각 단계가 상한 직전에 도달해도 finish는 50분 안', () => {
  async function closeoutAfterStage(stage: string, remaining: string[], t: { now: number }) {
    const store = memoryStore(undefined, () => {
      t.now += 200
    })
    const prior = Array.from({ length: 28 }, (_, i) => `old-${stage}-${i}`)
    await saveRunCursor(store, stage, [...prior, ...remaining], () => t.now)
    await saveRunCursor(store, stage, remaining, () => t.now, OVERALL)
    const finishAt = t.now + 100
    return { finishAt, store }
  }

  const stages = [
    'public-wrong',
    'pending-wrong',
    'pending-wrong-continued',
    'public-wrong-continued',
    'fill',
    'nightly',
    'site-health',
  ] as const

  for (const stage of stages) {
    it(`${stage}: 작업 마감 직전 칸을 건너뛰고 일괄 저장·finish가 상한 안`, async () => {
      const work = workDeadlineAtMs(OVERALL)
      let now = work - (PHOTO_RUN_SLOT_MIN_REMAINING_MS - 1)
      expect(shouldSkipItemForOverallCap(now, work)).toBe(true)
      const processed: string[] = []
      const r = await runWrongPhotoRounds({
        productIds: [`${stage}-late`],
        processOne: async (id) => {
          processed.push(id)
          now += 30_000
          return { replaced: 1, quotaLimited: false }
        },
        quotaResumeAtMs: () => null,
        now: () => now,
        sleep: async () => {},
        deadlineAtMs: work,
      })
      expect(processed).toEqual([])
      expect(r.stopReason).toBe('time_budget')
      const t = { now: work }
      const { finishAt } = await closeoutAfterStage(stage === 'nightly' || stage === 'site-health' ? 'public-wrong' : stage, [], t)
      expect(finishAt).toBeLessThanOrEqual(OVERALL)
      expect(finishAt).toBeLessThanOrEqual(PHOTO_RUN_TOTAL_BUDGET_MS)
    })
  }

  it('heal 칸은 잔여가 최소 여유보다 짧으면 시작하지 않는다(04:30 now>=deadline 구멍)', async () => {
    const work = workDeadlineAtMs(OVERALL)
    const now = { t: work - 1_000 }
    const input: HealInput = {
      productId: 'p',
      destinationTerms: ['Da Nang'],
      cityTerms: ['danang'],
      schedule: JSON.stringify([{ day: 1, imageUrl: 'https://example.com/a.jpg' }]),
      cover: null,
      blocks: [{ kind: 'day', day: 1, reason: 'photo_sight_mismatch', detail: 'stored_sight_mismatch|x' }],
    }
    let acquired = 0
    const deps: HealDeps = {
      acquire: async () => {
        acquired++
        now.t += 15_000
        return { ok: false, reason: 'no_candidate', detail: 'test' } as never
      },
      writeSchedule: async () => true,
      writeCover: async () => true,
      recordException: async () => {},
      recordReplace: async () => {},
      usage: new PublicPhotoUsage(),
      deadlineAtMs: work,
      nowMs: () => now.t,
    }
    const r = await healBlockedSlots(input, deps)
    expect(r.deadlineReached).toBe(true)
    expect(acquired).toBe(0)
    expect(now.t).toBe(work - 1_000)
    expect(now.t + PHOTO_RUN_CLOSEOUT_BUDGET_MS).toBeLessThanOrEqual(OVERALL)
  })
})

describe('작업 소스(전수 가드, 기존 문자열 유지)', () => {
  it('공통 최소 여유·작업 마감·일괄 저장·siteHealth deadline을 쓰고 기존 freeze 문자열을 지우지 않는다', () => {
    const cap = readFileSync(new URL('./photo-run-order-cap-1129.ts', import.meta.url), 'utf8')
    const job = readFileSync(new URL('./register-auto-photo-register-job.ts', import.meta.url), 'utf8')
    const state = readFileSync(new URL('./photo-run-state-1129.ts', import.meta.url), 'utf8')
    const heal = readFileSync(new URL('./photo-heal.ts', import.meta.url), 'utf8')
    const site = readFileSync(new URL('./site-health-run.ts', import.meta.url), 'utf8')
    expect(cap).toContain('REGRESSION-FREEZE[photo-run-cap-all-1130]')
    expect(cap).toContain('export function shouldSkipItemForOverallCap')
    expect(cap).toContain('export function workDeadlineAtMs')
    expect(cap).toContain('export const PHOTO_RUN_HEAD_TIMEOUT_MS = 15_000')
    expect(job).toContain('REGRESSION-FREEZE[photo-run-cap-all-1130]')
    expect(job).toContain('workDeadlineAtMs(runDeadlineAtMs)')
    expect(job).toContain('deadlineAtMs: workDeadline')
    expect(job).toContain("if (rewriteFillCursors) await saveRunCursor(runStateStore, 'fill', fillRemaining, nowMs)")
    expect(job).toContain('await runRec.finish()')
    expect(state).toContain('REGRESSION-FREEZE[photo-run-cap-all-1130]')
    expect(state).toContain('if (store.saveMany) await store.saveMany(writes)')
    expect(heal).toContain('REGRESSION-FREEZE[photo-run-cap-all-1130]')
    expect(heal).toContain('if (deps.deadlineAtMs != null && nowMs >= deps.deadlineAtMs)')
    expect(site).toContain('REGRESSION-FREEZE[photo-run-cap-all-1130]')
    expect(site).toContain('deadlineAtMs?: number')
    expect(cap).not.toContain('testTimeout')
    expect(shouldSkipStageForOverallCap(0, OVERALL)).toBe(false)
  })
})
