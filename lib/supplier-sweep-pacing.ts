/**
 * 공급사 일일 sweep(cron) 수집 페이싱 + 차단 감지 시 일시정지·운영 알림.
 *
 * REGRESSION-FREEZE[supplier-sweep-pacing]
 *  - 상품 간 random 딜레이(기본 1.5~3.5s, env `SUPPLIER_SWEEP_DELAY_MIN_MS`/`SUPPLIER_SWEEP_DELAY_MAX_MS`).
 *  - 공급사 거절(403/429/503·captcha·access denied 등) 연속 N회(기본 2, env `SUPPLIER_SWEEP_REFUSAL_THRESHOLD`)
 *    → 해당 공급사 남은 루프 중단 + 프로세스 메모리 일시정지(기본 6h, env `SUPPLIER_SWEEP_PAUSE_MS`)
 *    → `sendAdminOperationalLms` 1회 알림 (`MASTER_INTEGRITY_ALERT_DRY_RUN` 준수).
 *  - 연결 문제(가드 network_error: 시간 초과·ECONNRESET 등 재시도 1번 뒤에도 실패)는 '거절'이 아니다 — 6시간 일시정지·문자 없음.
 *    그 상품만 건너뛰고(로그에 오류 code·단계) 02시 창 안에서는 같은 공급사의 다음 상품으로 바로 이어 간다(사장님 2026-12-12 11:19,
 *    priceWindowResumeAfterNetworkSkip). 페이서를 거치지 않은 멈춤만 02시 창이 30~60분 쿨다운 뒤 이어서 수집한다(lib/price-window-0200.ts).
 *  - DB 스키마 변경 없음: 일시정지 상태는 단일 인스턴스(현 Railway) 프로세스 메모리. 재시작 시 해제.
 *  - 신규 등록 상품도 동일 sweep 루프를 타므로 자동 적용.
 */

import { priceWindowProductGapMs, priceWindowResumeAfterNetworkSkip, priceWindowShouldStopSupplier } from '@/lib/price-window-humanlike'
import type { RecollectHardStopError } from '@/lib/parse2/recollect/guard'

export type SupplierSweepPacerOptions = {
  minDelayMs?: number
  maxDelayMs?: number
  refusalThreshold?: number
  pauseMs?: number
  sleep?: (ms: number) => Promise<void>
  alert?: (text: string) => Promise<unknown>
  now?: () => number
  random?: () => number
}

export type SupplierSweepPacer = {
  readonly supplierKey: string
  /** 다음 상품 진행 여부. false 면 호출자는 루프를 break. 두 번째 상품부터 딜레이. */
  beforeProduct(): Promise<boolean>
  /** 상품 처리 중 예외 — 거절 신호면 연속 카운트, 임계 도달 시 일시정지 + 알림. */
  onError(err: unknown): Promise<void>
  isPaused(): boolean
  pauseReason(): string | null
}

const REFUSAL_PATTERNS: RegExp[] = [
  /\b(?:status|http|code)\s*[:=]?\s*(?:403|429|503)\b/i,
  /\b(?:403|429|503)\b\s*(?:forbidden|too many|service unavailable)/i,
  /(?:failed|error|fetch)\s*[:=]?\s*(?:403|429|503)\b/i,
  /\btoo many requests\b/i,
  /\bforbidden\b/i,
  /\baccess denied\b/i,
  /\brate[ -]?limit/i,
  /\bcaptcha\b/i,
  /\bcloudflare\b/i,
  /\bblocked\b/i,
  /\bbot detect/i,
  /비정상적인 접근|접근이 차단|접근 제한|요청이 너무 많/,
]

/** 예외/응답 메시지가 공급사 측 거절(차단·레이트리밋)로 보이는지. 네트워크 타임아웃·파싱 오류는 false. */
export function isSupplierRefusalError(err: unknown): boolean {
  if (err == null) return false
  const anyErr = err as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } }
  const status = Number(anyErr.status ?? anyErr.statusCode ?? anyErr.response?.status)
  if (status === 403 || status === 429 || status === 503) return true
  // 연결 문제(network_error)는 거절이 아니다 — 6시간 정지·문자는 403·429·5xx·빈 응답 등 막힘 신호에만
  if (isRecollectHardStopError(err)) return !isRecollectNetworkError(err)
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err)
  return REFUSAL_PATTERNS.some((re) => re.test(msg))
}

/**
 * 가드(lib/parse2/recollect/guard.ts)가 막힘 신호(403·429·5xx·빈 응답·연결 실패)로 던진 즉시 정지 오류.
 * 연속 횟수를 기다리지 않고 첫 번째에서 바로 이 공급사 남은 루프를 멈춘다(02시 정기 가격 창의 '막힘 즉시 멈춤').
 */
export function isRecollectHardStopError(err: unknown): boolean {
  return err instanceof Error && err.name === 'RecollectHardStopError'
}

/** 가드가 연결 실패(재시도 1번 뒤에도 실패)로 던진 정지 오류 */
export function isRecollectNetworkError(err: unknown): boolean {
  return isRecollectHardStopError(err) && (err as RecollectHardStopError).reason === 'network_error'
}

const pausedUntilBySupplier = new Map<string, { until: number; reason: string }>()

