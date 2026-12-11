import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const enqueueOpsSms = vi.fn()
const countRegisterPrePhotoIngestCreatedTonight = vi.fn()
const prismaCount = vi.fn()

vi.mock('@/lib/solapi-ops-sms-limiter', async () => {
  const actual = await vi.importActual<typeof import('@/lib/solapi-ops-sms-limiter')>(
    '@/lib/solapi-ops-sms-limiter',
  )
  return {
    ...actual,
    enqueueOpsSms: (...args: unknown[]) => enqueueOpsSms(...args),
  }
})

vi.mock('@/lib/register-pre-photo-ingest-night-progress', () => ({
  countRegisterPrePhotoIngestCreatedTonight: (...args: unknown[]) =>
    countRegisterPrePhotoIngestCreatedTonight(...args),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    product: {
      count: (...args: unknown[]) => prismaCount(...args),
    },
  },
}))

vi.mock('solapi', () => ({
  SolapiMessageService: vi.fn().mockImplementation(() => ({
    sendOne: vi.fn().mockRejectedValue(new Error('solapi mock must not send')),
  })),
}))

import {
  __resetRegisterPrePhotoIngestDigestForTest,
  buildRegisterPrePhotoIngestDigestText,
  maybeSendRegisterPrePhotoIngestDigest,
  recordRegisterPrePhotoIngestDigestFromJobResult,
  summarizeRegisterPrePhotoDigestFunnel,
  __ingestDigestAccForTest,
} from '@/lib/register-pre-photo-ingest-digest'

