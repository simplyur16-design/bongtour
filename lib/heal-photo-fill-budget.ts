/**
 * Gate v2 Pixabay fill budget for the register worker.
 * 사장님 원문(23:54): "매시간 상품 20개~30개씩하시지요"
 * 사장님 원문(23:55:59): "그럼 더 빨리하시는게 어떻겠습니까?"
 * 「매시간 100개」는 봉실장 전달 숫자(23:56:03). 기본값을 100으로 두고 env 로 조정한다.
 * 공식 한도 100회/60초 아래, 분당 80회 이하로 간격을 둔다. 429면 이번 회차 나머지는 다음으로 미룬다(재시도 폭주 금지).
 */
export const HEAL_PHOTO_PRODUCT_CAP_ENV = 'BONGTOUR_HEAL_PHOTO_PRODUCT_CAP'
export const DEFAULT_HEAL_PHOTO_PRODUCT_CAP = 100
export const HEAL_PIXABAY_PACE_PER_MINUTE = 80
/**
 * 사장님 16:10 '속도텀을 1초~2초 주면 되잖아?' — Pixabay 검색과 사진(largeImageURL) 내려받기 모두
 * 요청 사이에 1.2~1.8초 간격을 둔다(14:30·15:30 회차 모두 검색 4회 직후 내려받기가 연달아 나가 429).
 * 간격은 검색·내려받기가 한 줄로 공유한다. 분당 80회 상한은 두 종류 합산으로 그대로 유지한다.
 */
export const PIXABAY_REQUEST_GAP_MIN_MS = 1200
export const PIXABAY_REQUEST_GAP_MAX_MS = 1800
/**
 * 사진(largeImageURL) 내려받기는 검색보다 더 느리게: 직전 요청(검색·내려받기)과 2~3초 간격(사장님 18:20 후속,
 * 17:30 회차에서 1.2~1.8초 간격으로도 이미지 429 6건).
 */
export const PIXABAY_IMAGE_GAP_MIN_MS = 2000
export const PIXABAY_IMAGE_GAP_MAX_MS = 3000
/** 사진 내려받기 429 뒤 다음 요청 전 추가 대기 20~30초(재시도 폭주 금지) */
export const PIXABAY_IMAGE_429_COOLDOWN_MS = 20_000
export const PIXABAY_IMAGE_429_COOLDOWN_MAX_MS = 30_000
/** 사진 내려받기 429가 이만큼 연속이면 이 회차는 멈춘다(칸 하나만 429면 그 칸만 건너뜀) */
export const PIXABAY_IMAGE_429_CONSECUTIVE_STOP = 3
const MINUTE_MS = 60_000

export function healPhotoProductCap(env: Record<string, string | undefined> = process.env): number {
  const raw = (env[HEAL_PHOTO_PRODUCT_CAP_ENV] ?? '').trim()
  const n = Number(raw)
  if (Number.isFinite(n) && n > 0) return Math.min(500, Math.floor(n))
  return DEFAULT_HEAL_PHOTO_PRODUCT_CAP
}

export type HealPhotoFillClock = {
  now(): number
  sleep(ms: number): Promise<void>
}

const realClock: HealPhotoFillClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
}

export type HealPhotoFillSpacing = {
  gapMinMs: number
  gapMaxMs: number
  random: () => number
}

const DEFAULT_SPACING: HealPhotoFillSpacing = {
  gapMinMs: PIXABAY_REQUEST_GAP_MIN_MS,
  gapMaxMs: PIXABAY_REQUEST_GAP_MAX_MS,
  random: Math.random,
}

export type HealPhotoFillDeferReason = 'product_cap' | 'rate_limited' | null

/**
 * Per-run state: product cap, ≤80 calls/min pacing, and 429/403 deferral of remaining products.
 */
export class HealPhotoFillRun {
  readonly cap: number
  readonly pacePerMinute: number
  private filledProducts = 0
  private callTimes: number[] = []
  private deferReason: HealPhotoFillDeferReason = null
  private lastRequestAt: number | null = null
  private cooldownUntil = 0
  private consecutiveImage429 = 0
  private imageSkipped429 = 0
  private readonly spacing: HealPhotoFillSpacing
  constructor(
    private readonly clock: HealPhotoFillClock = realClock,
    cap: number = DEFAULT_HEAL_PHOTO_PRODUCT_CAP,
    pacePerMinute: number = HEAL_PIXABAY_PACE_PER_MINUTE,
    spacing: Partial<HealPhotoFillSpacing> = {},
  ) {
    this.cap = cap
    this.pacePerMinute = pacePerMinute
    this.spacing = { ...DEFAULT_SPACING, ...spacing }
  }

