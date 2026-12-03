/**
 * 롤백 스냅샷 저장소.
 * 1순위: 같은 Product 쓰기의 rawMeta.healSnapshots[] (DB, env·볼륨 추가 없음).
 * 2순위: 기존 Ncloud 버킷의 heal-rollbacks/ 접두어 (이미 있는 자격 증명만 사용).
 * 선택: HEAL_ROLLBACK_DIR 가 영속 절대경로일 때 파일도 남긴다.
 * FLIP 쓰기는 DB 또는 Ncloud 중 하나라도 남았을 때만 진행한다.
 */
export const HEAL_ROLLBACK_DIR_ENV = 'HEAL_ROLLBACK_DIR'
export const HEAL_ROLLBACK_NCLOUD_PREFIX = 'heal-rollbacks/'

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

export type HealRollbackStoreResult = {
  rawMeta: string | null
  stores: Array<'db' | 'ncloud' | 'dir'>
}

/** DB rawMeta 기록이 성공하면 그 값. Ncloud 만 성공하면 rawMeta 는 현재값 그대로(기록은 객체 저장소). 둘 다 실패하면 null. */
export async function storeHealRollbackSnapshot(opts: {
  productId: string
  currentRawMeta: string | null | undefined
  rec: import('@/lib/register-gate-v2-heal').HealRollbackRecord
}): Promise<HealRollbackStoreResult | null> {
  const stores: HealRollbackStoreResult['stores'] = []
  let rawMeta: string | null = null
  try {
    const { embedHealRollbackInRawMeta } = await import('@/lib/register-gate-v2-heal')
    rawMeta = embedHealRollbackInRawMeta(opts.currentRawMeta, opts.rec)
    stores.push('db')
  } catch {
    rawMeta = null
  }

  try {
    const { isObjectStorageConfigured, uploadStorageObjectRaw } = await import('@/lib/object-storage')
    if (isObjectStorageConfigured()) {
      const stamp = opts.rec.atKst.replace(/[:T+]/g, '')
      const objectKey = `${HEAL_ROLLBACK_NCLOUD_PREFIX}${opts.productId}.${stamp}.json`
      await uploadStorageObjectRaw({
        objectKey,
        body: Buffer.from(JSON.stringify(opts.rec), 'utf8'),
        contentType: 'application/json; charset=utf-8',
      })
      stores.push('ncloud')
    }
  } catch {
    /* Ncloud 는 보조. 실패해도 DB 가 있으면 진행 */
  }

  const dir = resolvePersistentHealRollbackDir()
  if (dir) {
    try {
      const { mkdir, writeFile } = await import('node:fs/promises')
      const { join } = await import('node:path')
      await mkdir(dir, { recursive: true })
      const stamp = opts.rec.atKst.replace(/[:T+]/g, '')
      await writeFile(join(dir, `${opts.productId}.${stamp}.json`), JSON.stringify(opts.rec, null, 2), 'utf8')
      stores.push('dir')
    } catch {
      /* 선택 경로 */
    }
  }

  if (!stores.includes('db') && !stores.includes('ncloud')) return null
  return { rawMeta, stores }
}
