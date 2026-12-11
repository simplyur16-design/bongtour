/**
 * 저장된 한진 화면 원문(JSON 파일) → 내용 칸 확인표(md). 네트워크·DB 접근 없음(읽기 전용).
 * 사용: npx tsx scripts/hanjintour-content-compare.ts <screen-raw.json> [db-content.json]
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import { readFileSync } from 'node:fs'
import { buildHanjinContentCompare, hanjinContentCompareMarkdown, type HanjinDbContent } from '@/lib/parse2/hanjintour/screen-content-compare'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

function main() {
  const [rawPath, dbPath] = process.argv.slice(2)
  if (!rawPath) throw new Error('usage: hanjintour-content-compare.ts <screen-raw.json> [db-content.json]')
  const raw = JSON.parse(readFileSync(rawPath, 'utf8')) as HanjintourScreenRaw
  const db = dbPath ? (JSON.parse(readFileSync(dbPath, 'utf8')) as HanjinDbContent) : null
  const c = buildHanjinContentCompare(raw, db)
  process.stdout.write(hanjinContentCompareMarkdown(c))
}
main()