describe('register-pre-photo-ingest-digest', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-26T10:05:00+09:00'))
    __resetRegisterPrePhotoIngestDigestForTest()
    enqueueOpsSms.mockReset()
    enqueueOpsSms.mockResolvedValue({
      queued: false,
      sent: true,
      deferred: false,
      skipped: false,
      dryRun: false,
    })
    countRegisterPrePhotoIngestCreatedTonight.mockReset()
    countRegisterPrePhotoIngestCreatedTonight.mockResolvedValue({ hanatour: 2 })
    prismaCount.mockReset()
    prismaCount.mockResolvedValue(4)
    process.env.ENABLE_REGISTER_PRE_PHOTO_LISTING_INGEST = '1'
    delete process.env.REGISTER_INGEST_DIGEST_SMS
    process.env.BONGTOUR_INSTRUMENTATION_ROLE = 'worker'
  })

  afterEach(() => {
    __resetRegisterPrePhotoIngestDigestForTest()
    vi.useRealTimers()
    delete process.env.ENABLE_REGISTER_PRE_PHOTO_LISTING_INGEST
    delete process.env.REGISTER_INGEST_DIGEST_SMS
    delete process.env.BONGTOUR_INSTRUMENTATION_ROLE
  })

  it('sends at most one digest per KST day via ops limiter', async () => {
    const a = await maybeSendRegisterPrePhotoIngestDigest({ role: 'worker' })
    const b = await maybeSendRegisterPrePhotoIngestDigest({ role: 'worker' })
    expect(a.sent).toBe(true)
    expect(b.sent).toBe(false)
    expect(b.reason).toBe('already-sent')
    expect(enqueueOpsSms).toHaveBeenCalledTimes(1)
    expect(enqueueOpsSms.mock.calls[0]![0]).toMatchObject({ kind: 'ingest-digest' })
  })

  it('11/01: 막힘(pre_photo_blocked)과 사진 채움 대기(pending·대표사진 없음)를 따로 적는다', () => {
    const text = buildRegisterPrePhotoIngestDigestText({
      createdTonight: {},
      photoKeywordBlocked: 64,
      awaitingPhotoFill: 125,
      yieldSkips: 0,
      opsDeferred: 0,
      dailyCapPrefix: null,
    })
    expect(text).toMatch(/^photoKeywordBlocked 64$/m)
    expect(text).toMatch(/^pendingAwaitingPhoto 125$/m)
  })

  it('digest text has no URL or phone patterns', () => {
    recordRegisterPrePhotoIngestDigestFromJobResult({
      ingest: { created: 1, failed: 1, skippedNoListing: ['x'], bySupplier: { modetour: 1 } },
      heal: { healed: 2, verified: 1, blocked: 0, failed: 0 },
    })
    const text = buildRegisterPrePhotoIngestDigestText({
      createdTonight: { modetour: 1 },
      photoKeywordBlocked: 3,
      yieldSkips: 2,
      opsDeferred: 1,
      dailyCapPrefix: null,
    })
    expect(text).not.toMatch(/https?:\/\//i)
    expect(text).not.toMatch(/www\./i)
    expect(text).not.toMatch(/01[016789]\d{7,8}/)
    expect(text).not.toMatch(/\+82/)
    expect(text).toMatch(/modetourE2eDeferHot/)
  })

  it('12-11 ⑥: 힐링 전용 회차의 disabled 는 discoverFail 이 아니다', () => {
    recordRegisterPrePhotoIngestDigestFromJobResult({ ingest: { failed: 0, skippedNoListing: ['disabled'] } })
    recordRegisterPrePhotoIngestDigestFromJobResult({ ingest: { failed: 1, skippedNoListing: ['hanatour:tokyo', 'disabled'] } })
    expect(__ingestDigestAccForTest().discoverFails).toBe(1)
    expect(__ingestDigestAccForTest().confirmFails).toBe(1)
  })

  it('12-11 ⑥: healProcessed 는 횟수 합이 아니라 한 회차에 본 상품 수(scanned) 최대값', () => {
    recordRegisterPrePhotoIngestDigestFromJobResult({ heal: { scanned: 80, healed: 30, verified: 30, blocked: 5, failed: 0 } })
    recordRegisterPrePhotoIngestDigestFromJobResult({ heal: { scanned: 24, healed: 10, verified: 10, blocked: 0, failed: 0 } })
    expect(__ingestDigestAccForTest().healProcessed).toBe(80)
  })

  it('12-11 ⑥: 보낸 뒤 누적 숫자를 0으로 되돌린다', async () => {
    recordRegisterPrePhotoIngestDigestFromJobResult({
      ingest: { failed: 3, skippedNoListing: ['x'], bySupplier: { hanatour: 2 } },
      heal: { scanned: 50 },
    })
    const r = await maybeSendRegisterPrePhotoIngestDigest({ role: 'worker' })
    expect(r.sent).toBe(true)
    const a = __ingestDigestAccForTest()
    expect(a.confirmFails).toBe(0)
    expect(a.discoverFails).toBe(0)
    expect(a.healProcessed).toBe(0)
    expect(a.bySupplierCreated).toEqual({})
  })

  it('12-11 ⑥: 어젯밤 수집분 단계별 수와 보류 사유 상위 3개를 적는다', () => {
    const funnel = summarizeRegisterPrePhotoDigestFunnel([
      { registrationStatus: 'registered', bgImageUrl: 'a', registerPhotosReady: true, autoRegisterBlockReason: null },
      { registrationStatus: 'pending', bgImageUrl: 'b', registerPhotosReady: true, autoRegisterBlockReason: 'verify_failed' },
      { registrationStatus: 'pending', bgImageUrl: null, registerPhotosReady: false, autoRegisterBlockReason: 'photo_needed' },
      { registrationStatus: 'pending', bgImageUrl: '', registerPhotosReady: false, autoRegisterBlockReason: 'photo_needed' },
      { registrationStatus: 'pre_photo_blocked', bgImageUrl: null, registerPhotosReady: false, autoRegisterBlockReason: 'no_future_departure' },
      { registrationStatus: 'pending', bgImageUrl: null, registerPhotosReady: false, autoRegisterBlockReason: 'no_sale_price' },
    ])
    expect(funnel).toEqual({
      created: 6,
      pending: 4,
      photosDone: 2,
      registered: 1,
      holdTop: [
        { reason: 'photo_needed', count: 2 },
        { reason: 'no_future_departure', count: 1 },
        { reason: 'no_sale_price', count: 1 },
      ],
    })
    const text = buildRegisterPrePhotoIngestDigestText({
      createdTonight: {},
      photoKeywordBlocked: 1,
      awaitingPhotoFill: 3,
      yieldSkips: 0,
      opsDeferred: 0,
      dailyCapPrefix: null,
      funnel,
    })
    expect(text).toMatch(/^tonight created 6 pending 4 photosDone 2 registered 1$/m)
    expect(text).toMatch(/^holdTop photo_needed:2 no_future_departure:1 no_sale_price:1$/m)
  })

  it('ingest off → 0 sends', async () => {
    delete process.env.ENABLE_REGISTER_PRE_PHOTO_LISTING_INGEST
    const r = await maybeSendRegisterPrePhotoIngestDigest({ role: 'worker' })
    expect(r.sent).toBe(false)
    expect(r.reason).toBe('ingest-off')
    expect(enqueueOpsSms).not.toHaveBeenCalled()
  })

  it('REGISTER_INGEST_DIGEST_SMS=0 disables', async () => {
    process.env.REGISTER_INGEST_DIGEST_SMS = '0'
    const r = await maybeSendRegisterPrePhotoIngestDigest({ role: 'worker' })
    expect(r.sent).toBe(false)
    expect(enqueueOpsSms).not.toHaveBeenCalled()
  })

  it('web role does not send', async () => {
    const r = await maybeSendRegisterPrePhotoIngestDigest({ role: 'web' })
    expect(r.sent).toBe(false)
    expect(r.reason).toBe('not-worker')
    expect(enqueueOpsSms).not.toHaveBeenCalled()
  })
})
