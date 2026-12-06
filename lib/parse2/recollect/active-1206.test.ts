import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  RECOLLECT_1206_ACTIVE_STALE_MS,
  RECOLLECT_1206_RUN_STATE_KEY,
  deferIfRecollect1206Active,
  isRecollect1206Active,
  isRecollect1206ActiveInProcess,
  isRecollect1206OwnerContext,
  markRecollect1206Active,
  runAsRecollect1206Owner,
  waitRecollect1206End,
} from '@/lib/parse2/recollect/active-1206'
import { createRecollectGuard } from '@/lib/parse2/recollect/guard'
import { RECOLLECT_1206_RUN_KEY } from '@/lib/parse2/recollect/trigger-1206'

// 공급사 실서버 호출 0 — 가짜 fetch·가짜 DB 만 쓴다.
function fakeDb(row: { lastStartedAt: Date | null; lastFinishedAt: Date | null } | null) {
  return { scraperSupplierState: { findUnique: vi.fn(async () => row) } } as never
}

describe('재수집 실행 중 판정', () => {
  afterEach(() => vi.restoreAllMocks())

  it('실행 행 키는 trigger 의 실행 행과 같다', () => {
    expect(RECOLLECT_1206_RUN_STATE_KEY).toBe(RECOLLECT_1206_RUN_KEY)
  })

  it('DB 실행 행: 시작·안 끝남·3시간 이내만 실행 중', async () => {
    const now = new Date('2026-12-07T00:00:00Z')
    const started = new Date(now.getTime() - 10 * 60_000)
    expect(await isRecollect1206Active(fakeDb(null), now)).toBe(false)
    expect(await isRecollect1206Active(fakeDb({ lastStartedAt: started, lastFinishedAt: null }), now)).toBe(true)
    expect(await isRecollect1206Active(fakeDb({ lastStartedAt: started, lastFinishedAt: now }), now)).toBe(false)
    const stale = new Date(now.getTime() - RECOLLECT_1206_ACTIVE_STALE_MS - 1)
    expect(await isRecollect1206Active(fakeDb({ lastStartedAt: stale, lastFinishedAt: null }), now)).toBe(false)
  })

  it('같은 프로세스 표시가 켜져 있으면 DB 를 보지 않고 실행 중', async () => {
    const end = markRecollect1206Active()
    const db = fakeDb(null)
    expect(await isRecollect1206Active(db)).toBe(true)
    expect((db as unknown as { scraperSupplierState: { findUnique: ReturnType<typeof vi.fn> } }).scraperSupplierState.findUnique).not.toHaveBeenCalled()
    end()
    expect(isRecollect1206ActiveInProcess()).toBe(false)
  })

  it('정기 작업 입구: 실행 중이면 건너뜀(true), 아니면 그대로(false), DB 오류면 기존 동작 유지(false)', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    expect(await deferIfRecollect1206Active('t', fakeDb({ lastStartedAt: new Date(), lastFinishedAt: null }))).toBe(true)
    expect(await deferIfRecollect1206Active('t', fakeDb(null))).toBe(false)
    const broken = { scraperSupplierState: { findUnique: async () => { throw new Error('db down') } } } as never
    expect(await deferIfRecollect1206Active('t', broken)).toBe(false)
  })
})

describe('가드: 실행 중 다른 정기 작업 요청은 붙잡았다가 끝난 뒤 보낸다', () => {
  it('재수집 요청만 세고, 다른 작업 공급사 요청은 실행 끝까지 네트워크로 안 나간다', async () => {
    const sent: string[] = []
    const f: typeof fetch = async (input) => {
      sent.push(String(input))
      return new Response('{"ok":1}', { status: 200 })
    }
    const end = markRecollect1206Active()
    const guard = createRecollectGuard({
      fetchImpl: f,
      sleep: async () => {},
      isOwner: isRecollect1206OwnerContext,
      waitNonOwner: waitRecollect1206End,
    })
    // 다른 정기 작업(소유 맥락 밖)의 공급사 요청
    const other = guard.fetch('https://www.verygoodtour.com/Product/PackageDetail?ProCode=X')
    // 재수집 본 작업 요청
    await runAsRecollect1206Owner(async () => {
      await guard.fetch('https://www.hanatour.com/a')
      await guard.fetch('https://www.modetour.com/b')
    })
    await new Promise((r) => setTimeout(r, 5))
    expect(sent).toEqual(['https://www.hanatour.com/a', 'https://www.modetour.com/b'])
    expect(guard.callCount()).toBe(2)
    expect(guard.heldCount()).toBe(1)
    end()
    const res = await other
    expect(res.status).toBe(200)
    expect(sent).toEqual(['https://www.hanatour.com/a', 'https://www.modetour.com/b', 'https://www.verygoodtour.com/Product/PackageDetail?ProCode=X'])
    expect(guard.callCount()).toBe(2)
  })

  it('공급사 아닌 호스트는 소유 맥락과 관계없이 바로 통과', async () => {
    const sent: string[] = []
    const f: typeof fetch = async (input) => (sent.push(String(input)), new Response('x', { status: 200 }))
    const end = markRecollect1206Active()
    const guard = createRecollectGuard({ fetchImpl: f, isOwner: isRecollect1206OwnerContext, waitNonOwner: waitRecollect1206End })
    await guard.fetch('https://kr.object.ncloudstorage.com/x')
    expect(sent).toEqual(['https://kr.object.ncloudstorage.com/x'])
    end()
  })
})

describe('정기 공급사 작업 틱 입구에 미루기 검사가 있다 (빠지면 실패)', () => {
  const files = [
    'lib/instrumentation-modetour-sweep-cron.ts',
    'lib/instrumentation-hanatour-sweep-cron.ts',
    'lib/instrumentation-ybtour-sweep-cron.ts',
    'lib/instrumentation-lottetour-sweep-cron.ts',
    'lib/instrumentation-verygoodtour-sweep-cron.ts',
    'lib/instrumentation-kyowontour-sweep-cron.ts',
    'lib/instrumentation-naeiltour-sweep-cron.ts',
    'lib/instrumentation-hanjintour-sweep-cron.ts',
    'lib/instrumentation-product-sales-policy-cron.ts',
  ]
  it.each(files)('%s', (f) => {
    const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8')
    expect(src).toMatch(/if \(await deferIfRecollect1206Active\('[a-z-]+-cron', prisma\)\) return/)
  })
  it('등록대기 셀프힐(heal-only)·야간 신규 수집 틱', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'lib/instrumentation-register-pre-photo-self-heal-cron.ts'), 'utf8')
    expect(src).toContain("deferIfRecollect1206Active('register-pre-photo-heal-only-cron')")
    expect(src).toContain("deferIfRecollect1206Active('register-pre-photo-ingest-night-cron')")
  })
})
