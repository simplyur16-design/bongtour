/**
 * 일차 글(일정 요약·추천일정) Gemini 생성 — 공통 등록 경로 하나(어느 공급사든 같은 함수). 사장님 2026-12-07 23:14~23:27
 * 「기본일정은 파서로 가져온 그대로」「일정요약도 제미나이로 … 기존 내용 보고」「제미나이로 샘플들처럼되게 만드는 코드」.
 *  - 샘플(few-shot): lib/__fixtures__/register-day-text-fewshot-1207.json — 12/7 이전 등록 상품의 실제 일정 요약·추천일정(출처 productId 기록).
 *  - 일정 요약(summary): 해외 상품의 자유일정 아닌 일차 — 그날 원문 사실(제목·동선·'자세한 일정' 원문 항목)만으로 2~3문장.
 *  - 추천일정(recommend): 패키지 안 자유일정 일차 + 자유여행(에어텔) 상품 일차만 — 그날 도시 기준 가봐야 할 곳·먹어볼 것 3~4문장.
 *  - 기본일정(제목·동선·supplierOriginal·호텔·식사)은 건드리지 않는다. 바꾸는 칸은 일차 description 하나(에어텔은 Fit 일차 summary 도 같은 글).
 *  - 가격·금액·시각은 넣지 않는다(검사에서 걸리면 저장하지 않음). 상품당 Gemini 1회 + 걸린 일차만 교정 요청 1회(같은 검사 통과해야 저장, 코드로 글을 고치지 않음), 429·결제·한도 오류는 즉시 멈춤.
 *  - 빈 칸이거나 기준에 못 미치는 일차만 대상. 이미 기준에 맞는 일차는 그대로 둔다.
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 공통 일차 글 생성(샘플 고정·대상 규칙·가격 없음·1회·멈춤) — manifest
 */
import fewshot from '@/lib/__fixtures__/register-day-text-fewshot-1207.json'
import { checkBongtourFreeDayFormat, checkBongtourFreeDayText } from '@/lib/bongtour-free-day-postcheck'
import { BONGTOUR_FREE_DAY_BANNED_WORDS, BONGTOUR_FREE_DAY_VOICE_BLOCK } from '@/lib/bongtour-free-day-voice-block'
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

export type DayTextResult = {
  day: number
  kind: DayTextKind
  text: string
  ok: boolean
  issues: string[]
  /** 교정 요청을 했을 때: 첫 응답의 글·이유(기록용) */
  firstText?: string
  firstIssues?: string[]
  corrected?: boolean
}

export type DayTextGenerateOutcome =
  | { status: 'nothing_to_do'; targets: [] }
  | { status: 'skipped_domestic'; targets: [] }
  | { status: 'stopped'; targets: DayTextTarget[]; reason: string }
  | { status: 'failed'; targets: DayTextTarget[]; reason: string }
  /** 같은 프롬프트(같은 입력)로 이미 부른 기록이 장부에 있어 Gemini 를 부르지 않음(gemini-ledger-1208) */
  | { status: 'skipped_ledger'; targets: DayTextTarget[]; reason: string }
  | { status: 'generated'; targets: DayTextTarget[]; results: DayTextResult[]; stopReason?: string }

/** 상품당 Gemini 호출 하나(문자열 프롬프트 → 문자열 응답). 테스트는 모의 함수를 넣는다 */
export type DayTextGenerate = (prompt: string) => Promise<string>

/**
 * 같은 입력 재호출 방지 장부(gemini-ledger-1208). 첫 프롬프트에만 적용한다 — 교정 프롬프트는 앞서 쓴 글이 들어 있어 매번 다르다.
 * check: 이미 부른 기록이 유효하면 이유를 돌려준다(부르지 않음). record: 이번 결과(통과·걸림·오류)를 남긴다.
 */
export type DayTextLedgerGate = {
  check: (prompt: string) => Promise<string | null>
  record: (prompt: string, outcome: 'applied' | 'rejected' | 'failed' | 'breaker') => Promise<void>
}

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

