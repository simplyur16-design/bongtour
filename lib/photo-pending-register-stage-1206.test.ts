/**
 * 2026-12-06 사장님 10:42 "공개상품이 등록과정에 왜 확인되어야하는데?", 10:43 "공개상품은 사진도 완료된거잖아"(봉실장 10:44 전달):
 * 사진·등록 작업(register-auto-photo-register-job)은 공개 상품을 처리하지 않는다(점검·공개 틀린 칸 교체·공개 빈 칸 채움·공개 resume·야간 공개 점검 호출 0회).
 * 12/06 09:30 회차는 공개 단계가 시간을 먼저 쓰고 등록 판정이 공개 채움 루프 뒤에 있어 등록대기 판정 0건(autoRegisterCheckedAt 12/05 14:38 UTC 이후 0건)·등록 0이었다.
 * 이제 등록대기 단계(틀린 칸 교체 → 사진 채움·힐·검사·판정·기록)가 회차 시간 전부를 쓴다. 가짜 시계·가짜 DB·가짜 단계만 쓴다(운영 DB·네트워크 없음).
 * REGRESSION-FREEZE[photo-pending-register-stage-1206]: 등록대기 처리 단계 + 재현 테스트 — manifest
 * REGRESSION-FREEZE[photo-job-public-off-1206]: 이 작업에서 공개 호출 0회 — manifest
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const MIN = 60_000
const st = vi.hoisted(() => ({
  t: 0,
  pendRows: [] as unknown[],
  pubRows: [] as Array<{ id: string }>,
  posts: [] as Array<{ id: string; at: number }>,
  healIds: 0,
  healOrder: [] as string[],
  checked: [] as string[],
  publicCalls: 0,
  publicQueries: 0,
  stageNames: [] as string[],
}))

vi.mock('@/lib/prisma', () => {
  const product = (id: string) => {
    const r = (st.pendRows as Array<{ id: string }>).find((x) => x.id === id) as Record<string, unknown> | undefined
    return r ? { registrationStatus: 'pending', listingKind: null, productType: null, sportsThemeTag: [], rawMeta: null, primaryDestination: '파리', destinationRaw: '파리', duration: '5일', slug: id, registerPhotosReady: false, hasBookableDepartures: true, bgImageSource: 'pixabay', bgImageIsGenerated: false, departures: [], _count: { departures: 3, itineraryDays: 5 }, country: '프랑스', ...r } : null
  }
  const handler = (model: string, method: string, args: { where?: { id?: string; registrationStatus?: { equals?: string } }; data?: Record<string, unknown> } | undefined) => {
    if (model === 'product' && method === 'findMany') {
      if (args?.where?.registrationStatus?.equals === 'registered') st.publicQueries++
      return args?.where?.registrationStatus?.equals === 'registered' ? st.pubRows : st.pendRows
    }
    if (model === 'product' && method === 'findUnique') return product(String(args?.where?.id ?? ''))
    if (model === 'product' && method === 'updateMany') {
      if (args?.data && 'autoRegisterCheckedAt' in args.data && args.where?.id) st.checked.push(args.where.id)
      return { count: 1 }
    }
    if (method === 'count') return 1
    if (method === 'updateMany') return { count: 0 }
    if (method.startsWith('findMany')) return []
    return null
  }
  return { prisma: new Proxy({}, { get: (_t, model: string) => new Proxy({}, { get: (_u, method: string) => async (args: never) => handler(model, method, args) }) }) }
})
vi.mock('@/lib/register-region-consistency', async (orig) => ({ ...(await orig<typeof import('@/lib/register-region-consistency')>()), evaluateRegionConsistencyForProduct: async () => null }))
vi.mock('@/lib/register-publish-facts', () => ({ loadRegisterPublishFacts: async () => ({ futureDepartureCount: 3 }) }))
vi.mock('@/lib/heal-rollback-dir', () => ({ storeHealRollbackSnapshot: async () => ({ rawMeta: null }) }))
vi.mock('@/lib/heal-refetch-supplier-flights', () => ({ refetchSupplierFlightStructured: async () => null }))
vi.mock('@/lib/admin-secrets', () => ({ getAdminServiceBearerSecret: () => 'test-secret' }))
vi.mock('@/lib/register-pre-photo-queue-flags', () => ({ refreshRegisterPrePhotoQueueFlagsForProductId: async () => undefined }))
vi.mock('@/lib/site-health-run', () => ({
  runSiteHealthHourly: async () => {
    st.publicCalls++
    return { totals: null, refillIds: st.pubRows.map((r) => r.id) }
  },
}))
vi.mock('@/lib/photo-gate-runner', () => {
  const stop = { scanned: 0, targetProducts: 0, targets: 0, replaced: 0, kept: 0, deferred: 0, rounds: 0, waitedMs: 0, stopReason: 'done', remainingProductIds: [] as string[] }
  return {
    buildRegistrationPhotoInput: () => ({}),
    runPhotoHealForProduct: async (_p: unknown, id: string) => {
      st.healIds++
      st.healOrder.push(id)
      return { heal: { replaced: [] }, exceptions: [] }
    },
    runPendingWrongPhotoReplaceLive: async () => ({ ...stop }),
    runPublicWrongPhotoReplaceLive: async () => {
      st.publicCalls++
      return { ...stop, replaced: [], kept: [] }
    },
    runPublicPhotoNightlyAuditLive: async () => {
      st.publicCalls++
      return { scanned: 0, replaced: 0 }
    },
  }
})

import { runAutoPhotoRegisterJob } from '@/lib/register-auto-photo-register-job'
import { orderPendingQuickFirst } from '@/lib/photo-pending-register-order-1206'
import type { RunStateStore } from '@/lib/photo-run-state-1129'

const START = Date.parse('2026-12-06T10:30:00+09:00')
const day = (n: number, over: Record<string, unknown> = {}) => ({ day: n, title: `${n}일차 루브르 박물관 관람`, description: '루브르 박물관과 센 강 산책', routeText: '루브르 박물관 - 센 강', imageKeyword: 'Louvre Museum', imageUrl: `https://example.test/p${n}.jpg`, ...over })
const row = (id: string) => ({ id, bgImageUrl: 'https://example.test/cover.jpg', schedule: JSON.stringify([day(1, { imageUrl: null })]), destination: '파리', title: '파리 5일', countryKey: 'FR', originSource: 'test', originCode: 'T' })
const store = (): RunStateStore => ({ save: async (key: string) => { if (key.includes(':stage:')) st.stageNames.push(key) }, listPrefix: async () => [] })

async function runOnce(env: Record<string, string>, perFillCallMs: number) {
  st.t = START
  st.posts = []
  st.healIds = 0
  st.healOrder = []
  st.checked = []
  st.stageNames = []
  st.publicCalls = 0
  st.publicQueries = 0
  const fetchImpl = (async (_u: string, init?: { body?: string }) => {
    if (!String(_u).includes('/api/travel/process-images')) {
      st.t += 200 // 사진 측정(HEAD) 등
      return new Response('', { status: 200 })
    }
    const id = String((JSON.parse(String(init?.body ?? '{}')) as { productId?: string }).productId ?? '')
    st.posts.push({ id, at: st.t })
    st.t += perFillCallMs
    return new Response(JSON.stringify({ success: true, filled: 1 }), { status: 200 })
  }) as unknown as typeof fetch
  return await runAutoPhotoRegisterJob({ limit: 50, env, fetchImpl, gapMs: 0, siteHealth: true, runStateStore: store(), processRole: 'worker', clock: { now: () => (st.t += 1) } })
}

beforeEach(() => {
  st.pendRows = Array.from({ length: 50 }, (_, i) => row(`pend-${String(i).padStart(3, '0')}`))
  st.pubRows = Array.from({ length: 150 }, (_, i) => ({ ...row(`pub-${String(i).padStart(3, '0')}`) }))
})

describe('순수 함수', () => {
  it('12-11 ①: 빠른 행과 채움 필요 행을 번갈아 둔다(빠른 행부터, 각각 기존 순서) — 채움 필요 행이 맨 뒤로 밀려 굶지 않는다', () => {
    const q = [
      { id: 'p1', slow: true },
      { id: 'p2', slow: false },
      { id: 'p3', slow: true },
      { id: 'p4', slow: false },
      { id: 'p5', slow: true },
      { id: 'p6', slow: true },
    ]
    expect(orderPendingQuickFirst(q, (r) => r.slow).map((r) => r.id)).toEqual(['p2', 'p1', 'p4', 'p3', 'p5', 'p6'])
    // 채움 필요 행만 있어도 그대로, 빠른 행만 있어도 그대로
    expect(orderPendingQuickFirst(q.filter((r) => r.slow), (r) => r.slow).map((r) => r.id)).toEqual(['p1', 'p3', 'p5', 'p6'])
    expect(orderPendingQuickFirst(q.filter((r) => !r.slow), (r) => r.slow).map((r) => r.id)).toEqual(['p2', 'p4'])
    // 앞 절반 안에 채움 필요 행이 반드시 들어간다(예전: 앞 절반이 모두 빠른 행)
    expect(orderPendingQuickFirst(q, (r) => r.slow).slice(0, 2).some((r) => r.slow)).toBe(true)
  })
})

describe('구조: 이 작업은 공개 상품을 처리하지 않는다(코드는 남기고 호출만 끔)', () => {
  it('스위치가 꺼져 있고 job 의 공개 단계 호출이 모두 이 스위치 뒤에 있다', async () => {
    const fs = await import('node:fs')
    const { PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB } = await import('@/lib/photo-job-public-off-1206')
    expect(PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB).toBe(false)
    const src = fs.readFileSync('lib/register-auto-photo-register-job.ts', 'utf8')
    expect(src).not.toContain('orderQueueClearedSlotsFirst')
    expect(src).not.toContain('row.publicRow')
    for (const gate of [
      'PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && opts?.siteHealth && sw.fill',
      'PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && sw.fill && publicLimit > 0) {',
      'PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && wrongRemainingIds.length > 0 && sw.fill',
      'PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && sw.fill && publicLimit > 0 && !skipFillList',
      'PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && sw.fill && isNightlyAuditWindowKst',
    ]) {
      expect(src, gate).toContain(gate)
    }
    expect(src).toContain('processPendingRows(')
    expect(src).toContain("runRec.stage('pending-register'")
  })
})

describe('재현 — 12/06 09:30 회차: 공개 상품과 상관없이 등록대기는 판정·기록되고, 이 작업의 공개 호출은 0회', () => {
  const full = (id: string) => ({ ...row(id), schedule: JSON.stringify([day(1)]) })
  const mixed = () => [...Array.from({ length: 20 }, (_, i) => row(`pend-${String(i).padStart(3, '0')}`)), ...Array.from({ length: 30 }, (_, i) => full(`ready-${String(i).padStart(3, '0')}`))]
  const REC = { BONGTOUR_AUTO_REGISTER_RECORD: '1' }

  it('재현①(공개 150·점검 목록이 있어도): publicScanned 0, 공개 단계·점검·공개 조회 호출 0회, 등록대기 scanned>0·autoRegisterCheckedAt 기록', async () => {
    st.pendRows = mixed()
    const r = await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN: '16', ...REC }, 40_000)
    expect(r.publicScanned).toBe(0)
    expect(st.publicCalls).toBe(0)
    expect(st.publicQueries).toBe(0)
    expect(r.scanned).toBe(50)
    expect(st.healOrder.length).toBe(50)
    expect(st.healOrder.every((id) => !id.startsWith('pub-'))).toBe(true)
    expect(new Set(st.checked).size).toBe(50)
    expect(st.checked.every((id) => !id.startsWith('pub-'))).toBe(true)
    expect(st.posts.every((p) => !p.id.startsWith('pub-'))).toBe(true)
    // 12-11 ①: 빠른 행부터 시작하되 채움 필요 행과 번갈아 — 채움 필요 20개가 모두 앞 40자리 안에 있다(예전: 30~49번째로 밀림)
    expect(st.healOrder[0]!.startsWith('ready-')).toBe(true)
    expect(st.healOrder.slice(0, 40).filter((id) => id.startsWith('pend-')).length).toBe(20)
    expect(st.healOrder.slice(0, 40).every((id, i) => id.startsWith(i % 2 === 0 ? 'ready-' : 'pend-'))).toBe(true)
    expect(st.stageNames.some((k) => k.startsWith('photo-autofill:stage:pending-register:'))).toBe(true)
  })

  it('남은 회차 시간은 모두 등록대기가 쓴다: 채움 한도(기본 5분)에 묶이지 않고 20개를 다 채우되 50분 한도는 넘지 않는다', async () => {
    st.pendRows = Array.from({ length: 50 }, (_, i) => row(`pend-${String(i).padStart(3, '0')}`))
    await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', ...REC }, 60_000) // 상품당 1분
    expect(st.posts.length).toBeGreaterThan(15) // 기존 한도 5분이면 5개
    expect(st.posts.length).toBeLessThanOrEqual(50)
    expect(Math.max(...st.posts.map((p) => p.at)) - START).toBeLessThan(50 * MIN) // 전체 50분 한도 안
    expect(new Set(st.posts.map((p) => p.id)).size).toBe(st.posts.length)
  })

  it('명시적 FILL=0 worker 도 등록대기 판정은 하고 공개는 호출하지 않는다', async () => {
    st.pendRows = st.pendRows.slice(0, 3)
    const r = await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '0', BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 20_000)
    expect(r.publicScanned).toBe(0)
    expect(st.publicCalls + st.publicQueries).toBe(0)
    expect(r.scanned).toBe(3)
  })
})
