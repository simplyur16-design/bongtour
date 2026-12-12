/**
 * 기존 상품 일차 글 채우기(일정 요약·추천일정) — 등록 훅·서버 요청 실행과 **같은 함수**(fillRegisterDayTexts → runRegisterDayTextsForProduct). 별도 프롬프트 없음.
 * 사장님 2026-12-07 23:27 「제미나이로 샘플들처럼되게 만드는 코드」. 대상 규칙·샘플·검사는 lib/register-day-text-gemini.ts 하나.
 * 사용(GEMINI_API_KEY 가 있는 곳 — 키 값은 출력하지 않음):
 *   npx tsx scripts/fill-register-day-texts-1207.ts --products=<productId 목록 json> --backup=<백업.json>              (dry-run: Gemini 0·쓰기 0)
 *   npx tsx scripts/fill-register-day-texts-1207.ts --products=... --backup=... --apply [--concurrency=3]
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 채우기 스크립트도 공통 함수만 — manifest
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import { readFileSync, writeFileSync } from 'node:fs'
import { prisma } from '@/lib/prisma'
import { fillRegisterDayTexts, geminiDayTextGenerate, runRegisterDayTextsForProduct } from '@/lib/register-day-text-persist'
import { rebuildProductPublicDetailPayload } from '@/lib/product-public-detail/persist-payload'

void runRegisterDayTextsForProduct
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const APPLY = process.argv.includes('--apply')
const productsPath = arg('products')
const backupPath = arg('backup')
if (!productsPath || !backupPath) throw new Error('--products 와 --backup 이 필요합니다')
const raw = JSON.parse(readFileSync(productsPath, 'utf8')) as Array<string | { productId?: string; id?: string }>
const ids = [...new Set(raw.map((x) => (typeof x === 'string' ? x : x.productId ?? x.id ?? '')).filter(Boolean))]

async function main() {
  const backup: unknown[] = []
  const report = await fillRegisterDayTexts(prisma, ids, geminiDayTextGenerate, {
    concurrency: Number(arg('concurrency') ?? 3) || 3,
    dryRun: !APPLY,
    backup: async (_id, data) => {
      backup.push(data)
      writeFileSync(backupPath!, JSON.stringify(backup))
    },
    afterWrite: (id) => rebuildProductPublicDetailPayload(id),
  })
  writeFileSync(backupPath!.replace(/\.json$/, '') + '.report.json', JSON.stringify(report, null, 1))
  console.log('[fill-day-texts]', JSON.stringify({ ...report, rows: undefined }))
}

main().finally(() => prisma.$disconnect())
