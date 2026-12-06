/**
 * 2026-12-06 봉실장 10:25: 채움 단계에서 등록대기 상품이 공개 상품(점검 재채움 수백 개)에 밀려 한 개도 처리·판정되지 않던 문제.
 * 12/06 09:30 회차 실측: 채움 16분 동안 공개 상품만 돌고 fill 커서에 등록대기 50개 전부 남음, autoRegisterCheckedAt 12/05 14:38 UTC 이후 0건 → 등록 0.
 * 봉실장 10:45 보완: 등록대기 힐·검사·판정은 채움 단계가 건너뛰어지거나 공개 채움이 예산을 다 써도 매 회차 돌고 autoRegisterCheckedAt 을 기록한다(판정 패스).
 * 가짜 시계·가짜 DB·가짜 단계만 쓴다(운영 DB·네트워크 없음).
 * REGRESSION-FREEZE[photo-pending-judge-pass-1206]: 등록대기 판정 패스 + 재현 테스트 — manifest
 * REGRESSION-FREEZE[photo-fill-pending-first-1206]: 등록대기 먼저 + 등록대기 몫은 채움 구간의 절반, 못 끝낸 등록대기는 공개 뒤에 이어서 — manifest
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
  overrunPublic: false,
  stageNames: [] as string[],
}))

vi.mock('@/lib/prisma', () => {
  const product = (id: string) => {
    const r = (st.pendRows as Array<{ id: string }>).find((x) => x.id === id) as Record<string, unknown> | undefined
    return r ? { registrationStatus: 'pending', listingKind: null, productType: null, sportsThemeTag: [], rawMeta: null, primaryDestination: '파리', destinationRaw: '파리', duration: '5일', slug: id, registerPhotosReady: false, hasBookableDepartures: true, bgImageSource: 'pixabay', bgImageIsGenerated: false, departures: [], _count: { departures: 3, itineraryDays: 5 }, country: '프랑스', ...r } : null
  }
  const handler = (model: string, method: string, args: { where?: { id?: string; registrationStatus?: { equals?: string } }; data?: Record<string, unknown> } | undefined) => {
    if (model === 'product' && method === 'findMany') return args?.where?.registrationStatus?.equals === 'registered' ? st.pubRows : st.pendRows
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
  runSiteHealthHourly: async () => ({ totals: null, refillIds: st.pubRows.map((r) => r.id) }),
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
    runPublicWrongPhotoReplaceLive: async (_p: unknown, _probe: unknown, o: { nowMs: () => number }) => {
      if (st.overrunPublic) st.t = START + 50 * 60_000 - 5_000 // 최악: 받은 마감을 무시하고 회차 상한 직전까지 쓴다
      void o
      return { ...stop, replaced: [], kept: [] }
    },
    runPublicPhotoNightlyAuditLive: async () => ({ scanned: 0, replaced: 0 }),
  }
})

import { runAutoPhotoRegisterJob } from '@/lib/register-auto-photo-register-job'
import { FILL_PENDING_SHARE_PERCENT, orderFillQueuePendingFirst, pendingFillCapAtMs } from '@/lib/photo-fill-pending-first-1206'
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
  it('등록대기 행이 앞, 공개 행은 기존 순서 그대로 뒤', () => {
    const q = [
      { id: 'u1', publicRow: true },
      { id: 'p1', publicRow: false },
      { id: 'u2', publicRow: true },
      { id: 'p2', publicRow: false },
    ]
    expect(orderFillQueuePendingFirst(q).map((r) => r.id)).toEqual(['p1', 'p2', 'u1', 'u2'])
  })
  it('등록대기 안에서 채움이 필요 없는 행(빠른 행)이 먼저, 필요 행이 뒤(각각 기존 순서)', () => {
    const q = [
      { id: 'p1', publicRow: false, slow: true },
      { id: 'u1', publicRow: true, slow: true },
      { id: 'p2', publicRow: false, slow: false },
      { id: 'p3', publicRow: false, slow: true },
      { id: 'p4', publicRow: false, slow: false },
    ]
    expect(orderFillQueuePendingFirst(q, (r) => r.slow).map((r) => r.id)).toEqual(['p2', 'p4', 'p1', 'p3', 'u1'])
    expect(orderFillQueuePendingFirst(q).map((r) => r.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'u1'])
  })
  it('등록대기 몫은 채움 구간의 50%, 채움 마감은 바꾸지 않는다', () => {
    expect(FILL_PENDING_SHARE_PERCENT).toBe(50)
    expect(pendingFillCapAtMs(1_000, 1_000 + 16 * MIN)).toBe(1_000 + 8 * MIN)
    expect(pendingFillCapAtMs(5_000, 5_000)).toBe(5_000)
    expect(pendingFillCapAtMs(9_000, 1_000)).toBe(9_000)
  })
})

describe('재현 — 12/06 09:30 회차: 채움이 건너뛰어지거나 공개가 시간을 다 써도 등록대기는 판정·기록된다', () => {
  const full = (id: string) => ({ ...row(id), schedule: JSON.stringify([day(1)]) })
  const mixed = () => [...Array.from({ length: 20 }, (_, i) => row(`pend-${String(i).padStart(3, '0')}`)), ...Array.from({ length: 30 }, (_, i) => full(`ready-${String(i).padStart(3, '0')}`))]

  it('재현①(채움 건너뜀): 공개 단계가 회차 상한 직전까지 써서 채움 루프가 시작도 못 해도, 채움 호출 없는 등록대기 30건은 스캔되고 autoRegisterCheckedAt 이 기록된다', async () => {
    st.pendRows = mixed()
    st.overrunPublic = true
    const r = await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', BONGTOUR_AUTO_REGISTER_RECORD: '1' }, 40_000)
    st.overrunPublic = false
    expect(st.posts.length).toBe(0) // 채움 단계는 실제로 건너뛰어졌다
    expect(r.scanned).toBeGreaterThanOrEqual(30)
    expect(new Set(st.checked.filter((id) => id.startsWith('ready-'))).size).toBe(30)
    expect(st.stageNames.some((k) => k.startsWith('photo-autofill:stage:pending-judge:'))).toBe(true)
  })

  it('재현②(공개가 채움 시간을 다 씀): 앞쪽 공개 150건이 채움 구간을 다 쓰려 해도 판정 패스가 먼저 돌아 scanned>0·checkedAt 기록, 판정한 행은 채움 루프에서 다시 처리되지 않는다', async () => {
    st.pendRows = mixed()
    const r = await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN: '16', BONGTOUR_AUTO_REGISTER_RECORD: '1' }, 40_000)
    expect(r.scanned).toBeGreaterThanOrEqual(30)
    expect(new Set(st.checked.filter((id) => id.startsWith('ready-'))).size).toBe(30)
    expect(st.healOrder.slice(0, 30).every((id) => id.startsWith('ready-'))).toBe(true)
    expect(st.healOrder.filter((id) => id.startsWith('ready-')).length).toBe(30) // 두 번 처리 없음
    expect(st.checked.some((id) => id.startsWith('pend-'))).toBe(true) // 채움이 필요한 등록대기도 채움 루프에서 판정된다
  })
})

describe('가짜 시계 회차 — 앞쪽 공개 상품 150개가 시간을 다 쓰려 해도 등록대기가 처리·판정된다', () => {
  it('공개 150(점검 재채움 우선) + 등록대기 50, 상품당 40초, 채움 16분: 등록대기가 먼저 처리되고(≥10개 판정 경로 진입) 공개도 몫을 받는다', async () => {
    await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN: '16' }, 40_000)
    const pend = st.posts.filter((p) => p.id.startsWith('pend-'))
    const pub = st.posts.filter((p) => p.id.startsWith('pub-'))
    expect(st.posts[0]!.id.startsWith('pend-')).toBe(true)
    expect(pend.length).toBeGreaterThanOrEqual(10)
    expect(st.healIds).toBeGreaterThanOrEqual(10) // 04b 힐 → 등록 판정 경로는 등록대기 행만 진입
    expect(pub.length).toBeGreaterThanOrEqual(8) // 공개 상품도 남은 절반을 받는다
    // 등록대기 몫(절반)을 넘긴 등록대기는 공개 뒤로 미뤄진다 — 공개 처리 시작 시각은 몫 마감 이전이 아니라 이후
    expect(pend[0]!.at).toBeLessThan(pub[0]!.at)
  })

  it('등록대기 중 빈 칸 없는 행 5개(DB 순서상 맨 뒤)가 채움 호출 없이 먼저 판정 경로에 들어간다', async () => {
    const full = (id: string) => ({ ...row(id), schedule: JSON.stringify([day(1)]) })
    st.pendRows = [...Array.from({ length: 45 }, (_, i) => row(`pend-${String(i).padStart(3, '0')}`)), ...Array.from({ length: 5 }, (_, i) => full(`ready-${i}`))]
    await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN: '16' }, 40_000)
    expect(st.healOrder.slice(0, 5)).toEqual(['ready-0', 'ready-1', 'ready-2', 'ready-3', 'ready-4'])
    expect(st.posts.some((p) => p.id.startsWith('ready-'))).toBe(false)
  })

  it('공개 행이 없으면 등록대기는 몫(절반)에서 멈추지 않고 채움 구간 전체를 쓴다(기존 처리량 유지)', async () => {
    st.pubRows = []
    await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1' }, 20_000)
    expect(st.posts.length).toBeGreaterThanOrEqual(13) // 기본 5분 / 20초 = 15
    expect(st.posts.every((p) => p.id.startsWith('pend-'))).toBe(true)
    expect(new Set(st.posts.map((p) => p.id)).size).toBe(st.posts.length) // 미룬 행이 두 번 처리되지 않는다
  })

  it('명시적 FILL=0 worker 는 채움 단계를 돌지 않는다(기존 동작)', async () => {
    st.pendRows = st.pendRows.slice(0, 3)
    await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '0', BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 20_000)
    expect(st.posts.filter((p) => p.id.startsWith('pub-')).length).toBe(0)
  })
})
