/**
 * 게이트 v2 워커가 남긴 롤백 기록(var/heal-rollbacks/*.json 또는 HEAL_ROLLBACK_DIR)으로 Product 를 되돌린다.
 * 기본은 읽기 전용(무엇을 되돌릴지 출력만). 실제 쓰기는 --apply 일 때만.
 *   npx tsx scripts/heal-rollback.ts <기록파일.json|디렉터리> [--apply]
 * 되돌리는 칸: 기록의 from 에 있는 칸만. 기록에 없는 칸은 건드리지 않는다.
 */
import './load-env-for-scripts'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { prisma } from '@/lib/prisma'

const ALLOWED = new Set(['title', 'destination', 'primaryDestination', 'localDepartureTag', 'schedule', 'rawMeta', 'bgImageUrl', 'departureAirportLabel', 'slug', 'registerPhotosReady', 'registrationStatus', 'autoRegisterBlockReason', 'autoRegisterCheckedAt', 'needsImageReview'])

function files(target: string): string[] {
  if (statSync(target).isDirectory()) return readdirSync(target).filter((f) => f.endsWith('.json')).sort().map((f) => join(target, f))
  return [target]
}

async function main() {
  const [target, flag] = process.argv.slice(2)
  if (!target) throw new Error('usage: heal-rollback.ts <file|dir> [--apply]')
  const apply = flag === '--apply'
  for (const f of files(target)) {
    const rec = JSON.parse(readFileSync(f, 'utf8')) as { productId: string; from: Record<string, unknown> }
    const data = Object.fromEntries(Object.entries(rec.from ?? {}).filter(([k]) => ALLOWED.has(k)))
    console.log(apply ? 'ROLLBACK' : 'DRY', rec.productId, Object.keys(data).join(','), f)
    if (apply && Object.keys(data).length > 0) await prisma.product.update({ where: { id: rec.productId }, data: data as never })
  }
  await prisma.$disconnect()
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
