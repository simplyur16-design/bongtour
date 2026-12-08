/** gemini-ledger-1208: 시즌 사이클 생성 — 재시작마다 같은 달을 다시 부르지 않음 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryLedgerStore } from '@/lib/gemini-call-ledger'

const loadSsot = vi.fn(async () => new Set<string>())
vi.mock('@/lib/mega-menu-ssot-city-keys', () => ({ loadMegaMenuSsotCityKeys: (...a: unknown[]) => loadSsot(...(a as [])) }))
const findUnique = vi.fn(async () => null)
vi.mock('@/lib/prisma', () => ({ prisma: { seasonalDestinationCuration: { findUnique: (...a: unknown[]) => findUnique(...(a as [])) } } }))
vi.mock('@/lib/gemini-client', () => ({ getGenAI: () => ({}), getModelName: () => 'fake', geminiTimeoutOpts: () => ({}) }))

import { ensureSeasonDestinationCyclesForMonthOffsets, generateNewCycleWithLedger } from '@/lib/season-curation'

const deps = () => ({ store: createMemoryLedgerStore(), enabled: true })
const win = { startDate: new Date('2027-02-28T15:00:00Z'), endDate: new Date('2027-03-31T15:00:00Z') }

beforeEach(() => {
  loadSsot.mockClear()
  findUnique.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

describe('시즌 사이클 생성 장부', () => {
  it('실패한 달 창은 6시간 안에 다시 오면 실제 생성(Gemini 앞 단계)을 시도하지 않고 던진다', async () => {
    const d = deps()
    await expect(generateNewCycleWithLedger(win, { ledger: d })).rejects.toThrow(/도시 분포/)
    expect(loadSsot).toHaveBeenCalledTimes(1)
    await expect(generateNewCycleWithLedger(win, { ledger: d })).rejects.toThrow(/ledger skip/)
    expect(loadSsot).toHaveBeenCalledTimes(1)
  })
  it('bypassLedger(관리자가 직접 다시 생성)면 다시 시도한다', async () => {
    const d = deps()
    await expect(generateNewCycleWithLedger(win, { ledger: d })).rejects.toThrow()
    await expect(generateNewCycleWithLedger(win, { ledger: d, bypassLedger: true })).rejects.toThrow(/도시 분포/)
    expect(loadSsot).toHaveBeenCalledTimes(2)
  })
  it('기동 때마다 부르는 ensure: 없는 달 3개를 재시작 두 번 돌려도 시도는 한 번씩만', async () => {
    const d = deps()
    const now = new Date('2026-12-08T05:00:00Z')
    await ensureSeasonDestinationCyclesForMonthOffsets([0, 1, 2, 3], now, { ledger: d })
    const first = loadSsot.mock.calls.length
    expect(first).toBe(4)
    await ensureSeasonDestinationCyclesForMonthOffsets([0, 1, 2, 3], now, { ledger: d })
    expect(loadSsot.mock.calls.length).toBe(first)
  })
})
