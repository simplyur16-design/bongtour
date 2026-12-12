/**
 * parse2 내용 칸 전수 — DB SELECT 로 뽑아 둔 저장분(JSON 2개: 기본·내용)을 id 로 합쳐 하나투어 내용 파서에 넣는다. 공급사·DB 요청 없음.
 * 사용: npx tsx scripts/parse2-content-census.ts --base=hanatour-all-stored.json --content=hanatour-content-stored.json --out=content-new.json
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import fs from 'node:fs'
import { parseHanatourContentFromStored, type HanatourContentRow } from '../lib/parse2/hanatour/content'

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3)
const base = JSON.parse(fs.readFileSync(arg('base')!, 'utf8')) as Array<Record<string, unknown>>
const content = new Map((JSON.parse(fs.readFileSync(arg('content')!, 'utf8')) as Array<Record<string, unknown>>).map((c) => [c.id as string, c]))
const out = base.map((b) => {
  const c = content.get(b.id as string) ?? {}
  const row = { ...c, code: b.code, ss: b.ss } as unknown as HanatourContentRow
  return { id: b.id, code: b.code, st: b.st, content: parseHanatourContentFromStored(row) }
})
fs.writeFileSync(arg('out')!, JSON.stringify(out, null, 1))
console.log(`products ${out.length}`)
