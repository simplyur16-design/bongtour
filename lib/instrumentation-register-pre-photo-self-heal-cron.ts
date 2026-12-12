/**
 * 등록대기 셀프힐 cron — 수집(ingest)과 분리.
 * - heal-only: 하루 수회 skipIngest로 대기열 힐 (기본 ON)
 * - night ingest: ENABLE_REGISTER_PRE_PHOTO_LISTING_INGEST=1 일 때만 야간 창 수집+힐
 * REGRESSION-FREEZE[register-pre-photo-self-heal]: instrumentation 사진 생성 금지 — manifest
 * REGRESSION-FREEZE[register-pre-photo-heal-cron-always]: ingest off여도 heal-only cron — manifest
 * REGRESSION-FREEZE[register-listing-ingest-opt-in]: listing ingest default off — manifest
 * REGRESSION-FREEZE[register-admin-lane-pre-photo]: 힐 후 검증 스탬프 — manifest
 * REGRESSION-FREEZE[register-listing-discover-playwright]: 야간 창 ingest — manifest
 * REGRESSION-FREEZE[register-pre-photo-ingest-three-per-supplier-night-window]: 22:00–10:00 — manifest
 * REGRESSION-FREEZE[register-pre-photo-ingest-all-canonical-suppliers]: 창 동안 할당량까지 — manifest
 * REGRESSION-FREEZE[register-pre-photo-ingest-night-leftover-not-quota]: leftover pending ≠ 오늘 할당량 — manifest
 * REGRESSION-FREEZE[register-pre-photo-ingest-db-budget]: night ingest heal 상한·probe off — manifest
 * production + DATABASE_URL. 비활성: DISABLE_REGISTER_PRE_PHOTO_SELF_HEAL_CRON=1
 */
import {
  resolveInstrumentationProcessRole,
  shouldRunBackgroundCrons,
  type InstrumentationProcessRole,
} from '@/lib/instrumentation-process-role'
import { resolvePhotoJobSwitches } from '@/lib/photo-job-switches-1206'
import {
  isRegisterListingIngestCronEnabled,
  isRegisterPrePhotoHealOnlyCronEnabled,
  registerIngestNightMaxTotal,
  registerIngestShouldYieldToEsimSms,
  shouldRegisterRegisterListingIngestNightCron,
} from '@/lib/register-listing-ingest-cron-gate'
import {
  createdTonightFillsRegisterPrePhotoIngestQuota,
  pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown,
  registerPrePhotoIngestNightWindowId,
  remainingRegisterPrePhotoIngestTonight,
  shouldRunRegisterPrePhotoIngestNightTick,
} from '@/lib/register-pre-photo-ingest-night-window'

/** KST — 수집 없이도 대기열 힐 (06/14/22시) */
export const REGISTER_PRE_PHOTO_HEAL_ONLY_CRON = '15 6,14,22 * * *'
/**
 * KST — 매시 30분 사진 자동 회차(site-health·공개/등록대기 틀린 칸·이어하기·빈칸 채움).
 * 하루 3번이면 배포 재시작에 실행이 끊겨 다음 8시간을 놓친다(11/21 22:30 실행이 22:45 배포로 중단).
 * 2026-12-01: web(HTTP) 프로세스에서 돌면 회차 단계 시작마다 홈·robots 가 수 분 무응답 → worker 에서만 등록
 * (사장님 12/01 13:29 '1번 사진 작업을 작업 서버로 이전').
 * 겹침은 역할 판별(web 은 등록 안 함)과 같은 프로세스의 autoPhotoTickRunning 으로 막는다.
 */
export const REGISTER_AUTO_PHOTO_WHEN_HEAL_DISABLED_CRON = '30 * * * *'
/** 같은 값의 새 이름(매시 사진 회차) */
export const REGISTER_AUTO_PHOTO_HOURLY_CRON = REGISTER_AUTO_PHOTO_WHEN_HEAL_DISABLED_CRON
/** KST — 야간 창(22–10) 종료 직후 수집·힐 다이제스트 1통 */
export const REGISTER_PRE_PHOTO_INGEST_DIGEST_CRON = '5 10 * * *'

let healOnlyTickRunning = false
let autoPhotoTickRunning = false
let ingestNightTickRunning = false
/** 이 프로세스에 매시 사진 회차 cron 이 등록됐으면 셀프힐 틱은 사진 작업을 부르지 않는다(하루 3번 겹쳐 돌지 않게). */
let hourlyAutoPhotoCronRegistered = false

