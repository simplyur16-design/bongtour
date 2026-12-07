/**
 * 패키지 안 '자유일정 일차'의 추천일정(그 도시에서 가봐야 할 곳·먹어볼 것 3~4문장) 만들기 — 사장님 2026-12-07 23:14~23:15.
 * 대상: 자유일정 일차 중 description 이 비었거나 추천일정 형식(3~4문장·시각/가격/목록 없음)에 안 맞는 것만. 패키지 일반 일차·기본일정(제목·장소·숙소·식사)은 건드리지 않는다.
 * 사용(사장님 PC 작업자, GEMINI_API_KEY 가 있는 곳):
 *   npx tsx scripts/gen-package-free-day-recommend-1207.ts --targets=/path/freeday-targets.json --backup=/path/backup.json            (dry-run: Gemini 호출 0, 계획만)
 *   npx tsx scripts/gen-package-free-day-recommend-1207.ts --targets=... --backup=... --apply [--concurrency=2]                      (최대 3)
 * 규칙: 상품당 Gemini 1회(그 상품 대상 일차를 묶어서), 재시도 0, 429·결제·한도 오류가 나면 즉시 멈춤, 쓰기 전 상품 일정 전체 백업,
 *  형식 검사(checkBongtourFreeDayFormat+checkBongtourFreeDayText) 통과한 일차만 저장, 이미 형식에 맞는 일차는 그대로 둠, 가격·title 불변, DELETE 없음.
 * REGRESSION-FREEZE[free-day-package-recommend-script-1207]: 자유일정 일차 전용·백업·형식 검사·429 멈춤 — manifest
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { prisma } from '@/lib/prisma'
import { geminiTimeoutOpts, getGenAI, getModelName } from '@/lib/gemini-client'
import { BONGTOUR_FREE_DAY_VOICE_BLOCK } from '@/lib/bongtour-free-day-voice-block'
import { checkBongtourFreeDayFormat, checkBongtourFreeDayText } from '@/lib/bongtour-free-day-postcheck'
import { detectFreeDay } from '@/lib/parse2/common/free-day'
import { rebuildProductPublicDetailPayload } from '@/lib/product-public-detail/persist-payload'

type Target = { productId: string; day: number; title: string; route: string; current: string }
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const APPLY = process.argv.includes('--apply')
const CONC = Math.min(3, Math.max(1, Number(arg('concurrency') ?? 2) || 2))
const STOP_RE = /429|quota|billing|resource[_ ]?exhausted|rate.?limit|payment|limit/i
let stopped = false

const targetsPath = arg('targets')
const backupPath = arg('backup')
if (!targetsPath || !backupPath) throw new Error('--targets 와 --backup 이 필요합니다')
const targets: Target[] = JSON.parse(readFileSync(targetsPath, 'utf8'))
const byProduct = new Map<string, Target[]>()
for (const t of targets) byProduct.set(t.productId, [...(byProduct.get(t.productId) ?? []), t])

const conforms = (text: string) => !!text.trim() && checkBongtourFreeDayFormat('summary', text).length === 0 && checkBongtourFreeDayText('summary', text, { hotelKnown: false }).length === 0

async function one(productId: string, ts: Target[]) {
  if (stopped) return { productId, status: 'skipped_stopped' as const }
  const p = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, title: true, countryKey: true, cityKey: true, destination: true, schedule: true, registrationStatus: true } })
  if (!p?.schedule) return { productId, status: 'no_schedule' as const }
  const rows: Array<Record<string, unknown>> = JSON.parse(p.schedule)
  // 지금도 자유일정이고(감지) 형식에 안 맞는 일차만
  const todo = ts.filter((t) => {
    const r = rows.find((x) => Number(x.day) === t.day)
    if (!r) return false
    const f = detectFreeDay({ title: String(r.title ?? ''), route: String(r.routeText ?? ''), body: String(r.description ?? '') })
    return f.isFree && !conforms(String(r.description ?? ''))
  })
  if (!todo.length) return { productId, status: 'nothing_to_do' as const }
  if (!APPLY) return { productId, status: 'dry_run' as const, days: todo.map((t) => t.day) }

  const prompt = `${BONGTOUR_FREE_DAY_VOICE_BLOCK}

[상품] ${p.title}
[나라/도시 키] ${p.countryKey ?? ''} / ${p.cityKey ?? ''}   [목적지] ${p.destination ?? ''}
아래 일차는 자유일정입니다. 일차마다 그날 머무는 도시 기준으로 가봐야 할 곳과 먹어볼 것을 3~4문장으로 씁니다. 숫자·가격·시각·목록 금지.
${todo.map((t) => `- ${t.day}일차 | 제목: ${t.title} | 동선: ${t.route}`).join('\n')}

JSON 으로만 답합니다: {"days":[{"day":1,"text":"..."}]}`
  let text = ''
  try {
    const model = getGenAI().getGenerativeModel({ model: getModelName() })
    const res = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.7, responseMimeType: 'application/json' } as never }, geminiTimeoutOpts(120_000))
    text = res.response.text()
  } catch (e) {
    if (STOP_RE.test(String(e))) stopped = true
    return { productId, status: 'gemini_failed' as const, error: String(e).replace(/key=[^&\s]+/gi, 'key=[redacted]').slice(0, 160) }
  }
  let out: Array<{ day: number; text: string }> = []
  try { out = (JSON.parse(text) as { days: Array<{ day: number; text: string }> }).days ?? [] } catch { return { productId, status: 'bad_json' as const } }

  const accepted: Array<{ day: number; text: string }> = []
  for (const o of out) {
    const t = String(o.text ?? '').replace(/\s*\n\s*/g, ' ').trim()
    if (todo.some((x) => x.day === Number(o.day)) && conforms(t)) accepted.push({ day: Number(o.day), text: t })
  }
  if (!accepted.length) return { productId, status: 'format_rejected' as const, asked: todo.length }

  // 백업(상품 일정 전체)을 먼저 파일에 덧붙인다
  const backup = existsSync(backupPath) ? JSON.parse(readFileSync(backupPath, 'utf8')) : []
  backup.push({ productId, schedule: p.schedule, at: new Date().toISOString() })
  writeFileSync(backupPath, JSON.stringify(backup))

  for (const a of accepted) {
    const r = rows.find((x) => Number(x.day) === a.day)!
    r.description = a.text
  }
  await prisma.product.update({ where: { id: productId }, data: { schedule: JSON.stringify(rows) } })
  await rebuildProductPublicDetailPayload(productId).catch(() => false)
  return { productId, status: 'written' as const, written: accepted.length, asked: todo.length }
}

async function main() {
  if (APPLY && !(process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '').trim()) throw new Error('GEMINI_API_KEY 없음 — 생성하지 않음')
  const queue = [...byProduct.entries()]
  const results: unknown[] = []
  await Promise.all(
    Array.from({ length: CONC }, async () => {
      while (queue.length && !stopped) {
        const [id, ts] = queue.shift()!
        const r = await one(id, ts)
        results.push(r)
        console.log(JSON.stringify(r))
      }
    }),
  )
  const sum = (s: string) => results.filter((r) => (r as { status: string }).status === s).length
  console.log(JSON.stringify({ products: byProduct.size, written: sum('written'), gemini_failed: sum('gemini_failed'), format_rejected: sum('format_rejected'), nothing_to_do: sum('nothing_to_do'), stopped }))
}
main().finally(() => prisma.$disconnect())
