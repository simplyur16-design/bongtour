/**
 * Gate v2 Product 쓰기(스냅샷 포함).
 * updateMany 조건은 id + title + schedule + rawMeta + bgImageUrl +
 * registrationStatus ∈ {pending, pre_photo_blocked} 이다(updatedAt 아님).
 * 이 헬퍼는 대기(pending/pre_photo_blocked) 채움 경로 전용이다. 공개 상품 쓰기는 쓰지 않는다.
 * 같은 회차에서 선행 heal이 rawMeta에 healSnapshots를 붙이면, 메모리의 패치 rawMeta와
 * DB rawMeta가 달라져 후속 사진 schedule 쓰기가 0건으로 버려질 수 있다(12:30 회차).
 * 1회 재시도는 최신 행을 다시 읽고, 스냅샷은 그 rawMeta 위에 붙인다.
 * 이번 쓰기에 rawMeta 패치가 있으면 최신 DB rawMeta에 패치 필드를 얹고 healSnapshots는 합친다
 * (패치 rawMeta만 쓰면 다른 heal이 붙인 스냅샷이 덮인다).
 * 쓰기에 schedule이 있고 DB schedule이 이미 바뀌었으면 재시도하지 않는다(한진 재수집·동시 실행).
 */
import { listHealSnapshots, type HealPersistWrite } from '@/lib/register-gate-v2-heal'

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

const PENDING_STATUSES = ['pending', 'pre_photo_blocked'] as const

function whereCurrent(id: string, current: HealWriteCurrent) {
  return {
    id,
    title: current.title ?? undefined,
    schedule: current.schedule ?? undefined,
    rawMeta: current.rawMeta ?? undefined,
    bgImageUrl: current.bgImageUrl ?? undefined,
    registrationStatus: { in: [...PENDING_STATUSES] },
  }
}

function parseRawMetaObject(raw: string | null | undefined): Record<string, unknown> | null {
  if (raw == null || raw === '') return null
  try {
    const v = JSON.parse(raw) as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null
    return v as Record<string, unknown>
  } catch {
    return null
  }
}

/** 최신 DB rawMeta 위에 이번 패치 필드를 얹고, healSnapshots 는 합친다(fresh 우선). */
export function mergePatchRawMetaOntoFresh(patchRaw: string, freshRaw: string | null): string {
  const patch = parseRawMetaObject(patchRaw)
  const fresh = parseRawMetaObject(freshRaw)
  if (!patch) return freshRaw ?? patchRaw
  if (!fresh) return patchRaw
  const { healSnapshots: _drop, ...patchRest } = patch
  const freshSnaps = listHealSnapshots(freshRaw)
  const patchSnaps = listHealSnapshots(patchRaw)
  const keyOf = (e: { kind?: string; atKst?: string }) => `${e.kind ?? ''}|${e.atKst ?? ''}`
  const seen = new Set(freshSnaps.map(keyOf))
  const extra = patchSnaps.filter((e) => !seen.has(keyOf(e)))
  return JSON.stringify({ ...fresh, ...patchRest, healSnapshots: [...freshSnaps, ...extra] })
}

function retryRawMetaBase(write: HealPersistWrite, freshRaw: string | null): string | null {
  if (write.columns.rawMeta == null) return freshRaw
  return mergePatchRawMetaOntoFresh(String(write.columns.rawMeta), freshRaw)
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
  if (!fresh) {
    console.log('[register-gate-v2] write-retry', { id: opts.id, count: 0, reason: 'missing_row', fields: opts.write.fields })
    return { count: 0, persistedRawMeta: null }
  }

  // 한진 재수집·다른 워커가 이미 schedule을 바꿨으면, 메모리 일정을 덮어쓰지 않는다.
  if (opts.write.columns.schedule != null && fresh.schedule !== (opts.current.schedule ?? null)) {
    console.log('[register-gate-v2] write-retry', {
      id: opts.id,
      count: 0,
      reason: 'schedule_changed',
      fields: opts.write.fields,
    })
    return { count: 0, persistedRawMeta: null }
  }

  const retryBase = retryRawMetaBase(opts.write, fresh.rawMeta)
  const storedRetry = await storeHealRollbackSnapshot({ productId: opts.id, currentRawMeta: retryBase, rec })
  if (!storedRetry) {
    console.log('[register-gate-v2] write-retry', { id: opts.id, count: 0, reason: 'no_snapshot_store', fields: opts.write.fields })
    return { count: 0, persistedRawMeta: null }
  }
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