/**
 * 매시 사진 회차 cron 을 이 프로세스에 등록할지.
 * - background 역할(worker, 비운영 all)만. web·fulfill 은 등록하지 않는다(web·worker 동시 실행 0).
 * - 사진·등록 스위치(BONGTOUR_AUTO_PHOTO_FILL / BONGTOUR_AUTO_REGISTER_FLIP / BONGTOUR_AUTO_REGISTER_RECORD)가 하나라도 켜져 있어야 한다.
 * - 셀프힐 cron 이 켜져 있어도 등록한다(worker 는 셀프힐을 돌린다). 그때 셀프힐 틱은 사진 작업을 건너뛴다.
 * REGRESSION-FREEZE[register-auto-photo-web-when-heal-disabled]: 사진 회차는 worker 에서만 — web 은 false — manifest
 */
export function shouldScheduleHourlyAutoPhotoCron(input: {
  role: InstrumentationProcessRole
  anySwitchOn: boolean
}): boolean {
  if (!shouldRunBackgroundCrons(input.role)) return false
  return input.anySwitchOn
}

/** 셀프힐 틱 안의 사진 작업을 부를지. 매시 회차가 이 프로세스에 있으면 그쪽이 맡는다. */
export function shouldHealTickRunAutoPhoto(input: {
  role: InstrumentationProcessRole
  hourlyCronRegistered: boolean
  anySwitchOn: boolean
  autoPhotoRunning: boolean
}): 'run' | 'switches_off' | 'not_worker' | 'hourly_cron_owns' | 'already_running' {
  if (!input.anySwitchOn) return 'switches_off'
  // web 에서 셀프힐이 켜져도(DISABLE_REGISTER_PRE_PHOTO_SELF_HEAL_CRON 해제) 사진 작업은 부르지 않는다
  if (!shouldRunBackgroundCrons(input.role)) return 'not_worker'
  if (input.hourlyCronRegistered) return 'hourly_cron_owns'
  if (input.autoPhotoRunning) return 'already_running'
  return 'run'
}
const ingestNightLastAttemptAtMs: Record<string, number> = {}

/**
 * 매시 30분 사진 회차를 worker 에만 등록한다.
 * 이전(11/21 PR148~): 웹은 DISABLE_REGISTER_PRE_PHOTO_SELF_HEAL_CRON=1 + 스위치 켬, 워커는 스위치 없음(switches_off)이라
 * 웹 프로세스에 등록돼 HTTP 와 같은 이벤트 루프에서 돌았다. 이제 역할이 background 가 아니면 등록하지 않는다.
 * worker 에 스위치 env 가 없으면 등록되지 않고 이유를 로그로 남긴다(설정 이름만, 값 없음).
 * REGRESSION-FREEZE[register-auto-photo-web-when-heal-disabled]: web 은 등록 안 함, worker 에서만 — manifest
 */
export function startInstrumentationRegisterAutoPhotoHourlyCron(): void {
  const role = resolveInstrumentationProcessRole()
  void import('@/lib/register-auto-photo-register-job')
    .then(() => {
      // 1206: worker 는 FILL 미설정이어도 fill 이 기본 켜짐(명시적 끄기만 존중) — lib/photo-job-switches-1206.ts
      const switches = resolvePhotoJobSwitches(process.env, role)
      const anySwitchOn = switches.fill || switches.flip || switches.record
      if (!shouldScheduleHourlyAutoPhotoCron({ role, anySwitchOn })) {
        console.log(
          `[register-auto-photo-cron] not registered: role=${role} anySwitchOn=${anySwitchOn} (worker only; switches BONGTOUR_AUTO_PHOTO_FILL/BONGTOUR_AUTO_REGISTER_FLIP/BONGTOUR_AUTO_REGISTER_RECORD)`,
        )
        return
      }
      return import('node-cron').then((m) => {
        const cron = m.default
        cron.schedule(
          REGISTER_AUTO_PHOTO_HOURLY_CRON,
          () => {
            void tickRegisterAutoPhotoHourly(role)
          },
          { timezone: 'Asia/Seoul' },
        )
        hourlyAutoPhotoCronRegistered = true
        console.log(
          `[register-auto-photo-cron] registered: ${REGISTER_AUTO_PHOTO_HOURLY_CRON} (Asia/Seoul, role=${role})`,
        )
      })
    })
    .catch((e) => {
      console.error('[register-auto-photo-cron] failed to register', e)
    })
}

