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
  constructor(
    private readonly clock: HealPhotoFillClock = realClock,
    cap: number = DEFAULT_HEAL_PHOTO_PRODUCT_CAP,
    pacePerMinute: number = HEAL_PIXABAY_PACE_PER_MINUTE,
  ) {
    this.cap = cap
    this.pacePerMinute = pacePerMinute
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
   * Wait so the next call stays at or under pacePerMinute (default 80/min).
   * If already rate-limited, returns false and does not wait.
   */
  async waitForNextCall(): Promise<boolean> {
    if (this.deferReason) return false
    const now = this.clock.now()
    this.callTimes = this.callTimes.filter((t) => now - t < MINUTE_MS)
    if (this.callTimes.length >= this.pacePerMinute) {
      const oldest = Math.min(...this.callTimes)
      const wait = oldest + MINUTE_MS - now
      if (wait > 0) await this.clock.sleep(wait)
      const after = this.clock.now()
      this.callTimes = this.callTimes.filter((t) => after - t < MINUTE_MS)
    }
    this.callTimes.push(this.clock.now())
    return true
  }
}

export function isPixabayRateLimitStatus(status: number | null | undefined): boolean {
  return status === 429 || status === 403
}
