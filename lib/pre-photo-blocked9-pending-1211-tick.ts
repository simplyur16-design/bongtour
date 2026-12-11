/**
 * 차단 상태만 남은 9개 → 등록대기 서버 실행(요청 행이 있을 때만, 한 번) — lib/pre-photo-blocked9-pending-1211.ts.
 * 5분 확인은 lib/instrumentation-supplier7-fill-cron.ts. 요청 행이 없으면 DB 조회 1번으로 끝.
 * REGRESSION-FREEZE[pre-photo-blocked9-pending-1211]: manifest
 */
import type { PrismaClient } from '@prisma/client'
import { PRE_PHOTO_BLOCKED9_PENDING_1211, runBlocked9, type Blocked9Result, type Blocked9Row } from '@/lib/pre-photo-blocked9-pending-1211'

export type Blocked9TickResult = { ran: false; why: string } | { ran: true; prefix: string; result: Blocked9Result }

export async function tickPrePhotoBlocked9Pending(prisma: PrismaClient): Promise<Blocked9TickResult> {
  const k = PRE_PHOTO_BLOCKED9_PENDING_1211
  const req = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: k.requestKey } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  const now = new Date()
  const prev = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: k.runKey } })
  if (!prev) {
    try {
      await prisma.scraperSupplierState.create({ data: { supplierKey: k.runKey, lastStartedAt: now } })
    } catch {
      return { ran: false, why: 'already_claimed' }
    }
  } else {
    const c = await prisma.scraperSupplierState.updateMany({
      where: { supplierKey: k.runKey, lastFinishedAt: { not: null }, lastStartedAt: { lt: req.lastStartedAt } },
      data: { lastStartedAt: now, lastFinishedAt: null },
    })
    if (c.count !== 1) return { ran: false, why: 'already_ran' }
  }
  const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
  const prefix = `${k.prefix}/${now.toISOString().replace(/[:.]/g, '-')}`
  const put = async (key: string, v: unknown) => {
    await uploadStorageObjectPrivate({
      objectKey: `${prefix}/${key}`,
      body: Buffer.from(JSON.stringify(v), 'utf8'),
      contentType: 'application/json; charset=utf-8',
    })
  }
  try {
    const result = await runBlocked9({
      async load(ids) {
        return (await prisma.product.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            registrationStatus: true,
            autoRegisterBlockReason: true,
            listingKind: true,
            productType: true,
            sportsThemeTag: true,
            schedule: true,
            destination: true,
            primaryDestination: true,
            title: true,
            countryKey: true,
          },
        })) as Blocked9Row[]
      },
      backup: (id, data) => put(`backup/${id}.json`, data),
      async writeAll(ids) {
        return prisma.$transaction(async (tx) => {
          let n = 0
          for (const id of ids) {
            const r = await tx.product.updateMany({
              where: { id, registrationStatus: k.fromStatus },
              data: { registrationStatus: 'pending', autoRegisterBlockReason: null },
            })
            n += r.count
          }
          // 쓴 행 수가 9가 아니면 트랜잭션 전체를 되돌린다
          if (n !== ids.length || n !== 9) throw new Error(`pre_photo_blocked9_count_mismatch:${n}`)
          return n
        })
      },
    })
    await put('result.json', {
      runAt: now.toISOString(),
      status: result.status,
      written: result.written,
      checks: result.checks,
      after: result.status === 'written' ? result.after.map((r) => ({ id: r.id, registrationStatus: r.registrationStatus, autoRegisterBlockReason: r.autoRegisterBlockReason })) : null,
      error: 'error' in result ? (result.error ?? null) : null,
    })
    return { ran: true, prefix, result }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: k.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
