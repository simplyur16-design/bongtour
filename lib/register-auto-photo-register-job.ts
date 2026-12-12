import type { Prisma } from '@prisma/client'
/**
 * 등록대기 → 사진 자동 채움(03·04) → 자동 검사(05) → 등록 완료 — 끊긴 사슬 재연결.
 * - 셀프힐(02)과 분리된 작업: REGRESSION-FREEZE[register-pre-photo-self-heal] "셀프힐 cron 사진 생성 금지" 유지.
 * - 사진 채움은 기존 /api/travel/process-images 를 photoChain:'v2'(Pexels, Unsplash 경로 없음) 로 부른다.
 * - 스위치 3개, 모두 기본 꺼짐(사장님 실행 승인 전에는 읽기·보고만):
 *   BONGTOUR_AUTO_PHOTO_FILL=1        사진 없는 등록대기 상품에 process-images 실행
 *   BONGTOUR_AUTO_REGISTER_FLIP=1     자동 검사 통과 상품만 registered 로 전환
 *   BONGTOUR_AUTO_REGISTER_RECORD=1   실패 사유를 관리자 화면용 칸에 기록(FLIP=1 이면 함께 기록)
 * - 가격은 읽지도 쓰지도 않음(예약 가능 가격이 '있는지'만 hasBookableDepartures/minBookableAdultPrice IS NOT NULL 로 확인).
 * - 쓰는 칸: registrationStatus·autoUnpublished*·autoRegisterBlockReason·autoRegisterCheckedAt·needsImageReview.
 *   게이트 v2 (FLIP=1 일 때만 DB 쓰기): 검사 → 틀린 항목만 auto-fix → 상품별 적용 전 스냅샷(롤백 기록) → 패치 저장 → 재검사 → 통과 시 등록.
 *   맞은 문구·사진은 쓰지 않는다. 빈/불일치 일차 사진은 Pixabay(캐시 우선, 일괄 호출 없음)로 채우고 풀에 저장.
   Pixabay 후보는 장소·별칭·크기·인물 여부를 확인한 뒤에만 쓰고, rows[0] 을 그대로 쓰지 않는다. 상품 쓰기(사진만 포함)는 적용 전 스냅샷 뒤에만 한다.
   키는 env에서만 읽고 값·요청 URL은 로그하지 않는다. 사진 채움은 회차당 상품 수 상한(기본 100, BONGTOUR_HEAL_PHOTO_PRODUCT_CAP)과 분당 80회 이하.
 *   FLIP=0 이면 패치·스냅샷·등록을 계획만 하고 DB에 쓰지 않는다.
 * REGRESSION-FREEZE[register-auto-register-gate]: 기본 꺼짐, 통과만 registered, 실패는 사유만 — manifest
 */
import { isRegisterIngestDomesticKoreaProduct } from '@/lib/register-ingest-reject-domestic-korea'
import { logAutoPhotoAttempt, providerErrorClass } from '@/lib/auto-photo-attempt-log'
import { runSiteHealthHourly } from '@/lib/site-health-run'
import {
  CLEARED_SLOT_PRIORITY_DAYS,
  mergeClearedSlotPriorityPicks,
  orderPublicQueueClearedSlotsFirst,
  clearedSlotProductsFirst,
} from '@/lib/cleared-slot-refill-priority'
import {
  autoPhotoFillRequest,
  autoPhotoNeedsProcessImages,
  scheduleHasMissingEligiblePhotoSlot,
  scheduleReplacingLodgingKeywords,
} from '@/lib/register-auto-photo-missing-day'
import { prisma } from '@/lib/prisma'
import { getAdminServiceBearerSecret } from '@/lib/admin-secrets'
import { REGISTER_PRE_PHOTO_PENDING_QUEUE_WHERE } from '@/lib/register-pre-photo-pending-queue-query'
import { PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB } from '@/lib/photo-job-public-off-1206'
import { orderPendingQuickFirst } from '@/lib/photo-pending-register-order-1206'
import { refreshRegisterPrePhotoQueueFlagsForProductId } from '@/lib/register-pre-photo-queue-flags'
import { isRegisterPendingPhotosReady } from '@/lib/register-pending-photos-ready'
import { loadRegisterPublishFacts } from '@/lib/register-publish-facts'
import { loadPublicPhotoUsageCached } from '@/lib/photo-autofill-public-usage'
import { rotatePublicMissingDayPicks, scheduleApplyingTravelDayKeywords } from '@/lib/register-day-photo-travel-day'
import { hydrateSharedPexelsStop } from '@/lib/register-photo-stock-rate-guard'
import { findReusablePixabayPoolPhoto } from '@/lib/pixabay-pool-reuse-1204'
import { pixabaySlotFilledLog, pixabaySlotsPersistedLog } from '@/lib/pixabay-slot-filled-log-1204'
import { evaluatePixabaySlotGuard, filterPixabayCandidatesByGuard, pixabaySlotGuardSkipLog } from '@/lib/pixabay-slot-guard-1204'
import { publicContinuedCapAtMs, publicWrongCapAtMs, siteHealthDeadlineAtMs } from '@/lib/photo-run-pending-share-1206'
import { buildRegistrationPhotoInput, runPendingWrongPhotoReplaceLive, runPhotoHealForProduct, runPublicPhotoNightlyAuditLive, runPublicWrongPhotoReplaceLive } from '@/lib/photo-gate-runner'
import {
  autoPhotoFillStageBudgetMs,
  mapWithConcurrency,
  PROBE_STORED_IMAGE_CONCURRENCY,
  PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS,
  PENDING_WRONG_STAGE_BUDGET_MS,
  PUBLIC_WRONG_CONTINUED_STAGE_BUDGET_MS,
  PUBLIC_WRONG_STAGE_BUDGET_MS,
  clipDeadlineAtMs,
  overallDeadlineAtMs,
  remainingTimeoutMs,
  shouldRewriteFillCursorsOnCapSkip,
  shouldSkipItemForOverallCap,
  shouldSkipStageForOverallCap,
  workDeadlineAtMs,
} from '@/lib/photo-run-order-cap-1129'
import { resolveInstrumentationProcessRole, type InstrumentationProcessRole } from '@/lib/instrumentation-process-role'
import { createPhotoRunRecorder, liveRunStateStore, loadRunCursor, saveRunCursor, type RunStateStore } from '@/lib/photo-run-state-1129'
import { isNightlyAuditWindowKst } from '@/lib/photo-nightly-audit'
import { summarizePhotoExceptions, type PhotoException } from '@/lib/photo-exception-list'
import { evaluateRegistrationPhotos, registrationBlockCodes } from '@/lib/register-photo-registration-gate'
import {
  evaluateAutoRegisterGate,
  formatAutoRegisterBlockReasons,
  type ProbedImage,
} from '@/lib/register-auto-register-gate'
import { evaluateRegionConsistencyForProduct, scheduleJsonToRegionText } from '@/lib/register-region-consistency'
import { generateProductSlug } from '@/lib/product-slug'
import { HealPhotoFillRun, healPhotoProductCap } from '@/lib/heal-photo-fill-budget'
import { photoSlotQueryCityFallbackEnabled, photoSlotQueryV2Enabled } from '@/lib/photo-slot-query-1204'
import { evaluatedRowWriteGuard, pixabaySlotImageFields } from '@/lib/register-after-photo-1205'
import { photoJobSwitchesStopReason, photoJobSwitchesWarning, resolvePhotoJobSwitches } from '@/lib/photo-job-switches-1206'

const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const GENERATE_TARGET_NOTE = '"reason":"생성 대상"'
// REGRESSION-FREEZE[no-ai-photo-1127]: 생성이 빠진 뒤 실사진 없음(no_real_photo)으로 끝난 상품도 같은 날 우선 상한 뒤로 — manifest
const NO_REAL_PHOTO_NOTE = 'no_real_photo'

export const AUTO_PHOTO_FILL_ENV = 'BONGTOUR_AUTO_PHOTO_FILL'
export const AUTO_REGISTER_FLIP_ENV = 'BONGTOUR_AUTO_REGISTER_FLIP'
export const AUTO_REGISTER_RECORD_ENV = 'BONGTOUR_AUTO_REGISTER_RECORD'

async function writeHealProductWithRollback(opts: {
  id: string
  current: { title?: string | null; schedule?: string | null; rawMeta?: string | null; bgImageUrl?: string | null }
  write: import('@/lib/register-gate-v2-heal').HealPersistWrite
}): Promise<{ count: number; persistedRawMeta: string | null }> {
  const { persistHealWriteWithRollback } = await import('@/lib/heal-persist-write')
  return persistHealWriteWithRollback(prisma, opts)
}

type Env = Record<string, string | undefined>
const on = (env: Env, k: string) => (env[k] ?? '').trim() === '1'

export function autoRegisterSwitches(env: Env = process.env) {
  const flip = on(env, AUTO_REGISTER_FLIP_ENV)
  return {
    fill: on(env, AUTO_PHOTO_FILL_ENV),
    flip,
    record: flip || on(env, AUTO_REGISTER_RECORD_ENV),
  }
}

