/**
 * 게이트 v2 FLIP 쓰기는 롤백 스냅샷을 영속 경로에 남긴 뒤에만 한다.
 * 봉실장 00:21·00:25: HEAL_ROLLBACK_DIR 미설정이거나 임시 경로이면 쓰기를 거부한다.
 * 영속 예: 마운트된 볼륨, Ncloud 마운트. /tmp·/workspace·프로세스 cwd 아래는 비영속으로 본다.
 */
export const HEAL_ROLLBACK_DIR_ENV = 'HEAL_ROLLBACK_DIR'

const EPHEMERAL_PREFIXES = ['/tmp', '/var/tmp', '/workspace']

export function resolvePersistentHealRollbackDir(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd(),
): string | null {
  const raw = (env[HEAL_ROLLBACK_DIR_ENV] ?? '').trim()
  if (!raw) return null
  if (!raw.startsWith('/') || raw === '/') return null
  const resolved = raw.replace(/\/+$/, '')
  const blocked = [...EPHEMERAL_PREFIXES, cwd].filter(Boolean)
  if (blocked.some((p) => resolved === p || resolved.startsWith(`${p}/`))) return null
  return resolved
}
