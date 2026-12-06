/**
 * 1206c 한진 첫 1건 비교표: 화면 원문(NCloud) vs DB(SELECT). 쓰기 없음, 공급사 호출 없음.
 *   npx tsx scripts/parse2-hanjin-screen-compare-1206c.ts --out <md경로> [--report parse2-recollect-1206c-hanjin1/report.json] [--db-json <파일>]
 * --db-json 을 주면 DB 대신 그 파일({ title, departures:[{departureDate,adultPrice,childBedPrice,infantPrice,statusRaw}], flight:{out,back} })을 쓴다.
 */
import './load-env-for-scripts'
import fs from 'node:fs'
import { readStorageObject } from '../lib/object-storage'
import { buildHanjinScreenCompare, hanjinScreenCompareMarkdown, type HanjinDbDepartureRow, type HanjinDbFlight } from '../lib/parse2/hanjintour/screen-compare'
import { RECOLLECT_1206C_HANJIN1 } from '../lib/parse2/recollect/trigger-1206c-hanjin'
import type { HanjintourScreenRaw } from '../lib/hanjintour-screen/types'
import type { RecollectReport } from '../lib/parse2/recollect/run-1206'

const arg = (name: string) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function readJson<T>(key: string): Promise<T> {
  return JSON.parse((await readStorageObject(key)).toString('utf8')) as T
}

async function main() {
  const out = arg('--out')
  if (!out) throw new Error('--out 필요')
  const report = await readJson<RecollectReport>(arg('--report') ?? RECOLLECT_1206C_HANJIN1.reportKey)
  const row = report.rows.find((r) => r.supplier === 'hanjintour' && r.status !== 'not_run')
  if (!row) throw new Error('보고서에 실행된 한진 행 없음')
  let raw: HanjintourScreenRaw | null = null
  for (const k of row.rawKeys.filter((x) => x.startsWith(`hanjintour/${row.code}/`))) {
    const j = await readJson<{ kind?: string }>(k)
    if (j.kind === 'hanjintour-screen') raw = j as HanjintourScreenRaw
  }
  if (!raw) throw new Error(`화면 원문 없음 status=${row.status} rawKeys=${row.rawKeys.join(',')}`)
  const dbJson = arg('--db-json')
  let db: { title: string; departures: HanjinDbDepartureRow[]; flight: HanjinDbFlight | null }
  if (dbJson) db = JSON.parse(fs.readFileSync(dbJson, 'utf8'))
  else {
    const { prisma } = await import('../lib/prisma')
    const p = await prisma.product.findUnique({ where: { id: row.productId }, select: { title: true, rawMeta: true } })
    const deps = await prisma.productDeparture.findMany({
      where: { productId: row.productId },
      select: { departureDate: true, adultPrice: true, childBedPrice: true, infantPrice: true, statusRaw: true },
      orderBy: { departureDate: 'asc' },
    })
    let fs0: { outbound?: { flightNo?: string | null } | null; inbound?: { flightNo?: string | null } | null } | null = null
    // 항공은 이 실행이 화면 값으로 쓰기 '전' 값과 비교해야 하므로 백업(쓰기 직전 스냅샷)이 있으면 그것을 쓴다
    let rawMeta: unknown = p?.rawMeta
    if (row.backupKey) {
      const b = await readJson<{ snapshot?: { rawMeta?: unknown } }>(row.backupKey)
      rawMeta = b.snapshot?.rawMeta ?? null
    }
    try {
      const rm = typeof rawMeta === 'string' ? JSON.parse(rawMeta) : (rawMeta as { structuredSignals?: { flightStructured?: typeof fs0 } } | null)
      fs0 = rm?.structuredSignals?.flightStructured ?? null
    } catch {
      fs0 = null
    }
    db = {
      title: p?.title ?? '',
      departures: deps.map((d) => ({ ...d, departureDate: d.departureDate.toISOString().slice(0, 10) })),
      flight: fs0 ? { out: fs0.outbound?.flightNo ?? null, back: fs0.inbound?.flightNo ?? null } : null,
    }
    await prisma.$disconnect()
  }
  const todayIso = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
  const c = buildHanjinScreenCompare(raw, { ...db, todayIso })
  fs.writeFileSync(out, hanjinScreenCompareMarkdown(c))
  fs.writeFileSync(out.replace(/\.md$/, '') + '.json', JSON.stringify(c, null, 1))
  console.log(JSON.stringify({ gdsNo: c.gdsNo, source: c.source, departureCount: c.departureCount, differences: c.differences, domMismatch: c.domMismatch }))
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})
