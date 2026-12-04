/**
 * Gate v2 Product 쓰기(스냅샷 포함).
 * updateMany 조건은 id + title + schedule + rawMeta + bgImageUrl 이다(updatedAt 아님).
 * 같은 회차에서 선행 heal이 rawMeta에 healSnapshots를 붙이면, 메모리의 패치 rawMeta와
 * DB rawMeta가 달라져 후속 사진 schedule 쓰기가 0건으로 버려질 수 있다(12:30 회차).
 * 1회 재시도는 최신 행을 다시 읽고, 스냅샷은 그 rawMeta 위에 붙인다(옛 rawMeta로 덮어쓰지 않음).
 */
import type { HealPersistWrite } from '@/lib/register-gate-v2-heal'

export type HealWriteCurrent = {
  title?: string | null
  schedule?: string | null
  rawMeta?: string | null
  bgImageUrl?: string | null
}

export type HealWriteResult = { count: number; persistedRawMeta: string | null }

export type HealWriteDb = {
  product: {
    updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>
    findUnique: (args: {
      where: { id: string }
      select: { title: true; schedule: true; rawMeta: true; bgImageUrl: true }
    }) => Promise<{
      title: string | null
      schedule: string | null
      rawMeta: string | null
      bgImageUrl: string | null
    } | null>
  }
}

function whereCurrent(id: string, current: HealWriteCurrent) {
  return {
    id,
    title: current.title ?? undefined,
    schedule: current.schedule ?? undefined,
    rawMeta: current.rawMeta ?? undefined,
    bgImageUrl: current.bgImageUrl ?? undefined,
  }
}

export async function persistHealWriteWithRollback(
  prisma: HealWriteDb,
  opts: { id: string; current: HealWriteCurrent; write: HealPersistWrite },
): Promise<HealWriteResult> {
  const { buildHealRollbackRecord, healPersistColumnsForPrisma } = await import('@/lib/register-gate-v2-heal')
  const { storeHealRollbackSnapshot } = await import('@/lib/heal-rollback-dir')
  const rec = buildHealRollbackRecord(opts.id, opts.write)
  // 패치된 rawMeta(항공·healSnapshots 수정분)가 있으면 그 위에 스냅샷을 붙인다. 옛 rawMeta 위에 붙이면 수정분이 덮어써져 사라진다.
  const stored = await storeHealRollbackSnapshot({
    productId: opts.id,
    currentRawMeta: opts.write.columns.rawMeta ?? opts.current.rawMeta,
    rec,
  })
  if (!stored) {
    console.log('[register-gate-v2] refuse write: no durable snapshot store (rawMeta or Ncloud)', { id: opts.id })
    return { count: 0, persistedRawMeta: null }
  }
  const data = healPersistColumnsForPrisma(opts.write.columns)
  if (stored.rawMeta != null) data.rawMeta = stored.rawMeta
  const wrote = await prisma.product.updateMany({
    where: whereCurrent(opts.id, opts.current),
    data,
  })
  if (wrote.count === 1) {
    return { count: 1, persistedRawMeta: typeof data.rawMeta === 'string' ? data.rawMeta : stored.rawMeta }
  }

  console.log('[register-gate-v2] write-miss, retry once', { id: opts.id, fields: opts.write.fields })
  const fresh = await prisma.product.findUnique({
    where: { id: opts.id },
    select: { title: true, schedule: true, rawMeta: true, bgImageUrl: true },
  })
  if (!fresh) return { count: 0, persistedRawMeta: null }

  // 사진 쓰기처럼 columns.rawMeta가 없으면 최신 DB rawMeta(선행 heal 스냅샷 포함) 위에 붙인다.
  // 이번 쓰기가 rawMeta 패치를 가질 때만 그 패치를 기준으로 한다.
  const retryBase = opts.write.columns.rawMeta ?? fresh.rawMeta
  const storedRetry = await storeHealRollbackSnapshot({ productId: opts.id, currentRawMeta: retryBase, rec })
  if (!storedRetry) return { count: 0, persistedRawMeta: null }
  const retryData = healPersistColumnsForPrisma(opts.write.columns)
  if (storedRetry.rawMeta != null) retryData.rawMeta = storedRetry.rawMeta
  const retried = await prisma.product.updateMany({
    where: whereCurrent(opts.id, fresh),
    data: retryData,
  })
  console.log('[register-gate-v2] write-retry', { id: opts.id, count: retried.count, fields: opts.write.fields })
  return {
    count: retried.count,
    persistedRawMeta: retried.count === 1 ? (typeof retryData.rawMeta === 'string' ? retryData.rawMeta : storedRetry.rawMeta) : null,
  }
}