async function tickRegisterAutoPhotoHourly(role: InstrumentationProcessRole): Promise<void> {
  if (!(process.env.DATABASE_URL ?? '').trim()) {
    console.warn('[register-auto-photo-cron] skip: DATABASE_URL')
    return
  }
  // 같은 프로세스(worker)의 셀프힐 틱(06·14·22시 15분)이 아직 돌거나 다른 사진 작업이 돌면 이번 시각은 건너뛴다(겹침 0)
  if (healOnlyTickRunning || autoPhotoTickRunning) return
  autoPhotoTickRunning = true
  try {
    const { runAutoPhotoRegisterJob } = await import('@/lib/register-auto-photo-register-job')
    const switches = resolvePhotoJobSwitches(process.env, role)
    if (!switches.fill && !switches.flip && !switches.record) {
      console.log('[register-auto-photo-cron] auto-photo skip: switches_off')
      return
    }
    // REGRESSION-FREEZE[site-health-hourly-1122]: 매시 틱에서만 사진·SEO·AEO 점검을 같이 돌린다 — manifest
    const photo = await runAutoPhotoRegisterJob({ limit: 50, siteHealth: true })
    console.log(
      '[register-auto-photo-cron] auto-photo-done',
      JSON.stringify({
        scanned: photo.scanned,
        filled: photo.filled,
        fillFailed: photo.fillFailed,
        registered: photo.registered,
        held: photo.held,
        publicScanned: photo.publicScanned,
        siteHealth: photo.siteHealth,
        fillFailByReason: photo.fillFailByReason,
        heldByReason: photo.heldByReason,
      }),
    )
  } catch (e) {
    console.error('[register-auto-photo-cron] error', e)
  } finally {
    autoPhotoTickRunning = false
  }
}

export function startInstrumentationRegisterPrePhotoSelfHealCron(): void {
  if (!isRegisterPrePhotoHealOnlyCronEnabled()) {
    console.log(
      '[register-pre-photo-self-heal-cron] skipped — DISABLE_REGISTER_PRE_PHOTO_SELF_HEAL_CRON=1',
    )
    return
  }

  void import('node-cron')
    .then((m) => {
      const cron = m.default
      cron.schedule(REGISTER_PRE_PHOTO_HEAL_ONLY_CRON, () => {
        void tickRegisterPrePhotoHealOnlyCron()
      }, { timezone: 'Asia/Seoul' })
      console.log(
        `[register-pre-photo-self-heal-cron] heal-only registered: ${REGISTER_PRE_PHOTO_HEAL_ONLY_CRON} (Asia/Seoul, skipIngest)`,
      )

      // REGRESSION-FREEZE[register-listing-ingest-opt-in]: listing ingest default off — manifest
      if (!isRegisterListingIngestCronEnabled()) {
        console.log(
          '[register-pre-photo-self-heal-cron] night ingest skipped — ENABLE_REGISTER_PRE_PHOTO_LISTING_INGEST=1 to resume',
        )
        return
      }
      if (!shouldRegisterRegisterListingIngestNightCron()) {
        console.log(
          '[register-pre-photo-self-heal-cron] night ingest skipped on web — run ingest on worker only',
        )
        return
      }

      // 야간 수집(예전 22시~10시 매분 틱 cron 2개)은 02:00 정기 창 안 단계로 옮겼다
      // (runRegisterPrePhotoIngestInPriceWindow ← lib/price-window-0200-extras.ts, 사장님 2026-12-12 09:09). 여기서는 다이제스트만 등록.
      cron.schedule(
        REGISTER_PRE_PHOTO_INGEST_DIGEST_CRON,
        () => {
          void import('@/lib/register-pre-photo-ingest-digest').then(({ maybeSendRegisterPrePhotoIngestDigest }) =>
            maybeSendRegisterPrePhotoIngestDigest(),
          )
        },
        { timezone: 'Asia/Seoul' },
      )
      console.log(
        '[register-pre-photo-self-heal-cron] night ingest runs inside the 02:00 price window (lib/price-window-0200-extras.ts, until-quota)',
      )
      console.log(
        `[register-pre-photo-self-heal-cron] ingest digest registered: ${REGISTER_PRE_PHOTO_INGEST_DIGEST_CRON} (Asia/Seoul)`,
      )
    })
    .catch((e) => {
      console.error('[register-pre-photo-self-heal-cron] failed to load node-cron', e)
    })
}

