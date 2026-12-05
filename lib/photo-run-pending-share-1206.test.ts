/**
 * 2026-12-06 b안(봉실장 01:29): 점검·공개 단계가 50분 한도를 다 쓰려 해도 등록대기 단계(틀린 칸·이어하기·빈칸 채움)가 매 회차 자기 시간을 받는다.
 * 12/06 00:30 회차 실측: site-health 5.5분 + 공개 19.7분 + 공개 이어하기 12.0분 → 등록대기 틀린 칸 8분에 1칸, 빈칸 채움은 시작하자마자 한도 소진(pending 365→366, 등록 0).
 * 가짜 시계·가짜 단계만 쓴다(운영 DB·네트워크 없음). 각 가짜 단계는 받은 마감까지 시간을 전부 쓴다(최악).
 * REGRESSION-FREEZE[photo-run-pending-share-1206]: 점검 3분 상한 + 공개 단계는 등록대기 보장 시간을 남기고 멈춘다 — manifest
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const MIN = 60_000
type StageCall = { startMs: number; deadlineAtMs: number; only?: readonly string[] }
const st = vi.hoisted(() => ({
  t: 0,
  rows: [] as unknown[],
  site: [] as Array<{ startMs: number; deadlineAtMs: number }>,
  pub: [] as Array<{ startMs: number; deadlineAtMs: number; only?: readonly string[] }>,
  pend: [] as Array<{ startMs: number; deadlineAtMs: number; only?: readonly string[] }>,
  fillPosts: [] as number[],
  heal: 0,
}))

vi.mock('@/lib/prisma', () => {
  const handler = (model: string, method: string, args: { where?: { registrationStatus?: { equals?: string } } } | undefined) => {
    if (model === 'product' && method === 'findMany') return args?.where?.registrationStatus?.equals === 'registered' ? [] : st.rows
    if (method === 'count') return 0
    if (method === 'updateMany') return { count: 0 }
    if (method.startsWith('findMany')) return []
    return null
  }
  return { prisma: new Proxy({}, { get: (_t, model: string) => new Proxy({}, { get: (_u, method: string) => async (args: never) => handler(model, method, args) }) }) }
})
vi.mock('@/lib/admin-secrets', () => ({ getAdminServiceBearerSecret: () => 'test-secret' }))
vi.mock('@/lib/register-pre-photo-queue-flags', () => ({ refreshRegisterPrePhotoQueueFlagsForProductId: async () => undefined }))
vi.mock('@/lib/site-health-run', () => ({
  runSiteHealthHourly: async (o: { deadlineAtMs: number }) => {
    st.site.push({ startMs: st.t, deadlineAtMs: o.deadlineAtMs })
    st.t = Math.max(st.t, o.deadlineAtMs) // 최악: 받은 마감까지 전부 쓴다
    return { totals: null, refillIds: [] }
  },
}))
vi.mock('@/lib/photo-gate-runner', () => {
  const stop = { scanned: 0, targetProducts: 0, targets: 0, replaced: 0, kept: 0, deferred: 0, rounds: 0, waitedMs: 0, stopReason: 'time_budget' }
  return {
    buildRegistrationPhotoInput: () => ({}),
    runPhotoHealForProduct: async () => {
      st.heal++
      return { heal: { replaced: [] }, exceptions: [] }
    },
    runPendingWrongPhotoReplaceLive: async (_p: unknown, _probe: unknown, o: { deadlineAtMs: number; onlyProductIds?: readonly string[] }) => {
      st.pend.push({ startMs: st.t, deadlineAtMs: o.deadlineAtMs, only: o.onlyProductIds })
      st.t = Math.max(st.t, o.deadlineAtMs)
      return { ...stop, remainingProductIds: ['pend-left'] }
    },
    runPublicWrongPhotoReplaceLive: async (_p: unknown, _probe: unknown, o: { deadlineAtMs: number; onlyProductIds?: readonly string[] }) => {
      st.pub.push({ startMs: st.t, deadlineAtMs: o.deadlineAtMs, only: o.onlyProductIds })
      st.t = Math.max(st.t, o.deadlineAtMs)
      return { ...stop, replaced: [], kept: [], remainingProductIds: ['pub-left'] }
    },
    runPublicPhotoNightlyAuditLive: async () => ({ scanned: 0, replaced: 0 }),
  }
})

import { runAutoPhotoRegisterJob } from '@/lib/register-auto-photo-register-job'
import { PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS, PENDING_WRONG_STAGE_BUDGET_MS, PHOTO_RUN_TOTAL_BUDGET_MS, FILL_STAGE_BUDGET_MS, autoPhotoFillStageBudgetMs } from '@/lib/photo-run-order-cap-1129'
import { SITE_HEALTH_STAGE_BUDGET_MS, pendingGuaranteedMs, publicContinuedCapAtMs, publicWrongCapAtMs, siteHealthDeadlineAtMs } from '@/lib/photo-run-pending-share-1206'
import type { RunStateStore } from '@/lib/photo-run-state-1129'

const START = Date.parse('2026-12-06T10:30:00+09:00')
/** 가짜 시계는 호출마다 1ms 흐른다(회차 시작 기록이 START+1) */
const TICK = 1_000
const day = (n: number, over: Record<string, unknown> = {}) => ({ day: n, title: `${n}일차 루브르 박물관 관람`, description: '루브르 박물관과 센 강 산책', routeText: '루브르 박물관 - 센 강', imageKeyword: 'Louvre Museum', imageUrl: `https://example.test/p${n}.jpg`, ...over })
const pendingRow = (i: number) => ({ id: `pend-${String(i).padStart(3, '0')}`, bgImageUrl: 'https://example.test/cover.jpg', schedule: JSON.stringify([day(1, { imageUrl: null })]), destination: '파리', title: '파리 5일', countryKey: 'FR', originSource: 'test', originCode: 'T' })