function envInt(name: string, fallback: number): number {
  const v = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(v) && v >= 0 ? v : fallback
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function defaultAlert(text: string): Promise<unknown> {
  const { sendAdminOperationalLms } = await import('@/lib/notification-service')
  return sendAdminOperationalLms(text)
}

/** 테스트·운영 수동 해제용. */
export function clearSupplierSweepPause(supplierKey?: string): void {
  if (supplierKey) pausedUntilBySupplier.delete(supplierKey)
  else pausedUntilBySupplier.clear()
}

export function getSupplierSweepPause(
  supplierKey: string,
  now: number = Date.now(),
): { until: number; reason: string } | null {
  const p = pausedUntilBySupplier.get(supplierKey)
  if (!p) return null
  if (p.until <= now) {
    pausedUntilBySupplier.delete(supplierKey)
    return null
  }
  return p
}

export function createSupplierSweepPacer(
  supplierKey: string,
  opts: SupplierSweepPacerOptions = {},
): SupplierSweepPacer {
  const inTest = Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test'
  // 02시 가격 창 안: 상품 사이 20~45초(사람이 다음 상품으로 넘어가듯). 환경변수·옵션으로 줄일 수 없다.
  const windowGap = priceWindowProductGapMs()
  const minDelay = windowGap ? Math.max(windowGap.minMs, opts.minDelayMs ?? 0) : (opts.minDelayMs ?? (inTest ? 0 : envInt('SUPPLIER_SWEEP_DELAY_MIN_MS', 1500)))
  const maxDelay = Math.max(minDelay, windowGap ? Math.max(windowGap.maxMs, opts.maxDelayMs ?? 0) : (opts.maxDelayMs ?? (inTest ? 0 : envInt('SUPPLIER_SWEEP_DELAY_MAX_MS', 3500))))
  const threshold = Math.max(1, opts.refusalThreshold ?? envInt('SUPPLIER_SWEEP_REFUSAL_THRESHOLD', 2))
  const pauseMs = opts.pauseMs ?? envInt('SUPPLIER_SWEEP_PAUSE_MS', 6 * 60 * 60 * 1000)
  const sleep = opts.sleep ?? defaultSleep
  const alert = opts.alert ?? (inTest ? async () => undefined : defaultAlert)
  const now = opts.now ?? Date.now
  const random = opts.random ?? Math.random

  let started = 0
  let consecutiveRefusals = 0
  let erroredSinceLast = false
  let localPauseReason: string | null = null

  return {
    supplierKey,
    async beforeProduct() {
      if (localPauseReason) return false
      // 02시 가격 창: 가드가 이 공급사를 멈췄거나 하루 요청 예산을 넘었으면 새 상품을 시작하지 않는다(남은 상품은 다음 날 due)
      const windowStop = priceWindowShouldStopSupplier(supplierKey)
      if (windowStop) {
        console.warn('[supplier-sweep-pacing] price-window-stop', { supplierKey, reason: windowStop })
        return false
      }
      const existing = getSupplierSweepPause(supplierKey, now())
      if (existing) {
        localPauseReason = existing.reason
        console.warn('[supplier-sweep-pacing] paused-skip', { supplierKey, until: new Date(existing.until).toISOString() })
        return false
      }
      if (!erroredSinceLast) consecutiveRefusals = 0
      erroredSinceLast = false
      if (started > 0 && maxDelay > 0) {
        await sleep(Math.floor(minDelay + random() * (maxDelay - minDelay + 1)))
      }
      started += 1
      return true
    },
    async onError(err) {
      erroredSinceLast = true
      if (isRecollectNetworkError(err)) {
        // 일시 연결 오류: 이 상품만 건너뛰고 일시정지·문자 없음. 오류 code·단계를 로그에 남긴다.
        const e = err as RecollectHardStopError
        console.warn('[supplier-sweep-pacing] network-error-skip', {
          supplierKey,
          reason: e.reason,
          name: e.detail?.name ?? null,
          code: e.detail?.code ?? e.detail?.cause?.code ?? null,
          stage: e.detail?.stage ?? 'unknown',
          path: e.info?.path ?? null,
        })
        consecutiveRefusals = 0
        // 02시 창: 상품 하나의 연결 실패로 공급사 전체를 멈추지 않는다 — 이 상품만 건너뛰고 다음 상품으로(사장님 2026-12-12 11:19).
        // 403·429·5xx·빈 응답 멈춤은 풀리지 않는다(가드 resumeSupplier 는 network_error 만). 재시도 없음: 다음 상품은 새 요청.
        if (priceWindowResumeAfterNetworkSkip(supplierKey)) {
          console.warn('[supplier-sweep-pacing] network-error-product-skip-continue', { supplierKey })
        }
        return
      }
      if (!isSupplierRefusalError(err)) {
        consecutiveRefusals = 0
        return
      }
      consecutiveRefusals += 1
      if ((consecutiveRefusals < threshold && !isRecollectHardStopError(err)) || localPauseReason) return
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 160)
      localPauseReason = `refusal x${consecutiveRefusals}: ${msg}`
      const until = now() + pauseMs
      pausedUntilBySupplier.set(supplierKey, { until, reason: localPauseReason })
      console.error('[supplier-sweep-pacing] pause', { supplierKey, consecutiveRefusals, until: new Date(until).toISOString() })
      try {
        await alert(
          `[수집 일시정지] ${supplierKey} 공급사 거절 ${consecutiveRefusals}회 연속 — sweep 중단, ${Math.round(pauseMs / 60000)}분 후 재개. 사유: ${msg}`,
        )
      } catch (e) {
        console.error('[supplier-sweep-pacing] alert-failed', { supplierKey, message: String(e).slice(0, 200) })
      }
    },
    isPaused: () => localPauseReason != null,
    pauseReason: () => localPauseReason,
  }
}
