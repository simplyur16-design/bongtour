/**
 * 등록 imageKeyword SSOT — canonical English proper name prompt + Vietnam apply 실검증.
 * npx tsx scripts/verify-schedule-image-keyword-canonical-prompt.ts
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
import { applyRegisterScheduleImageKeywordsBySupplier } from '../lib/register-schedule-image-keywords-apply'
import { buildScheduleImageKeywordGeminiPrompt } from '../lib/register-schedule-image-keyword-gemini-fill'
import {
  REGISTER_GEMINI_SCHEDULE_IMAGE_KEYWORD_RESOLVE_BLOCK,
  REGISTER_PROMPT_SCHEDULE_IMAGE_KEYWORD_BLOCK,
} from '../lib/register-schedule-image-keyword-prompt'
import { VIETNAM_DALAT_NHATRANG_DOMESTIC_HUB_ROWS } from '../lib/schedule-image-keyword-dual-slot-contract'

const failures: string[] = []

console.log('=== verify-schedule-image-keyword-canonical-prompt ===\n')

if (!REGISTER_PROMPT_SCHEDULE_IMAGE_KEYWORD_BLOCK.includes('직역·의역·번역 금지')) {
  failures.push('SSOT block missing literal-translation ban')
}
if (!REGISTER_PROMPT_SCHEDULE_IMAGE_KEYWORD_BLOCK.includes('Po Nagar Cham Towers')) {
  failures.push('SSOT block missing Po Nagar canonical example')
}
if (!REGISTER_GEMINI_SCHEDULE_IMAGE_KEYWORD_RESOLVE_BLOCK.includes('Do NOT translate Korean')) {
  failures.push('Gemini resolve block missing English instruction')
}

const geminiPrompt = buildScheduleImageKeywordGeminiPrompt(
  [
    {
      day: 4,
      routeText: '나트랑 - 포나가 참 사원 - 롱선사',
      title: '4일차',
      description: '나트랑 관광',
      imageKeyword: '',
      imageKeyword2: null,
    },
  ],
  { productDestination: '동남아', productTitle: '베트남', daysToFill: [4] },
)
if (!/resolve the standard English proper name/i.test(geminiPrompt)) {
  failures.push('Gemini fill prompt missing resolve instruction')
}

for (const supplier of ['modetour', 'ybtour', 'hanatour', 'lottetour', 'verygoodtour', 'kyowontour'] as const) {
  const out = applyRegisterScheduleImageKeywordsBySupplier(VIETNAM_DALAT_NHATRANG_DOMESTIC_HUB_ROWS, {
    supplierKey: supplier,
    productDestination: '동남아',
    productTitle: '베트남 달랏 나트랑',
  })
  for (const day of [1, 5] as const) {
    const row = out.find((r) => r.day === day)!
    const kw = String(row.imageKeyword ?? '').trim()
    const kw2 = String(row.imageKeyword2 ?? '').trim()
    if (day === 1) {
      if (kw.length < 2) failures.push(`${supplier} day1: departure needs arrival-region POI (empty)`)
      if (/^nha trang$/i.test(kw)) failures.push(`${supplier} day1: bare Nha Trang on departure (need Da Lat region)`)
    }
    if (day === 5 && kw.length >= 2 && /nha trang/i.test(kw) && !/po nagar/i.test(kw)) {
      failures.push(`${supplier} day5: Nha Trang city reuse on return ("${kw}")`)
    }
    if (kw2.length > 0) failures.push(`${supplier} day${day}: imageKeyword2 must be null on hub-only flight day`)
  }
  const d4 = out.find((r) => r.day === 4)!
  const kw4 = String(d4.imageKeyword ?? '').trim()
  const kw42 = String(d4.imageKeyword2 ?? '').trim()
  if (kw4.length < 2) failures.push(`${supplier} day4: tourism day missing imageKeyword`)
  if (kw42.length < 2) failures.push(`${supplier} day4: tourism day missing imageKeyword2`)
  if (!/nha trang|po nagar|long son/i.test(`${kw4} ${kw42}`)) {
    failures.push(`${supplier} day4: expected Nha Trang-area landmarks, got kw1="${kw4}" kw2="${kw42}"`)
  }
}

if (failures.length) {
  console.error(`FAILED: ${failures.length}\n`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}

console.log('PASSED: canonical prompt SSOT + Gemini prompt + Vietnam 6-supplier apply\n')

console.log('--- 실검증 예시: 베트남 달랏·나트랑 5일 (DAY1·5 routeText=인천 only) ---\n')
for (const supplier of ['modetour', 'ybtour', 'hanatour', 'lottetour', 'verygoodtour', 'kyowontour'] as const) {
  const out = applyRegisterScheduleImageKeywordsBySupplier(VIETNAM_DALAT_NHATRANG_DOMESTIC_HUB_ROWS, {
    supplierKey: supplier,
    productDestination: '동남아',
    productTitle: '베트남 달랏 나트랑 5일',
  })
  console.log(`[${supplier}]`)
  for (const r of [...out].sort((a, b) => a.day - b.day)) {
    const kw1 = String(r.imageKeyword ?? '').trim() || '(empty)'
    const kw2 =
      r.imageKeyword2 == null || String(r.imageKeyword2).trim() === ''
        ? 'null'
        : String(r.imageKeyword2).trim()
    console.log(`  DAY ${r.day}: kw1=${kw1}  kw2=${kw2}`)
  }
  console.log('')
}

console.log('--- Gemini prompt 발췌 (직역 금지·정식 영문명) ---')
for (const line of geminiPrompt.split('\n')) {
  if (
    /Do NOT translate|Po Nagar|직역|resolve the standard|Datanla Waterfalls|scenic area tour/i.test(line)
  ) {
    console.log(line)
  }
}
console.log('')
