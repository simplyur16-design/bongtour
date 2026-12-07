/**
 * 기존 상품 일차 글 채우기(일정 요약·추천일정) — 등록 훅과 **같은 함수**(runRegisterDayTextsForProduct)를 부른다. 별도 프롬프트 없음.
 * 사장님 2026-12-07 23:27 「제미나이로 샘플들처럼되게 만드는 코드」. 대상 규칙·샘플·검사는 lib/register-day-text-gemini.ts 하나.
 * 사용(GEMINI_API_KEY 가 있는 곳 — 키 값은 출력하지 않음):
 *   npx tsx scripts/fill-register-day-texts-1207.ts --products=<productId 목록 json> --backup=<백업.json>              (dry-run: Gemini 0·쓰기 0, 대상 일차 수만)
 *   npx tsx scripts/fill-register-day-texts-1207.ts --products=... --backup=... --apply [--concurrency=3]               (2~3, 간격 없음)
 * 규칙: 상품당 Gemini 1회·재시도 0, 429·결제·한도 오류(status=stopped) 나면 새 상품 시작 안 함, 쓰기 전 상품 일정·Fit 일차 글 전체 백업,
 *  빈 칸·기준 미달 일차만, 기준 통과 글만 저장, 국내 제외, 가격·title·기본일정 불변, DELETE 없음, 쓴 상품은 공개 상세 캐시 재생성.
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 채우기 스크립트도 공통 함수만 — manifest
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { prisma } from '@/lib/prisma'
import { geminiDayTextGenerate, runRegisterDayTextsForProduct, type DayTextRunResult } from '@/lib/register-day-text-persist'
import { rebuildProductPublicDetailPayload } from '@/lib/product-public-detail/persist-payload'

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const APPLY = process.argv.includes('--apply')
const CONC = Math.min(3, Math.max(1, Number(arg('concurrency') ?? 3) || 3))
const productsPath = arg('products')
const backupPath = arg('backup')
if (!productsPath || !backupPath) throw new Error('--products 와 --backup 이 필요합니다')
const raw = JSON.parse(readFileSync(productsPath, 'utf8')) as Array<string | { productId?: string; id?: string }>
const ids = [...new Set(raw.map((x) => (typeof x === 'string' ? x : x.productId ?? x.id ?? '')).filter(Boolean))]

async function main() {
  // 1) 쓰기 전 백업(일정 전체 + Fit 일차 글)
  const backup: unknown[] = []
  for (const id of ids) {
    const p = await prisma.product.findUnique({ where: { id }, select: { id: true, originSource: true, originCode: true, schedule: true } })
    const m = await prisma.fitItineraryMaster.findUnique({ where: { productId: id }, select: { id: true, days: { select: { id: true, dayNumber: true, summary: true } } } })
    backup.push({ ...p, fitDays: m?.days ?? [] })
  }
  writeFileSync(backupPath!, JSON.stringify(backup))
  console.log(`[fill-day-texts] backup ${backup.length} products → ${backupPath}`)

  // 2) 실행(동시 CONC, 간격 없음, stopped 면 새 상품 시작 안 함)
  const results: DayTextRunResult[] = []
  let stopped: string | null = null
  let next = 0
  const worker = async () => {
    while (!stopped && next < ids.length) {
      const id = ids[next++]
      const r = await runRegisterDayTextsForProduct(prisma, id, geminiDayTextGenerate, { dryRun: !APPLY })
      results.push(r)
      if (r.status === 'stopped') stopped = r.reason ?? 'stopped'
      if (APPLY && r.written.length) await rebuildProductPublicDetailPayload(id).catch(() => false)
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker))
  const sum = (f: (r: DayTextRunResult) => number) => results.reduce((a, r) => a + f(r), 0)
  const report = {
    apply: APPLY,
    products: ids.length,
    ran: results.length,
    targetDays: sum((r) => r.targetDays),
    writtenDays: sum((r) => r.written.length),
    failedDays: sum((r) => r.failedDays.length),
    stopped,
    byStatus: results.reduce<Record<string, number>>((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {}),
    rows: results.map(({ before: _b, ...r }) => r),
  }
  writeFileSync(backupPath!.replace(/\.json$/, '') + '.report.json', JSON.stringify(report, null, 1))
  console.log('[fill-day-texts]', JSON.stringify({ ...report, rows: undefined }))
}

main().finally(() => prisma.$disconnect())
