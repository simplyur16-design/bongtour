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
    recordRegisterPrePhotoIngestDigestFromJobResult({ ingest: { failed: 1 } })
    const a = await maybeSendRegisterPrePhotoIngestDigest({ role: 'worker' })
    const b = await maybeSendRegisterPrePhotoIngestDigest({ role: 'worker' })
    expect(a.sent).toBe(true)
    expect(b.sent).toBe(false)
    expect(b.reason).toBe('already-sent')
    expect(enqueueOpsSms).toHaveBeenCalledTimes(1)
    expect(enqueueOpsSms.mock.calls[0]![0]).toMatchObject({ kind: 'ingest-digest' })
  })

  it('12/12: 문제가 없으면 문자를 보내지 않는다', async () => {
    recordRegisterPrePhotoIngestDigestFromJobResult({ ingest: { failed: 0, skippedNoListing: ['disabled'], bySupplier: { hanatour: 2 } }, heal: { scanned: 9 } })
    expect(buildRegisterPrePhotoIngestDigestText({ createdTonight: { hanatour: 2 }, photoKeywordBlocked: 64, awaitingPhotoFill: 125, yieldSkips: 3, opsDeferred: 0, dailyCapPrefix: null })).toBeNull()
    const r = await maybeSendRegisterPrePhotoIngestDigest({ role: 'worker' })
    expect(r).toEqual({ sent: false, reason: 'no-problem' })
    expect(enqueueOpsSms).not.toHaveBeenCalled()
  })

  it('12/12: 문제가 있으면 한글로 가져온 수·공개된 수·이유 한 줄만, 내부 코드값·공급사 이름 없음', async () => {
    recordRegisterPrePhotoIngestDigestFromJobResult({
      ingest: { created: 1, failed: 2, skippedNoListing: ['hanatour:tokyo'], bySupplier: { modetour: 1, hanatour: 3 } },
      heal: { scanned: 40 },
    })
    const funnel = { created: 6, pending: 4, photosDone: 2, registered: 1, holdTop: [{ reason: 'photo_needed', count: 2 }] }
    const text = buildRegisterPrePhotoIngestDigestText({ createdTonight: { modetour: 1 }, photoKeywordBlocked: 3, awaitingPhotoFill: 5, yieldSkips: 2, opsDeferred: 1, dailyCapPrefix: 'ops-sms daily-cap deferred: x×1 (total 1)', funnel })
    expect(text).toBe('가져온 수 6개\n공개된 수 1개\n이유: 등록 확인 실패 2건, 상품 목록 못 가져옴 1번, 하루 문자 한도로 밀린 문자 1통')
    expect(text!.split('\n')).toHaveLength(3)
    expect(text).not.toMatch(/[A-Za-z_]{3,}/)
    expect(text).not.toMatch(/hanatour|modetour|ybtour|verygood|kyowon|lotte|hanjin|하나투어|모두투어|노랑풍선|참좋은|교원|롯데|한진/)
    expect(text).not.toMatch(/holdTop|healProcessed|confirmFail|discoverFail|photoKeywordBlocked|esimYieldSkip|E2eDefer/)
    expect(text).not.toMatch(/https?:\/\//i)
    expect(text).not.toMatch(/01[016789]\d{7,8}/)
    const r = await maybeSendRegisterPrePhotoIngestDigest({ role: 'worker' })
    expect(r.sent).toBe(true)
    expect(enqueueOpsSms).toHaveBeenCalledTimes(1)
    const sent = enqueueOpsSms.mock.calls[0]![0] as { kind: string; text: string }
    expect(sent.kind).toBe('ingest-digest')
    expect(sent.text).toMatch(/^가져온 수 \d+개\n공개된 수 .+\n이유: .+$/)
    expect(sent.text).not.toMatch(/[A-Za-z_]{3,}/)
  })

  it('12/12: 서버 재시작 집계 누락·상세 확인 미뤄짐도 기존 값 그대로 이유가 된다', async () => {
    const { markRegisterPrePhotoIngestDigestPartialMissing, recordModetourE2eDeferHotForDigest } = await import('@/lib/register-pre-photo-ingest-digest')
    markRegisterPrePhotoIngestDigestPartialMissing()
    recordModetourE2eDeferHotForDigest(2)
    const text = buildRegisterPrePhotoIngestDigestText({ createdTonight: {}, photoKeywordBlocked: null, yieldSkips: 0, opsDeferred: 0, dailyCapPrefix: null, funnel: null })
    expect(text).toBe('가져온 수 0개\n공개된 수 확인 안 됨\n이유: 상세 확인이 계속 미뤄진 상품 2개, 서버 재시작으로 집계 일부 빠짐')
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

  it('12-11 ⑥: 어젯밤 수집분 단계별 수(가져온 수·공개된 수 계산용)', () => {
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
