/**
 * 일차 글(일정 요약·추천일정) 생성 결과를 상품에 쓰는 공통 실행기 — 등록 훅·기존 상품 채우기 스크립트가 같은 함수를 부른다.
 * 쓰는 칸: Product.schedule[].description(통과한 대상 일차만), 에어텔은 FitItineraryDay.summary(통과한 대상 일차만). 그 밖의 칸·DELETE 0.
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 등록·채우기 공통 실행기 — manifest
 */
import type { PrismaClient } from '@prisma/client'
import { isAirHotelFitItineraryProduct } from '@/lib/air-hotel-product-ssot'
import { describeLedgerSkip, ledgerCheck, ledgerRecord, type LedgerCtx, type LedgerDeps } from '@/lib/gemini-call-ledger'
import {
  applyDayTextsToSchedule,
  generateRegisterDayTexts,
  type DayTextGenerate,
  type DayTextGenerateOutcome,
  type DayTextLedgerGate,
  type DayTextProduct,
  type DayTextScheduleRow,
} from '@/lib/register-day-text-gemini'

export type DayTextRunResult = {
  productId: string
  status: DayTextGenerateOutcome['status'] | 'no_product' | 'dry_run'
  surface: 'schedule' | 'fit' | null
  targetDays: number
  written: number[]
  failedDays: number[]
  /** 형식 검사에 걸려 저장하지 않은 일차의 이유 코드와 Gemini 응답 글(기록용 — 예전엔 실패한 일차 번호만 남아 이유를 알 수 없었다) */
  failures?: Array<{ day: number; kind: string; issues: string[]; text: string; corrected?: boolean; firstIssues?: string[]; firstText?: string }>
  /** 교정 요청 중 429·결제·한도 오류 — 호출부가 이후 상품을 멈춘다(통과한 글은 이미 저장됨) */
  stopReason?: string
  reason?: string
  /** 쓰기 전 값(백업용): 대상 일차의 원래 글 */
  before: Array<{ day: number; text: string }>
}

type Db = Pick<PrismaClient, 'product' | 'fitItineraryMaster' | 'fitItineraryDay'>

export async function runRegisterDayTextsForProduct(
  db: Db,
  productId: string,
  generate: DayTextGenerate,
  opts: { dryRun?: boolean; skipDay?: (day: number) => boolean; forceDay?: (day: number) => boolean; gate?: DayTextLedgerGate | null } = {},
): Promise<DayTextRunResult> {
  const p = await db.product.findUnique({
    where: { id: productId },
    select: { id: true, title: true, travelScope: true, listingKind: true, productType: true, country: true, primaryDestination: true, destination: true, schedule: true },
  })
  const base = { productId, targetDays: 0, written: [] as number[], failedDays: [] as number[], before: [] as Array<{ day: number; text: string }> }
  if (!p) return { ...base, status: 'no_product', surface: null }
  const isFree = isAirHotelFitItineraryProduct({ productType: p.productType, listingKind: p.listingKind })
  const schedule: DayTextScheduleRow[] = (() => {
    try {
      const j = JSON.parse(String(p.schedule ?? '[]'))
      return Array.isArray(j) ? j : []
    } catch {
      return []
    }
  })()
  const master = isFree ? await db.fitItineraryMaster.findUnique({ where: { productId }, select: { id: true } }) : null
  const fitDays = master
    ? await db.fitItineraryDay.findMany({ where: { masterId: master.id }, select: { id: true, dayNumber: true, title: true, summary: true }, orderBy: { dayNumber: 'asc' } })
    : []
  const surface: 'schedule' | 'fit' = fitDays.length ? 'fit' : 'schedule'
  const rows: DayTextScheduleRow[] =
    surface === 'fit'
      ? fitDays.map((d) => {
          const s = schedule.find((r) => Number(r.day) === d.dayNumber)
          return { day: d.dayNumber, title: d.title, routeText: s?.routeText ?? null, description: d.summary, supplierOriginal: s?.supplierOriginal ?? null }
        })
      : schedule
  const input: DayTextProduct = {
    title: p.title,
    travelScope: p.travelScope,
    isFreeTravel: isFree,
    countryLabel: p.country,
    cityLabel: p.primaryDestination ?? p.destination,
    schedule: rows,
  }
  if (opts.dryRun) {
    const { planDayTextTargets } = await import('@/lib/register-day-text-gemini')
    const t = planDayTextTargets(input)
    return { ...base, status: 'dry_run', surface, targetDays: t.length, before: t.map((x) => ({ day: x.day, text: String(rows.find((r, i) => (Number(r.day) || i + 1) === x.day)?.description ?? '') })) }
  }
  // 실제 Gemini 호출 함수로 부를 때만 장부를 쓴다(테스트의 모의 generate 는 그대로). 명시적으로 gate 를 넘기면 그것을 쓴다(null 이면 장부 끔)
  const gate = opts.gate !== undefined ? opts.gate ?? undefined : generate === geminiDayTextGenerate ? defaultDayTextLedgerGate() : undefined
  const out = await generateRegisterDayTexts(input, generate, { skipDay: opts.skipDay, forceDay: opts.forceDay, gate })
  if (out.status !== 'generated') return { ...base, status: out.status, surface, targetDays: out.targets.length, reason: 'reason' in out ? out.reason : undefined }
  const before = out.targets.map((x) => ({ day: x.day, text: String(rows.find((r, i) => (Number(r.day) || i + 1) === x.day)?.description ?? '') }))
  const failedDays = out.results.filter((r) => !r.ok).map((r) => r.day)
  const failures = out.results.filter((r) => !r.ok).map((r) => ({ day: r.day, kind: r.kind, issues: r.issues, text: r.text.slice(0, 1500), corrected: r.corrected, firstIssues: r.firstIssues, firstText: r.firstText?.slice(0, 1500) }))
  if (surface === 'fit') {
    const written: number[] = []
    for (const r of out.results.filter((x) => x.ok)) {
      const d = fitDays.find((f) => f.dayNumber === r.day)
      if (!d) continue
      await db.fitItineraryDay.update({ where: { id: d.id }, data: { summary: r.text } })
      written.push(r.day)
    }
    return { ...base, status: 'generated', surface, targetDays: out.targets.length, written, failedDays, failures, stopReason: out.stopReason, before }
  }
  const { schedule: next, changedDays } = applyDayTextsToSchedule(schedule, out.results)
  if (changedDays.length) await db.product.update({ where: { id: productId }, data: { schedule: JSON.stringify(next) } })
  return { ...base, status: 'generated', surface, targetDays: out.targets.length, written: changedDays, failedDays, failures, stopReason: out.stopReason, before }
}