/** 대기열만 힐 — 수집 없음. GitHub Actions·서버 공통 경로. */
async function tickRegisterPrePhotoHealOnlyCron(): Promise<void> {
  if (!(process.env.DATABASE_URL ?? '').trim()) {
    console.warn('[register-pre-photo-heal-only-cron] skip: DATABASE_URL')
    return
  }
  // 승인 재수집(parse2-recollect-1206) 실행 중이면 이번 회차는 건너뛴다(봉실장 21:56) — lib/parse2/recollect/active-1206.ts
  {
    const { deferIfRecollect1206Active } = await import('@/lib/parse2/recollect/active-1206')
    if (await deferIfRecollect1206Active('register-pre-photo-heal-only-cron')) return
  }
  // REGRESSION-FREEZE[register-pre-photo-ingest-db-budget]: ingest 중 heal-only 스킵 — manifest
  if (ingestNightTickRunning) {
    console.log('[register-pre-photo-heal-only-cron] skip: ingest night tick running')
    return
  }
  if (healOnlyTickRunning) return
  healOnlyTickRunning = true
  try {
    const { runRegisterPrePhotoDailyJob } = await import('@/lib/register-pre-photo-daily-job')
    const { registerPrePhotoHealOnlyOpts } = await import('@/lib/register-pre-photo-ingest-db-budget')
    const budget = registerPrePhotoHealOnlyOpts()
    // REGRESSION-FREEZE[register-pre-photo-heal-cron-always]: skipIngest: true 리터럴 유지 — manifest
    const result = await runRegisterPrePhotoDailyJob({
      skipIngest: true,
      probeImageUrls: budget.probeImageUrls,
      healLimit: budget.healLimit,
    })
    console.log('[register-pre-photo-heal-only-cron]', result)
    // REGRESSION-FREEZE[register-auto-photo-register-schedule]: 셀프힐과 같은 KST 시각에 사진 작업. 스위치가 모두 꺼지면 호출하지 않음. 이 틱의 healOnlyTickRunning 이 겹침을 막음 — manifest
    const { runAutoPhotoRegisterJob } = await import('@/lib/register-auto-photo-register-job')
    const switches = resolvePhotoJobSwitches(process.env, resolveInstrumentationProcessRole())
    const healPhoto = shouldHealTickRunAutoPhoto({
      role: resolveInstrumentationProcessRole(),
      hourlyCronRegistered: hourlyAutoPhotoCronRegistered,
      anySwitchOn: switches.fill || switches.flip || switches.record,
      autoPhotoRunning: autoPhotoTickRunning,
    })
    if (!switches.fill && !switches.flip && !switches.record) {
      console.log('[register-pre-photo-heal-only-cron] auto-photo skip: switches_off')
    } else if (healPhoto !== 'run') {
      console.log(`[register-pre-photo-heal-only-cron] auto-photo skip: ${healPhoto}`)
    } else {
      autoPhotoTickRunning = true
      const photo = await runAutoPhotoRegisterJob({ limit: 50 }).finally(() => {
        autoPhotoTickRunning = false
      })
      console.log(
        '[register-pre-photo-heal-only-cron] auto-photo-done',
        JSON.stringify({
          scanned: photo.scanned,
          filled: photo.filled,
          fillFailed: photo.fillFailed,
          fillFailByReason: photo.fillFailByReason,
          heldByReason: photo.heldByReason,
        }),
      )
    }
    const { recordRegisterPrePhotoIngestDigestFromJobResult, maybeSendRegisterPrePhotoIngestDigest } =
      await import('@/lib/register-pre-photo-ingest-digest')
    recordRegisterPrePhotoIngestDigestFromJobResult(result)
    // 창 종료 후 첫 heal-only(14:15 등)에서도 미발송이면 1회 시도
    void maybeSendRegisterPrePhotoIngestDigest()
  } catch (e) {
    console.error('[register-pre-photo-heal-only-cron] error', e)
  } finally {
    healOnlyTickRunning = false
  }
}

