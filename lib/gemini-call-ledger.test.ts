import { describe, expect, it, vi } from 'vitest'
import {
  classifyGeminiError,
  createMemoryLedgerStore,
  createScraperStateLedgerStore,
  isGeminiLedgerEnabled,
  ledgerCheck,
  ledgerInputHash,
  ledgerKey,
  ledgerRecord,
  LEDGER_TTL_MS,
  withGeminiLedger,
  type LedgerCtx,
  type LedgerStore,
} from '@/lib/gemini-call-ledger'

const ctx: LedgerCtx = { kind: 'day-text', model: 'm1', promptVersion: 'v1', input: '프롬프트 A' }
const H = 3_600_000

function setup(start = 1_000_000_000) {
  let t = start
  const store = createMemoryLedgerStore()
  return { store, deps: { store, now: () => t, enabled: true }, advance: (ms: number) => (t += ms) }
}

describe('ledger hash/key', () => {
  it('같은 입력은 같은 해시, 모델·버전·입력이 다르면 다른 해시', () => {
    expect(ledgerInputHash(ctx)).toBe(ledgerInputHash({ ...ctx }))
    expect(ledgerInputHash(ctx)).not.toBe(ledgerInputHash({ ...ctx, model: 'm2' }))
    expect(ledgerInputHash(ctx)).not.toBe(ledgerInputHash({ ...ctx, promptVersion: 'v2' }))
    expect(ledgerInputHash(ctx)).not.toBe(ledgerInputHash({ ...ctx, input: '프롬프트 B' }))
  })
  it('키는 접두어·종류·결과 글자를 담고 입력 글·키를 담지 않는다', () => {
    const k = ledgerKey(ctx, 'rejected')
    expect(k).toMatch(/^gcl1:day-text:[0-9a-f]{32}:R$/)
    expect(k).not.toContain('프롬프트')
  })
})

describe('ledgerCheck', () => {
  it('기록이 없으면 부른다', async () => {
    const { deps } = setup()
    expect(await ledgerCheck(ctx, deps)).toEqual({ skip: false })
  })
  it('rejected 는 6시간 안에는 건너뛰고 지나면 부른다', async () => {
    const { deps, advance } = setup()
    await ledgerRecord(ctx, 'rejected', deps)
    advance(5 * H)
    expect(await ledgerCheck(ctx, deps)).toMatchObject({ skip: true, reason: 'rejected' })
    advance(2 * H)
    expect(await ledgerCheck(ctx, deps)).toEqual({ skip: false })
  })
  it('failed 는 20분, applied 는 7일(호출 지점이 줄일 수 있음)', async () => {
    const { deps, advance } = setup()
    await ledgerRecord(ctx, 'failed', deps)
    advance(10 * 60_000)
    expect(await ledgerCheck(ctx, deps)).toMatchObject({ skip: true, reason: 'failed' })
    advance(11 * 60_000)
    expect(await ledgerCheck(ctx, deps)).toEqual({ skip: false })
    await ledgerRecord(ctx, 'applied', deps)
    advance(6 * 24 * H)
    expect(await ledgerCheck(ctx, deps)).toMatchObject({ skip: true, reason: 'applied' })
    advance(2 * 24 * H)
    expect(await ledgerCheck(ctx, deps)).toEqual({ skip: false })
    expect(LEDGER_TTL_MS.applied).toBe(7 * 24 * H)
  })
  it('applied ttl 0 이면 applied 는 막지 않는다', async () => {
    const { deps } = setup()
    const c = { ...ctx, ttl: { applied: 0 } }
    await ledgerRecord(c, 'applied', deps)
    expect(await ledgerCheck(c, deps)).toEqual({ skip: false })
  })
  it('같은 입력의 가장 최근 기록이 이긴다(rejected 뒤에 applied 가 되면 applied)', async () => {
    const { deps, advance } = setup()
    await ledgerRecord(ctx, 'rejected', deps)
    advance(7 * H)
    await ledgerRecord(ctx, 'applied', deps)
    advance(1000)
    expect(await ledgerCheck(ctx, deps)).toMatchObject({ skip: true, reason: 'applied' })
  })
  it('breaker 는 다른 입력도 30분 막는다', async () => {
    const { deps, advance } = setup()
    await ledgerRecord(ctx, 'breaker', deps)
    const other = { ...ctx, input: '다른 글' }
    expect(await ledgerCheck(other, deps)).toMatchObject({ skip: true, reason: 'breaker' })
    advance(31 * 60_000)
    expect(await ledgerCheck(other, deps)).toEqual({ skip: false })
  })
  it('다른 입력·다른 프롬프트 버전은 영향 없다', async () => {
    const { deps } = setup()
    await ledgerRecord(ctx, 'rejected', deps)
    expect(await ledgerCheck({ ...ctx, input: 'x' }, deps)).toEqual({ skip: false })
    expect(await ledgerCheck({ ...ctx, promptVersion: 'v2' }, deps)).toEqual({ skip: false })
  })
  it('force·꺼짐이면 장부를 보지 않는다', async () => {
    const { deps } = setup()
    await ledgerRecord(ctx, 'rejected', deps)
    expect(await ledgerCheck({ ...ctx, force: true }, deps)).toEqual({ skip: false })
    expect(await ledgerCheck(ctx, { ...deps, enabled: false })).toEqual({ skip: false })
  })
  it('저장소 읽기·쓰기가 실패하면 그냥 부른다(fail-open)', async () => {
    const bad: LedgerStore = { get: async () => { throw new Error('db down') }, put: async () => { throw new Error('db down') } }
    expect(await ledgerCheck(ctx, { store: bad, enabled: true })).toEqual({ skip: false })
    await expect(ledgerRecord(ctx, 'rejected', { store: bad, enabled: true })).resolves.toBeUndefined()
  })
})

