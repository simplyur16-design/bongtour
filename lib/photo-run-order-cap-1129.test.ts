/**
 * REGRESSION-FREEZE[photo-run-order-cap-1129]
 * REGRESSION-FREEZE[photo-run-cap-fix-1129]: 상한 뒤 fill 미진입·열린 커서 재저장 없음·항목 단위 상한·50분 내 종료 — manifest
 * 공개 잔여를 빈칸 채움 앞, 단계·회차 한도, 커서 이어가기, 대표 14·B8·C15 우선 처리
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { runWrongPhotoRounds } from '@/lib/photo-replace-wrong-1128'
import {
  AUTO_PHOTO_FILL_STAGE_MIN_ENV,
  FILL_STAGE_BUDGET_MAX_MIN,
  FILL_STAGE_BUDGET_MS,
  autoPhotoFillStageBudgetMs,
  PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS,
  PENDING_WRONG_STAGE_BUDGET_MS,
  PHOTO_RUN_TOTAL_BUDGET_MS,
  PUBLIC_WRONG_CONTINUED_STAGE_BUDGET_MS,
  PUBLIC_WRONG_STAGE_BUDGET_MS,
  clipDeadlineAtMs,
  isPriorityPublicWrong,
  overallDeadlineAtMs,
  PHOTO_RUN_STAGE_MIN_REMAINING_MS,
  prioritizePublicWrongIds,
  shouldRewriteFillCursorsOnCapSkip,
  shouldSkipStageForOverallCap,
} from '@/lib/photo-run-order-cap-1129'
import {
  loadRunCursor,
  saveRunCursor,
  type RunStateRow,
  type RunStateStore,
} from '@/lib/photo-run-state-1129'
import { SOURCE_META_MISMATCH_DETAIL, STORED_SIGHT_MISMATCH_DETAIL, type RegistrationPhotoBlock } from '@/lib/register-photo-registration-gate'

const MIN = 60 * 1000

function memoryStore(): RunStateStore {
  const rows = new Map<string, { lastStartedAt: Date | null; lastFinishedAt: Date | null }>()
  return {
    save: async (key, startedAt, finishedAt) => {
      rows.set(key, { lastStartedAt: startedAt, lastFinishedAt: finishedAt })
    },
    listPrefix: async (prefix) => {
      const out: RunStateRow[] = []
      for (const [key, v] of rows) if (key.startsWith(prefix)) out.push({ key, ...v })
      return out
    },
  }
}

describe('한도', () => {
  it('회차 전체 상한은 50분(다음 :30 틱까지 10분 여유)', () => {
    expect(PHOTO_RUN_TOTAL_BUDGET_MS).toBe(50 * MIN)
    expect(overallDeadlineAtMs(1_000)).toBe(1_000 + 50 * MIN)
    const sum =
      PUBLIC_WRONG_STAGE_BUDGET_MS +
      PENDING_WRONG_STAGE_BUDGET_MS +
      PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS +
      PUBLIC_WRONG_CONTINUED_STAGE_BUDGET_MS +
      FILL_STAGE_BUDGET_MS
    expect(sum).toBeLessThanOrEqual(PHOTO_RUN_TOTAL_BUDGET_MS)
  })

  it('단계 한도는 회차 잔여를 넘지 않게 자른다(타임아웃을 늘리지 않음)', () => {
    const runStart = 0
    const overall = overallDeadlineAtMs(runStart)
    expect(clipDeadlineAtMs(0, PUBLIC_WRONG_STAGE_BUDGET_MS, overall)).toBe(PUBLIC_WRONG_STAGE_BUDGET_MS)
    expect(clipDeadlineAtMs(45 * MIN, PUBLIC_WRONG_CONTINUED_STAGE_BUDGET_MS, overall)).toBe(50 * MIN)
    expect(clipDeadlineAtMs(50 * MIN, FILL_STAGE_BUDGET_MS, overall)).toBe(50 * MIN)
  })
})

describe('우선 대상·이어가기 순서', () => {
  it('Wikimedia·확정 불일치·출처 메타 불일치를 우선으로 본다', () => {
    const banned: RegistrationPhotoBlock = { kind: 'cover', reason: 'photo_banned_source', day: null, detail: 'wikimedia' }
    const sight: RegistrationPhotoBlock = { kind: 'day', reason: 'photo_sight_mismatch', day: 1, detail: `${STORED_SIGHT_MISMATCH_DETAIL}|x` }
    const meta: RegistrationPhotoBlock = { kind: 'day', reason: 'photo_sight_mismatch', day: 2, detail: `${SOURCE_META_MISMATCH_DETAIL}|y` }
    const other: RegistrationPhotoBlock = { kind: 'day', reason: 'photo_in_product_duplicate', day: 3, detail: 'x' }
    expect(isPriorityPublicWrong('p', [banned])).toBe(true)
    expect(isPriorityPublicWrong('p', [sight])).toBe(true)
    expect(isPriorityPublicWrong('p', [meta])).toBe(true)
    expect(isPriorityPublicWrong('p', [other])).toBe(false)
  })

  it('이어갈 id 를 맨 앞, 그다음 우선 대상, 나머지는 기존 순서', () => {
    const covers = Array.from({ length: 14 }, (_, i) => `cover-${String(i + 1).padStart(2, '0')}`)
    const b8 = Array.from({ length: 8 }, (_, i) => `b-${String(i + 1).padStart(2, '0')}`)
    const c15 = Array.from({ length: 15 }, (_, i) => `c-${String(i + 1).padStart(2, '0')}`)
    const others = Array.from({ length: 20 }, (_, i) => `o-${String(i + 1).padStart(2, '0')}`)
    const ids = [...others.slice(0, 10), ...covers, ...others.slice(10), ...b8, ...c15]
    const pri = new Set([...covers, ...b8, ...c15])
    const ordered = prioritizePublicWrongIds(ids, (id) => pri.has(id), ['o-20', 'cover-01'])
    expect(ordered.slice(0, 2)).toEqual(['o-20', 'cover-01'])
    const afterResume = ordered.slice(2, 2 + 14 + 8 + 15 - 1)
    expect(afterResume).toEqual([...covers.slice(1), ...b8, ...c15])
    expect(new Set(ordered).size).toBe(ids.length)
  })
})

describe('가짜 시계: 대표 14·B8·C15 는 공개 단계 한도 안에 모두 처리', () => {
  it('상품당 30초, 공개 20분 한도에서 우선 37개를 남기지 않는다', async () => {
    const covers = Array.from({ length: 14 }, (_, i) => `cover-${String(i + 1).padStart(2, '0')}`)
    const b8 = Array.from({ length: 8 }, (_, i) => `b-${String(i + 1).padStart(2, '0')}`)
    const c15 = Array.from({ length: 15 }, (_, i) => `c-${String(i + 1).padStart(2, '0')}`)
    const others = Array.from({ length: 80 }, (_, i) => `o-${String(i + 1).padStart(3, '0')}`)
    const pri = new Set([...covers, ...b8, ...c15])
    const ids = prioritizePublicWrongIds([...others, ...covers, ...b8, ...c15], (id) => pri.has(id))
    expect(ids.slice(0, 37)).toEqual([...covers, ...b8, ...c15])
    let t = 0
    const processed: string[] = []
    const deadline = clipDeadlineAtMs(0, PUBLIC_WRONG_STAGE_BUDGET_MS, overallDeadlineAtMs(0))
    const r = await runWrongPhotoRounds({
      productIds: ids,
      processOne: async (id) => {
        processed.push(id)
        t += 30_000
        return { replaced: 1, quotaLimited: false }
      },
      quotaResumeAtMs: () => null,
      now: () => t,
      sleep: async () => {},
      deadlineAtMs: deadline,
    })
    expect(deadline).toBe(20 * MIN)
    expect(processed.slice(0, 37)).toEqual([...covers, ...b8, ...c15])
    expect(covers.every((id) => processed.includes(id))).toBe(true)
    expect(b8.every((id) => processed.includes(id))).toBe(true)
    expect(c15.every((id) => processed.includes(id))).toBe(true)
    expect(r.remaining.some((id) => pri.has(id))).toBe(false)
    expect(r.stopReason).toBe('time_budget')
    expect(processed.length).toBeLessThan(ids.length)
  })
})

describe('커서(기존 ScraperSupplierState 행, 스키마 변경 없음)', () => {
  it('남은 id 를 저장하고 다음 회차에 그대로 읽는다. 빠진 id 는 삭제하지 않고 종료 시각만 넣는다', async () => {
    const store = memoryStore()
    const now = { t: 1_000 }
    await saveRunCursor(store, 'public-wrong', ['cover-01', 'b-01'], () => now.t)
    expect(await loadRunCursor(store, 'public-wrong')).toEqual(['cover-01', 'b-01'])
    now.t = 2_000
    await saveRunCursor(store, 'public-wrong', ['b-01'], () => now.t)
    expect(await loadRunCursor(store, 'public-wrong')).toEqual(['b-01'])
    const rows = await store.listPrefix!('photo-autofill:cursor:public-wrong:')
    const finished = rows.find((r) => r.key.endsWith(':cover-01'))
    expect(finished?.lastFinishedAt).toEqual(new Date(2_000))
    expect(rows.find((r) => r.key.endsWith(':b-01'))?.lastFinishedAt).toBeNull()
  })

  it('이미 열린 잔여 커서는 다시 쓰지 않고, 끝난 id 만 종료한다', async () => {
    const rows = new Map<string, { lastStartedAt: Date | null; lastFinishedAt: Date | null }>()
    const saved: string[] = []
    const store: RunStateStore = {
      save: async (key, startedAt, finishedAt) => {
        saved.push(key)
        rows.set(key, { lastStartedAt: startedAt, lastFinishedAt: finishedAt })
      },
      listPrefix: async (prefix) => {
        const out: RunStateRow[] = []
        for (const [key, v] of rows) if (key.startsWith(prefix)) out.push({ key, ...v })
        return out
      },
    }
    const remaining = Array.from({ length: 191 }, (_, i) => `p${i}`)
    await saveRunCursor(store, 'fill', remaining, () => 1_000)
    expect(saved).toHaveLength(191)
    const firstOpenStarted = rows.get('photo-autofill:cursor:fill:p0')?.lastStartedAt
    saved.length = 0
    const keep = remaining.slice(0, 140)
    await saveRunCursor(store, 'fill', keep, () => 50 * MIN)
    expect(saved).toHaveLength(51)
    expect(saved.every((k) => !keep.includes(k.slice('photo-autofill:cursor:fill:'.length)))).toBe(true)
    expect(rows.get('photo-autofill:cursor:fill:p0')?.lastStartedAt).toEqual(firstOpenStarted)
    expect(rows.get('photo-autofill:cursor:fill:p0')?.lastFinishedAt).toBeNull()
    expect(await loadRunCursor(store, 'fill')).toHaveLength(140)
  })
})


describe('가짜 시계: 회차 상한·단계 최소 잔여', () => {
  it('상한이 지났거나 잔여가 최소치보다 적으면 단계를 건너뛴다', () => {
    const overall = overallDeadlineAtMs(0)
    expect(shouldSkipStageForOverallCap(0, overall)).toBe(false)
    expect(shouldSkipStageForOverallCap(overall, overall)).toBe(true)
    expect(shouldSkipStageForOverallCap(overall + 1, overall)).toBe(true)
    expect(shouldSkipStageForOverallCap(overall - (PHOTO_RUN_STAGE_MIN_REMAINING_MS - 1), overall)).toBe(true)
    expect(shouldSkipStageForOverallCap(overall - PHOTO_RUN_STAGE_MIN_REMAINING_MS, overall)).toBe(false)
    let t = 0
    const clock = { now: () => t }
    t = 50 * MIN
    expect(shouldSkipStageForOverallCap(clock.now(), overallDeadlineAtMs(0))).toBe(true)
    t = 49 * MIN
    expect(shouldSkipStageForOverallCap(clock.now(), overallDeadlineAtMs(0))).toBe(false)
  })

  it('상한으로 fill 을 건너뛰면 기존 커서를 다시 쓰지 않는다', () => {
    expect(shouldRewriteFillCursorsOnCapSkip(191, 50)).toBe(false)
    expect(shouldRewriteFillCursorsOnCapSkip(0, 50)).toBe(false)
  })

  it('상한 뒤에도 열린 커서가 많아도 재저장이 없어 종료 시각이 50분을 넘지 않는다', async () => {
    let t = 0
    const saves: number[] = []
    const rows = new Map<string, { lastStartedAt: Date | null; lastFinishedAt: Date | null }>()
    const store: RunStateStore = {
      save: async (key, startedAt, finishedAt) => {
        saves.push(t)
        rows.set(key, { lastStartedAt: startedAt, lastFinishedAt: finishedAt })
        t += 500
      },
      listPrefix: async (prefix) => {
        const out: RunStateRow[] = []
        for (const [key, v] of rows) if (key.startsWith(prefix)) out.push({ key, ...v })
        return out
      },
    }
    const ids = Array.from({ length: 191 }, (_, i) => `f${i}`)
    await saveRunCursor(store, 'fill', ids, () => t)
    t = 50 * MIN
    const capSaves = saves.length
    if (shouldRewriteFillCursorsOnCapSkip(ids.length, 10)) {
      await saveRunCursor(store, 'fill', ids, () => t)
    }
    expect(saves.length).toBe(capSaves)
    expect(t).toBe(50 * MIN)
    expect(t).toBe(overallDeadlineAtMs(0))
    const processed: string[] = []
    const r = await runWrongPhotoRounds({
      productIds: ['late-1', 'late-2'],
      processOne: async (id) => {
        processed.push(id)
        t += 60_000
        return { replaced: 1, quotaLimited: false }
      },
      quotaResumeAtMs: () => null,
      now: () => t,
      sleep: async () => {},
      deadlineAtMs: overallDeadlineAtMs(0),
    })
    expect(processed).toEqual([])
    expect(r.stopReason).toBe('time_budget')
    expect(r.remaining).toEqual(['late-1', 'late-2'])
    expect(t).toBe(50 * MIN)
  })
})

describe('작업 소스', () => {
  it('공개 이어서 처리가 빈칸 채움보다 앞이고, 단계·회차 한도와 커서를 쓴다', () => {
    const job = readFileSync(new URL('./register-auto-photo-register-job.ts', import.meta.url), 'utf8')
    const cap = readFileSync(new URL('./photo-run-order-cap-1129.ts', import.meta.url), 'utf8')
    expect(cap).toContain('REGRESSION-FREEZE[photo-run-order-cap-1129]')
    expect(job).toContain('REGRESSION-FREEZE[photo-run-order-cap-1129]')
    const fillLoop = job.indexOf('await processPendingRows(')
    const pubCont = job.indexOf("kind: 'photo-replace-wrong-continued'")
    const pendCont = job.indexOf("kind: 'photo-replace-wrong-pending-continued'")
    expect(pubCont).toBeGreaterThan(0)
    expect(pendCont).toBeGreaterThan(0)
    expect(pubCont).toBeLessThan(fillLoop)
    expect(pendCont).toBeLessThan(fillLoop)
    expect(job).toContain('overallDeadlineAtMs(runStartedAtMs)')
    expect(job).toContain('clipDeadlineAtMs(publicStartedAtMs, PUBLIC_WRONG_STAGE_BUDGET_MS, runDeadlineAtMs)')
    expect(job).toContain('clipDeadlineAtMs(pendingStartedAtMs, PENDING_WRONG_STAGE_BUDGET_MS, runDeadlineAtMs)')
    expect(job).toContain('clipDeadlineAtMs(pendingContinuedStartedAtMs, PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS, runDeadlineAtMs)')
    expect(job).toContain('clipDeadlineAtMs(publicContinuedStartedAtMs, PUBLIC_WRONG_CONTINUED_STAGE_BUDGET_MS, runDeadlineAtMs)')
    expect(job).toContain('const FILL_STAGE_BUDGET_MS = autoPhotoFillStageBudgetMs(env)')
    expect(job).toContain('clipDeadlineAtMs(fillStartedAtMs, FILL_STAGE_BUDGET_MS, runDeadlineAtMs)')
    expect(job).toContain("loadRunCursor(runStateStore, 'public-wrong')")
    expect(job).toContain("saveRunCursor(runStateStore, 'public-wrong'")
    expect(job).toContain("loadRunCursor(runStateStore, 'fill')")
    expect(job).toContain('opts?.clock?.now')
    expect(job).toContain('shouldSkipStageForOverallCap(publicStartedAtMs, runDeadlineAtMs)')
    expect(job).toContain('shouldSkipStageForOverallCap(pendingStartedAtMs, runDeadlineAtMs)')
    expect(job).toContain('shouldSkipStageForOverallCap(pendingContinuedStartedAtMs, runDeadlineAtMs)')
    expect(job).toContain('shouldSkipStageForOverallCap(publicContinuedStartedAtMs, runDeadlineAtMs)')
    expect(job).toContain('shouldSkipStageForOverallCap(fillGateAtMs, runDeadlineAtMs)')
    expect(job).toContain('shouldSkipStageForOverallCap(fillStartedAtMs, runDeadlineAtMs)')
    expect(job).toContain('shouldRewriteFillCursorsOnCapSkip(fillResume.length, queue.length)')
    expect(job).toContain("if (rewriteFillCursors) await saveRunCursor(runStateStore, 'fill', fillRemaining, nowMs)")
    expect(job).toContain('shouldSkipStageForOverallCap(nowMs(), loopDeadlineAtMs)') // 행 처리 루프(등록대기·공개 채움 공통)의 마감 검사
    expect(job).toContain('await processPublicFillRows(queue, fillDeadlineAtMs,') // 공개 채움 마감은 꺼진 단계에서도 기존 값 그대로
    expect(job).toContain('REGRESSION-FREEZE[photo-run-cap-fix-1129]')
    expect(job).toContain('} finally {')
    expect(job).toContain('await runRec.finish()')
    expect(job).not.toContain('testTimeout')
    const cron = readFileSync(new URL('./instrumentation-register-pre-photo-self-heal-cron.ts', import.meta.url), 'utf8')
    expect(cron).toContain('if (healOnlyTickRunning || autoPhotoTickRunning) return')
  })
})

describe('채움 단계 예산 env', () => {
  const MIN = 60 * 1000
  it('env가 없거나 비정상이면 기본 5분(FILL_STAGE_BUDGET_MS)을 유지한다', () => {
    expect(FILL_STAGE_BUDGET_MS).toBe(5 * MIN)
    expect(autoPhotoFillStageBudgetMs()).toBe(FILL_STAGE_BUDGET_MS)
    expect(autoPhotoFillStageBudgetMs({})).toBe(FILL_STAGE_BUDGET_MS)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: undefined })).toBe(FILL_STAGE_BUDGET_MS)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: '' })).toBe(FILL_STAGE_BUDGET_MS)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: '  ' })).toBe(FILL_STAGE_BUDGET_MS)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: 'nope' })).toBe(FILL_STAGE_BUDGET_MS)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: '0' })).toBe(FILL_STAGE_BUDGET_MS)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: '-5' })).toBe(FILL_STAGE_BUDGET_MS)
  })

  it('분 단위 값을 쓰되 1~40분으로 클램프한다', () => {
    expect(FILL_STAGE_BUDGET_MAX_MIN).toBe(40)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: '1' })).toBe(1 * MIN)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: '20' })).toBe(20 * MIN)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: '40' })).toBe(40 * MIN)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: '41' })).toBe(40 * MIN)
    expect(autoPhotoFillStageBudgetMs({ [AUTO_PHOTO_FILL_STAGE_MIN_ENV]: '999' })).toBe(40 * MIN)
  })
})
