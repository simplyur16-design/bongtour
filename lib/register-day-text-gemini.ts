/**
 * 일차 글(일정 요약·추천일정) Gemini 생성 — 공통 등록 경로 하나(어느 공급사든 같은 함수). 사장님 2026-12-07 23:14~23:27
 * 「기본일정은 파서로 가져온 그대로」「일정요약도 제미나이로 … 기존 내용 보고」「제미나이로 샘플들처럼되게 만드는 코드」.
 *  - 샘플(few-shot): lib/__fixtures__/register-day-text-fewshot-1207.json — 12/7 이전 등록 상품의 실제 일정 요약·추천일정(출처 productId 기록).
 *  - 일정 요약(summary): 해외 상품의 자유일정 아닌 일차 — 그날 원문 사실(제목·동선·'자세한 일정' 원문 항목)만으로 2~3문장.
 *  - 추천일정(recommend): 패키지 안 자유일정 일차 + 자유여행(에어텔) 상품 일차만 — 그날 도시 기준 가봐야 할 곳·먹어볼 것 3~4문장.
 *  - 기본일정(제목·동선·supplierOriginal·호텔·식사)은 건드리지 않는다. 바꾸는 칸은 일차 description 하나(에어텔은 Fit 일차 summary 도 같은 글).
 *  - 가격·금액·시각은 넣지 않는다(검사에서 걸리면 저장하지 않음). 상품당 Gemini 1회, 재시도 0, 429·결제·한도 오류는 즉시 멈춤.
 *  - 빈 칸이거나 기준에 못 미치는 일차만 대상. 이미 기준에 맞는 일차는 그대로 둔다.
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 공통 일차 글 생성(샘플 고정·대상 규칙·가격 없음·1회·멈춤) — manifest
 */
import fewshot from '@/lib/__fixtures__/register-day-text-fewshot-1207.json'
import { checkBongtourFreeDayFormat, checkBongtourFreeDayText } from '@/lib/bongtour-free-day-postcheck'
import { detectFreeDay } from '@/lib/parse2/common/free-day'

export type DayTextKind = 'summary' | 'recommend'

export type DayTextScheduleRow = {
  day?: number | string | null
  title?: string | null
  routeText?: string | null
  description?: string | null
  hotelText?: string | null
  supplierOriginal?: { items?: Array<{ title?: string | null; description?: string | null; text?: string | null }> | null } | null
  [k: string]: unknown
}

export type DayTextProduct = {
  title?: string | null
  travelScope?: string | null
  /** 자유여행(에어텔)이면 true — 모든 일차가 추천일정 */
  isFreeTravel: boolean
  countryLabel?: string | null
  cityLabel?: string | null
  schedule: DayTextScheduleRow[]
}

export type DayTextTarget = { day: number; kind: DayTextKind; reasons: string[] }

export type DayTextResult = { day: number; kind: DayTextKind; text: string; ok: boolean; issues: string[] }

export type DayTextGenerateOutcome =
  | { status: 'nothing_to_do'; targets: [] }
  | { status: 'skipped_domestic'; targets: [] }
  | { status: 'stopped'; targets: DayTextTarget[]; reason: string }
  | { status: 'failed'; targets: DayTextTarget[]; reason: string }
  | { status: 'generated'; targets: DayTextTarget[]; results: DayTextResult[] }

/** 상품당 Gemini 호출 하나(문자열 프롬프트 → 문자열 응답). 테스트는 모의 함수를 넣는다 */
export type DayTextGenerate = (prompt: string) => Promise<string>

export const DAY_TEXT_STOP_RE = /429|quota|billing|resource[_ ]?exhausted|rate.?limit|payment|exceeded/i