describe('withGeminiLedger', () => {
  it('같은 입력 두 번째는 call 을 부르지 않는다', async () => {
    const { deps } = setup()
    const call = vi.fn(async () => 'x')
    const r1 = await withGeminiLedger(ctx, call, () => 'rejected', deps)
    const r2 = await withGeminiLedger(ctx, call, () => 'rejected', deps)
    expect(r1).toEqual({ skipped: false, value: 'x' })
    expect(r2).toMatchObject({ skipped: true, reason: 'rejected' })
    expect(call).toHaveBeenCalledTimes(1)
  })
  it('402/429 오류는 breaker 로 기록하고 다시 던진다 → 다른 입력도 건너뜀', async () => {
    const { deps } = setup()
    const call = vi.fn(async () => { throw new Error('[402 Payment Required] Your prepayment credits are depleted') })
    await expect(withGeminiLedger(ctx, call, () => 'applied', deps)).rejects.toThrow(/402/)
    const r = await withGeminiLedger({ ...ctx, input: '다른 글' }, async () => 'y', () => 'applied', deps)
    expect(r).toMatchObject({ skipped: true, reason: 'breaker' })
  })
  it('그 밖의 오류는 failed(같은 입력만 짧게)', async () => {
    const { deps } = setup()
    await expect(withGeminiLedger(ctx, async () => { throw new Error('JSON truncated') }, () => 'applied', deps)).rejects.toThrow()
    expect(await ledgerCheck(ctx, deps)).toMatchObject({ skip: true, reason: 'failed' })
    expect(await ledgerCheck({ ...ctx, input: 'z' }, deps)).toEqual({ skip: false })
  })
})

describe('classify / enabled / scraper-state store', () => {
  it('classifyGeminiError', () => {
    expect(classifyGeminiError(new Error('429 Too Many Requests'))).toBe('breaker')
    expect(classifyGeminiError(new Error('RESOURCE_EXHAUSTED quota'))).toBe('breaker')
    expect(classifyGeminiError(new Error('fetch failed'))).toBe('failed')
  })
  it('vitest 에서는 GEMINI_CALL_LEDGER=on 일 때만 켜진다, off 면 항상 꺼짐', () => {
    expect(isGeminiLedgerEnabled({ VITEST: '1' } as NodeJS.ProcessEnv)).toBe(false)
    expect(isGeminiLedgerEnabled({ VITEST: '1', GEMINI_CALL_LEDGER: 'on' } as NodeJS.ProcessEnv)).toBe(true)
    expect(isGeminiLedgerEnabled({ GEMINI_CALL_LEDGER: 'off' } as NodeJS.ProcessEnv)).toBe(false)
    expect(isGeminiLedgerEnabled({} as NodeJS.ProcessEnv)).toBe(true)
  })
  it('ScraperSupplierState 저장소: 키·시각만 읽고 쓴다(응답 글 없음)', async () => {
    const rows = new Map<string, Date>()
    const db = {
      scraperSupplierState: {
        findMany: vi.fn(async ({ where }: { where: { supplierKey: { in: string[] } } }) =>
          where.supplierKey.in.filter((k) => rows.has(k)).map((k) => ({ supplierKey: k, lastStartedAt: rows.get(k)! }))),
        upsert: vi.fn(async ({ where, create }: { where: { supplierKey: string }; create: { lastStartedAt: Date } }) => {
          rows.set(where.supplierKey, create.lastStartedAt)
        }),
      },
    }
    const store = createScraperStateLedgerStore(db as never)
    await store.put('gcl1:x:abc:R', 123456)
    expect(await store.get(['gcl1:x:abc:R', 'gcl1:x:zzz:R'])).toEqual([{ key: 'gcl1:x:abc:R', at: 123456 }])
    expect(JSON.stringify(db.scraperSupplierState.upsert.mock.calls)).not.toMatch(/prompt|text/i)
  })
})