async function tickRegisterPrePhotoIngestNightCron(): Promise<void> {
  if (!(process.env.DATABASE_URL ?? '').trim()) {
    console.warn('[register-pre-photo-self-heal-cron] skip: DATABASE_URL')
    return
  }
  // 승인 재수집(parse2-recollect-1206) 실행 중이면 이번 회차는 건너뛴다(봉실장 21:56) — lib/parse2/recollect/active-1206.ts
  {
    const { deferIfRecollect1206Active } = await import('@/lib/parse2/recollect/active-1206')
    if (await deferIfRecollect1206Active('register-pre-photo-ingest-night-cron')) return
  }
  const yieldCheck = await registerIngestShouldYieldToEsimSms()
  if (yieldCheck.skip) {
    console.log(
      `[register-pre-photo-self-heal-cron] skip ingest: esim notify pending ${yieldCheck.pending}`,
    )
    return
  }
  const now = new Date()
  const windowId = registerPrePhotoIngestNightWindowId(now)
  if (!windowId) return
  if (ingestNightTickRunning) return

  const { countRegisterPrePhotoIngestCreatedTonight } = await import(
    '@/lib/register-pre-photo-ingest-night-progress'
  )
  const createdTonight = await countRegisterPrePhotoIngestCreatedTonight(windowId)
  const createdTotal = Object.values(createdTonight).reduce((a, n) => a + n, 0)
  const maxTotal = registerIngestNightMaxTotal()
  if (createdTotal >= maxTotal) {
    console.log(
      '[register-pre-photo-self-heal-cron] skip ingest: night max total reached',
      JSON.stringify({ createdTotal, maxTotal }),
    )
    return
  }
  const quotaFilled = createdTonightFillsRegisterPrePhotoIngestQuota(createdTonight)
  if (!shouldRunRegisterPrePhotoIngestNightTick(now, quotaFilled)) return
  const nextSupplier = pickNextRegisterPrePhotoIngestNightSupplierAfterCooldown(
    createdTonight,
    ingestNightLastAttemptAtMs,
    now.getTime(),
  )
  if (!nextSupplier) return

  // REGRESSION-FREEZE[register-pre-photo-ingest-db-budget]: heal-only 와 동시 실행 금지 — manifest
  if (healOnlyTickRunning) {
    console.log('[register-pre-photo-self-heal-cron] skip ingest: heal-only tick running')
    return
  }
  ingestNightTickRunning = true
  ingestNightLastAttemptAtMs[nextSupplier] = now.getTime()
  try {
    const { runRegisterPrePhotoDailyJob } = await import('@/lib/register-pre-photo-daily-job')
    const { registerPrePhotoIngestNightHealOpts } = await import(
      '@/lib/register-pre-photo-ingest-db-budget'
    )
    const remainingSupplier = remainingRegisterPrePhotoIngestTonight(createdTonight, nextSupplier)
    const remainingTotal = Math.max(0, maxTotal - createdTotal)
    const remaining = Math.min(remainingSupplier, remainingTotal)
    if (remaining <= 0) return
    const budget = registerPrePhotoIngestNightHealOpts()
    const result = await runRegisterPrePhotoDailyJob({
      ...budget,
      onlySuppliers: [nextSupplier],
      perSupplier: remaining,
    })
    console.log('[register-pre-photo-self-heal-cron]', nextSupplier, remaining, result)
    const { recordRegisterPrePhotoIngestDigestFromJobResult } = await import(
      '@/lib/register-pre-photo-ingest-digest'
    )
    recordRegisterPrePhotoIngestDigestFromJobResult(result)
  } catch (e) {
    console.error('[register-pre-photo-self-heal-cron] error', e)
  } finally {
    ingestNightTickRunning = false
  }
}

/** 02:00 정기 창 안 야간 수집 — 공급사 수만큼 틱(공급사별 쿨다운으로 한 번씩), 할당량·총량 상한·eSIM 양보·힐 동시 실행 금지는 기존 틱 그대로 */
export const REGISTER_PRE_PHOTO_INGEST_WINDOW_TICKS = 7
export async function runRegisterPrePhotoIngestInPriceWindow(): Promise<{ ran: boolean; why?: string; ticks: number }> {
  if (!isRegisterListingIngestCronEnabled()) return { ran: false, why: 'ingest_disabled', ticks: 0 }
  if (!shouldRegisterRegisterListingIngestNightCron()) return { ran: false, why: 'not_worker', ticks: 0 }
  let ticks = 0
  for (let i = 0; i < REGISTER_PRE_PHOTO_INGEST_WINDOW_TICKS; i += 1) {
    await tickRegisterPrePhotoIngestNightCron()
    ticks += 1
  }
  return { ran: true, ticks }
}

/** 테스트·다이제스트용 — 야간 ingest tick 진입점 */
export async function __tickRegisterPrePhotoIngestNightCronForTest(): Promise<void> {
  await tickRegisterPrePhotoIngestNightCron()
}
