/**
 * parse2 비교 도구 — DB에서 SELECT 로 뽑아 둔 저장분(JSON 파일)을 새 파서에 넣어 규격 1~5 판정을 낸다.
 * 공급사·DB 에 요청하지 않는다(파일만 읽고 파일만 쓴다).
 * 사용: npx tsx scripts/parse2-compare.ts --supplier=hanjintour --in=stored.json --out=result.json [--today=YYYY-MM-DD] [--details=dir]
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import fs from 'node:fs'
import path from 'node:path'
import { judgeParse2Product } from '../lib/parse2/common/check'
import { parseHanjintourStoredToSpec, type HanjintourStoredRow } from '../lib/parse2/hanjintour/parse'
import { parseVerygoodStoredToSpec, verygoodPageVsStored, type VerygoodStoredRow } from '../lib/parse2/verygoodtour/parse'

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
}

function main() {
  const supplier = arg('supplier')
  const input = arg('in')
  const out = arg('out')
  const today = arg('today') ?? new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
  const detailsDir = arg('details')
  if (!supplier || !input || !out) throw new Error('usage: --supplier --in --out')
  const rows = JSON.parse(fs.readFileSync(input, 'utf8')) as Array<Record<string, unknown>>
  const extra: Record<string, number> = {}
  const result = rows.map((r) => {
    if (supplier === 'verygoodtour') {
      const row = r as unknown as VerygoodStoredRow & { id: string }
      const parsed = parseVerygoodStoredToSpec(row, today)
      // 출발일·가격 대조: 저장 출발일 수, 본문 저장 출발일의 상세 표 성인가 vs 저장 성인가 불일치, 유아가 값 개수
      const pv = verygoodPageVsStored(row)
      extra.storedDepartures = (extra.storedDepartures ?? 0) + parsed.departures.length
      extra.futureDepartures = (extra.futureDepartures ?? 0) + parsed.departures.filter((d) => d.date >= today).length
      extra.pageAdultMismatch = (extra.pageAdultMismatch ?? 0) + (pv.adultMismatch ? 1 : 0)
      extra.pageDateNotStored = (extra.pageDateNotStored ?? 0) + (pv.pageDate && !pv.stored ? 1 : 0)
      extra.infantValues = (extra.infantValues ?? 0) + parsed.departures.filter((d) => 'value' in d.infant).length
      extra.storedInfantValues = (extra.storedInfantValues ?? 0) + (row.deps ?? []).filter((d) => d.infant != null).length
      return { id: row.id, code: row.code, verdict: judgeParse2Product(parsed, today), parsed, pageVsStored: pv }
    }
    if (supplier !== 'hanjintour') throw new Error(`supplier not built yet: ${supplier}`)
    const row = r as unknown as HanjintourStoredRow & { id: string }
    if (detailsDir) {
      const f = path.join(detailsDir, `${row.code}.json`)
      if (fs.existsSync(f)) row.eventDetails = JSON.parse(fs.readFileSync(f, 'utf8'))
    }
    const parsed = parseHanjintourStoredToSpec(row, today)
    return { id: row.id, code: row.code, verdict: judgeParse2Product(parsed, today), parsed }
  })
  fs.writeFileSync(out, JSON.stringify(result, null, 1))
  const c: Record<string, Record<string, number>> = {}
  for (const r of result)
    for (const [k, v] of Object.entries(r.verdict)) {
      c[k] ??= {}
      const key = v.status === 'ok' ? 'ok' : `${v.status}:${v.code ?? ''}`
      c[k][key] = (c[k][key] ?? 0) + 1
    }
  console.log(JSON.stringify({ n: result.length, today, counts: c, ...(Object.keys(extra).length ? { extra } : {}) }))
}
main()