/** 저장소 커서가 이어지는 가짜 저장소(회차마다 새로 만든다) */
function store(): RunStateStore {
  return { save: async () => undefined, listPrefix: async () => [] }
}

async function runOnce(env: Record<string, string>, perFillCallMs: number) {
  st.t = START
  st.site = []
  st.pub = []
  st.pend = []
  st.fillPosts = []
  st.heal = 0
  const fetchImpl = (async () => {
    st.fillPosts.push(st.t)
    st.t += perFillCallMs // 상품 하나 채움에 걸리는 시간
    return new Response(JSON.stringify({ success: true, filled: 1 }), { status: 200 })
  }) as unknown as typeof fetch
  const result = await runAutoPhotoRegisterJob({ limit: 50, env, fetchImpl, gapMs: 0, siteHealth: true, runStateStore: store(), processRole: 'worker', clock: { now: () => (st.t += 1) } })
  return { result, endMs: st.t }
}

beforeEach(() => {
  st.rows = Array.from({ length: 50 }, (_, i) => pendingRow(i))
})

describe('시간 배분 함수(순수)', () => {
  it('점검은 최대 3분, 작업 마감이 더 가까우면 그것', () => {
    expect(SITE_HEALTH_STAGE_BUDGET_MS).toBe(3 * MIN)
    expect(siteHealthDeadlineAtMs(1_000, 10 * MIN)).toBe(1_000 + 3 * MIN)
    expect(siteHealthDeadlineAtMs(9 * MIN, 10 * MIN)).toBe(10 * MIN)
  })
  it('등록대기 보장 시간 = 틀린 칸 + 이어하기 + 채움 한도(기본 18분), 전체 50분 한도는 그대로', () => {
    expect(pendingGuaranteedMs(FILL_STAGE_BUDGET_MS)).toBe(PENDING_WRONG_STAGE_BUDGET_MS + PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS + FILL_STAGE_BUDGET_MS)
    expect(pendingGuaranteedMs(FILL_STAGE_BUDGET_MS)).toBe(18 * MIN)
    expect(PHOTO_RUN_TOTAL_BUDGET_MS).toBe(50 * MIN)
    expect(publicWrongCapAtMs(50 * MIN, FILL_STAGE_BUDGET_MS)).toBe(32 * MIN)
    expect(publicContinuedCapAtMs(50 * MIN, FILL_STAGE_BUDGET_MS)).toBe(45 * MIN)
    // env 로 채움 단계를 늘리면 공개 단계 마감도 그만큼 앞당겨진다
    expect(publicWrongCapAtMs(50 * MIN, autoPhotoFillStageBudgetMs({ BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN: '15' }))).toBe(22 * MIN)
  })
})