/**
 * 추천일정으로 이미 쓴 날의 분류 유지(사장님 2026-12-08 04:18 「분류 유지」) — 추천일정을 쓰고 나면 본문에서 '자유일정' 글자가 사라져
 * 다음 실행이 그날을 일정요약(2~3문장)으로 잘못 보고 4문장 추천일정을 실패로 세어 다시 쓰려 했다.
 * 4문장이면서 추천일정 기준(checkDayRecommendText)을 모두 통과하는 글은 일정요약 기준(2~3문장)으로는 만들어질 수 없으므로 추천일정으로 본다.
 * 검사 기준은 그대로(이 글은 추천일정 검사를 이미 통과한 글이라 대상이 되지 않는다).
 */
export function isWrittenRecommendText(raw: string | null | undefined): boolean {
  const t = String(raw ?? '').trim()
  if (!t) return false
  return sentences(t).length === 4 && checkDayRecommendText(t).length === 0
}

/** 대상 일차 고르기 — 빈 칸·기준 미달만. 국내 상품은 대상 없음 */
export function planDayTextTargets(p: DayTextProduct, opts: { forceDay?: (day: number) => boolean } = {}): DayTextTarget[] {
  if (String(p.travelScope ?? '').toLowerCase() === 'domestic') return []
  const out: DayTextTarget[] = []
  p.schedule.forEach((r, i) => {
    const free =
      p.isFreeTravel ||
      detectFreeDay({ title: String(r.title ?? ''), route: String(r.routeText ?? ''), body: String(r.description ?? '') }).isFree ||
      isWrittenRecommendText(r.description)
    const kind: DayTextKind = free ? 'recommend' : 'summary'
    const reasons = kind === 'recommend' ? checkDayRecommendText(r.description) : checkDaySummaryText(r.description)
    // forceDay: 앞 실행에서 실패로 남은 날만 다시 할 때(검사 오판으로 못 쓴 날 — 지금 글이 공급사 원문 그대로라도 다시 만든다)
    if (reasons.length) out.push({ day: dayNo(r, i), kind, reasons })
    else if (opts.forceDay?.(dayNo(r, i))) out.push({ day: dayNo(r, i), kind, reasons: ['retry_failed_day'] })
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

/**
 * 추천일정 입력에서 시각·금액 표현만 덜어낸다(제목·동선은 장소 이름 그대로). 입력에 시각·금액이 있으면 Gemini 가 글에 그대로 옮겨 검사에 걸리던 원인.
 * 장소 이름 속 숫자(예: '21층 전망대')는 그대로 두고, 글에서는 숫자 없이 풀어 쓰라고 프롬프트에 적는다.
 */
export function stripTimePriceForRecommendInput(t: string): string {
  return t
    .replace(/\(?\s*\d{1,2}\s*[:：]\s*\d{2}\s*(?:~|-|–)?\s*(?:\d{1,2}\s*[:：]\s*\d{2})?\s*\)?/gu, ' ')
    .replace(/\d[\d,]*\s*(?:만\s*)?(?:원|달러|유로|엔|위안|바트|동)/gu, ' ')
    .replace(/[€$₩￦¥£]\s*\d[\d,]*/gu, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** 일정요약 규칙 — 사후 검사(checkDaySummaryText)와 같은 조건을 프롬프트에도 그대로 적는다 */
const SUMMARY_RULES_BLOCK = `[일정요약 규칙 — 저장 전 검사와 같은 조건]
- 2~3문장, 문장마다 마침표(. ! ?)로 끝냅니다.
- 원문 표식·항목명을 그대로 옮기지 않습니다: "숙박:", "식사:", "조식:", "중식:", "석식:", "_@@_", ★ ☆ ■ ● ▶ ◆ ※ 💚.
- 기계 문장을 쓰지 않습니다: "리듬을 맞추며", "주변을 이어서 둘러봅니다", "이어서 방문합니다", "을 둘러봅니다. ○○을 이어서".
- 가격·금액·통화기호·입장료·요금·최저가를 쓰지 않습니다.`

/** 프롬프트 — 샘플(few-shot)은 고정 파일에서만. 가격·금액은 입력에도 넣지 않는다 */
export function buildDayTextPrompt(p: DayTextProduct, targets: DayTextTarget[]): string {
  const rows = new Map(p.schedule.map((r, i) => [dayNo(r, i), r]))
  const shot = (s: Shot) => `- 제목: ${s.title}\n  동선: ${s.routeText}\n  글: ${s.text}`
  const lines = targets.map((t) => {
    const r = rows.get(t.day) ?? {}
    const title = String(r.title ?? '')
    const route = String(r.routeText ?? '')
    if (t.kind === 'recommend') {
      // 추천일정은 그날 도시 기준 — 제목·동선(장소 이름)만 준다. 원문 항목·설명(시각·금액·'숙박:' 표식이 섞임)은 넣지 않는다
      return [
        `[${t.day}일차] 종류=추천일정`,
        `  제목: ${stripTimePriceForRecommendInput(title).slice(0, 120)}`,
        `  동선: ${stripTimePriceForRecommendInput(route).slice(0, 300)}`,
      ].join('\n')
    }
    const orig = originalItemsText(r)
    return [
      `[${t.day}일차] 종류=일정요약`,
      `  제목: ${title.slice(0, 120)}`,
      `  동선: ${route.slice(0, 300)}`,
      orig ? `  원문 항목: ${orig}` : `  원문 설명: ${String(r.description ?? '').slice(0, 600)}`,
    ].join('\n')
  })
  const hasRecommend = targets.some((t) => t.kind === 'recommend')
  const hasSummary = targets.some((t) => t.kind === 'summary')
  return `당신은 봉투어 상품 상세의 일차 글을 씁니다. 아래 샘플과 같은 말투·길이·모습으로만 씁니다.

[일정요약 샘플 — 2~3문장, 그날 원문에 있는 장소·이동·식사 사실만, 없는 장소를 지어내지 않음]
${SUMMARY_SHOTS.map(shot).join('\n')}

[추천일정 샘플 — 3~4문장, 그날 머무는 도시 기준 가봐야 할 곳과 먹어볼 것, 시간표·목록·가격 금지]
${RECOMMEND_SHOTS.map(shot).join('\n')}

공통 규칙:
- 일정요약은 2~3문장, 추천일정은 3~4문장. 문장은 마침표로 끝냅니다. 줄바꿈 없이 이어진 문장으로만 씁니다.
- 일정요약은 원문 항목에 있는 사실만 씁니다. 추천일정에는 그 도시의 대표 명소와 현지 음식을 넣습니다.
- 제목·동선·호텔·식사 칸은 쓰지 않습니다(글 한 칸만).
- 아래 조건에 하나라도 걸리면 그 일차 글은 저장되지 않습니다. 쓰기 전에 한 번 더 확인합니다.
${hasSummary ? `\n${SUMMARY_RULES_BLOCK}\n` : ''}${hasRecommend ? `\n[추천일정 규칙 — 저장 전 검사와 같은 조건]\n- 3~4문장, 아라비아 숫자(0~9)를 한 글자도 쓰지 않습니다. 입력에 숫자가 있어도 숫자 없이 풀어 말합니다(예: "층", "분", "박", "일권"도 쓰지 않음).\n- 시각·시간·가격·요금·입장료·할인·무료·유료·통화기호를 쓰지 않습니다.\n- 금지어(그대로 들어가도 실패): ${BONGTOUR_FREE_DAY_BANNED_WORDS.join(', ')}.\n- "숙소 근처", "호텔 가까운" 같이 숙소와의 거리를 말하지 않습니다.\n\n${BONGTOUR_FREE_DAY_VOICE_BLOCK}\n` : ''}
[상품] ${String(p.title ?? '').slice(0, 160)}
[나라/도시] ${p.countryLabel ?? ''} / ${p.cityLabel ?? ''}
${lines.join('\n')}

JSON 으로만 답합니다: {"days":[{"day":1,"text":"..."}]} — day 는 숫자만(예: 1), 위 대상 일차마다 하나씩.`
}

/** 일차 번호 읽기 — 숫자 1, "1", "1일차", "Day 1" 모두 같은 번호로 읽는다(예전엔 "1일차" 가 NaN 이라 글이 비어 실패로 셌다) */
function parseDayNo(v: unknown): number {
  if (typeof v === 'number') return v
  const m = /\d+/.exec(String(v ?? ''))
  return m ? Number(m[0]) : NaN
}

/** 응답 JSON 추출 — 코드펜스·앞뒤 설명 허용, {days:[…]} · […] · {day,text} 모양 모두 읽는다. 글은 바꾸지 않는다 */
export function parseDays(raw: string): Map<number, string> {
  const m = new Map<number, string>()
  const body = String(raw ?? '')
    .replace(/```(?:json)?/gi, '')
    .trim()
  const tryParse = (t: string): unknown => {
    try {
      return JSON.parse(t)
    } catch {
      return undefined
    }
  }
  let j: unknown = tryParse(body)
  if (j === undefined) {
    const s = body.indexOf('{')
    const e = body.lastIndexOf('}')
    if (s >= 0 && e > s) j = tryParse(body.slice(s, e + 1))
    if (j === undefined) {
      const as = body.indexOf('[')
      const ae = body.lastIndexOf(']')
      if (as >= 0 && ae > as) j = tryParse(body.slice(as, ae + 1))
    }
  }
  const list: unknown[] = Array.isArray(j)
    ? j
    : j && typeof j === 'object' && Array.isArray((j as { days?: unknown }).days)
      ? ((j as { days: unknown[] }).days)
      : j && typeof j === 'object' && 'text' in (j as object)
        ? [j]
        : []
  for (const d of list) {
    const o = d as { day?: unknown; text?: unknown }
    const n = parseDayNo(o?.day)
    if (Number.isFinite(n) && typeof o?.text === 'string') m.set(n, o.text.trim())
  }
  return m
}

/** 걸린 이유를 말로 풀어 준다(검사 함수와 같은 조건 — 교정 요청·기록용). 글은 바꾸지 않는다 */
export function describeDayTextIssues(kind: DayTextKind, raw: string | null | undefined): string[] {
  const t = String(raw ?? '').trim()
  if (!t) return ['글이 비어 있음(응답에 이 일차가 없거나 읽을 수 없음)']
  const out: string[] = []
  if (kind === 'summary') {
    const n = sentences(t).length
    if (n < 2 || n > 3) out.push(`문장 수 ${n}개 — 일정요약은 2~3문장이어야 함`)
    if (SUMMARY_RAW_RE.test(t)) out.push('원문 표식·템플릿 문구가 들어 있음(숙박:/식사:/조식:/★ 등)')
    if (PRICE_RE.test(t)) out.push('가격·금액·통화 표현이 들어 있음')
    return out
  }
  for (const i of checkBongtourFreeDayFormat('description', t)) {
    if (i.kind === 'sentence_count') out.push(`문장 수 ${i.match} — 추천일정은 3~4문장이어야 함`)
    else if (i.kind === 'list_marker') out.push(`목록 기호·늘어놓은 모양("${i.match}") — 이어진 문장으로만`)
    else if (i.kind === 'time_or_price') out.push(`시각·가격 표현("${i.match}")`)
  }
  for (const i of checkBongtourFreeDayText('description', t, { hotelKnown: false })) {
    if (i.kind === 'number') out.push(`숫자·수량 표현("${i.match}") — 아라비아 숫자와 시간·원·층·박 같은 수 표현 금지`)
    else if (i.kind === 'banned_word') out.push(`금지어("${i.match}")`)
    else if (i.kind === 'lodging_near_unknown_hotel') out.push(`숙소와의 거리 표현("${i.match}") — 숙소 위치를 모르면 쓰지 않음`)
  }
  if (PRICE_RE.test(t) && !out.some((x) => x.startsWith('시각·가격'))) out.push('가격·금액·통화 표현이 들어 있음')
  return out
}

/**
 * 교정 요청 프롬프트 — 검사에 걸린 일차만, 걸린 이유와 앞서 쓴 글을 보여 주고 다시 쓰게 한다.
 * 규칙(검사)은 그대로이고, 글을 코드로 고치지 않는다(다시 쓴 글도 같은 검사를 통과해야 저장).
 */
export function buildDayTextCorrectionPrompt(p: DayTextProduct, failed: Array<{ target: DayTextTarget; text: string; reasons: string[] }>): string {
  const base = buildDayTextPrompt(p, failed.map((f) => f.target))
  const lines = failed.map(
    (f) => `[${f.target.day}일차] 앞서 쓴 글: ${f.text.slice(0, 600) || '(없음)'}\n  걸린 이유: ${f.reasons.join(' / ')}`,
  )
  return `${base}

[교정 요청] 위 일차는 앞서 쓴 글이 저장 검사에 걸렸습니다. 걸린 이유를 모두 지키도록 해당 일차 글만 처음부터 새로 씁니다.
- 숫자를 다른 글자로 바꿔 치기하거나 규칙을 피해 가는 표현을 쓰지 말고, 규칙을 지키는 문장으로 다시 씁니다.
- 대상 일차마다 하나씩 같은 JSON 모양으로 답합니다.
${lines.join('\n')}`
}

function evaluate(targets: DayTextTarget[], got: Map<number, string>): DayTextResult[] {
  return targets.map((t): DayTextResult => {
    const text = got.get(t.day) ?? ''
    const issues = t.kind === 'summary' ? checkDaySummaryText(text) : checkDayRecommendText(text)
    return { day: t.day, kind: t.kind, text, ok: issues.length === 0, issues }
  })
}

/**
 * 상품 하나: 대상 고르기 → Gemini 1회 → 기준 검사 → (걸린 일차가 있으면) 교정 요청 1회 → 같은 기준 검사.
 * 교정 요청도 한 번뿐(사장님·봉실장 2026-12-08 03:03). 검사는 그대로이며 통과한 글만 저장된다.
 * opts.skipDay: 같은 날이 여러 번 실패해 더는 부르지 않기로 한 일차(유료 호출 낭비 방지).
 */
export async function generateRegisterDayTexts(
  p: DayTextProduct,
  generate: DayTextGenerate,
  opts: { skipDay?: (day: number) => boolean; forceDay?: (day: number) => boolean; correct?: boolean; gate?: DayTextLedgerGate } = {},
): Promise<DayTextGenerateOutcome> {
  if (String(p.travelScope ?? '').toLowerCase() === 'domestic') return { status: 'skipped_domestic', targets: [] }
  const targets = planDayTextTargets(p, { forceDay: opts.forceDay }).filter((t) => !opts.skipDay?.(t.day))
  if (!targets.length) return { status: 'nothing_to_do', targets: [] }
  const firstPrompt = buildDayTextPrompt(p, targets)
  // 같은 프롬프트가 이미 검사에 걸려 저장 못 했거나(쿨다운) 이미 통과해 저장한 입력이면 다시 부르지 않는다. 강제(forceDay)·장부 없음이면 그대로 부른다
  if (opts.gate && !opts.forceDay) {
    const why = await opts.gate.check(firstPrompt)
    if (why) return { status: 'skipped_ledger', targets, reason: why }
  }
  let raw: string
  try {
    raw = await generate(firstPrompt)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (opts.gate) await opts.gate.record(firstPrompt, DAY_TEXT_STOP_RE.test(msg) ? 'breaker' : 'failed').catch(() => undefined)
    if (DAY_TEXT_STOP_RE.test(msg)) return { status: 'stopped', targets, reason: msg.slice(0, 200) }
    return { status: 'failed', targets, reason: msg.slice(0, 200) }
  }
  let results = evaluate(targets, parseDays(raw))
  const bad = results.filter((r) => !r.ok)
  if (bad.length && opts.correct !== false) {
    const failed = bad.map((r) => ({ target: targets.find((t) => t.day === r.day)!, text: r.text, reasons: describeDayTextIssues(r.kind, r.text) }))
    try {
      const raw2 = await generate(buildDayTextCorrectionPrompt(p, failed))
      const second = evaluate(failed.map((f) => f.target), parseDays(raw2))
      results = results.map((r) => {
        if (r.ok) return r
        const n = second.find((x) => x.day === r.day)
        if (!n) return r
        return { ...n, firstText: r.text, firstIssues: r.issues, corrected: true }
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      // 교정 호출이 실패해도 첫 응답에서 통과한 글은 저장한다. 429·결제·한도면 호출부가 이후 상품을 멈춘다
      if (DAY_TEXT_STOP_RE.test(msg)) {
        if (opts.gate) await opts.gate.record(firstPrompt, 'breaker').catch(() => undefined)
        return { status: 'generated', targets, results, stopReason: msg.slice(0, 200) }
      }
    }
  }
  // 대상 일차가 하나라도 검사에 걸려 저장 못 하면 이 입력은 rejected(쿨다운), 모두 통과하면 applied
  if (opts.gate) await opts.gate.record(firstPrompt, results.every((r) => r.ok) ? 'applied' : 'rejected').catch(() => undefined)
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
