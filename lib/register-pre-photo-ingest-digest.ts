/**
 * 야간 수집·힐 결과 다이제스트 SMS (건별 문자 금지, 밤 1통).
 * 프로세스 메모리 집계 + 기존 createdTonight 카운트. DB 스키마 추가 없음.
 */

import {
  getRegisterIngestEsimYieldSkipCount,
  isRegisterListingIngestCronEnabled,
} from '@/lib/register-listing-ingest-cron-gate'
import {
  resolveInstrumentationProcessRole,
  type InstrumentationProcessRole,
} from '@/lib/instrumentation-process-role'
import {
  enqueueOpsSms,
  getOpsSmsDailyCapDeferredCount,
  opsSmsKstDayKey,
  takeOpsSmsDailyCapDigestPrefix,
} from '@/lib/solapi-ops-sms-limiter'
import { REGISTER_PRE_PHOTO_BLOCKED_STATUS } from '@/lib/register-pre-photo-pending-queue'
import { addDaysUtcYmd } from '@/lib/calendar-ymd'

type Acc = {
  bySupplierCreated: Record<string, number>
  confirmFails: number
  discoverFails: number
  healProcessed: number
  partialMissing: boolean
  /** 모두투어 e2e modal defer 가 N회 넘은 상품 수(프로세스 메모리) */
  modetourE2eDeferHot: number
}

const acc: Acc = {
  bySupplierCreated: {},
  confirmFails: 0,
  discoverFails: 0,
  healProcessed: 0,
  partialMissing: false,
  modetourE2eDeferHot: 0,
}

let digestSentDayKey: string | null = null

export function recordRegisterPrePhotoIngestDigestFromJobResult(result: {
  ingest?: {
    created?: number
    failed?: number
    skippedNoListing?: string[]
    bySupplier?: Record<string, number>
  }
  heal?: { scanned?: number; healed?: number; verified?: number; blocked?: number; failed?: number }
}): void {
  const ingest = result.ingest
  if (ingest?.bySupplier) {
    for (const [k, n] of Object.entries(ingest.bySupplier)) {
      acc.bySupplierCreated[k] = (acc.bySupplierCreated[k] ?? 0) + (Number(n) || 0)
    }
  }
  acc.confirmFails += Number(ingest?.failed) || 0
  // skippedNoListing 항목은 discover 실패/빈 목록 지표.
  // 2026-12-11 ⑥: 수집 없는 힐링 전용 회차가 넣는 'disabled'(register-pre-photo-daily-job.ts)는 실패가 아니라 빼고 센다.
  acc.discoverFails += Array.isArray(ingest?.skippedNoListing)
    ? ingest!.skippedNoListing!.filter((k) => k !== 'disabled').length
    : 0
  const heal = result.heal
  if (heal) {
    // 2026-12-11 ⑥: 고침+검사+차단+실패 횟수를 더하면 한 상품을 여러 번 센다 → 한 회차에 본 상품 수(scanned) 중 가장 큰 값
    acc.healProcessed = Math.max(acc.healProcessed, Number(heal.scanned) || 0)
  }
}

export function markRegisterPrePhotoIngestDigestPartialMissing(): void {
  acc.partialMissing = true
}

/** 모두투어 연속 e2e defer 가 임계를 넘은 상품을 다이제스트에 반영 */
export function recordModetourE2eDeferHotForDigest(count = 1): void {
  acc.modetourE2eDeferHot += Math.max(0, Math.floor(count))
}

function isDigestSmsEnabled(): boolean {
  return process.env.REGISTER_INGEST_DIGEST_SMS !== '0'
}

/** KST 10:05 이후(창 종료 후)에만 다이제스트 발송 후보 */
export function isRegisterPrePhotoIngestDigestSendWindow(now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0')
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0')
  // 10:05 포함 ~ 22:00 미만 (다음 밤 창 전)
  if (hour > 10 && hour < 22) return true
  if (hour === 10 && minute >= 5) return true
  return false
}

/**
 * 사장님 12/12 14:34 「한글로 가져온 수, 공개된 수, 문제 있을 때만 이유 한 줄로 바꿔」, 14:35 「문제있을때만 보내」.
 * 문제 판정은 새로 만들지 않고 이 파일이 원래 실패·누락으로 세던 값만 쓴다(registerPrePhotoIngestDigestProblems).
 * 문자에는 내부 코드값·공급사 이름을 넣지 않는다. 문제가 없으면 null(보내지 않음).
 * REGRESSION-FREEZE[ingest-digest-korean-problem-only-1212]: manifest
 */
