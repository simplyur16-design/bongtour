/**
 * Gemini 호출 장부(ledger) — 같은 입력을 다시 부르지 않기 위한 공통 장치 (사장님 2026-12-08 「Gemini 소비가 크다」).
 *
 * 무엇을 막는가
 *  - 같은 입력(모델 + 프롬프트 버전 + 입력 글)으로 이미 부른 결과가
 *      · applied  : 저장까지 끝났다  → 같은 입력이면 다시 부르지 않는다(기본 7일, 호출 지점이 줄일 수 있음)
 *      · rejected : 응답은 왔지만 검사에 걸려 저장하지 못했다 → 같은 입력이면 쿨다운 동안 다시 부르지 않는다(기본 6시간)
 *      · failed   : 호출이 오류로 끝났다(타임아웃·5xx 등) → 짧은 쿨다운(기본 20분)
 *  - breaker: 결제(402)·한도(429)·quota 오류가 나면 모든 호출을 쿨다운(기본 30분) 동안 멈춘다.
 *    배포가 하루 20번 넘게 있어도(재시작 때마다 시작 시드·이어 하기가 다시 부름) 같은 오류로 매번 부르지 않게 한다.
 *
 * 저장 위치(스키마 변경 0)
 *  - 프로세스 메모리 + 기존 `ScraperSupplierState` 표(photo-run-state-1129 와 같은 접두어 방식).
 *    행 키 `gcl1:<kind>:<해시32>:<A|R|F>` · 시각 = lastStartedAt/lastFinishedAt. 응답 글은 저장하지 않는다(시각 장부).
 *  - 장부 읽기·쓰기가 실패하면 그냥 부른다(fail-open) — 장부 때문에 기능이 멈추지 않는다.
 *
 * 끄기: 환경변수 `GEMINI_CALL_LEDGER=off`. 단위 테스트(vitest)는 `GEMINI_CALL_LEDGER=on` 이거나 deps 를 직접 넣을 때만 동작.
 * 무효화: 호출 지점의 promptVersion 을 올리면 해시가 달라져 장부가 새로 시작한다. `force: true` 는 장부를 건너뛴다.
 * 비밀: 키·토큰은 해시 입력에도 로그에도 넣지 않는다(입력은 프롬프트 글만).
 */
import { createHash } from 'node:crypto'

export type LedgerOutcome = 'applied' | 'rejected' | 'failed'
export type LedgerSkipReason = LedgerOutcome | 'breaker'

export const LEDGER_KEY_PREFIX = 'gcl1:'
const SUFFIX: Record<LedgerOutcome, 'A' | 'R' | 'F'> = { applied: 'A', rejected: 'R', failed: 'F' }
const BREAKER_KEY = `${LEDGER_KEY_PREFIX}breaker:all`

export const LEDGER_TTL_MS = {
  applied: 7 * 24 * 3_600_000,
  rejected: 6 * 3_600_000,
  failed: 20 * 60_000,
  breaker: 30 * 60_000,
} as const

export type LedgerTtls = { applied?: number; rejected?: number; failed?: number; breaker?: number }

export type LedgerCtx = {
  /** 호출 지점 이름(짧은 영문, 해시 키에 들어감) 예: 'day-text', 'fit-local-cost' */
  kind: string
  model: string
  /** 프롬프트·검사 규칙이 바뀌면 올린다(장부 무효화) */
  promptVersion: string
  /** 같은 입력인지 가르는 글 — 보통 프롬프트 전체 */
  input: string
  ttl?: LedgerTtls
  /** true 면 장부를 보지 않고 부른다(결과는 기록) */
  force?: boolean
}

/** 시각 장부 저장소 — 키 목록 중 있는 것의 기록 시각(ms)을 돌려준다 */
export type LedgerStore = {
  get(keys: string[]): Promise<Array<{ key: string; at: number }>>
  put(key: string, at: number): Promise<void>
}

export type LedgerDeps = { store?: LedgerStore; now?: () => number; enabled?: boolean }

export type LedgerDecision = { skip: false } | { skip: true; reason: LedgerSkipReason; ageMs: number }