/** 저장된 사진 주소만 측정(https 만). 앞부분만 받고 용량은 Content-Length / Content-Range 로 읽음 */
export async function probeStoredImage(url: string, fetchImpl: typeof fetch = fetch): Promise<ProbedImage> {
  const out: ProbedImage = { url, bytes: null, width: null }
  if (!/^https:\/\//i.test(url)) return out
  try {
    const ac = new AbortController()
    const t = setTimeout(() => ac.abort(), 15000)
    const head = await fetchImpl(url, { method: 'HEAD', signal: ac.signal }).finally(() => clearTimeout(t))
    const len = Number(head.headers.get('content-length') ?? '')
    if (head.ok && Number.isFinite(len) && len > 0) out.bytes = len
  } catch {
    /* 측정 실패 = 보류 */
  }
  const { probeImageDimensions } = await import('@/lib/image-dimension-probe')
  const dim = await probeImageDimensions(url, { fetchImpl })
  if (dim) out.width = dim.width
  return out
}

function scheduleImageUrls(schedule: string | null): string[] {
  if (!schedule) return []
  try {
    const v = JSON.parse(schedule) as unknown
    if (!Array.isArray(v)) return []
    return v
      .map((r) => String((r as Record<string, unknown>)?.imageUrl ?? '').trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

function appOrigin(env: Env): string {
  const base =
    env.BONGTOUR_API_BASE?.trim() ||
    env.NEXT_PUBLIC_APP_URL?.trim() ||
    env.NEXT_PUBLIC_SITE_URL?.trim() ||
    env.NEXTAUTH_URL?.trim() ||
    'http://localhost:3000'
  return base.replace(/\/$/, '')
}

/**
 * 사진 채움(process-images) 호출 주소. worker(background 역할)에서는 같은 컨테이너의 자기 Next 서버(127.0.0.1:PORT)를 불러
 * 채움 작업(검색·내려받기·리사이즈·저장)도 worker 에서 돌게 한다 — 공개 주소로 부르면 web 이 채움을 떠안는다(2026-12-01 worker 이전).
 * web·비운영(all)·PORT 없음은 기존 appOrigin 그대로. 사이트 점검(site-health)은 공개 페이지를 봐야 하므로 appOrigin 유지.
 */
export function photoFillOrigin(env: Env, role: InstrumentationProcessRole): string {
  if (role === 'worker') {
    const port = String(env.PORT ?? '').trim()
    if (/^\d{2,5}$/.test(port)) return `http://127.0.0.1:${port}`
  }
  return appOrigin(env)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type AutoPhotoRegisterRunResult = {
  switches: ReturnType<typeof autoRegisterSwitches>
  scanned: number
  filled: number
  fillFailed: number
  registered: number
  held: number
  heldByReason: Record<string, number>
  /** process-images 가 칸을 못 채운 사유(검색 0·관문 탈락·상한 등)별 건수 */
  fillFailByReason: Record<string, number>
  /** 등록 전 사진 게이트가 막아 자가 힐로 교체한 칸 수 / 못 고쳐 예외 목록에 오른 칸 수 */
  healed: number
  photoExceptions: number
  /** 빈 일차 사진만 채운 공개 상품 수(상태·글은 그대로) */
  publicScanned: number
  nightly: { ran: boolean; replaced: number; broken: number; duplicates: number; deferred: number; exceptions: number } | null
  /** 공개 상품의 잘못 채워진 사진 칸 교체(못 찾으면 기존 유지). 안 돌린 실행은 null */
  pendingWrongPhotoReplace?: { scanned: number; targetProducts: number; targets: number; replaced: number; kept: number; deferred: number; rounds: number; waitedMs: number; stopReason: string; continued?: { replaced: number; deferred: number } } | null
  wrongPhotoReplace?: { scanned: number; targets: number; replaced: number; kept: number; deferred: number; rounds: number; waitedMs: number; stopReason: string; continued?: { replaced: number; deferred: number } } | null
  /** 매시 자동 점검(사진·SEO·AEO) 합계. 점검을 안 돌린 실행은 null */
  siteHealth: { found: number; fixed: number; codeIssues: number } | null
}

async function probeManyInto(
  out: Record<string, ProbedImage>,
  urls: string[],
  f: typeof fetch,
  concurrency = PROBE_STORED_IMAGE_CONCURRENCY,
): Promise<void> {
  const got = await mapWithConcurrency(urls, (u) => probeStoredImage(u, f), concurrency)
  urls.forEach((u, k) => {
    out[u] = got[k]!
  })
}

/**
 * 등록대기 자동 검사 대상 고르는 순서 — autoRegisterCheckedAt 없음(한 번도 안 봄) 먼저, 그다음 오래전에 본 순, 같으면 updatedAt 오래된 순.
 * 상한(limit 20~100)은 그대로.
 */
export const AUTO_PHOTO_PENDING_PICK_ORDER_BY: readonly Prisma.ProductOrderByWithRelationInput[] = [
  { autoRegisterCheckedAt: { sort: 'asc', nulls: 'first' } },
  { updatedAt: 'asc' },
]

export async function runAutoPhotoRegisterJob(opts?: {
  limit?: number
  env?: Env
  fetchImpl?: typeof fetch
  /** 상품 사이 간격(ms) — Pexels·서버 부하를 사람처럼 */
  gapMs?: number
  /** 한 번에 빈 일차를 채울 공개 상품 수(기본 10) */
  publicLimit?: number
  now?: Date
  /** 매시 cron 만 true: 채움 앞에서 사진·SEO·AEO 점검(lib/site-health-run.ts)을 돌린다 */
  siteHealth?: boolean
  /** 회차·단계 상태 기록 저장소(테스트용). 기본은 ScraperSupplierState 행. */
  runStateStore?: RunStateStore
  /** 가짜 시계(테스트). 운영은 Date.now */
  clock?: { now: () => number }
  /** 프로세스 역할(테스트용 주입). 기본은 BONGTOUR_INSTRUMENTATION_ROLE·서비스 이름에서 읽는다. */
  processRole?: InstrumentationProcessRole
}): Promise<AutoPhotoRegisterRunResult> {
  const env = opts?.env ?? process.env
  const nowMs = opts?.clock?.now ?? Date.now
  const runStateStore = opts?.runStateStore ?? liveRunStateStore()
  // REGRESSION-FREEZE[photo-run-budget-judge-1129]: 회차 ID·시작/종료·단계별 stopReason 을 ScraperSupplierState 행에 남긴다(SELECT 로 확인, 실패해도 계속) — manifest
  const processRole = opts?.processRole ?? resolveInstrumentationProcessRole()
  // 운영 저장소(주입 없음)일 때만 회차를 돌린 프로세스 역할(worker/web)을 'photo-autofill:role:<역할>' 행에 남긴다(worker 이전 확인용, 12/01)
  const runRec = createPhotoRunRecorder(runStateStore, nowMs, {
    role: opts?.runStateStore ? null : processRole,
  })
  await runRec.start()
  const runStartedAtMs = Number(runRec.runId)
  const runDeadlineAtMs = overallDeadlineAtMs(runStartedAtMs)
  // REGRESSION-FREEZE[photo-run-cap-all-1130]: 작업 마감은 회차 상한에서 종료 예산(단계·커서 일괄·finish)을 뺀 시각 — manifest
  const workDeadline = workDeadlineAtMs(runDeadlineAtMs)
  console.log(JSON.stringify({ kind: 'auto-photo-run-start', runId: runRec.runId }))
  try {
  // REGRESSION-FREEZE[photo-leave-existing-wikimedia-1129]: 회차 lastFinishedAt 은 예외가 나도 기록 — manifest
  // REGRESSION-FREEZE[pexels-stop-persist-1128]: 재배포·재시작 직후에도 저장된 Pexels 멈춤을 먼저 복원 — 이 실행의 모든 칸이 처음부터 Pixabay 순서로 간다(Unsplash 경로 없음)(R03-06/17) — manifest
  if (String(env.PEXELS_API_KEY ?? '').trim()) await hydrateSharedPexelsStop()
  const f = opts?.fetchImpl ?? fetch
  // REGRESSION-FREEZE[photo-job-worker-fill-default-1206]: worker 는 BONGTOUR_AUTO_PHOTO_FILL 미설정이어도 교체·채움(sw.fill) 단계를 돈다. 명시적 0/false/off/no 만 끈다 — manifest
  const sw = resolvePhotoJobSwitches(env, processRole)
  await runRec.stage('switches', photoJobSwitchesStopReason(sw), nowMs())
  const swWarning = photoJobSwitchesWarning(sw, processRole)
  if (swWarning) console.warn(swWarning)
  // 한 번 호출로 현재 등록대기 전체를 본다. 정기 cron 은 50을 넘긴다.
  const limit = Math.max(1, Math.min(100, opts?.limit ?? 20))
  const gapMs = opts?.gapMs ?? 1500
  const result: AutoPhotoRegisterRunResult = {
    switches: sw,
    scanned: 0,
    filled: 0,
    fillFailed: 0,
    registered: 0,
    held: 0,
    heldByReason: {},
    fillFailByReason: {},
    healed: 0,
    photoExceptions: 0,
    publicScanned: 0,
    nightly: null,
    siteHealth: null,
    wrongPhotoReplace: null,
    pendingWrongPhotoReplace: null,
  }
  // REGRESSION-FREEZE[self-heal-no-cap-1128]: 틀린 칸 교체 칸 수 상한 없음(등록대기 힐·공개 교체 모두) — manifest

  const idRows = await prisma.product.findMany({
    where: {
      OR: [
        REGISTER_PRE_PHOTO_PENDING_QUEUE_WHERE,
        { registrationStatus: 'pending' },
        { registrationStatus: 'pre_photo_blocked' },
      ],
    },
    select: { id: true, bgImageUrl: true, schedule: true, destination: true, title: true, countryKey: true, originSource: true, originCode: true },
    // 한 번도 자동 검사 안 받은 등록대기 먼저, 그다음 검사한 지 오래된 순(같은 상한 limit). 12/12 — updatedAt 만 보면 저장이 잦은 상품이 계속 뒤로 밀림
    orderBy: [...AUTO_PHOTO_PENDING_PICK_ORDER_BY],
    take: limit,
  })
  // REGRESSION-FREEZE[domestic-pending-exclude-1127]: 국내여행 대기 상품은 사진 채움·자동 등록 대상이 아니다(사장님 11/27 21:31 '국내 6개는 등록대기에서 빼라') — manifest
  const domesticPendingIds = new Set(
    // REGRESSION-FREEZE[domestic-korea-ingest-block-1201]: 국가 태그 오류 국내도 일정 구간·공급사 코드로 제외 — manifest
    idRows
      .filter((r) =>
        isRegisterIngestDomesticKoreaProduct(r.title, r.destination, r.countryKey, {
          originSource: r.originSource,
          originCode: r.originCode,
          scheduleJson: r.schedule,
        }),
      )
      .map((r) => r.id),
  )
  const ids = idRows.map((r) => ({ id: r.id, bgImageUrl: r.bgImageUrl, schedule: r.schedule, destination: r.destination }))
  const publicLimit = Math.max(0, Math.min(50, opts?.publicLimit ?? 10))
  const pixabayFillRun = new HealPhotoFillRun(undefined, healPhotoProductCap())
  // 채움 단계 예산은 env로 조절(기본 5분, 최대 40분). 회차 50분 상한·workDeadline은 그대로 적용.
  // 지역 변수 이름을 FILL_STAGE_BUDGET_MS로 두어 REGRESSION-FREEZE[photo-run-order-cap-1129] 정적 마커를 유지한다.
  const FILL_STAGE_BUDGET_MS = autoPhotoFillStageBudgetMs(env)
  type PendingRow = (typeof ids)[number]

  // 사진 채움 호출(process-images). 등록대기 처리와 공개 채움 단계가 같은 호출을 쓴다(호출 코드 하나).
  const fillByProcessImages = async (id: string, hasMainPhoto: boolean, forPublic: boolean): Promise<void> => {
      const attemptAt = new Date().toISOString()
      const secret = getAdminServiceBearerSecret()
      if (!secret) {
        logAutoPhotoAttempt({
          productId: id,
          day: null,
          gate: 'service-auth',
          providerErrorClass: 'MissingServiceAuth',
          attemptAt,
          result: 'failed',
        })
        result.fillFailed++
      } else {
        try {
          const res = await f(`${photoFillOrigin(env, processRole)}/api/travel/process-images`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
            body: JSON.stringify({ productId: id, ...autoPhotoFillRequest(hasMainPhoto) }),
          })
          const j = (await res.json().catch(() => ({}))) as {
            success?: boolean
            filled?: number
            reason?: string
            exceptions?: Array<{ reason?: string }>
          }
          const filledCount = typeof j.filled === 'number' && Number.isFinite(j.filled) ? Math.max(0, Math.floor(j.filled)) : 0
          const exceptionReasons = Array.isArray(j.exceptions)
            ? j.exceptions.map((e) => String(e?.reason ?? '').trim()).filter(Boolean)
            : []
          if (exceptionReasons.length > 0) {
            for (const reason of exceptionReasons) {
              result.fillFailByReason[reason] = (result.fillFailByReason[reason] ?? 0) + 1
            }
          } else if (!(res.ok && j.success === true && filledCount > 0)) {
            const reason = j.reason || (res.ok ? 'FillRejected' : `Http${res.status}`)
            result.fillFailByReason[reason] = (result.fillFailByReason[reason] ?? 0) + 1
          }
          // REGRESSION-FREEZE[photo-fill-route-sight-1114]: 응답의 실제 채움 수만 성공으로 센다 — manifest
          if (res.ok && j.success === true && filledCount > 0) {
            logAutoPhotoAttempt({
              productId: id,
              day: null,
              gate: 'process-images',
              providerErrorClass: null,
              attemptAt,
              result: 'filled',
              filled: filledCount,
            })
            result.filled += filledCount
            // REGRESSION-FREEZE[autofill-public-payload-rebuild-1122]: 공개 상품 칸을 채우면 상세 공개 payload·캐시를 다시 만든다(안 하면 다음 날 00:05 재빌드 전까지 옛 사진) — manifest
            if (forPublic) {
              const { revalidateProductDetailCaches } = await import('@/lib/revalidate-product-detail-caches')
              await revalidateProductDetailCaches(id).catch(() => {})
            }
          } else {
            logAutoPhotoAttempt({
              productId: id,
              day: null,
              gate: 'process-images',
              providerErrorClass: j.reason || (res.ok ? 'FillRejected' : `Http${res.status}`),
              attemptAt,
              result: 'failed',
              filled: filledCount,
            })
            result.fillFailed++
          }
        } catch (err) {
          logAutoPhotoAttempt({
            productId: id,
            day: null,
            gate: 'process-images',
            providerErrorClass: providerErrorClass(err),
            attemptAt,
            result: 'failed',
          })
          result.fillFailed++
        }
        await refreshRegisterPrePhotoQueueFlagsForProductId(id).catch((err) => {
          logAutoPhotoAttempt({
            productId: id,
            day: null,
            gate: 'queue-flag-refresh',
            providerErrorClass: providerErrorClass(err),
            attemptAt: new Date().toISOString(),
            result: 'failed',
          })
        })
      }
      // REGRESSION-FREEZE[photo-run-cap-all-1130]: 상품 사이 대기는 작업 마감까지 남은 시간으로만 줄인다 — manifest
      const gapLeft = remainingTimeoutMs(nowMs(), workDeadline, gapMs)
      if (gapLeft > 0) await sleep(gapLeft)
  }

  // 출국·귀국·이동일 키워드 보정(등록대기·공개 공통, 기존 동작 그대로).
  const applyTravelDayKeywordsToRow = async (row: PendingRow): Promise<string | null> => {
    let schedule = row.schedule
    const id = row.id
    // REGRESSION-FREEZE[register-photo-travel-day-1121]: 사진이 빈 출국·귀국·이동일 키워드만 그날 동선으로 — manifest
    if (sw.fill) {
      const travel = scheduleApplyingTravelDayKeywords(schedule, row.destination)
      if (travel?.changed) {
        const wrote = await prisma.product.updateMany({
          where: { id, schedule: row.schedule ?? undefined },
          data: { schedule: travel.json },
        })
        if (wrote.count === 1) schedule = travel.json
      }
    }
    return schedule
  }

  // REGRESSION-FREEZE[photo-pending-register-stage-1206]: 등록대기 처리(사진 힐·자동 검사·등록 판정·autoRegisterCheckedAt 기록)는 등록대기 상품만 대상으로 하는 별도 단계 — 공개 상품은 이 큐·이 시간 예산에 들어가지 않는다. 사장님 12/06 10:42 "공개상품이 등록과정에 왜 확인되어야하는데?" (비운 칸 우선 가드 cleared-slot-queue-front-1122 는 공개 채움 단계 안으로 옮김) — manifest
  const processPendingRows = async (rows: PendingRow[], loopDeadlineAtMs: number, onStop: (id: string) => void): Promise<void> => {
  for (const row of rows) {
    if (shouldSkipStageForOverallCap(nowMs(), loopDeadlineAtMs)) {
      onStop(row.id)
      continue
    }
    const { id, bgImageUrl } = row
    if (domesticPendingIds.has(id)) continue
    result.scanned++
    let schedule = (await applyTravelDayKeywordsToRow(row)) ?? row.schedule
    if (sw.fill || sw.record || sw.flip) {
      const replaced = scheduleReplacingLodgingKeywords(schedule, row.destination)
      if (replaced?.changed) {
        const wrote = await prisma.product.updateMany({
          where: {
            id,
            OR: [{ registrationStatus: 'pending' }, { registrationStatus: 'pre_photo_blocked' }],
          },
          data: { schedule: replaced.json },
        })
        if (wrote.count === 1) schedule = replaced.json
      }
    }
    // 03·04: 사진 채움. 대표가 있어도 당일 키워드가 있는 빈 일차만 채운다.
    // 대시보드 큐 조건에는 차단 상품이 없다. 이 작업은 차단 상품의 숙소 키워드와 빈 사진만 다룬다. queueReady 는 바꾸지 않는다.
    // REGRESSION-FREEZE[auto-photo-missing-day-fill]: missing-day-only — manifest
    const hasMainPhoto = String(bgImageUrl ?? '').trim() !== ''
    const missingDay = scheduleHasMissingEligiblePhotoSlot(schedule)
    // REGRESSION-FREEZE[photo-job-cover-only-fill-1206]: 일차는 다 찼는데 대표만 빈 등록대기도 같은 process-images(가진 사진→Pixabay) 로 대표를 채운다 — manifest
    if (sw.fill && autoPhotoNeedsProcessImages({ missingDay, hasMainPhoto, publicRow: false })) {
      await fillByProcessImages(id, hasMainPhoto, false)
    }

    // 04b: 등록 전 사진 게이트가 막은 칸은 다음 후보(칸당 5개)로 자가 힐. 못 고친 칸은 예외 목록 + 이 상품만 보류.
    // REGRESSION-FREEZE[photo-registration-gate-wiring]: 힐 → 게이트 → 보류 사유 기록 — manifest
    let healExceptions: PhotoException[] = []
    if (sw.fill) {
      try {
        const healed = await runPhotoHealForProduct(prisma, id, (u) => probeStoredImage(u, f), undefined, { deadlineAtMs: workDeadline, nowMs })
        result.healed += healed.heal?.replaced.length ?? 0
        result.photoExceptions += healed.exceptions.length
        healExceptions = healed.exceptions
      } catch (err) {
        logAutoPhotoAttempt({
          productId: id,
          day: null,
          gate: 'photo-heal',
          providerErrorClass: providerErrorClass(err),
          attemptAt: new Date().toISOString(),
          result: 'failed',
        })
      }
    }

    // 05: 자동 검사
    const p = await prisma.product.findUnique({
      where: { id },
      select: {
        registrationStatus: true,
        listingKind: true,
        productType: true,
        sportsThemeTag: true,
        schedule: true,
        rawMeta: true,
        destination: true,
        primaryDestination: true,
        destinationRaw: true,
        title: true,
        duration: true,
        countryKey: true,
        bgImageUrl: true,
        bgImageExternalId: true,
        bgImageStoragePath: true,
        originSource: true,
        originCode: true,
        originUrl: true,
        bgImageSource: true,
        bgImageIsGenerated: true,
        bgImageAiPrompt: true,
        bgImagePhotographer: true,
        bgImageSourceUrl: true,
        bgImageCityName: true,
        country: true,
        bgImagePlaceName: true,
        bgImageRehostSearchLabel: true,
        slug: true,
        localDepartureTag: true,
        departureAirportLabel: true,
        hasBookableDepartures: true,
        registerPhotosReady: true,
        departures: { select: { departureDate: true }, orderBy: { departureDate: 'asc' }, take: 60 },
        _count: { select: { departures: true, itineraryDays: true } },
      },
    })
    if (!p) continue
    const publishFacts = await loadRegisterPublishFacts(id, p)
    // 가격 값은 메모리로도 읽지 않고 '있는지'만 센다
    const priceRows = await prisma.product.count({ where: { id, minBookableAdultPrice: { not: null } } })
    const urls = [String(p.bgImageUrl ?? '').trim(), ...scheduleImageUrls(p.schedule)].filter(Boolean)
    const probes: Record<string, ProbedImage> = {}
    await probeManyInto(probes, [...new Set(urls)], f)
    let flightStructured: import('@/lib/register-gate-v2-heal').FlightStructured | null = null
    try {
      const { parseFlightStructured } = await import('@/lib/register-gate-v2-heal')
      flightStructured = parseFlightStructured(null, p.rawMeta ?? null)
    } catch {
      flightStructured = null
    }
    const {
      autoHealRegisterProduct,
      applyHealPatchToInput,
      buildHealPersistWrite,
      buildHealRollbackRecord,
      collectOpenPhotoSlots,
      healPersistColumnsForPrisma,
    } = await import('@/lib/register-gate-v2-heal')
    if (!flightStructured && (p.originSource || p.originCode || p.originUrl)) {
      try {
        const { refetchSupplierFlightStructured } = await import('@/lib/heal-refetch-supplier-flights')
        const got = await refetchSupplierFlightStructured({
          originSource: p.originSource,
          originCode: p.originCode,
          originUrl: p.originUrl,
          preferredDepartureDates: p.departures.map((d) => d.departureDate.toISOString().slice(0, 10)),
        })
        if (got?.flight) flightStructured = got.flight
      } catch {
        /* 원문 재수집 실패 시 기존 값으로 검사하고 missing_flights hold */
      }
    }
    const healInput = {
      slug: p.slug,
      photosReady: p.registerPhotosReady,
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      schedule: p.schedule,
      flightStructured,
      rawMeta: p.rawMeta,
      bgImageUrl: p.bgImageUrl,
      bgImageCityName: p.bgImageCityName,
      bgImagePlaceName: p.bgImagePlaceName,
      country: (p as { country?: string | null }).country ?? (p as { countryKey?: string | null }).countryKey ?? null,
      countryKey: (p as { countryKey?: string | null }).countryKey ?? null,
      originSource: (p as { originSource?: string | null }).originSource ?? null,
      listingKind: p.listingKind,
      productType: p.productType,
    }
    let heal = autoHealRegisterProduct(healInput)
    let fixesApplied = false
    let gateProduct = {
      ...p,
      slug: p.slug,
      photosReady: p.registerPhotosReady,
      localDepartureTag: p.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      flightStructured,
      rawMeta: p.rawMeta,
      country: p.country ?? p.countryKey ?? null,
      countryKey: p.countryKey ?? null,
    }
    if (heal.fixes.length > 0 || heal.holds.some((h) => h.reason === 'day_photo_place_mismatch')) {
      const planned = buildHealPersistWrite(healInput, heal)
      const rollback = planned ? buildHealRollbackRecord(id, planned) : null
      const pixabaySlots = collectOpenPhotoSlots(heal)
      console.log('[register-gate-v2] auto-heal', {
        id,
        fixes: heal.fixes.length,
        holds: heal.holds.length,
        fields: planned?.fields ?? [],
        pixabaySlots: pixabaySlots.length,
        persist: sw.flip ? 'flip' : 'skipped_flip_off',
      })
      if (planned && !sw.flip) {
        // FLIP=0: 계획·롤백 초안만. DB에 쓰지 않는다.
        console.log('[register-gate-v2] heal-plan', { id, fields: planned.fields, reasons: planned.reasons, rollbackAt: rollback?.atKst })
      }
      if (planned && sw.flip) {
        const persistWrite = { ...planned, columns: { ...planned.columns } }
        if (persistWrite.columns.slug && !String(p.slug ?? '').trim()) {
          persistWrite.columns.slug = await generateProductSlug({
            originSource: (p as { originSource?: string | null }).originSource ?? null,
            listingKind: p.listingKind,
            productType: p.productType,
          })
        }
        // 공급사를 모르면 slug 접두어가 xx 가 되어 번호 계산(SLUG_PATTERN)에서 빠지고 매번 -0001 로 충돌한다. 그 상품은 쓰지 않고 대기.
        const slugUnsafe = !!persistWrite.columns.slug && /^(pkg|fit|otr)-xx-/.test(String(persistWrite.columns.slug))
        if (slugUnsafe) console.log('[register-gate-v2] slug-skip unknown supplier', { id })
        const healWritten = slugUnsafe
          ? { count: 0, persistedRawMeta: null as string | null }
          : await writeHealProductWithRollback({
              id,
              current: { title: p.title, schedule: p.schedule, rawMeta: p.rawMeta, bgImageUrl: p.bgImageUrl },
              write: persistWrite,
            })
        if (healWritten.count === 1) {
          const appliedInput = applyHealPatchToInput(healInput, heal)
          heal = autoHealRegisterProduct(appliedInput)
          fixesApplied = true
          const appliedSchedule =
            typeof appliedInput.schedule === 'string'
              ? appliedInput.schedule
              : appliedInput.schedule
                ? JSON.stringify(appliedInput.schedule)
                : p.schedule
          gateProduct = {
            ...gateProduct,
            title: appliedInput.title ?? p.title,
            destination: appliedInput.destination ?? p.destination,
            primaryDestination: appliedInput.primaryDestination ?? p.primaryDestination,
            // REGRESSION-FREEZE[register-after-photo-1205]: DB 에 실제 저장한 schedule 문자열로 판정·조건을 건다 — manifest
            schedule: typeof persistWrite.columns.schedule === 'string' ? persistWrite.columns.schedule : appliedSchedule,
            // DB에 실제 저장된 스냅샷 rawMeta를 쓴다. 패치 rawMeta만 넣으면 후속 사진 쓰기가 updateMany 0건이 된다.
            rawMeta: healWritten.persistedRawMeta ?? appliedInput.rawMeta ?? p.rawMeta,
            bgImageUrl: appliedInput.bgImageUrl ?? p.bgImageUrl,
            localDepartureTag: Array.isArray(appliedInput.localDepartureTag)
              ? [...appliedInput.localDepartureTag]
              : p.localDepartureTag,
            flightStructured: appliedInput.flightStructured ?? null,
          }
          const newUrls = [String(gateProduct.bgImageUrl ?? '').trim(), ...scheduleImageUrls(gateProduct.schedule)].filter(Boolean)
          await probeManyInto(probes, [...new Set(newUrls)].filter((u) => !probes[u]), f)
        }
      }
      // Pixabay fill for empty/mismatch slots: cache first, one query per slot, no bulk. Live save only when FLIP=1.
      // 영문 명소 검색어(photo-slot-query-1204): 한글 제목·동선 전체를 검색해 hits 0 이 되던 것을 명소 단위 영문 검색으로. BONGTOUR_PHOTO_SLOT_QUERY_V2=0 으로 끈다.
      const slotQueryV2 = photoSlotQueryV2Enabled()
      const stillOpen = collectOpenPhotoSlots(heal, {
        slotQueryV2,
        cityFallback: photoSlotQueryCityFallbackEnabled(),
        destinationText: [p.destination, p.primaryDestination, p.country].filter(Boolean).join(' '),
      })
      // 원문 일정표(ItineraryDay)가 없으면 no_itinerary_days로 보류되므로 Pixabay 호출·저장을 하지 않는다.
      if (stillOpen.length > 0 && sw.flip && p._count.itineraryDays > 0) {
        if (!pixabayFillRun.canStartProduct()) {
          if (!pixabayFillRun.deferred) pixabayFillRun.noteDeferred('product_cap')
          console.log('[register-gate-v2] pixabay-defer', { id, reason: pixabayFillRun.deferred, slots: stillOpen.length })
        } else {
        pixabayFillRun.noteProductStarted()
        try {
          const { searchPixabayCandidates, loadPixabayQueryCacheFromFile, defaultPixabayQueryCachePath, isPixabayStopped } = await import('@/lib/pixabay-service')
          const { pixabayCandidateMatchesDayPlace, buildHealPersistWrite: planPhotoWrite } = await import('@/lib/register-gate-v2-heal')
          const { pickPixabayForSlotQuery } = await import('@/lib/photo-slot-pick-1204')
          const { collectUsedPixabaySourceIds, candidatePhotoMeta, normalizePixabaySourceId, photoCountryConflictsPrimaryDay, photoMetaHasOffDayCity, primaryDayPlaceText } = await import('@/lib/photo-slot-country-1204')
          const { savePhotoToPool } = await import('@/lib/photo-pool')
          loadPixabayQueryCacheFromFile(defaultPixabayQueryCachePath())
          let days = Array.isArray(gateProduct.schedule)
            ? (gateProduct.schedule as import('@/lib/register-gate-v2-heal').DayRow[])
            : (() => {
                try {
                  const v = JSON.parse(String(gateProduct.schedule ?? '[]'))
                  return Array.isArray(v) ? v : []
                } catch {
                  return []
                }
              })()
          const usedSourceIds = collectUsedPixabaySourceIds(days)
          const guardProductText = [p.title, p.country, p.destination, p.primaryDestination].filter(Boolean).join(' ')
          let filled = 0
          for (const slot of stillOpen) {
            // 검색할 명소가 없는 칸(searchQueries=[])은 호출하지 않는다.
            // REGRESSION-FREEZE[photo-query-en-native-1205]: 옛 한글 검색어(제목·동선·도시) 폴백 없음 — searchQueries 가 없으면(V2 꺼짐) 호출하지 않는다.
            // 검색어는 영어 명소명 → 같은 명소 현지어(lang) 순서(사장님 12/05 13:45 '한글로 하면 받을 수 있는 것 없다. 영어와 현지(원어)로') — manifest
            const attempts: Array<{ q: string; sight: string | null; v2?: import('@/lib/photo-slot-query-1204').SlotSearchQuery }> = (slot.searchQueries ?? [])
              .filter((x) => !/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/u.test(x.q))
              .map((x) => ({ q: x.q, sight: x.sight, v2: x }))
            if (attempts.length === 0) continue
            const dayRow = days.find((d) => d.day === slot.day)
            const placeText = slot.query || [dayRow?.title, dayRow?.routeText, dayRow?.city].filter(Boolean).join(' ')
            const primaryPlace = primaryDayPlaceText({ title: dayRow?.title, city: dayRow?.city })
            let pick: import('@/lib/photo-autofill-gate').AutofillCandidate | undefined
            let pickedAttempt: (typeof attempts)[number] | undefined
            let attemptsDone = 0
            for (const attempt of attempts) {
              // 슬롯 도중에도 채움 마감을 확인해 한 상품이 예산을 몇 분씩 넘기지 않게 한다.
              if (shouldSkipStageForOverallCap(nowMs(), loopDeadlineAtMs)) break
              if (!(await pixabayFillRun.waitForNextCall())) break
              const rawRows = attempt.v2?.lang ? await searchPixabayCandidates(attempt.q, 10, { lang: attempt.v2.lang }) : await searchPixabayCandidates(attempt.q, 10)
              attemptsDone++
              if (isPixabayStopped() === 'pixabay_limit') {
                pixabayFillRun.noteStopped()
                console.log('[register-gate-v2] pixabay-defer', { id, reason: 'rate_limited', remainingSlots: stillOpen.length - filled })
                attemptsDone = -1
                break
              }
              // 나라·도시가 칸과 다르거나 사람 사진이거나 비운 6칸 원본이면 후보에서 뺀다. 남는 게 없으면 칸을 비워 둔다(사장님 18:20).
              const guarded = filterPixabayCandidatesByGuard(rawRows, { productId: id, productText: guardProductText, primaryPlace, sight: attempt.sight, query: attempt.q })
              if (Object.keys(guarded.rejected).length > 0) {
                console.log(JSON.stringify(pixabaySlotGuardSkipLog({ productId: id, day: slot.day, rejected: guarded.rejected, stage: 'search' })))
              }
              const rows = guarded.kept
              pick = attempt.v2
                ? pickPixabayForSlotQuery(rows, attempt.v2, {
                    productId: id,
                    slotText: `${placeText} ${p.destination ?? ''} ${p.country ?? ''}`,
                    primaryPlace,
                    usedSourceIds,
                  }).pick ?? undefined
                : rows.find((c) => {
                    const meta = candidatePhotoMeta(c)
                    const srcId = normalizePixabaySourceId(c.id)
                    if (srcId && usedSourceIds.has(srcId)) return false
                    if (primaryPlace && photoCountryConflictsPrimaryDay(primaryPlace, meta)) return false
                    if (photoMetaHasOffDayCity([primaryPlace, attempt.sight ?? ''].join(' '), meta)) return false
                    return pixabayCandidateMatchesDayPlace(c, placeText)
                  })
              if (pick?.url) {
                pickedAttempt = attempt
                break
              }
            }
            // 마감·한도로 검색어를 다 못 불렀고 고른 사진도 없으면 이 상품의 남은 칸도 멈춘다.
            if (!pick?.url && attemptsDone < attempts.length) break
            if (!pick?.url) continue
            // 같은 원본(sourcePhotoId)이 풀에 이미 있으면 다시 내려받지 않고 재사용한다(사장님 18:20). 간격·429 카운터에 안 닿는다.
            // 재사용·내려받기 직전에도 같은 가드를 한 번 더 지난다(재사용 경로 포함).
            const finalGuard = evaluatePixabaySlotGuard({ productId: id, productText: guardProductText, primaryPlace, sight: null, query: null, candidate: pick })
            if (!finalGuard.ok) {
              console.log(JSON.stringify(pixabaySlotGuardSkipLog({ productId: id, day: slot.day, rejected: { [finalGuard.reason]: 1 }, stage: 'reuse' })))
              continue
            }
            const reused = await findReusablePixabayPoolPhoto(prisma, pick.id)
            if (reused) {
              const reuseLabel = String(dayRow?.title ?? '').split(/[·,/]/)[0]?.replace(/엘리베이터|출발|귀국|도착/g, '').trim() || slot.query.slice(0, 40)
              const reuseName = reuseLabel.slice(0, 40) || reused.attractionName
              days = days.map((d) =>
                d.day === slot.day
                  ? {
                      ...d,
                      imageUrl: reused.filePath,
                      imagePhotographer: reused.photographer,
                      imageSourcePageUrl: pick.originalLink ?? pick.pageUrl,
                      // REGRESSION-FREEZE[register-after-photo-1205]: 표시 이름은 한글, 키워드·명소명은 검색한 영문 명소, 출처 태그·제목은 근거로 저장 — manifest
                      ...pixabaySlotImageFields({ displayName: reuseName, sight: pickedAttempt?.v2 ? pickedAttempt.sight : null, candidate: pick }),
                    }
                  : d,
              )
              filled++
              console.log('[register-gate-v2] pixabay-slot-reuse', { id, day: slot.day, sourcePhotoId: pick.id })
              console.log(JSON.stringify(pixabaySlotFilledLog({ productId: id, day: slot.day, sourcePhotoId: pick.id })))
              const reusedId = normalizePixabaySourceId(pick.id)
              if (reusedId) usedSourceIds.add(reusedId)
              continue
            }
            // 사진 내려받기는 직전 요청과 2~3초 간격·분당 80회 상한을 지킨다(사장님 16:10, 18:20).
            if (shouldSkipStageForOverallCap(nowMs(), loopDeadlineAtMs)) break
            if (!(await pixabayFillRun.waitForImageDownload())) break
            const img = await f(pick.url, { signal: AbortSignal.timeout(20000) })
            if (img.ok) pixabayFillRun.noteImageNot429()
            if (!img.ok) {
              // 검색 API 429/403만 한도 중단. 이미지 CDN 404/403은 그 칸만 건너뛴다.
              // 이미지 429도 그 칸만 건너뛰고(보류 유지) 다음 칸·다음 회차에서 처리한다. 429 뒤에는 쿨다운을 더 두고,
              // 연속 3번이면 폭주 방지로 이 회차만 멈춘다(heal-photo-fill-budget.noteImage429).
              let host: string | undefined
              try {
                host = new URL(pick.url).host
              } catch {
                host = undefined
              }
              console.log('[register-gate-v2] pixabay-image-skip', { id, day: slot.day, status: img.status, host })
              if (img.status === 429) {
                const act = pixabayFillRun.noteImage429()
                console.log('[register-gate-v2] pixabay-slot-skip-429', { id, day: slot.day, action: act, skippedSlots: pixabayFillRun.imageSlotsSkippedBy429 })
                if (act === 'stop_run') {
                  console.log('[register-gate-v2] pixabay-defer', {
                    id,
                    reason: 'rate_limited',
                    remainingSlots: stillOpen.length - filled,
                    source: 'image',
                  })
                  break
                }
              }
              continue
            }
            const buf = Buffer.from(await img.arrayBuffer())
            const city = String(p.primaryDestination ?? p.destination ?? 'unknown')
            // 사진 설명·파일명에는 제목·동선 전체가 아니라 그날 대표 장소만 쓴다.
            const placeLabel = String(dayRow?.title ?? '').split(/[·,/]/)[0]?.replace(/엘리베이터|출발|귀국|도착/g, '').trim() || slot.query.slice(0, 40)
            const saved = await savePhotoToPool(prisma, buf, city, placeLabel.slice(0, 40), 'pixabay', {
              attribution: { photographer: pick.photographer, sourceUrl: pick.originalLink ?? pick.pageUrl, sourcePhotoId: pick.id },
            })
            days = days.map((d) =>
              d.day === slot.day
                ? {
                    ...d,
                    imageUrl: saved.filePath,
                    imagePhotographer: saved.photographer,
                    imageSourcePageUrl: pick.originalLink ?? pick.pageUrl,
                    ...pixabaySlotImageFields({ displayName: saved.attractionName, sight: pickedAttempt?.v2 ? pickedAttempt.sight : null, candidate: pick }),
                  }
                : d,
            )
            filled++
            console.log(JSON.stringify(pixabaySlotFilledLog({ productId: id, day: slot.day, sourcePhotoId: pick.id })))
            const usedId = normalizePixabaySourceId(pick.id)
            if (usedId) usedSourceIds.add(usedId)
          }
          if (filled > 0) {
            const sched = JSON.stringify(days)
            const photoWrite = {
              table: 'Product' as const,
              columns: { schedule: sched },
              from: { schedule: typeof gateProduct.schedule === 'string' ? gateProduct.schedule : gateProduct.schedule ? JSON.stringify(gateProduct.schedule) : p.schedule },
              reasons: ['day_photo_place_mismatch'],
              fixCount: filled,
              fields: ['schedule'],
            }
            const wrotePhotos = await writeHealProductWithRollback({
              id,
              current: {
                title: gateProduct.title ?? p.title,
                schedule: typeof gateProduct.schedule === 'string' ? gateProduct.schedule : p.schedule,
                rawMeta: gateProduct.rawMeta ?? p.rawMeta,
                bgImageUrl: gateProduct.bgImageUrl ?? p.bgImageUrl,
              },
              write: photoWrite,
            })
            console.log(JSON.stringify(pixabaySlotsPersistedLog({ productId: id, filled, wrote: wrotePhotos.count === 1 })))
            if (wrotePhotos.count === 1) {
            if (wrotePhotos.persistedRawMeta) gateProduct = { ...gateProduct, rawMeta: wrotePhotos.persistedRawMeta }
            const appliedInput = {
              ...healInput,
              schedule: days,
              title: gateProduct.title,
              destination: gateProduct.destination,
              primaryDestination: gateProduct.primaryDestination,
              rawMeta: gateProduct.rawMeta,
              bgImageUrl: gateProduct.bgImageUrl,
              localDepartureTag: gateProduct.localDepartureTag,
              departureAirportLabel: 'departureAirportLabel' in gateProduct ? (gateProduct as { departureAirportLabel?: string | null }).departureAirportLabel : p.departureAirportLabel,
              flightStructured: gateProduct.flightStructured,
              slug: gateProduct.slug,
              photosReady: gateProduct.registerPhotosReady ?? p.registerPhotosReady,
              fixesApplied: true,
            }
            heal = autoHealRegisterProduct(appliedInput)
            fixesApplied = true
            gateProduct = { ...gateProduct, schedule: sched, registerPhotosReady: heal.patched.photosReady === true ? true : gateProduct.registerPhotosReady }
            if (heal.patched.photosReady === true && p.registerPhotosReady !== true) {
              // REGRESSION-FREEZE[register-after-photo-1205]: 이 쓰기가 rawMeta 에 스냅샷을 붙이므로 저장된 rawMeta 를 이어 받는다(아래 등록 조건용) — manifest
              const wroteReady = await writeHealProductWithRollback({
                id,
                current: {
                  title: gateProduct.title ?? p.title,
                  schedule: sched,
                  rawMeta: gateProduct.rawMeta ?? p.rawMeta,
                  bgImageUrl: gateProduct.bgImageUrl ?? p.bgImageUrl,
                },
                write: {
                  table: 'Product',
                  columns: { registerPhotosReady: true },
                  from: { registerPhotosReady: false },
                  reasons: ['photos_not_ready'],
                  fixCount: 1,
                  fields: ['registerPhotosReady'],
                },
              })
              if (wroteReady.persistedRawMeta) gateProduct = { ...gateProduct, rawMeta: wroteReady.persistedRawMeta }
            }
            }
          }
        } catch (err) {
          console.log('[register-gate-v2] pixabay-fill', { id, error: err instanceof Error ? err.name : 'Error' })
        }
        }
      }
    }
    // REGRESSION-FREEZE[ingest-region-guard-1204]: 지역 일관성(시험 모드 — 기록만, 읽기 전용). 실패해도 null 이라 등록 흐름에 영향 없음
    const regionConsistency = await evaluateRegionConsistencyForProduct(prisma, {
      id,
      title: gateProduct.title ?? p.title,
      primaryDestination: p.primaryDestination ?? null,
      destinationRaw: p.destinationRaw ?? null,
      countryKey: p.countryKey ?? null,
      scheduleText: scheduleJsonToRegionText(gateProduct.schedule ?? p.schedule),
    })
    const gate = evaluateAutoRegisterGate({
      ...gateProduct,
      regionConsistency,
      slug: gateProduct.slug,
      photosReady: (gateProduct as { registerPhotosReady?: boolean | null }).registerPhotosReady ?? heal.patched.photosReady ?? p.registerPhotosReady,
      registrationStatus: p.registrationStatus === 'pre_photo_blocked' ? 'pending' : p.registrationStatus,
      sportsThemeTag: p.sportsThemeTag ?? null,
      departureCount: p._count.departures,
      futureDepartureCount: publishFacts.futureDepartureCount,
      fitItinerary: publishFacts.fitItinerary,
      itineraryDayCount: p._count.itineraryDays,
      // 가격 값 자체는 쓰지 않고 '있음' 여부만
      hasBookablePrice: p.hasBookableDepartures === true && priceRows === 1,
      probes,
      localDepartureTag: gateProduct.localDepartureTag,
      departureAirportLabel: p.departureAirportLabel,
      flightStructured: gateProduct.flightStructured,
      rawMeta: gateProduct.rawMeta,
      country: p.country ?? p.countryKey ?? null,
      countryKey: p.countryKey ?? null,
      fixesApplied,
    })

    if (gate.shadowNotes?.length) {
      console.log('[region-mismatch-shadow]', { id, notes: gate.shadowNotes })
    }

    // 등록 전 사진 게이트(방문지 불일치·공개 상품과 중복·무관 사진·저화질·용량): 기존 검사에 더하기만 한다.
    try {
      const usage = await loadPublicPhotoUsageCached(prisma)
      const photoGate = evaluateRegistrationPhotos(buildRegistrationPhotoInput({ ...p, id }, usage, probes))
      for (const code of registrationBlockCodes(photoGate.blocks)) {
        if (!gate.reasons.includes(code)) gate.reasons.push(code)
      }
      if (photoGate.blocks.length > 0) gate.ok = false
    } catch {
      if (!gate.reasons.includes('photo_review_pending')) gate.reasons.push('photo_review_pending')
      gate.ok = false
    }

    // REGRESSION-FREEZE[auto-register-review-pass]: 2026-11-21 16:02 사장님 승인 — 기존 검사(제목·가격·출발·일정)를 통과하고 대표·일차 사진이 있으면 검수 목록 없이 공개. 사진 없음·불일치·중복·사진 전 차단은 gate.ok 가 아니므로 대기 — manifest
    // REGRESSION-FREEZE[register-after-photo-1205]: 등록·사유 기록 조건은 판정에 쓴 값(이 회차에 방금 저장한 schedule·rawMeta·대표 사진) — 처음 읽은 값이면 사진 저장 뒤 0건으로 버려졌다 — manifest
    const writeGuard = evaluatedRowWriteGuard(
      { schedule: p.schedule ?? null, rawMeta: p.rawMeta ?? null, bgImageUrl: p.bgImageUrl ?? null },
      { schedule: gateProduct.schedule, rawMeta: gateProduct.rawMeta ?? null, bgImageUrl: gateProduct.bgImageUrl ?? null },
    )
    if (gate.ok) {
      if (sw.flip) {
        {
        const { buildHealRollbackRecord } = await import('@/lib/register-gate-v2-heal')
        const { storeHealRollbackSnapshot } = await import('@/lib/heal-rollback-dir')
        const rec = buildHealRollbackRecord(id, {
          table: 'Product',
          from: { registrationStatus: p.registrationStatus },
          columns: { registrationStatus: "registered" },
          reasons: ['auto_register'],
          fixCount: 1,
          fields: ['registrationStatus'],
        })
        const stored = await storeHealRollbackSnapshot({ productId: id, currentRawMeta: writeGuard.rawMeta, rec })
        if (!stored) {
          console.log('[register-gate-v2] refuse register write: no durable snapshot store (rawMeta or Ncloud)', { id })
        } else {
        const upd = await prisma.product.updateMany({
          // 문과장 1106: 검수 판단에 쓴 일정·rawMeta 그대로일 때만 전환 (판단 후 remat 커밋되면 count0)
          where: {
            id,
            OR: [
              { registrationStatus: null },
              { registrationStatus: '' },
              { registrationStatus: 'pending' },
              { registrationStatus: 'pre_photo_blocked' },
            ],
            schedule: writeGuard.schedule,
            rawMeta: writeGuard.rawMeta,
            // v3: 판단 후 대표사진이 바뀌면 전환 금지
            bgImageUrl: writeGuard.bgImageUrl,
            bgImageExternalId: p.bgImageExternalId ?? null,
            bgImageStoragePath: p.bgImageStoragePath ?? null,
            bgImageSourceUrl: p.bgImageSourceUrl ?? null,
          },
          data: {
            registrationStatus: 'registered',
            autoUnpublishedAt: null,
            autoUnpublishedReason: null,
            autoRegisterBlockReason: null,
            autoRegisterCheckedAt: new Date(),
            ...(stored.rawMeta != null ? { rawMeta: stored.rawMeta } : {}),
          },
        })
        if (upd.count !== 1) console.log('[register-gate-v2] register-write-skipped', { id, reason: 'row_changed_after_check' })
        if (upd.count === 1) {
          result.registered++
          await refreshRegisterPrePhotoQueueFlagsForProductId(id).catch(() => {})
          const { revalidateProductDetailCaches } = await import('@/lib/revalidate-product-detail-caches')
          const { revalidateProductListingCaches } = await import('@/lib/revalidate-product-listing-caches')
          await revalidateProductDetailCaches(id).catch(() => {})
          try {
            revalidateProductListingCaches()
          } catch {
            /* 캐시 무효화 실패는 다음 갱신 때 반영 */
          }
          // REGRESSION-FREEZE[seo-indexnow-skip-on-failure]: 자동 등록(공개 전환) → IndexNow(비차단, 키 없으면 SKIP)
          try {
            const { notifyProductPublicUrlChanged } = await import('@/lib/seo/product-index-events')
            notifyProductPublicUrlChanged({ productId: id })
          } catch {
            /* SKIP */
          }
        }
        }
        }
      }
      continue
    }

    result.held++
    for (const r of gate.reasons) result.heldByReason[r] = (result.heldByReason[r] ?? 0) + 1
    if (sw.record) {
      const photoReason = gate.reasons.some((r) => r.startsWith('photo') || r.startsWith('cover') || r.startsWith('day_'))
      {
        const { buildHealRollbackRecord } = await import('@/lib/register-gate-v2-heal')
        const { storeHealRollbackSnapshot } = await import('@/lib/heal-rollback-dir')
        const rec = buildHealRollbackRecord(id, {
          table: 'Product',
          from: {
            autoRegisterBlockReason: (p as { autoRegisterBlockReason?: string | null }).autoRegisterBlockReason ?? null,
          },
          columns: { autoRegisterBlockReason: 'set' },
          reasons: gate.reasons,
          fixCount: 0,
          fields: ['autoRegisterBlockReason', 'autoRegisterCheckedAt'],
        })
        const stored = await storeHealRollbackSnapshot({ productId: id, currentRawMeta: writeGuard.rawMeta, rec })
        if (!stored) {
          console.log('[register-gate-v2] refuse record write: no durable snapshot store (rawMeta or Ncloud)', { id })
        } else {
          const recorded = await prisma.product.updateMany({
            where: { id, registrationStatus: p.registrationStatus ?? undefined, rawMeta: writeGuard.rawMeta ?? undefined },
            data: {
              autoRegisterBlockReason: [formatAutoRegisterBlockReasons(gate.reasons), summarizePhotoExceptions(healExceptions, 200)]
                .filter(Boolean)
                .join(' | ')
                .slice(0, 500),
              autoRegisterCheckedAt: new Date(),
              ...(photoReason ? { needsImageReview: true } : {}),
              ...(stored.rawMeta != null ? { rawMeta: stored.rawMeta } : {}),
            },
          })
          if (recorded.count !== 1) console.log('[register-gate-v2] record-write-skipped', { id, reason: 'row_changed_after_check' })
        }
      }
      // REGRESSION-FREEZE[register-after-photo-1205]: 필수 사진 칸이 비었는데 사진완결 표시가 켜져 있으면 다시 계산해 끈다(목록·KPI '사진완결' 숫자 교정, 켜는 쪽은 기존 힐·셀프힐) — manifest
      const evaluatedSchedule = typeof gateProduct.schedule === 'string' ? gateProduct.schedule : p.schedule
      if (p.registerPhotosReady === true && !isRegisterPendingPhotosReady(gateProduct.bgImageUrl ?? p.bgImageUrl, evaluatedSchedule)) {
        await refreshRegisterPrePhotoQueueFlagsForProductId(id).catch(() => {})
      }
    }
  }
  }


  // 공개 상품 일차 사진 채우기·비운 칸 재채움: 등록 처리 밖의 별도 단계(채움 단계). 힐·검사·상태 전환은 하지 않는다.
  const processPublicFillRows = async (rows: PendingRow[], loopDeadlineAtMs: number, onStop: (id: string) => void): Promise<void> => {
    for (const row of rows) {
      if (shouldSkipStageForOverallCap(nowMs(), loopDeadlineAtMs)) {
        onStop(row.id)
        continue
      }
      result.publicScanned++
      const schedule = (await applyTravelDayKeywordsToRow(row)) ?? row.schedule
      const hasMainPhoto = String(row.bgImageUrl ?? '').trim() !== ''
      const missingDay = scheduleHasMissingEligiblePhotoSlot(schedule)
      if (sw.fill && autoPhotoNeedsProcessImages({ missingDay, hasMainPhoto, publicRow: true })) {
        await fillByProcessImages(row.id, hasMainPhoto, true)
      }
    }
  }

  // REGRESSION-FREEZE[site-health-hourly-1122]: 점검이 비운 칸의 상품을 같은 실행 공개 채움 맨 앞에 — manifest
  let healthRefillIds: string[] = []
  if (PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && opts?.siteHealth && sw.fill) {
    // REGRESSION-FREEZE[photo-run-cap-all-1130]: siteHealth 도 작업 마감·최소 여유를 보고 시작하고, 루프에 deadline 을 넘긴다 — manifest
    if (shouldSkipItemForOverallCap(nowMs(), workDeadline)) {
      await runRec.stage('site-health', 'time_budget', nowMs())
    } else {
    try {
      // REGRESSION-FREEZE[photo-run-pending-share-1206]: 점검은 최대 3분(12/06 00:30 회차 5.5분) — 등록대기 단계 시간을 먹지 않는다 — manifest
      const h = await runSiteHealthHourly({ origin: appOrigin(env), now: opts?.now, fetchImpl: f, clearBudget: publicLimit, deadlineAtMs: siteHealthDeadlineAtMs(nowMs(), workDeadline), nowMs })
      result.siteHealth = h.totals
      healthRefillIds = h.refillIds
      await runRec.stage('site-health', 'done', nowMs())
    } catch (e) {
      await runRec.stage('site-health', 'error', nowMs())
      console.warn('[site-health] skipped', e instanceof Error ? e.name : 'Error')
    }
    }
  }
  // 공개 상품 잘못 채워진 칸 교체: 사진 칸만, 실사진만, 못 찾으면 기존 유지 + 예외 사유
  // REGRESSION-FREEZE[photo-replace-wrong-1128]: 빈칸 채움 목록(점검 재채움 수백 개)보다 먼저 돈다 — 목록이 1시간을 넘겨 교체 단계에 닿지 못하던 01:30 실행 교정 — manifest
  let wrongRemainingIds: string[] = []
  let pendingRemainingIds: string[] = []
  // REGRESSION-FREEZE[photo-run-budget-judge-1129]: 공개·등록대기 틀린 칸 단계는 시간 한도를 나눠 쓴다(등록대기는 공개 단계가 끝난 시각부터 새 한도) — 공유하던 한도를 공개가 다 써서 등록대기가 0건이던 22:30 회차 교정 — manifest
  if (PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && sw.fill && publicLimit > 0) {
    const publicStartedAtMs = nowMs()
    if (shouldSkipStageForOverallCap(publicStartedAtMs, runDeadlineAtMs) || shouldSkipItemForOverallCap(publicStartedAtMs, workDeadline)) {
      await runRec.stage('public-wrong', 'time_budget', publicStartedAtMs)
      wrongRemainingIds = await loadRunCursor(runStateStore, 'public-wrong')
    } else {
    try {
      const publicResume = await loadRunCursor(runStateStore, 'public-wrong')
      const w = await runPublicWrongPhotoReplaceLive(prisma, (u) => probeStoredImage(u, f), {
        now: opts?.now,
        nowMs,
        resumeProductIds: publicResume,
        // REGRESSION-FREEZE[photo-run-pending-share-1206]: 공개 틀린 칸은 등록대기 단계(틀린 칸+이어하기+채움) 보장 시간을 남기고 멈춘다 — manifest
        deadlineAtMs: Math.min(clipDeadlineAtMs(publicStartedAtMs, PUBLIC_WRONG_STAGE_BUDGET_MS, runDeadlineAtMs), workDeadline, publicWrongCapAtMs(runDeadlineAtMs, autoPhotoFillStageBudgetMs(env))),
      })
      await runRec.stage('public-wrong', w.stopReason, publicStartedAtMs)
      wrongRemainingIds = w.remainingProductIds
      await saveRunCursor(runStateStore, 'public-wrong', wrongRemainingIds, nowMs, runDeadlineAtMs)
      result.wrongPhotoReplace = { scanned: w.scanned, targets: w.targets, replaced: w.replaced.length, kept: w.kept.length, deferred: w.deferred, rounds: w.rounds, waitedMs: w.waitedMs, stopReason: w.stopReason }
      // 칸별 결과 한 줄(상품·일차·사유만, 키 없음) — 교체 결과 확인 근거
      console.log(JSON.stringify({ kind: 'photo-replace-wrong-done', scanned: w.scanned, targets: w.targets, replaced: w.replaced, kept: w.kept, deferred: w.deferred, rounds: w.rounds, waitedMs: w.waitedMs, stopReason: w.stopReason }))
      result.photoExceptions += w.kept.length
    } catch (err) {
      await runRec.stage('public-wrong', 'error', publicStartedAtMs)
      logAutoPhotoAttempt({
        productId: 'public-wrong-photo',
        day: null,
        gate: 'photo-replace-wrong',
        providerErrorClass: providerErrorClass(err),
        attemptAt: new Date().toISOString(),
        result: 'failed',
      })
    }
    }
  }

  // 등록대기(pending) 틀린 칸 교체 — 공개 경로와 같은 원칙: 50상품 창·교체 예산 없이, 틀린 칸 가진 상품 먼저, 가드에 막히면 대기 후 재개. auto_unpublished 는 범위 밖.
  // REGRESSION-FREEZE[self-heal-no-cap-1128]: 등록대기도 상한 없이 틀린 칸 상품 우선 — 빈칸 채움 반복문보다 먼저 돈다 — manifest
  if (sw.fill) {
    const pendingStartedAtMs = nowMs()
    if (shouldSkipStageForOverallCap(pendingStartedAtMs, runDeadlineAtMs) || shouldSkipItemForOverallCap(pendingStartedAtMs, workDeadline)) {
      await runRec.stage('pending-wrong', 'time_budget', pendingStartedAtMs)
      pendingRemainingIds = await loadRunCursor(runStateStore, 'pending-wrong')
    } else {
    try {
      const pendingResume = await loadRunCursor(runStateStore, 'pending-wrong')
      const pw = await runPendingWrongPhotoReplaceLive(prisma, (u) => probeStoredImage(u, f), {
        now: opts?.now,
        nowMs,
        resumeProductIds: pendingResume,
        deadlineAtMs: Math.min(clipDeadlineAtMs(pendingStartedAtMs, PENDING_WRONG_STAGE_BUDGET_MS, runDeadlineAtMs), workDeadline),
      })
      await runRec.stage('pending-wrong', pw.stopReason, pendingStartedAtMs)
      pendingRemainingIds = pw.remainingProductIds
      await saveRunCursor(runStateStore, 'pending-wrong', pendingRemainingIds, nowMs, runDeadlineAtMs)
      result.pendingWrongPhotoReplace = { scanned: pw.scanned, targetProducts: pw.targetProducts, targets: pw.targets, replaced: pw.replaced, kept: pw.kept, deferred: pw.deferred, rounds: pw.rounds, waitedMs: pw.waitedMs, stopReason: pw.stopReason }
      console.log(JSON.stringify({ kind: 'photo-replace-wrong-pending-done', ...result.pendingWrongPhotoReplace }))
      result.photoExceptions += pw.kept
    } catch (err) {
      await runRec.stage('pending-wrong', 'error', pendingStartedAtMs)
      logAutoPhotoAttempt({
        productId: 'pending-wrong-photo',
        day: null,
        gate: 'photo-replace-wrong-pending',
        providerErrorClass: providerErrorClass(err),
        attemptAt: new Date().toISOString(),
        result: 'failed',
      })
    }
    }
  }

  // REGRESSION-FREEZE[photo-run-budget-judge-1129]: 등록대기 이어서 처리는 빈칸 채움 반복문 앞에서(반복문이 1시간을 넘겨도 등록대기가 먼저 처리된다) — manifest
  if (pendingRemainingIds.length > 0 && sw.fill) {
    const pendingContinuedStartedAtMs = nowMs()
    if (shouldSkipStageForOverallCap(pendingContinuedStartedAtMs, runDeadlineAtMs) || shouldSkipItemForOverallCap(pendingContinuedStartedAtMs, workDeadline)) {
      await runRec.stage('pending-wrong-continued', 'time_budget', pendingContinuedStartedAtMs)
    } else {
    try {
      const c = await runPendingWrongPhotoReplaceLive(prisma, (u) => probeStoredImage(u, f), {
        now: opts?.now,
        onlyProductIds: pendingRemainingIds,
        nowMs,
        deadlineAtMs: Math.min(clipDeadlineAtMs(pendingContinuedStartedAtMs, PENDING_WRONG_CONTINUED_STAGE_BUDGET_MS, runDeadlineAtMs), workDeadline),
      })
      await runRec.stage('pending-wrong-continued', c.stopReason, pendingContinuedStartedAtMs)
      pendingRemainingIds = c.remainingProductIds
      await saveRunCursor(runStateStore, 'pending-wrong', pendingRemainingIds, nowMs, runDeadlineAtMs)
      if (result.pendingWrongPhotoReplace) {
        result.pendingWrongPhotoReplace.continued = { replaced: c.replaced, deferred: c.deferred }
        result.pendingWrongPhotoReplace.replaced += c.replaced
        result.pendingWrongPhotoReplace.kept += c.kept
        result.pendingWrongPhotoReplace.deferred = c.deferred
        result.pendingWrongPhotoReplace.stopReason = c.stopReason
      }
      console.log(JSON.stringify({ kind: 'photo-replace-wrong-pending-continued', replaced: c.replaced, kept: c.kept, deferred: c.deferred, rounds: c.rounds, waitedMs: c.waitedMs, stopReason: c.stopReason }))
      result.photoExceptions += c.kept
    } catch (err) {
      await runRec.stage('pending-wrong-continued', 'error', pendingContinuedStartedAtMs)
      logAutoPhotoAttempt({
        productId: 'pending-wrong-photo',
        day: null,
        gate: 'photo-replace-wrong-pending-continue',
        providerErrorClass: providerErrorClass(err),
        attemptAt: new Date().toISOString(),
        result: 'failed',
      })
    }
    }
  }

  // REGRESSION-FREEZE[photo-run-order-cap-1129]: 공개 잔여(Wikimedia·확정 불일치·출처 메타 불일치) 이어서 처리는 빈칸 채움보다 앞 — manifest
  if (PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && wrongRemainingIds.length > 0 && sw.fill) {
    const publicContinuedStartedAtMs = nowMs()
    if (shouldSkipStageForOverallCap(publicContinuedStartedAtMs, runDeadlineAtMs) || shouldSkipItemForOverallCap(publicContinuedStartedAtMs, workDeadline)) {
      await runRec.stage('public-wrong-continued', 'time_budget', publicContinuedStartedAtMs)
    } else {
    try {
      const c = await runPublicWrongPhotoReplaceLive(prisma, (u) => probeStoredImage(u, f), {
        now: opts?.now,
        nowMs,
        onlyProductIds: wrongRemainingIds,
        // REGRESSION-FREEZE[photo-run-pending-share-1206]: 공개 이어하기는 채움 단계 한도를 남기고 멈춘다 — manifest
        deadlineAtMs: Math.min(clipDeadlineAtMs(publicContinuedStartedAtMs, PUBLIC_WRONG_CONTINUED_STAGE_BUDGET_MS, runDeadlineAtMs), workDeadline, publicContinuedCapAtMs(runDeadlineAtMs, autoPhotoFillStageBudgetMs(env))),
      })
      await runRec.stage('public-wrong-continued', c.stopReason, publicContinuedStartedAtMs)
      await saveRunCursor(runStateStore, 'public-wrong', c.remainingProductIds, nowMs, runDeadlineAtMs)
      if (result.wrongPhotoReplace) {
        result.wrongPhotoReplace.continued = { replaced: c.replaced.length, deferred: c.deferred }
        result.wrongPhotoReplace.replaced += c.replaced.length
        result.wrongPhotoReplace.kept += c.kept.length
        result.wrongPhotoReplace.deferred = c.deferred
        result.wrongPhotoReplace.stopReason = c.stopReason
      }
      console.log(JSON.stringify({ kind: 'photo-replace-wrong-continued', replaced: c.replaced, kept: c.kept, deferred: c.deferred, rounds: c.rounds, waitedMs: c.waitedMs, stopReason: c.stopReason }))
      result.photoExceptions += c.kept.length
    } catch (err) {
      await runRec.stage('public-wrong-continued', 'error', publicContinuedStartedAtMs)
      logAutoPhotoAttempt({
        productId: 'public-wrong-photo',
        day: null,
        gate: 'photo-replace-wrong-continue',
        providerErrorClass: providerErrorClass(err),
        attemptAt: new Date().toISOString(),
        result: 'failed',
      })
    }
    }
  }

  // REGRESSION-FREEZE[photo-pending-register-stage-1206]: 등록대기 처리 단계(사진 채움·힐·자동 검사·등록 판정·autoRegisterCheckedAt 기록) — 등록대기 상품만 대상. 공개 상품은 이 작업에서 호출 0회(photo-job-public-off-1206)이므로 틀린 칸 교체 단계 뒤 남은 회차 시간(작업 마감까지)을 모두 쓴다. 빠른 행과 채움 필요 행을 번갈아(12-11 ①, 채움 필요 행이 굶지 않게) — manifest
  {
    const registerStartedAtMs = nowMs()
    if (ids.length > 0) {
      if (shouldSkipItemForOverallCap(registerStartedAtMs, workDeadline)) {
        await runRec.stage('pending-register', 'time_budget', registerStartedAtMs)
      } else {
        let registerStop = 'done'
        try {
          await processPendingRows(
            orderPendingQuickFirst(ids, (r) =>
              autoPhotoNeedsProcessImages({ missingDay: scheduleHasMissingEligiblePhotoSlot(r.schedule), hasMainPhoto: String(r.bgImageUrl ?? '').trim() !== '', publicRow: false }),
            ),
            workDeadline,
            () => {
              registerStop = 'time_budget'
            },
          )
        } catch (err) {
          registerStop = 'error'
          console.warn('[pending-register] stopped', err instanceof Error ? err.name : 'Error')
        }
        await runRec.stage('pending-register', registerStop, registerStartedAtMs)
      }
    }
  }

  const fillGateAtMs = nowMs()
  const skipFillList = (shouldSkipStageForOverallCap(fillGateAtMs, runDeadlineAtMs) || shouldSkipItemForOverallCap(fillGateAtMs, workDeadline))
  const picked =
    PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && sw.fill && publicLimit > 0 && !skipFillList
      ? await pickPublicMissingDayProducts(publicLimit, opts?.now ?? new Date(), healthRefillIds)
      : { rows: [], frontIds: new Set<string>() }
  // REGRESSION-FREEZE[cleared-slot-queue-front-1122]: 사장님 12/06 10:42 지시로 구조 변경 — 공개 채움 단계 안에서 비운 칸 공개 상품을 맨 앞에 둔다(등록대기는 이 큐에 없다) — manifest
  const queue: PendingRow[] = orderPublicQueueClearedSlotsFirst(picked.rows, picked.frontIds)

  const fillStartedAtMs = nowMs()
  const fillDeadlineAtMs = Math.min(clipDeadlineAtMs(fillStartedAtMs, FILL_STAGE_BUDGET_MS, runDeadlineAtMs), workDeadline)
  const fillResume = await loadRunCursor(runStateStore, 'fill')
  let fillStop: 'done' | 'time_budget' = 'done'
  const fillRemaining: string[] = []
  // REGRESSION-FREEZE[photo-run-cap-fix-1129]: 상한 뒤 fill 목록·루프는 건너뛰고, 기존 fill 커서는 다시 쓰지 않는다 — manifest
  const skippedFill = skipFillList || (shouldSkipStageForOverallCap(fillStartedAtMs, runDeadlineAtMs) || shouldSkipItemForOverallCap(fillStartedAtMs, workDeadline))
  let rewriteFillCursors = true
  if (skippedFill) {
    fillStop = 'time_budget'
    rewriteFillCursors = shouldRewriteFillCursorsOnCapSkip(fillResume.length, queue.length)
    if (rewriteFillCursors) fillRemaining.push(...(fillResume.length > 0 ? fillResume : queue.map((r) => r.id)))
  } else {
  if (fillResume.length > 0) {
    const head = new Set(fillResume)
    const front = queue.filter((r) => head.has(r.id))
    const rest = queue.filter((r) => !head.has(r.id))
    queue.splice(0, queue.length, ...front, ...rest)
  }
  await processPublicFillRows(queue, fillDeadlineAtMs, (id) => {
    fillStop = 'time_budget'
    fillRemaining.push(id)
  })

  }
  if (rewriteFillCursors) await saveRunCursor(runStateStore, 'fill', fillRemaining, nowMs)
  await runRec.stage('fill', fillStop, fillStartedAtMs)

  // 야간 점검: 기존 스케줄(KST 22시~06시 구간 실행)에 붙는 단계. 공개 상품은 사진 칸만 교체하고, 외부 장애는 건너뛴다.
  // REGRESSION-FREEZE[photo-nightly-audit]: 야간 구간에서만, 실패해도 job 은 계속 — manifest
  // REGRESSION-FREEZE[photo-nightly-audit-cap-1130]: 진입은 shouldSkipStageForOverallCap(30초 최소 잔여), 점검은 deadlineAtMs, 상한 뒤 커서 재저장 없음 — manifest
  if (PUBLIC_PHOTO_STAGES_IN_REGISTER_JOB && sw.fill && isNightlyAuditWindowKst(new Date())) {
    if (!shouldSkipStageForOverallCap(nowMs(), runDeadlineAtMs)) {
      try {
        const n = await runPublicPhotoNightlyAuditLive(prisma, (u) => probeStoredImage(u, f), f, {
          deadlineAtMs: runDeadlineAtMs,
          nowMs,
        })
        result.photoExceptions += n.exceptions.length
        result.nightly = {
          ran: true,
          replaced: n.replaced.length,
          broken: n.broken,
          duplicates: n.duplicates,
          deferred: n.deferred,
          exceptions: n.exceptions.length,
        }
      } catch (err) {
        logAutoPhotoAttempt({
          productId: 'nightly',
          day: null,
          gate: 'photo-nightly-audit',
          providerErrorClass: providerErrorClass(err),
          attemptAt: new Date().toISOString(),
          result: 'failed',
        })
      }
    }
  }
  // 시도 한 줄(auto-photo-attempt)과 같이 stdout 에 남긴다. HTTP 202 ACK 는 이 요약보다 먼저 돌아간다.
  console.log(
    JSON.stringify({
      kind: 'auto-photo-done',
      runId: runRec.runId,
      scanned: result.scanned,
      filled: result.filled,
      fillFailed: result.fillFailed,
      held: result.held,
      heldByReason: result.heldByReason,
      fillFailByReason: result.fillFailByReason,
      healed: result.healed,
      photoExceptions: result.photoExceptions,
      publicScanned: result.publicScanned,
      siteHealth: result.siteHealth,
      wrongPhotoReplace: result.wrongPhotoReplace,
      pendingWrongPhotoReplace: result.pendingWrongPhotoReplace,
    }),
  )
  return result
  } finally {
    await runRec.finish()
  }
}

/**
 * 공개 상품 중 사진 채움 대상 빈 일차가 남은 상품. 실패하는 상품이 앞을 막지 않게 시각마다 시작 위치를 돌린다.
 * REGRESSION-FREEZE[register-photo-travel-day-1121]: 공개 상품 빈 일차 자동 채움(상태 전환 없음) — manifest
 */
async function pickPublicMissingDayProducts(limit: number, now: Date, priorityIds: readonly string[] = []) {
  const rows = await prisma.product.findMany({
    // 읽기 전용 조회(상태 전환 아님). 전환은 위 한 곳뿐 — register-auto-register-review-pass.test
    where: { registrationStatus: { equals: 'registered' } },
    select: { id: true, bgImageUrl: true, schedule: true, destination: true },
    orderBy: { id: 'asc' },
  })
  const eligible = rows.filter((r) => {
    const s = scheduleApplyingTravelDayKeywords(r.schedule, r.destination)
    return scheduleHasMissingEligiblePhotoSlot(s?.json ?? r.schedule)
  })
  // REGRESSION-FREEZE[cleared-slot-refill-priority-1122]: 비운 칸 기록 상품을 우선 채움 — manifest
  const cleared = await loadRecentClearedSlotProductIds(now)
  // REGRESSION-FREEZE[cleared-cap-newest-1122]: 오늘 '생성 대상'으로 끝난 상품은 우선 상한 뒤로 — manifest
  const deferred = await loadTodayGenerateTargetProductIds(now)
  const picks = mergeClearedSlotPriorityPicks(eligible, priorityIds, cleared, limit, (rest) => rotatePublicMissingDayPicks(rest, limit, now), deferred)
  // REGRESSION-FREEZE[cleared-slot-newest-first-1122]: 최근 비운 칸 상품을 점검 재채움보다 먼저 — manifest
  return { rows: clearedSlotProductsFirst(picks, cleared), frontIds: new Set<string>([...priorityIds, ...cleared]) }
}

/** 오늘(KST) 자동 채움이 '생성 대상' 예외로 끝난 상품 — 같은 날 우선 상한을 다시 차지하지 않게 뒤로 보낸다 */
async function loadTodayGenerateTargetProductIds(now: Date): Promise<Set<string>> {
  try {
    const kstMidnightUtc = new Date(Math.floor((now.getTime() + KST_OFFSET_MS) / DAY_MS) * DAY_MS - KST_OFFSET_MS)
    const rows = await prisma.assetUsageLog.findMany({
      where: { sourceType: 'autofill', selectionMode: 'photo-exception', usedAt: { gte: kstMidnightUtc }, OR: [{ notes: { contains: GENERATE_TARGET_NOTE } }, { notes: { contains: NO_REAL_PHOTO_NOTE } }] },
      select: { productId: true },
      take: 5000,
    })
    return new Set(rows.map((r) => r.productId))
  } catch {
    return new Set<string>()
  }
}

async function loadRecentClearedSlotProductIds(now: Date): Promise<string[]> {
  try {
    const rows = await prisma.assetUsageLog.findMany({
      where: {
        sourceType: 'site-health-clear',
        usedAt: { gte: new Date(now.getTime() - CLEARED_SLOT_PRIORITY_DAYS * 24 * 60 * 60 * 1000) },
      },
      select: { productId: true },
      orderBy: { usedAt: 'desc' },
      take: 2000,
    })
    return [...new Set(rows.map((r) => r.productId))]
  } catch {
    return []
  }
}