  /** 사진 내려받기 429로 건너뛴 칸 수(이 회차) */
  get imageSlotsSkippedBy429(): number {
    return this.imageSkipped429
  }

  get deferred(): HealPhotoFillDeferReason {
    return this.deferReason
  }

  get productsFilled(): number {
    return this.filledProducts
  }

  /** Whether this run may start Pixabay fill for another product. */
  canStartProduct(): boolean {
    if (this.deferReason) return false
    return this.filledProducts < this.cap
  }

  noteProductStarted(): void {
    this.filledProducts += 1
  }

  noteDeferred(reason: Exclude<HealPhotoFillDeferReason, null>): void {
    this.deferReason = reason
  }

  /** Call when a Pixabay HTTP status is 429 or 403: stop this run, no retry storm. */
  noteHttpStatus(status: number): void {
    if (status === 429 || status === 403) this.deferReason = 'rate_limited'
  }

  noteStopped(): void {
    this.deferReason = 'rate_limited'
  }

  /**
   * 사진 내려받기가 429(HTTP)일 때: 그 칸만 건너뛴다(보류 유지). 회차는 멈추지 않는다.
   * 연속 PIXABAY_IMAGE_429_CONSECUTIVE_STOP 번이면 폭주 방지로 이 회차를 멈춘다.
   * 다음 요청 전 PIXABAY_IMAGE_429_COOLDOWN_MS 를 더 기다린다.
   */
  noteImage429(): 'skip_slot' | 'stop_run' {
    this.imageSkipped429 += 1
    this.consecutiveImage429 += 1
    const coolSpan = PIXABAY_IMAGE_429_COOLDOWN_MAX_MS - PIXABAY_IMAGE_429_COOLDOWN_MS
    this.cooldownUntil = this.clock.now() + PIXABAY_IMAGE_429_COOLDOWN_MS + this.spacing.random() * coolSpan
    if (this.consecutiveImage429 >= PIXABAY_IMAGE_429_CONSECUTIVE_STOP) {
      this.deferReason = 'rate_limited'
      return 'stop_run'
    }
    return 'skip_slot'
  }

  /** 사진 내려받기가 성공했을 때만 연속 429 횟수를 0으로(문과장 16:43). 403/404/5xx에는 호출하지 않는다. */
  noteImageNot429(): void {
    this.consecutiveImage429 = 0
  }

  /** 사진 내려받기 직전 호출. 직전 요청과 2~3초 간격, 검색과 같은 분당 상한을 공유한다. */
  waitForImageDownload(): Promise<boolean> {
    return this.waitForNextCall(PIXABAY_IMAGE_GAP_MIN_MS, PIXABAY_IMAGE_GAP_MAX_MS)
  }

  /**
   * Wait so the next call stays at or under pacePerMinute (default 80/min), with a 1.2~1.8s gap between any two
   * Pixabay requests (search or image download). If already rate-limited, returns false and does not wait.
   */
  async waitForNextCall(gapMinMs: number = this.spacing.gapMinMs, gapMaxMs: number = this.spacing.gapMaxMs): Promise<boolean> {
    if (this.deferReason) return false
    {
      const t = this.clock.now()
      const span = Math.max(0, gapMaxMs - gapMinMs)
      const gap = gapMinMs + this.spacing.random() * span
      const gapWait = this.lastRequestAt == null ? 0 : this.lastRequestAt + gap - t
      const coolWait = this.cooldownUntil - t
      const wait = Math.max(gapWait, coolWait)
      if (wait > 0) await this.clock.sleep(wait)
    }
    const now = this.clock.now()
    this.callTimes = this.callTimes.filter((t) => now - t < MINUTE_MS)
    if (this.callTimes.length >= this.pacePerMinute) {
      const oldest = Math.min(...this.callTimes)
      const wait = oldest + MINUTE_MS - now
      if (wait > 0) await this.clock.sleep(wait)
      const after = this.clock.now()
      this.callTimes = this.callTimes.filter((t) => after - t < MINUTE_MS)
    }
    const at = this.clock.now()
    this.callTimes.push(at)
    this.lastRequestAt = at
    return true
  }
}

export function isPixabayRateLimitStatus(status: number | null | undefined): boolean {
  return status === 429 || status === 403
}