/** 일차 글 프롬프트·검사 규칙(register-day-text-gemini)을 바꾸면 올린다 — 장부 무효화 */
export const DAY_TEXT_LEDGER_PROMPT_VERSION = 'v1'

/** 일차 글 호출 장부(gemini-ledger-1208): 같은 프롬프트로 이미 저장했거나 검사에 걸린 입력은 다시 부르지 않는다 */
export function defaultDayTextLedgerGate(deps?: LedgerDeps): DayTextLedgerGate {
  const ctx = (prompt: string): LedgerCtx => ({ kind: 'day-text', model: process.env.GEMINI_MODEL?.trim() || 'default', promptVersion: DAY_TEXT_LEDGER_PROMPT_VERSION, input: prompt, ttl: { applied: 3_600_000 } })
  return {
    check: async (prompt) => {
      const d = await ledgerCheck(ctx(prompt), deps)
      if (!d.skip) return null
      console.log(describeLedgerSkip('day-text', d))
      return `ledger:${d.reason}`
    },
    record: (prompt, outcome) => ledgerRecord(ctx(prompt), outcome, deps),
  }
}

/** 실제 Gemini 호출 하나(키는 환경변수 — gemini-client). 응답 문자열만 돌려준다 */
export async function geminiDayTextGenerate(prompt: string): Promise<string> {
  const { geminiTimeoutOpts, getGenAI, getModelName } = await import('@/lib/gemini-client')
  const model = getGenAI().getGenerativeModel({ model: getModelName(), generationConfig: { responseMimeType: 'application/json' } })
  const r = await model.generateContent(prompt, geminiTimeoutOpts())
  return r.response.text()
}

export type DayTextFillReport = {
  products: number
  ran: number
  targetDays: number
  writtenDays: number
  failedDays: number
  stopped: string | null
  byStatus: Record<string, number>
  /** 이유 코드별 실패 일수(검사 하나에 여러 이유가 걸리면 각각 센다) */
  failedByIssue: Record<string, number>
  rows: Array<Omit<DayTextRunResult, 'before'>>
}