/** 원문 표식·템플릿 문구(파서가 원문을 그대로 붙였거나 기계 문장) — 일정 요약 기준 미달 */
const SUMMARY_RAW_RE = /_@@_|숙박\s*:|식사\s*:|조식\s*:|중식\s*:|석식\s*:|리듬을 맞추며|주변을 이어서 둘러봅니다|이어서 방문합니다|을 둘러봅니다\. .{0,20}을 이어서|💚|[★☆■●▶◆※]/u
/** 가격·금액(요약에도 넣지 않음) */
const PRICE_RE = /[€$₩￦¥£]|\d[\d,]*\s*(?:원|달러|유로|엔|위안|바트|동)\b|입장료|요금|가격|최저가/u

function sentences(t: string): string[] {
  return t
    .split(/(?<=[.!?。])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** 일정 요약 기준: 2~3문장 · 원문 표식/템플릿 없음 · 가격 없음 */
export function checkDaySummaryText(raw: string | null | undefined): string[] {
  const t = String(raw ?? '').trim()
  if (!t) return ['empty']
  const issues: string[] = []
  const n = sentences(t).length
  if (n < 2 || n > 3) issues.push(`sentence_count:${n}`)
  if (SUMMARY_RAW_RE.test(t)) issues.push('raw_or_template')
  if (PRICE_RE.test(t)) issues.push('price')
  return issues
}

/** 추천일정 기준: 3~4문장 · 시각/가격/목록 없음 · 금지어 없음(기존 자유일정 검사 그대로) */
export function checkDayRecommendText(raw: string | null | undefined): string[] {
  const t = String(raw ?? '').trim()
  if (!t) return ['empty']
  return [
    ...checkBongtourFreeDayFormat('description', t).map((i) => i.kind),
    ...checkBongtourFreeDayText('description', t, { hotelKnown: false }).map((i) => i.kind),
    ...(PRICE_RE.test(t) ? ['price'] : []),
  ]
}

function dayNo(r: DayTextScheduleRow, i: number): number {
  const n = Number(r.day)
  return Number.isFinite(n) && n > 0 ? n : i + 1
}

/** 대상 일차 고르기 — 빈 칸·기준 미달만. 국내 상품은 대상 없음 */
export function planDayTextTargets(p: DayTextProduct): DayTextTarget[] {
  if (String(p.travelScope ?? '').toLowerCase() === 'domestic') return []
  const out: DayTextTarget[] = []
  p.schedule.forEach((r, i) => {
    const free = p.isFreeTravel || detectFreeDay({ title: String(r.title ?? ''), route: String(r.routeText ?? ''), body: String(r.description ?? '') }).isFree
    const kind: DayTextKind = free ? 'recommend' : 'summary'
    const reasons = kind === 'recommend' ? checkDayRecommendText(r.description) : checkDaySummaryText(r.description)
    if (reasons.length) out.push({ day: dayNo(r, i), kind, reasons })
  })
  return out
}

function originalItemsText(r: DayTextScheduleRow): string {
  const items = r.supplierOriginal?.items ?? []
  return items
    .map((it) => [it?.title, it?.description ?? it?.text].map((x) => String(x ?? '').trim()).filter(Boolean).join(': '))
    .filter(Boolean)
    .join(' / ')
    .slice(0, 1200)
}

type Shot = { title: string; routeText: string; text: string }
const SUMMARY_SHOTS = (fewshot as { summary: Shot[] }).summary
const RECOMMEND_SHOTS = (fewshot as { recommend: Shot[] }).recommend

/** 프롬프트 — 샘플(few-shot)은 고정 파일에서만. 가격·금액은 입력에도 넣지 않는다 */
export function buildDayTextPrompt(p: DayTextProduct, targets: DayTextTarget[]): string {
  const rows = new Map(p.schedule.map((r, i) => [dayNo(r, i), r]))
  const shot = (s: Shot) => `- 제목: ${s.title}\n  동선: ${s.routeText}\n  글: ${s.text}`
  const lines = targets.map((t) => {
    const r = rows.get(t.day) ?? {}
    const orig = originalItemsText(r)
    return [
      `[${t.day}일차] 종류=${t.kind === 'summary' ? '일정요약' : '추천일정'}`,
      `  제목: ${String(r.title ?? '').slice(0, 120)}`,
      `  동선: ${String(r.routeText ?? '').slice(0, 300)}`,
      orig ? `  원문 항목: ${orig}` : `  원문 설명: ${String(r.description ?? '').slice(0, 600)}`,
    ].join('\n')
  })
  return `당신은 봉투어 상품 상세의 일차 글을 씁니다. 아래 샘플과 같은 말투·길이·모습으로만 씁니다.

[일정요약 샘플 — 2~3문장, 그날 원문에 있는 장소·이동·식사 사실만, 없는 장소를 지어내지 않음]
${SUMMARY_SHOTS.map(shot).join('\n')}

[추천일정 샘플 — 3~4문장, 그날 머무는 도시 기준 가봐야 할 곳과 먹어볼 것, 시간표·목록·가격 금지]
${RECOMMEND_SHOTS.map(shot).join('\n')}

규칙:
- 일정요약은 2~3문장, 추천일정은 3~4문장. 문장은 마침표로 끝냅니다.
- 가격·금액·통화·입장료·요금·시각·목록 기호를 쓰지 않습니다.
- 일정요약은 원문 항목에 있는 사실만 씁니다. 추천일정에는 그 도시의 대표 명소와 현지 음식을 넣습니다.
- 제목·동선·호텔·식사 칸은 쓰지 않습니다(글 한 칸만).

[상품] ${String(p.title ?? '').slice(0, 160)}
[나라/도시] ${p.countryLabel ?? ''} / ${p.cityLabel ?? ''}
${lines.join('\n')}

JSON 으로만 답합니다: {"days":[{"day":1,"text":"..."}]}`
}

function parseDays(raw: string): Map<number, string> {
  const m = new Map<number, string>()
  const s = raw.indexOf('{')
  const e = raw.lastIndexOf('}')
  if (s < 0 || e <= s) return m
  try {
    const j = JSON.parse(raw.slice(s, e + 1)) as { days?: Array<{ day?: unknown; text?: unknown }> }
    for (const d of j.days ?? []) {
      const n = Number(d?.day)
      if (Number.isFinite(n) && typeof d?.text === 'string') m.set(n, d.text.trim())
    }
  } catch {
    /* 형식 오류 → 빈 결과(저장 0) */
  }
  return m
}

/** 상품 하나: 대상 고르기 → Gemini 1회 → 기준 검사. 재시도 없음 */
export async function generateRegisterDayTexts(p: DayTextProduct, generate: DayTextGenerate): Promise<DayTextGenerateOutcome> {
  if (String(p.travelScope ?? '').toLowerCase() === 'domestic') return { status: 'skipped_domestic', targets: [] }
  const targets = planDayTextTargets(p)
  if (!targets.length) return { status: 'nothing_to_do', targets: [] }
  let raw: string
  try {
    raw = await generate(buildDayTextPrompt(p, targets))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (DAY_TEXT_STOP_RE.test(msg)) return { status: 'stopped', targets, reason: msg.slice(0, 200) }
    return { status: 'failed', targets, reason: msg.slice(0, 200) }
  }
  const got = parseDays(raw)
  const results = targets.map((t): DayTextResult => {
    const text = got.get(t.day) ?? ''
    const issues = t.kind === 'summary' ? checkDaySummaryText(text) : checkDayRecommendText(text)
    return { day: t.day, kind: t.kind, text, ok: issues.length === 0, issues }
  })
  return { status: 'generated', targets, results }
}

/** 통과한 글만 그 일차 description 에 넣은 새 일정(다른 칸·다른 일차는 그대로) */
export function applyDayTextsToSchedule<T extends DayTextScheduleRow>(schedule: T[], results: DayTextResult[]): { schedule: T[]; changedDays: number[] } {
  const ok = new Map(results.filter((r) => r.ok).map((r) => [r.day, r.text]))
  const changedDays: number[] = []
  const next = schedule.map((r, i) => {
    const t = ok.get(dayNo(r, i))
    if (!t) return r
    changedDays.push(dayNo(r, i))
    return { ...r, description: t }
  })
  return { schedule: next, changedDays }
}
