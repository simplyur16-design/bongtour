/**
 * 한진 내용 칸 채움 dry-run — 저장된 화면 원문 파일(JSON)만 읽는다. DB 쓰기·공급사 요청 없음.
 * 사용: tsx scripts/hanjin-content-fill-dryrun.ts <screen-raw.json>...
 * 출력: 상품별로 빈 칸에 들어갈 값 칸 이름·원문에 없어 못 채우는 칸(사유). 기존 값은 모르므로 '전부 빈 칸'으로 본다.
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import { readFileSync } from 'node:fs'
import { extractHanjintourContent } from '@/lib/parse2/hanjintour/content'
import { hanjintourContentRawFromScreen } from '@/lib/parse2/hanjintour/screen-content-compare'
import { planHanjinContentFill } from '@/lib/parse2/hanjintour/content-fill-plan'

for (const f of process.argv.slice(2)) {
  const raw = JSON.parse(readFileSync(f, 'utf8'))
  const plan = planHanjinContentFill({}, extractHanjintourContent(hanjintourContentRawFromScreen(raw)))
  console.log(JSON.stringify({ file: f.split('/').pop(), gdsNo: raw.gdsNo, fill: Object.keys(plan.patch), notInRaw: plan.notInRaw }))
}