/**
 * 여러 상품 채우기(채우기 스크립트·서버 요청 실행 공통): 동시 concurrency(최대 3)·간격 없음·상품당 1회,
 * status=stopped(429·결제·한도) 나오면 새 상품을 시작하지 않는다. 쓰기 전에 backup(상품 일정·Fit 일차 글)을 부른다.
 */
export async function fillRegisterDayTexts(
  db: Db,
  ids: readonly string[],
  generate: DayTextGenerate,
  opts: {
    concurrency?: number
    dryRun?: boolean
    backup: (productId: string, data: unknown) => Promise<unknown>
    afterWrite?: (productId: string) => Promise<unknown>
    /** 상품 시작 전 준비(예: Fit 없는 에어텔은 기존 생성기로 추정 금액 포함 Fit 만들기). stop 을 돌려주면 이후 전부 멈춤 */
    prepare?: (productId: string) => Promise<{ stop?: string } | void>
    onProgress?: (r: DayTextFillReport) => Promise<unknown>
    /** 이미 이번 요청에서 처리한 상품은 건너뜀(재시작 때 처음부터가 아니라 진행 지점부터) */
    skipProduct?: (productId: string) => boolean
    /** 같은 날이 여러 번 실패해 더는 부르지 않기로 한 일차 */
    skipDay?: (productId: string, day: number) => boolean
    /** 실패로 남은 날만 다시 할 때 그 날은 지금 글이 기준을 통과해도 대상으로 */
    forceDay?: (productId: string, day: number) => boolean
    /** 상품 하나 끝날 때마다(진행 상태 저장용) */
    onResult?: (productId: string, r: DayTextRunResult) => Promise<unknown>
  },
): Promise<DayTextFillReport> {
  const conc = Math.min(3, Math.max(1, opts.concurrency ?? 3))
  const results: DayTextRunResult[] = []
  let stopped: string | null = null
  let next = 0
  const report = (): DayTextFillReport => ({
    products: ids.length,
    ran: results.length,
    targetDays: results.reduce((a, r) => a + r.targetDays, 0),
    writtenDays: results.reduce((a, r) => a + r.written.length, 0),
    failedDays: results.reduce((a, r) => a + r.failedDays.length, 0),
    stopped,
    byStatus: results.reduce<Record<string, number>>((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {}),
    failedByIssue: results.reduce<Record<string, number>>((a, r) => {
      for (const f of r.failures ?? []) for (const i of f.issues.length ? f.issues : ['empty']) a[`${f.kind}:${i.replace(/:.*/, '')}`] = (a[`${f.kind}:${i.replace(/:.*/, '')}`] ?? 0) + 1
      return a
    }, {}),
    rows: results.map(({ before: _b, ...r }) => r),
  })
  const worker = async () => {
    while (!stopped && next < ids.length) {
      const id = ids[next++]
      if (opts.skipProduct?.(id)) continue
      if (!opts.dryRun && opts.prepare) {
        const pr = await opts.prepare(id).catch((e) => ({ stop: undefined as string | undefined, err: e }))
        if (pr && 'stop' in pr && pr.stop) {
          stopped = pr.stop
          break
        }
      }
      if (!opts.dryRun) {
        const p = await db.product.findUnique({ where: { id }, select: { id: true, originSource: true, originCode: true, schedule: true } })
        const m = await db.fitItineraryMaster.findUnique({ where: { productId: id }, select: { id: true } })
        const fitDays = m ? await db.fitItineraryDay.findMany({ where: { masterId: m.id }, select: { id: true, dayNumber: true, summary: true } }) : []
        await opts.backup(id, { ...p, fitDays })
      }
      const r = await runRegisterDayTextsForProduct(db, id, generate, { dryRun: opts.dryRun, skipDay: opts.skipDay ? (d) => opts.skipDay!(id, d) : undefined, forceDay: opts.forceDay ? (d) => opts.forceDay!(id, d) : undefined })
      results.push(r)
      if (r.status === 'stopped') stopped = r.reason ?? 'stopped'
      if (r.stopReason) stopped = r.stopReason
      if (!opts.dryRun && r.written.length && opts.afterWrite) await opts.afterWrite(id).catch(() => undefined)
      if (opts.onResult) await opts.onResult(id, r).catch(() => undefined)
      if (opts.onProgress && results.length % 3 === 0) await opts.onProgress(report()).catch(() => undefined)
    }
  }
  await Promise.all(Array.from({ length: conc }, worker))
  return report()
}
