import { describe, expect, it } from 'vitest'
import { resolvePersistentHealRollbackDir, storeHealRollbackSnapshot } from '@/lib/heal-rollback-dir'
import { buildHealRollbackRecord, embedHealRollbackInRawMeta, listHealSnapshots } from '@/lib/register-gate-v2-heal'

describe('resolvePersistentHealRollbackDir', () => {
  const cwd = '/app'
  it('refuses an unset or blank env', () => {
    expect(resolvePersistentHealRollbackDir({}, cwd)).toBeNull()
    expect(resolvePersistentHealRollbackDir({ HEAL_ROLLBACK_DIR: '  ' }, cwd)).toBeNull()
  })
  it('refuses relative, tmp, workspace, and cwd paths', () => {
    expect(resolvePersistentHealRollbackDir({ HEAL_ROLLBACK_DIR: 'var/heal-rollbacks' }, cwd)).toBeNull()
    expect(resolvePersistentHealRollbackDir({ HEAL_ROLLBACK_DIR: '/tmp/heal-rollbacks' }, cwd)).toBeNull()
    expect(resolvePersistentHealRollbackDir({ HEAL_ROLLBACK_DIR: '/workspace/var/heal-rollbacks' }, cwd)).toBeNull()
    expect(resolvePersistentHealRollbackDir({ HEAL_ROLLBACK_DIR: '/app/var/heal-rollbacks' }, cwd)).toBeNull()
  })
  it('accepts an absolute path outside ephemeral locations', () => {
    expect(resolvePersistentHealRollbackDir({ HEAL_ROLLBACK_DIR: '/mnt/heal-rollbacks' }, cwd)).toBe('/mnt/heal-rollbacks')
    expect(resolvePersistentHealRollbackDir({ HEAL_ROLLBACK_DIR: '/data/heal-rollbacks/' }, cwd)).toBe('/data/heal-rollbacks')
  })
})

describe('storeHealRollbackSnapshot', () => {
  it('stores the snapshot in rawMeta without HEAL_ROLLBACK_DIR or Ncloud', async () => {
    const rec = buildHealRollbackRecord('prod-1', {
      table: 'Product',
      from: { title: 'before' },
      columns: { title: 'after' },
      reasons: ['missing_slug'],
      fixCount: 1,
      fields: ['title'],
    })
    const prev = process.env.HEAL_ROLLBACK_DIR
    delete process.env.HEAL_ROLLBACK_DIR
    const stored = await storeHealRollbackSnapshot({ productId: 'prod-1', currentRawMeta: '{"prePhoto":true}', rec })
    if (prev != null) process.env.HEAL_ROLLBACK_DIR = prev
    expect(stored?.stores).toContain('db')
    expect(stored?.stores).not.toContain('dir')
    const snaps = listHealSnapshots(stored?.rawMeta ?? null)
    expect(snaps.some((s) => s.kind === 'product_write' && s.productId === 'prod-1')).toBe(true)
    const embedded = embedHealRollbackInRawMeta('{"prePhoto":true}', rec)
    expect(listHealSnapshots(embedded).length).toBeGreaterThan(0)
  })

  it('keeps a patched rawMeta (flight fixes) when that value is the snapshot base', async () => {
    const rec = buildHealRollbackRecord('prod-flight', {
      table: 'Product',
      from: { rawMeta: '{"structuredSignals":{"flightStructured":null}}' },
      columns: {
        rawMeta: '{"structuredSignals":{"flightStructured":{"airlineName":"대한항공","outbound":{"flightNo":"KE925","departureAirportCode":"ICN"}}}}',
      },
      reasons: ['missing_flights'],
      fixCount: 1,
      fields: ['rawMeta'],
    })
    const prev = process.env.HEAL_ROLLBACK_DIR
    delete process.env.HEAL_ROLLBACK_DIR
    // job uses opts.write.columns.rawMeta ?? opts.current.rawMeta
    const patched = rec.columns.rawMeta as string
    const stored = await storeHealRollbackSnapshot({ productId: 'prod-flight', currentRawMeta: patched, rec })
    if (prev != null) process.env.HEAL_ROLLBACK_DIR = prev
    expect(stored?.stores).toContain('db')
    const parsed = JSON.parse(stored?.rawMeta ?? '{}') as { structuredSignals?: { flightStructured?: { outbound?: { flightNo?: string } } } }
    expect(parsed.structuredSignals?.flightStructured?.outbound?.flightNo).toBe('KE925')
    expect(listHealSnapshots(stored?.rawMeta ?? null).some((s) => s.kind === 'product_write' && s.productId === 'prod-flight')).toBe(true)
    // 옛 rawMeta 만 넘기면 항공 수정분이 사라진다(덮어쓰기 버그).
    const lost = embedHealRollbackInRawMeta('{"structuredSignals":{"flightStructured":null}}', rec)
    expect(JSON.parse(lost).structuredSignals?.flightStructured?.outbound?.flightNo).toBeUndefined()
  })
})