export function registerPrePhotoIngestDigestProblems(opts: { opsDeferred: number; dailyCapPrefix: string | null }): string[] {
  const out: string[] = []
  if (acc.confirmFails > 0) out.push('등록 확인 실패 ' + acc.confirmFails + '건')
  if (acc.discoverFails > 0) out.push('상품 목록 못 가져옴 ' + acc.discoverFails + '번')
  if (acc.modetourE2eDeferHot > 0) out.push('상세 확인이 계속 미뤄진 상품 ' + acc.modetourE2eDeferHot + '개')
  if (opts.opsDeferred > 0) out.push('하루 문자 한도로 밀린 문자 ' + opts.opsDeferred + '통')
  else if (opts.dailyCapPrefix) out.push('하루 문자 한도 넘음')
  if (acc.partialMissing) out.push('서버 재시작으로 집계 일부 빠짐')
  return out
}

export function buildRegisterPrePhotoIngestDigestText(opts: {
  createdTonight: Record<string, number>
  photoKeywordBlocked: number | null
  /** 등록대기(pending)인데 대표사진이 아직 없는 상품 — 자동 사진 채움 대기(막힘 아님) */
  awaitingPhotoFill?: number | null
  yieldSkips: number
  opsDeferred: number
  dailyCapPrefix: string | null
  /** 2026-12-11 ⑥: 어젯밤 수집분 단계별 수(수집 → 대기 → 사진 완결 → 공개) */
  funnel?: RegisterPrePhotoDigestFunnel | null
}): string | null {
  const problems = registerPrePhotoIngestDigestProblems(opts)
  if (problems.length === 0) return null
  const createdMerged: Record<string, number> = { ...acc.bySupplierCreated }
  for (const [k, n] of Object.entries(opts.createdTonight)) {
    createdMerged[k] = Math.max(createdMerged[k] ?? 0, Number(n) || 0)
  }
  const createdSum = Object.values(createdMerged).reduce((x, n) => x + (Number(n) || 0), 0)
  const fetched = opts.funnel ? Math.max(opts.funnel.created, createdSum) : createdSum
  const published = opts.funnel ? String(opts.funnel.registered) : '확인 안 됨'
  return ['가져온 수 ' + fetched + '개', '공개된 수 ' + (opts.funnel ? published + '개' : published), '이유: ' + problems.join(', ')].join('\n')
}

/**
 * 11/01: 예전 지표는 '사진 전 검수 차단(pre_photo_blocked)'과 '등록대기인데 사진만 아직 없음(pending·대표사진 없음)'을
 * 한 숫자로 합쳐 '이미지키워드막힘'처럼 보였다(10/31 328개 = 대부분 자동 사진 채움 대기). 두 숫자로 나눈다.
 */
export async function countRegisterPrePhotoDigestPhotoBuckets(): Promise<{ blocked: number | null; awaitingPhotoFill: number | null }> {
  try {
    const { prisma } = await import('@/lib/prisma')
    const [blocked, awaitingPhotoFill] = await Promise.all([
      prisma.product.count({ where: { registrationStatus: REGISTER_PRE_PHOTO_BLOCKED_STATUS } }),
      prisma.product.count({ where: { registrationStatus: 'pending', OR: [{ bgImageUrl: null }, { bgImageUrl: '' }] } }),
    ])
    return { blocked, awaitingPhotoFill }
  } catch {
    return { blocked: null, awaitingPhotoFill: null }
  }
}

export type RegisterPrePhotoDigestFunnel = {
  created: number
  pending: number
  photosDone: number
  registered: number
  holdTop: Array<{ reason: string; count: number }>
}

/** 2026-12-11 ⑥: 밤 창 시작 이후 만든 상품만 단계별로 센다(읽기만). 사진 완결 = 대표사진 있음 + registerPhotosReady. */
export function summarizeRegisterPrePhotoDigestFunnel(
  rows: ReadonlyArray<{
    registrationStatus: string | null
    bgImageUrl: string | null
    registerPhotosReady: boolean | null
    autoRegisterBlockReason: string | null
  }>,
): RegisterPrePhotoDigestFunnel {
  const holds = new Map<string, number>()
  let pending = 0
  let photosDone = 0
  let registered = 0
  for (const r of rows) {
    if (r.registrationStatus === 'registered') registered += 1
    if (r.registrationStatus === 'pending') pending += 1
    if (String(r.bgImageUrl ?? '').trim() && r.registerPhotosReady === true) photosDone += 1
    const reason = String(r.autoRegisterBlockReason ?? '').trim()
    if (r.registrationStatus !== 'registered' && reason) holds.set(reason, (holds.get(reason) ?? 0) + 1)
  }
  const holdTop = [...holds.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([reason, count]) => ({ reason, count }))
  return { created: rows.length, pending, photosDone, registered, holdTop }
}

