/**
 * airport.kr 취항정보 ↔ lib/icn-terminal.ts 대조. 로그만, 표 자동 변경 없음.
 * 사용: npx tsx scripts/icn-terminal-official-table-check.ts [--html 경로]
 */
import fs from 'node:fs'
import {
  runIcnTerminalOfficialTableCheck,
} from '../lib/icn-terminal-official-table-check'

async function main() {
  const idx = process.argv.indexOf('--html')
  const htmlPath = idx >= 0 ? process.argv[idx + 1] : null
  const html = htmlPath ? fs.readFileSync(htmlPath, 'utf8') : undefined
  const result = await runIcnTerminalOfficialTableCheck({ html })
  const code = result.diffs.length > 0 ? 2 : 0
  process.exitCode = code
}

main().catch((err) => {
  console.error('[icn-terminal-official-table-check] failed', err)
  process.exitCode = 1
})