export function ledgerInputHash(ctx: Pick<LedgerCtx, 'kind' | 'model' | 'promptVersion' | 'input'>): string {
  return createHash('sha256')
    .update(JSON.stringify(['gcl1', ctx.kind, ctx.model, ctx.promptVersion, ctx.input]))
    .digest('hex')
    .slice(0, 32)
}

export function ledgerKey(ctx: Pick<LedgerCtx, 'kind' | 'model' | 'promptVersion' | 'input'>, outcome: LedgerOutcome): string {
  const kind = ctx.kind.replace(/[^a-z0-9-]/gi, '-').slice(0, 40)
  return `${LEDGER_KEY_PREFIX}${kind}:${ledgerInputHash(ctx)}:${SUFFIX[outcome]}`
}

/** 429·결제·한도 오류(모든 호출을 잠시 멈출 오류) */
export const GEMINI_BREAKER_ERROR_RE = /\b(402|429)\b|payment required|prepayment|credits? (are )?depleted|quota|rate.?limit|resource.?exhausted|billing|too many requests/i

export function classifyGeminiError(e: unknown): 'breaker' | 'failed' {
  const msg = e instanceof Error ? e.message : String(e ?? '')
  return GEMINI_BREAKER_ERROR_RE.test(msg) ? 'breaker' : 'failed'
}

export function isGeminiLedgerEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = String(env.GEMINI_CALL_LEDGER ?? '').trim().toLowerCase()
  if (v === 'off' || v === '0' || v === 'false') return false
  if (env.VITEST && v !== 'on') return false
  return true
}

/** 프로세스 메모리 저장소(상한 넘으면 오래된 것부터 버림) */
export function createMemoryLedgerStore(max = 5000): LedgerStore {
  const m = new Map<string, number>()
  return {
    async get(keys) {
      const out: Array<{ key: string; at: number }> = []
      for (const k of keys) {
        const at = m.get(k)
        if (at !== undefined) out.push({ key: k, at })
      }
      return out
    },
    async put(key, at) {
      m.delete(key)
      m.set(key, at)
      while (m.size > max) {
        const first = m.keys().next().value
        if (first === undefined) break
        m.delete(first)
      }
    },
  }
}

type StatePrisma = {
  scraperSupplierState: {
    findMany: (args: { where: { supplierKey: { in: string[] } }; select: { supplierKey: true; lastStartedAt: true } }) => Promise<Array<{ supplierKey: string; lastStartedAt: Date | null }>>
    upsert: (args: {
      where: { supplierKey: string }
      create: { supplierKey: string; lastStartedAt: Date; lastFinishedAt: Date }
      update: { lastStartedAt: Date; lastFinishedAt: Date }
    }) => Promise<unknown>
  }
}

/** 기존 ScraperSupplierState 표를 시각 장부로 쓴다(스키마 변경 0, 응답 글 저장 0) */
export function createScraperStateLedgerStore(db: StatePrisma): LedgerStore {
  return {
    async get(keys) {
      const rows = await db.scraperSupplierState.findMany({ where: { supplierKey: { in: keys } }, select: { supplierKey: true, lastStartedAt: true } })
      return rows.filter((r) => r.lastStartedAt).map((r) => ({ key: r.supplierKey, at: r.lastStartedAt!.getTime() }))
    },
    async put(key, at) {
      const d = new Date(at)
      await db.scraperSupplierState.upsert({
        where: { supplierKey: key },
        create: { supplierKey: key, lastStartedAt: d, lastFinishedAt: d },
        update: { lastStartedAt: d, lastFinishedAt: d },
      })
    },
  }
}

const memory = createMemoryLedgerStore()
let dbWarned = false

/** 기본 저장소: 메모리 먼저, 없으면 DB. DB 오류는 삼키고(fail-open) 한 번만 경고 */
function defaultStore(): LedgerStore {
  const dbStore = async (): Promise<LedgerStore | null> => {
    if (!(process.env.DATABASE_URL ?? '').trim()) return null
    try {
      const { prisma } = await import('@/lib/prisma')
      return createScraperStateLedgerStore(prisma as unknown as StatePrisma)
    } catch {
      return null
    }
  }
  const warn = (e: unknown) => {
    if (dbWarned) return
    dbWarned = true
    console.warn('[gemini-ledger] db store unavailable — memory only', e instanceof Error ? e.message.slice(0, 120) : '')
  }
  return {
    async get(keys) {
      const hit = await memory.get(keys)
      if (hit.length) return hit
      try {
        const s = await dbStore()
        const rows = s ? await s.get(keys) : []
        for (const r of rows) await memory.put(r.key, r.at)
        return rows
      } catch (e) {
        warn(e)
        return []
      }
    },
    async put(key, at) {
      await memory.put(key, at)
      try {
        const s = await dbStore()
        if (s) await s.put(key, at)
      } catch (e) {
        warn(e)
      }
    },
  }
}

