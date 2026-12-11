/**
 * parse2 비교 도구(하나·노랑·모두·교원·롯데) — DB 에서 SELECT 로 뽑아 둔 저장분(JSON 파일)을 새 파서에 넣어 규격 1~5 판정을 낸다.
 * 공급사·DB 에 요청하지 않는다(파일만 읽고 파일만 쓴다).
 * 사용: npx tsx scripts/parse2-compare-stored.ts --supplier=hanatour --in=stored.json --out=result.json [--today=YYYY-MM-DD]
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import fs from 'node:fs'
import { judgeParse2Product } from '../lib/parse2/common/check'
import type { Parse2Product } from '../lib/parse2/common/spec'
import { parseHanatourStoredToSpec, type HanatourStoredRow } from '../lib/parse2/hanatour/parse'
import { parseModetourStoredToSpec, type ModetourStoredRow } from '../lib/parse2/modetour/parse'
import { parseYbtourStoredToSpec, type YbtourStoredRow } from '../lib/parse2/ybtour/parse'

type Parser = (row: Record<string, unknown>, today: string) => Parse2Product & { extra?: unknown }
const PARSERS: Record<string, Parser> = {
  hanatour: (r, t) => parseHanatourStoredToSpec(r as unknown as HanatourStoredRow, t),
  modetour: (r, t) => parseModetourStoredToSpec(r as unknown as ModetourStoredRow, t),
  ybtour: (r, t) => parseYbtourStoredToSpec(r as unknown as YbtourStoredRow, t),
}

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
}

function main() {
  const supplier = arg('supplier')
  const input = arg('in')
  const out = arg('out')
  const today = arg('today') ?? new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
  if (!supplier || !input || !out) throw new Error('usage: --supplier --in --out')
  const parse = PARSERS[supplier]
  if (!parse) throw new Error(`supplier not built yet: ${supplier}`)
  const rows = JSON.parse(fs.readFileSync(input, 'utf8')) as Array<Record<string, unknown>>
  const result = rows.map((r) => {
    const parsed = parse(r, today)
    return { id: r.id, code: r.code, verdict: judgeParse2Product(parsed, today), parsed }
  })
  fs.writeFileSync(out, JSON.stringify(result, null, 1))
  const c: Record<string, Record<string, number>> = {}
  for (const r of result)
    for (const [k, v] of Object.entries(r.verdict)) {
      c[k] ??= {}
      const key = v.status === 'ok' ? 'ok' : `${v.status}:${v.code ?? ''}`
      c[k][key] = (c[k][key] ?? 0) + 1
    }
  const failProducts = result.filter((r) => Object.values(r.verdict).some((v) => v.status === 'fail')).length
  console.log(JSON.stringify({ n: result.length, today, failProducts, counts: c }))
}
main()
