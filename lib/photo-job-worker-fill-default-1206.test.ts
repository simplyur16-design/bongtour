/**
 * 2026-12-06 b안: worker 회차는 BONGTOUR_AUTO_PHOTO_FILL 이 없어도 교체·채움 단계가 돈다.
 * (12/01 PR #203 이후 worker 에 FLIP 만 켜져 있어 sw.fill 단계가 전부 건너뛰어졌다. AssetUsageLog 교체 기록 12/01 14:39 이후 0건.)
 * 가짜 시계·가짜 저장소만 쓴다(운영 DB·네트워크 없음).
 * REGRESSION-FREEZE[photo-job-worker-fill-default-1206]: FILL 미설정·FLIP 만 켜진 worker 에서 틀린 칸 교체·빈 일차·대표만 빈 상품 채움이 호출된다 — manifest
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = { id: string; bgImageUrl: string | null; schedule: string; destination: string; title: string; countryKey: string; originSource: string; originCode: string }
const state = vi.hoisted(() => ({ rows: [] as unknown[], heal: [] as string[], pending: 0, publicWrong: 0, siteHealth: 0, nightly: 0 }))

vi.mock('@/lib/prisma', () => {
  const handler = (model: string, method: string, args: { where?: { registrationStatus?: { equals?: string } } } | undefined) => {
    if (model === 'product' && method === 'findMany') {
      return args?.where?.registrationStatus?.equals === 'registered' ? [] : state.rows
    }
    if (method === 'count') return 0
    if (method === 'updateMany') return { count: 0 }
    if (method.startsWith('findMany')) return []
    return null
  }
  const prisma = new Proxy({}, { get: (_t, model: string) => new Proxy({}, { get: (_u, method: string) => async (args: never) => handler(model, method, args) }) })
  return { prisma }
})
vi.mock('@/lib/admin-secrets', () => ({ getAdminServiceBearerSecret: () => 'test-secret' }))
vi.mock('@/lib/register-pre-photo-queue-flags', () => ({ refreshRegisterPrePhotoQueueFlagsForProductId: async () => undefined }))
vi.mock('@/lib/site-health-run', () => ({
  runSiteHealthHourly: async () => {
    state.siteHealth++
    return { totals: null, refillIds: [] }
  },
}))
vi.mock('@/lib/photo-gate-runner', () => {
  const stop = { scanned: 0, targetProducts: 0, targets: 0, replaced: 0, kept: 0, deferred: 0, rounds: 0, waitedMs: 0, stopReason: 'done', remainingProductIds: [] as string[] }
  return {
    buildRegistrationPhotoInput: () => ({}),
    runPhotoHealForProduct: async (_p: unknown, id: string) => {
      state.heal.push(id)
      return { heal: { replaced: [] }, exceptions: [] }
    },
    runPendingWrongPhotoReplaceLive: async () => {
      state.pending++
      return { ...stop }
    },
    runPublicWrongPhotoReplaceLive: async () => {
      state.publicWrong++
      return { ...stop, replaced: [], kept: [] }
    },
    runPublicPhotoNightlyAuditLive: async () => {
      state.nightly++
      return { scanned: 0, replaced: 0 }
    },
  }
})

import { runAutoPhotoRegisterJob } from '@/lib/register-auto-photo-register-job'
import { autoPhotoNeedsProcessImages } from '@/lib/register-auto-photo-missing-day'
import { photoJobSwitchesStopReason, photoJobSwitchesWarning, resolvePhotoJobSwitches } from '@/lib/photo-job-switches-1206'
import { photoRunStageKey, type RunStateStore } from '@/lib/photo-run-state-1129'

const day = (n: number, over: Record<string, unknown> = {}) => ({
  day: n,
  title: `${n}일차 루브르 박물관 관람`,
  description: '루브르 박물관과 센 강 산책',
  routeText: '루브르 박물관 - 센 강',
  imageKeyword: 'Louvre Museum',
  imageUrl: `https://example.test/p${n}.jpg`,
  ...over,
})
const base = { destination: '파리', title: '파리 5일', countryKey: 'FR', originSource: 'test', originCode: 'T' }
const missingDayRow: Row = { ...base, id: 'p-missing-day', bgImageUrl: 'https://example.test/cover.jpg', schedule: JSON.stringify([day(1, { imageUrl: null })]) }
const coverOnlyRow: Row = { ...base, id: 'p-cover-only', bgImageUrl: null, schedule: JSON.stringify([day(1), day(2)]) }
const completeRow: Row = { ...base, id: 'p-complete', bgImageUrl: 'https://example.test/cover2.jpg', schedule: JSON.stringify([day(1), day(2)]) }

function memoryStore() {
  const keys: string[] = []
  const store: RunStateStore = { save: async (k) => void keys.push(k), listPrefix: async () => [] }
  return { store, keys }
}

async function run(env: Record<string, string>, role: 'worker' | 'web') {
  const { store, keys } = memoryStore()
  const posts: Array<{ url: string; productId: string; body: Record<string, unknown> }> = []
  const fetchImpl = (async (url: string, init?: { body?: string }) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    posts.push({ url: String(url), productId: String(body.productId), body })
    return new Response(JSON.stringify({ success: true, filled: 1 }), { status: 200 })
  }) as unknown as typeof fetch
  let t = Date.parse('2026-12-06T10:30:00+09:00')
  const result = await runAutoPhotoRegisterJob({
    limit: 50,
    env,
    fetchImpl,
    gapMs: 0,
    siteHealth: true,
    runStateStore: store,
    processRole: role,
    clock: { now: () => (t += 1) },
  })
  return { result, keys, posts }
}

beforeEach(() => {
  state.rows = [missingDayRow, coverOnlyRow, completeRow]
  state.heal = []
  state.pending = state.publicWrong = state.siteHealth = state.nightly = 0
})

describe('스위치 해석 — worker 기본값', () => {
  it('worker: FILL 미설정·FLIP 만 켜짐이면 fill 이 worker_default 로 켜진다', () => {
    const s = resolvePhotoJobSwitches({ BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 'worker')
    expect(s).toEqual({ fill: true, flip: true, record: true, fillSource: 'worker_default' })
    expect(photoJobSwitchesStopReason(s)).toBe('fill_worker_default_flip_on')
    expect(photoJobSwitchesWarning(s, 'worker')).toContain('BONGTOUR_AUTO_PHOTO_FILL 미설정')
  })
  it('worker: FILL=1 이면 env_on, 경고 없음', () => {
    const s = resolvePhotoJobSwitches({ BONGTOUR_AUTO_PHOTO_FILL: '1' }, 'worker')
    expect(s.fill).toBe(true)
    expect(s.fillSource).toBe('env_on')
    expect(photoJobSwitchesWarning(s, 'worker')).toBeNull()
  })
  it('worker: 0/false/off/no 로 명시적으로 끄면 fill 이 꺼진다(그것만 존중)', () => {
    for (const v of ['0', 'false', 'OFF', ' no ']) {
      const s = resolvePhotoJobSwitches({ BONGTOUR_AUTO_PHOTO_FILL: v, BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 'worker')
      expect(s.fill).toBe(false)
      expect(s.fillSource).toBe('explicit_off')
      expect(photoJobSwitchesWarning(s, 'worker')).toContain('명시적으로 꺼져')
    }
  })
  it('web·fulfill·all 은 기존대로 FILL=1 일 때만 켜진다', () => {
    for (const role of ['web', 'fulfill', 'all'] as const) {
      expect(resolvePhotoJobSwitches({ BONGTOUR_AUTO_REGISTER_FLIP: '1' }, role).fill).toBe(false)
      expect(resolvePhotoJobSwitches({ BONGTOUR_AUTO_PHOTO_FILL: '1' }, role).fill).toBe(true)
    }
  })
  it('모두 꺼진 worker 는 anySwitchOn=false 로 이어지지 않는다(기본 fill 켜짐)', () => {
    const s = resolvePhotoJobSwitches({}, 'worker')
    expect(s.fill || s.flip || s.record).toBe(true)
  })
})

describe('대표만 빈 상품 판정', () => {
  it('빈 일차가 있으면 부르고, 등록대기는 대표만 비어도 부르며, 공개 상품·완결 상품은 안 부른다', () => {
    expect(autoPhotoNeedsProcessImages({ missingDay: true, hasMainPhoto: true, publicRow: false })).toBe(true)
    expect(autoPhotoNeedsProcessImages({ missingDay: false, hasMainPhoto: false, publicRow: false })).toBe(true)
    expect(autoPhotoNeedsProcessImages({ missingDay: false, hasMainPhoto: false, publicRow: true })).toBe(false)
    expect(autoPhotoNeedsProcessImages({ missingDay: false, hasMainPhoto: true, publicRow: false })).toBe(false)
  })
})

describe('가짜 시계 회차 — FILL 미설정·FLIP 만 켜진 worker', () => {
  it('등록대기 틀린 칸 교체·04b 힐·빈 일차·대표만 빈 상품 채움이 호출되고, 사이트 점검·공개 틀린 칸 교체는 호출 0회(사장님 12/06 10:42·10:43 지시, photo-job-public-off-1206)', async () => {
    const { result, keys, posts } = await run({ BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 'worker')
    expect(result.switches.fill).toBe(true)
    expect(state.siteHealth).toBe(0)
    expect(state.publicWrong).toBe(0)
    expect(state.pending).toBe(1)
    // 빈 일차 상품과 대표만 빈 상품은 process-images 를 부르고, 완결 상품은 부르지 않는다
    expect(posts.map((p) => p.productId).sort()).toEqual(['p-cover-only', 'p-missing-day'])
    const cover = posts.find((p) => p.productId === 'p-cover-only')!
    expect(cover.url).toContain('/api/travel/process-images')
    expect(cover.body).toMatchObject({ photoChain: 'v2', fillMissingOnly: true, preserveHero: false })
    const missing = posts.find((p) => p.productId === 'p-missing-day')!
    expect(missing.body).toMatchObject({ photoChain: 'v2', fillMissingOnly: true, preserveHero: true })
    // 04b 힐은 등록대기 3개 모두
    expect(state.heal.sort()).toEqual(['p-complete', 'p-cover-only', 'p-missing-day'])
    // 스위치 상태가 기존 기록 경로(ScraperSupplierState 단계 행)에 남는다
    expect(keys).toContain(photoRunStageKey('switches', 'fill_worker_default_flip_on'))
    expect(keys).toContain(photoRunStageKey('pending-wrong', 'done'))
    expect(keys).not.toContain(photoRunStageKey('site-health', 'done'))
  })

  it('FILL 미설정 경고를 한 번 남긴다(변수 이름만, 값 없음)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await run({ BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 'worker')
    const lines = warn.mock.calls.map((c) => String(c[0]))
    warn.mockRestore()
    expect(lines.filter((l) => l.includes('BONGTOUR_AUTO_PHOTO_FILL 미설정')).length).toBe(1)
  })

  it('명시적으로 FILL=0 이면 교체·채움이 모두 건너뛰어진다(끄기 스위치 존중)', async () => {
    const { keys, posts } = await run({ BONGTOUR_AUTO_PHOTO_FILL: '0', BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 'worker')
    expect(state.siteHealth + state.publicWrong + state.pending + state.nightly).toBe(0)
    expect(state.heal).toEqual([])
    expect(posts).toEqual([])
    expect(keys).toContain(photoRunStageKey('switches', 'fill_explicit_off_flip_on'))
  })

  it('web 역할은 FILL 미설정이면 기존대로 건너뛴다', async () => {
    const { posts } = await run({ BONGTOUR_AUTO_REGISTER_FLIP: '1' }, 'web')
    expect(state.pending + state.publicWrong + state.siteHealth).toBe(0)
    expect(posts).toEqual([])
  })
})
