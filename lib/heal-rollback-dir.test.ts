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
})