describe('가짜 시계 회차 — 점검·공개 단계가 한도를 다 쓰려 해도 등록대기 단계가 돈다', () => {
  it('worker 기본(FILL=1): 점검 ≤3분, 공개 틀린 칸은 32분 안에 멈추고 등록대기 틀린 칸 8분·이어하기 5분·빈칸 채움이 각자 자기 시간을 받는다', async () => {
    const { endMs } = await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1' }, 20_000)
    const at = (ms: number) => (ms - START) / MIN
    // 점검
    expect(st.site).toHaveLength(1)
    expect(st.site[0]!.deadlineAtMs - st.site[0]!.startMs).toBeLessThanOrEqual(3 * MIN)
    // 공개 틀린 칸: 회차 시작 +32분 이전 마감(등록대기 18분 보장)
    expect(st.pub[0]!.deadlineAtMs - START).toBeLessThanOrEqual(32 * MIN + TICK)
    // 등록대기 틀린 칸: 자기 한도 8분을 온전히 받는다
    expect(st.pend).toHaveLength(2)
    expect(st.pend[0]!.deadlineAtMs - st.pend[0]!.startMs).toBeGreaterThanOrEqual(PENDING_WRONG_STAGE_BUDGET_MS - 10)
    // 이어하기 5분
    expect(st.pend[1]!.only).toEqual(['pend-left'])
    expect(st.pend[1]!.deadlineAtMs - st.pend[1]!.startMs).toBeGreaterThanOrEqual(PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS - 10)
    // 공개 이어하기는 있어도 채움 단계 한도(5분)를 남기고 멈춘다
    const pubCont = st.pub.find((p) => p.only)!
    expect(pubCont.deadlineAtMs - START).toBeLessThanOrEqual(45 * MIN + TICK)
    // 빈칸 채움: 5분 안에 상품당 20초 → 최소 13개 이상 실제로 호출(원래 회차는 0개)
    expect(st.fillPosts.length).toBeGreaterThanOrEqual(13)
    expect(at(st.fillPosts[0]!)).toBeLessThan(45.5)
    // 04b 힐·등록 판정 경로도 돈다
    expect(st.heal).toBeGreaterThanOrEqual(13)
    // 전체 50분 한도는 그대로(마감 종료 예산 9초 포함)
    expect(endMs - START).toBeLessThanOrEqual(PHOTO_RUN_TOTAL_BUDGET_MS)
  })

  it('채움 단계 시간을 env(BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN=15)로 늘려도 전체 50분을 넘지 않고, 채움이 15분 몫을 받는다', async () => {
    const { endMs } = await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN: '15' }, 20_000)
    expect(st.pub[0]!.deadlineAtMs - START).toBeLessThanOrEqual(22 * MIN + TICK)
    expect(st.fillPosts.length).toBeGreaterThanOrEqual(40)
    expect(endMs - START).toBeLessThanOrEqual(PHOTO_RUN_TOTAL_BUDGET_MS)
  })

  it('명시적 FILL=0 worker 는 기존대로 단계를 건너뛴다(시간 배분 코드가 켜지지 않는다)', async () => {
    await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '0', BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 20_000)
    expect(st.pub).toHaveLength(0)
    expect(st.pend).toHaveLength(0)
    expect(st.site).toHaveLength(0)
  })
})
