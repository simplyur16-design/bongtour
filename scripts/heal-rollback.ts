/**
 * 게이트 v2 워커가 남긴 롤백 기록으로 Product 를 되돌린다.
 * 1순위: Product.rawMeta.healSnapshots[] (DB).
 * 선택: 기록파일.json 또는 디렉터리 (HEAL_ROLLBACK_DIR 산출물).
 * 기본은 읽기 전용. 실제 쓰기는 --apply 일 때만.
 *   npx tsx scripts/heal-rollback.ts <productId|--all|파일|디렉터리> [--apply] [--index N]
 */
import './load-env-for-scripts'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { prisma } from '@/lib/prisma'
import { listHealSnapshots, type HealSnapshotEntry } from '@/lib/register-gate-v2-heal'

const ALLOWED = new Set(['title', 'destination', 'primaryDestination', 'localDepartureTag', 'schedule', 'rawMeta', 'bgImageUrl', 'departureAirportLabel', 'slug', 'registerPhotosReady', 'registrationStatus', 'autoRegisterBlockReason', 'autoRegisterCheckedAt', 'needsImageReview'])

function files(target: string): string[] {
  if (statSync(target).isDirectory()) return readdirSync(target).filter((f) => f.endsWith('.json')).sort().map((f) => join(target, f))
  return [target]
}

function columnsFromSnapshot(snap: HealSnapshotEntry): Record<string, unknown> {
  const from = snap.from && typeof snap.from === 'object' && !Array.isArray(snap.from) ? (snap.from as Record<string, unknown>) : {}
  return Object.fromEntries(Object.entries(from).filter(([k]) => ALLOWED.has(k)))
}

function withSnapshots(raw: string | null, snaps: HealSnapshotEntry[]): string {
  let base: Record<string, unknown> = {}
  try {
    const v = raw ? JSON.parse(raw) : {}
    if (v && typeof v === 'object' && !Array.isArray(v)) base = v as Record<string, unknown>
  } catch {
    base = {}
  }
  base.healSnapshots = snaps
  return JSON.stringify(base)
}

function rawMetaAfterPop(current: string | null, dropIndex: number): string | null {
  const list = listHealSnapshots(current)
  if (dropIndex < 0 || dropIndex >= list.length) return current
  const kept = list.filter((_, i) => i !== dropIndex)
  const without = list[dropIndex]
  const from = without.from && typeof without.from === 'object' && !Array.isArray(without.from) ? (without.from as Record<string, unknown>) : {}
  const baseRaw = typeof from.rawMeta === 'string' ? from.rawMeta : current
  return withSnapshots(baseRaw, kept)
}

async function rollbackFromDb(productId: string, apply: boolean, index: number | null) {
  const row = await prisma.product.findUnique({ where: { id: productId }, select: { rawMeta: true } })
  if (!row) {
    console.log('MISSING', productId)
    return
  }
  const snaps = listHealSnapshots(row.rawMeta)
  const writes = snaps.map((s, i) => ({ i, s })).filter((x) => x.s.kind === 'product_write')
  if (writes.length === 0) {
    console.log('NO_SNAPSHOT', productId, 'healSnapshots', snaps.length)
    return
  }
  const pick = index != null ? snaps[index] ? { i: index, s: snaps[index] } : undefined : writes[writes.length - 1]
  if (!pick) {
    console.log('NO_INDEX', productId, index)
    return
  }
  const data = columnsFromSnapshot(pick.s)
  const nextRaw = rawMetaAfterPop(row.rawMeta, pick.i)
  if (nextRaw != null) data.rawMeta = nextRaw
  console.log(apply ? 'ROLLBACK' : 'DRY', productId, Object.keys(data).join(','), `snapshot#${pick.i}`, pick.s.atKst)
  if (apply && Object.keys(data).length > 0) await prisma.product.update({ where: { id: productId }, data: data as never })
}

async function main() {
  const args = process.argv.slice(2)
  const apply = args.includes('--apply')
  const idxFlag = args.indexOf('--index')
  const index = idxFlag >= 0 ? Number(args[idxFlag + 1]) : null
  const target = args.find((a) => a !== '--apply' && a !== '--index' && a !== String(index))
  if (!target) throw new Error('usage: heal-rollback.ts <productId|--all|file|dir> [--apply] [--index N]')
  if (target === '--all') {
    const rows = await prisma.product.findMany({ where: { rawMeta: { contains: 'healSnapshots' } }, select: { id: true } })
    for (const r of rows) await rollbackFromDb(r.id, apply, Number.isFinite(index) ? index : null)
  } else if (existsSync(target)) {
    for (const f of files(target)) {
      const rec = JSON.parse(readFileSync(f, 'utf8')) as { productId: string; from: Record<string, unknown> }
      const data = Object.fromEntries(Object.entries(rec.from ?? {}).filter(([k]) => ALLOWED.has(k)))
      console.log(apply ? 'ROLLBACK' : 'DRY', rec.productId, Object.keys(data).join(','), f)
      if (apply && Object.keys(data).length > 0) await prisma.product.update({ where: { id: rec.productId }, data: data as never })
    }
  } else {
    await rollbackFromDb(target, apply, Number.isFinite(index as number) ? index : null)
  }
  await prisma.$disconnect()
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
