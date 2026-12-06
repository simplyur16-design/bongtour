/**
 * 2026-12-06 봉실장 10:25~10:43 / 사장님 10:42 "공개상품이 등록과정에 왜 확인되어야하는데?":
 * 12/06 09:30 회차는 등록 판정이 채움 루프 안에서 공개 상품(점검 재채움 수백 개)과 같은 큐·같은 시간 예산을 써서 등록대기 50개가 한 개도 판정되지 않았다
 * (autoRegisterCheckedAt 12/05 14:38 UTC 이후 0건, 등록 0).
 * 이제 등록대기 처리(힐·검사·판정·기록)는 등록대기 상품만 대상으로 하는 별도 단계(pending-register)이고, 공개 채움은 그 뒤 별도 단계(fill)에서 남은 시간에 돈다.
 * 가짜 시계·가짜 DB·가짜 단계만 쓴다(운영 DB·네트워크 없음).
 * REGRESSION-FREEZE[photo-pending-register-stage-1206]: 등록대기 처리 단계 분리 + 재현 테스트 — manifest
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
  it('등록대기 안에서 채움이 필요 없는 행(빠른 행)이 먼저, 필요 행이 뒤(각각 기존 순서)', () => {
    const q = [
      { id: 'p1', slow: true },
      { id: 'p2', slow: false },
      { id: 'p3', slow: true },
      { id: 'p4', slow: false },
    ]
    expect(orderPendingQuickFirst(q, (r) => r.slow).map((r) => r.id)).toEqual(['p2', 'p4', 'p1', 'p3'])
  })
})

describe('구조: 공개 상품은 등록대기 처리 코드·큐에 없다', () => {
  it('job 소스에 등록·공개 합친 큐(orderQueueClearedSlotsFirst)·publicRow 행 분기가 없고, 등록대기 단계와 공개 채움 단계가 따로 있다', async () => {
    const fs = await import('node:fs')
    const src = fs.readFileSync('lib/register-auto-photo-register-job.ts', 'utf8')
    expect(src).not.toContain('orderQueueClearedSlotsFirst')
    expect(src).not.toContain('row.publicRow')
    expect(src).toContain('processPendingRows(')
    expect(src).toContain('processPublicFillRows(')
    expect(src).toContain("runRec.stage('pending-register'")
  })
})

describe('재현 — 12/06 09:30 회차: 공개 상품과 상관없이 등록대기는 판정·기록되고 공개 채움은 남은 시간에 돈다', () => {
  const full = (id: string) => ({ ...row(id), schedule: JSON.stringify([day(1)]) })
  const mixed = () => [...Array.from({ length: 20 }, (_, i) => row(`pend-${String(i).padStart(3, '0')}`)), ...Array.from({ length: 30 }, (_, i) => full(`ready-${String(i).padStart(3, '0')}`))]
  const REC = { BONGTOUR_AUTO_REGISTER_RECORD: '1' }

  it('재현①(공개 단계가 회차 상한 직전까지 씀): 등록대기는 공개 단계보다 먼저 돌아 scanned>0·autoRegisterCheckedAt 기록, 공개 채움은 상한 때문에 건너뛰어도 등록대기는 영향 없다', async () => {
    st.pendRows = mixed()
    st.overrunPublic = true
    const r = await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', ...REC }, 40_000)
    st.overrunPublic = false
    expect(r.scanned).toBeGreaterThan(0)
    expect(new Set(st.checked.filter((id) => id.startsWith('ready-'))).size).toBe(30)
    expect(st.posts.filter((p) => p.id.startsWith('pub-')).length).toBe(0) // 공개 채움은 이 회차에 시간이 없어 못 돌았다(등록대기와 무관)
    expect(st.stageNames.some((k) => k.startsWith('photo-autofill:stage:pending-register:'))).toBe(true)
  })

  it('재현②(공개 150개 점검 재채움 목록): 공개 상품이 등록 큐에 0개 — 힐·판정·checkedAt 대상은 등록대기뿐이고 등록대기 50개 전부 판정된다', async () => {
    st.pendRows = mixed()
    const r = await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN: '16', ...REC }, 40_000)
    expect(r.scanned).toBe(50)
    expect(st.healOrder.length).toBe(50)
    expect(st.healOrder.every((id) => !id.startsWith('pub-'))).toBe(true)
    expect(st.checked.every((id) => !id.startsWith('pub-'))).toBe(true)
    expect(new Set(st.checked).size).toBe(50)
    expect(st.healOrder.slice(0, 30).every((id) => id.startsWith('ready-'))).toBe(true) // 빠른 행(채움 호출 없음)이 먼저
  })

  it('공개 채움 단계는 등록대기 처리가 끝난 뒤 남은 시간에 여전히 돈다(비운 칸 공개 상품도 공개 채움 큐 앞에서 처리)', async () => {
    st.pendRows = mixed()
    const r = await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1', BONGTOUR_AUTO_PHOTO_FILL_STAGE_MIN: '16', ...REC }, 40_000)
    const pend = st.posts.filter((p) => p.id.startsWith('pend-'))
    const pub = st.posts.filter((p) => p.id.startsWith('pub-'))
    expect(pend.length).toBe(20)
    expect(pub.length).toBeGreaterThanOrEqual(10)
    expect(r.publicScanned).toBeGreaterThanOrEqual(10)
    expect(pend[pend.length - 1]!.at).toBeLessThan(pub[0]!.at) // 공개 채움은 등록대기 처리 뒤
    expect(pub[0]!.id).toBe('pub-000') // 공개 채움 큐 순서(비운 칸 우선 → 나머지)는 그대로
  })

  it('공개 행이 없어도 등록대기는 같은 방식으로 처리된다(기존 처리량 유지)', async () => {
    st.pubRows = []
    await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '1' }, 20_000)
    expect(st.posts.length).toBeGreaterThanOrEqual(13) // 기본 5분 / 20초 = 15
    expect(st.posts.every((p) => p.id.startsWith('pend-'))).toBe(true)
    expect(new Set(st.posts.map((p) => p.id)).size).toBe(st.posts.length)
  })

  it('명시적 FILL=0 worker 는 공개 채움 단계를 돌지 않는다(기존 동작)', async () => {
    st.pendRows = st.pendRows.slice(0, 3)
    await runOnce({ BONGTOUR_AUTO_PHOTO_FILL: '0', BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 20_000)
    expect(st.posts.filter((p) => p.id.startsWith('pub-')).length).toBe(0)
  })
})