export async function countRegisterPrePhotoDigestFunnel(windowId: string): Promise<RegisterPrePhotoDigestFunnel | null> {
  try {
    const { prisma } = await import('@/lib/prisma')
    const { registerPrePhotoIngestNightWindowStartUtc } = await import('@/lib/register-pre-photo-ingest-night-window')
    const rows = await prisma.product.findMany({
      where: { createdAt: { gte: registerPrePhotoIngestNightWindowStartUtc(windowId) } },
      select: { registrationStatus: true, bgImageUrl: true, registerPhotosReady: true, autoRegisterBlockReason: true },
    })
    return summarizeRegisterPrePhotoDigestFunnel(rows)
  } catch {
    return null
  }
}

/**
 * worker 전용, ENABLE=1 일 때만, 하루 1통.
 * REGISTER_INGEST_DIGEST_SMS=0 이면 끔.
 */
export async function maybeSendRegisterPrePhotoIngestDigest(opts?: {
  role?: InstrumentationProcessRole
  now?: Date
  forceWindowId?: string
}): Promise<{ sent: boolean; reason?: string }> {
  if (!isDigestSmsEnabled()) return { sent: false, reason: 'digest-disabled' }
  if (!isRegisterListingIngestCronEnabled()) return { sent: false, reason: 'ingest-off' }
  const role = opts?.role ?? resolveInstrumentationProcessRole()
  if (role !== 'worker' && role !== 'all') return { sent: false, reason: 'not-worker' }
  const now = opts?.now ?? new Date()
  if (!isRegisterPrePhotoIngestDigestSendWindow(now)) return { sent: false, reason: 'outside-window' }

  const dayKey = opsSmsKstDayKey(now.getTime())
  if (digestSentDayKey === dayKey) return { sent: false, reason: 'already-sent' }

  let createdTonight: Record<string, number> = {}
  const windowIdForNight = opts?.forceWindowId ?? addDaysUtcYmd(opsSmsKstDayKey(now.getTime()), -1)
  try {
    const { countRegisterPrePhotoIngestCreatedTonight } = await import(
      '@/lib/register-pre-photo-ingest-night-progress'
    )
    // 창이 끝난 뒤(10:05~)에는 직전 밤 windowId = 어제(KST) 저녁 날짜
    const todayKst = opsSmsKstDayKey(now.getTime())
    const windowId = opts?.forceWindowId ?? addDaysUtcYmd(todayKst, -1)
    createdTonight = await countRegisterPrePhotoIngestCreatedTonight(windowId)
  } catch {
    acc.partialMissing = true
  }

  const buckets = await countRegisterPrePhotoDigestPhotoBuckets()
  const photoKeywordBlocked = buckets.blocked
  const awaitingPhotoFill = buckets.awaitingPhotoFill
  const yieldSkips = getRegisterIngestEsimYieldSkipCount()
  const opsDeferred = getOpsSmsDailyCapDeferredCount()
  const dailyCapPrefix = takeOpsSmsDailyCapDigestPrefix()
  const funnel = await countRegisterPrePhotoDigestFunnel(windowIdForNight)
  const text = buildRegisterPrePhotoIngestDigestText({
    createdTonight,
    photoKeywordBlocked,
    awaitingPhotoFill,
    yieldSkips,
    opsDeferred,
    dailyCapPrefix,
    funnel,
  })

  digestSentDayKey = dayKey
  // 문제가 없으면 보내지 않는다(사장님 12/12 14:35). 하루치 집계는 똑같이 0으로 되돌린다
  if (text == null) {
    resetRegisterPrePhotoIngestDigestCounters()
    return { sent: false, reason: 'no-problem' }
  }
  // URL·전화번호 패턴이 들어가면 안 됨 (테스트에서도 검증)
  const r = await enqueueOpsSms({ kind: 'ingest-digest', text })
  // 2026-12-11 ⑥: 보낸 뒤 0으로 — 다음 문자는 그 뒤 하루치만(워커 재시작 이후 누적 아님)
  resetRegisterPrePhotoIngestDigestCounters()
  return { sent: r.sent || r.dryRun || r.queued || r.deferred, reason: r.reason }
}

function resetRegisterPrePhotoIngestDigestCounters(): void {
  acc.bySupplierCreated = {}
  acc.confirmFails = 0
  acc.discoverFails = 0
  acc.healProcessed = 0
  acc.partialMissing = false
  acc.modetourE2eDeferHot = 0
}

export function __resetRegisterPrePhotoIngestDigestForTest(): void {
  resetRegisterPrePhotoIngestDigestCounters()
  digestSentDayKey = null
}

export function __ingestDigestAccForTest(): Acc {
  return { ...acc, bySupplierCreated: { ...acc.bySupplierCreated } }
}
