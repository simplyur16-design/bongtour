import { describe, expect, it, vi } from 'vitest'
import { embedHealRollbackInRawMeta, buildHealRollbackRecord } from '@/lib/register-gate-v2-heal'
import { persistHealWriteWithRollback, type HealWriteDb } from '@/lib/heal-persist-write'

function photoWrite(scheduleFrom: string, scheduleTo: string) {
  return {
    table: 'Product' as const,
    columns: { schedule: scheduleTo },
    from: { schedule: scheduleFrom },
    reasons: ['day_photo_place_mismatch'],
    fixCount: 1,
    fields: ['schedule'],
  }
}

describe('rawMeta snapshot drift (12:30 write-miss)', () => {
  it('heal snapshot rawMeta is not equal to the in-memory patch rawMeta', () => {
    const patched = JSON.stringify({ structuredSignals: { flightStructured: { airlineName: '대한항공' } } })
    const rec = buildHealRollbackRecord('cmwz995di03db9brq4i6gevds', {
      table: 'Product',
      from: { rawMeta: '{"prePhoto":true}' },
      columns: { rawMeta: patched, localDepartureTag: ['ICN'] },
      reasons: ['departure_unverified'],
      fixCount: 1,
      fields: ['rawMeta', 'localDepartureTag'],
    })
    const stored = embedHealRollbackInRawMeta(patched, rec)
    expect(stored).not.toBe(patched)
    expect(JSON.parse(stored).healSnapshots?.length ?? JSON.parse(stored)).toBeTruthy()
  })
})

describe('persistHealWriteWithRollback', () => {
  it('retries once with fresh rawMeta when the first updateMany matches 0 rows, and does not reuse the stale patch rawMeta', async () => {
    const prev = process.env.HEAL_ROLLBACK_DIR
    delete process.env.HEAL_ROLLBACK_DIR

    const patched = JSON.stringify({ structuredSignals: { tag: 'healed' } })
    const rec = buildHealRollbackRecord('prod-1', {
      table: 'Product',
      from: { rawMeta: '{}' },
      columns: { rawMeta: patched, localDepartureTag: ['ICN'] },
      reasons: ['departure_unverified'],
      fixCount: 1,
      fields: ['rawMeta', 'localDepartureTag'],
    })
    const dbRawMeta = embedHealRollbackInRawMeta(patched, rec)
    expect(dbRawMeta).not.toBe(patched)

    const oldSchedule = JSON.stringify([{ day: 1, title: '보라카이 칼리보', imageUrl: 'https://example.com/old-pexels.webp' }])
    const newSchedule = JSON.stringify([{ day: 1, title: '보라카이 칼리보', imageUrl: 'https://example.com/new-pixabay.webp' }])

    const updateMany = vi.fn()
    const findUnique = vi.fn()
    updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 })
    findUnique.mockResolvedValueOnce({
      title: '보라카이 TW',
      schedule: oldSchedule,
      rawMeta: dbRawMeta,
      bgImageUrl: null,
    })
    const prisma: HealWriteDb = { product: { updateMany, findUnique } }

    const result = await persistHealWriteWithRollback(prisma, {
      id: 'prod-1',
      current: { title: '보라카이 TW', schedule: oldSchedule, rawMeta: patched, bgImageUrl: null },
      write: photoWrite(oldSchedule, newSchedule),
    })

    if (prev != null) process.env.HEAL_ROLLBACK_DIR = prev
    else delete process.env.HEAL_ROLLBACK_DIR

    expect(result.count).toBe(1)
    expect(updateMany).toHaveBeenCalledTimes(2)
    expect(findUnique).toHaveBeenCalledTimes(1)
    const firstWhere = updateMany.mock.calls[0][0].where
    expect(firstWhere.rawMeta).toBe(patched)
    const retryWhere = updateMany.mock.calls[1][0].where
    expect(retryWhere.rawMeta).toBe(dbRawMeta)
    expect(retryWhere.schedule).toBe(oldSchedule)
    const retryData = updateMany.mock.calls[1][0].data
    expect(retryData.schedule).toBe(newSchedule)
    // 재시도 스냅샷은 선행 heal rawMeta 위에 붙였으므로 패치 내용이 유지된다.
    expect(String(retryData.rawMeta)).toContain('healed')
    expect(result.persistedRawMeta).toBe(retryData.rawMeta)
  })

  it('returns count 1 on the first attempt and does not reread', async () => {
    const prev = process.env.HEAL_ROLLBACK_DIR
    delete process.env.HEAL_ROLLBACK_DIR
    const updateMany = vi.fn().mockResolvedValue({ count: 1 })
    const findUnique = vi.fn()
    const prisma: HealWriteDb = { product: { updateMany, findUnique } }
    const result = await persistHealWriteWithRollback(prisma, {
      id: 'prod-2',
      current: { title: 't', schedule: '[]', rawMeta: '{}', bgImageUrl: null },
      write: photoWrite('[]', '[{"day":1}]'),
    })
    if (prev != null) process.env.HEAL_ROLLBACK_DIR = prev
    else delete process.env.HEAL_ROLLBACK_DIR
    expect(result.count).toBe(1)
    expect(findUnique).not.toHaveBeenCalled()
    expect(updateMany).toHaveBeenCalledTimes(1)
  })
})