function ttlOf(ctx: LedgerCtx, k: keyof typeof LEDGER_TTL_MS): number {
  return ctx.ttl?.[k] ?? LEDGER_TTL_MS[k]
}

/** 호출 전 확인: 장부에 남은 기록(가장 최근 것)이 아직 유효하면 skip */
export async function ledgerCheck(ctx: LedgerCtx, deps: LedgerDeps = {}): Promise<LedgerDecision> {
  const enabled = deps.enabled ?? isGeminiLedgerEnabled()
  if (!enabled || ctx.force) return { skip: false }
  const store = deps.store ?? defaultStore()
  const now = (deps.now ?? Date.now)()
  try {
    const keys = [BREAKER_KEY, ledgerKey(ctx, 'applied'), ledgerKey(ctx, 'rejected'), ledgerKey(ctx, 'failed')]
    const rows = await store.get(keys)
    const at = (k: string) => rows.find((r) => r.key === k)?.at
    const br = at(BREAKER_KEY)
    if (br !== undefined && now - br < ttlOf(ctx, 'breaker')) return { skip: true, reason: 'breaker', ageMs: now - br }
    // 같은 입력의 마지막 기록이 이긴다(예: 쿨다운 뒤 다시 불러 applied 가 됐으면 그 뒤 rejected 기록은 옛것)
    const cand = (['applied', 'rejected', 'failed'] as const)
      .map((o) => ({ o, t: at(ledgerKey(ctx, o)) }))
      .filter((x): x is { o: LedgerOutcome; t: number } => x.t !== undefined)
      .sort((a, b) => b.t - a.t)[0]
    if (cand && now - cand.t < ttlOf(ctx, cand.o)) return { skip: true, reason: cand.o, ageMs: now - cand.t }
  } catch {
    /* fail-open */
  }
  return { skip: false }
}

export async function ledgerRecord(ctx: LedgerCtx, outcome: LedgerOutcome | 'breaker', deps: LedgerDeps = {}): Promise<void> {
  const enabled = deps.enabled ?? isGeminiLedgerEnabled()
  if (!enabled) return
  const store = deps.store ?? defaultStore()
  const now = (deps.now ?? Date.now)()
  try {
    await store.put(outcome === 'breaker' ? BREAKER_KEY : ledgerKey(ctx, outcome), now)
  } catch {
    /* fail-open */
  }
}

export type LedgerRun<T> = { skipped: true; reason: LedgerSkipReason; ageMs: number } | { skipped: false; value: T }

/**
 * 장부를 거쳐 호출한다. skip 이면 call 을 부르지 않는다.
 * judge: 응답을 받은 뒤 이 결과가 저장됐는지('applied') 검사에 걸렸는지('rejected') 알려 준다. 호출이 던지면 오류 종류로 기록하고 다시 던진다.
 */
export async function withGeminiLedger<T>(
  ctx: LedgerCtx,
  call: () => Promise<T>,
  judge: (value: T) => LedgerOutcome,
  deps: LedgerDeps = {},
): Promise<LedgerRun<T>> {
  const d = await ledgerCheck(ctx, deps)
  if (d.skip) return { skipped: true, reason: d.reason, ageMs: d.ageMs }
  let value: T
  try {
    value = await call()
  } catch (e) {
    await ledgerRecord(ctx, classifyGeminiError(e), deps)
    throw e
  }
  await ledgerRecord(ctx, judge(value), deps)
  return { skipped: false, value }
}

/** 로그용 한 줄(키·입력 글 없음) */
export function describeLedgerSkip(kind: string, d: { reason: LedgerSkipReason; ageMs: number }): string {
  return `[gemini-ledger] skip kind=${kind} reason=${d.reason} ageMin=${Math.round(d.ageMs / 60_000)}`
}
