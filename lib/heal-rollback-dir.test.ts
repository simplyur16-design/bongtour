import { describe, expect, it } from 'vitest'
import { resolvePersistentHealRollbackDir } from '@/lib/heal-rollback-dir'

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
