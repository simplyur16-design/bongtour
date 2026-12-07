/**
 * 일차 글(일정 요약·추천일정) 생성 결과를 상품에 쓰는 공통 실행기 — 등록 훅·기존 상품 채우기 스크립트가 같은 함수를 부른다.
 * 쓰는 칸: Product.schedule[].description(통과한 대상 일차만), 에어텔은 FitItineraryDay.summary(통과한 대상 일차만). 그 밖의 칸·DELETE 0.
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 등록·채우기 공통 실행기 — manifest
 */
import type { PrismaClient } from '@prisma/client'
import { isAirHotelFitItineraryProduct } from '@/lib/air-hotel-product-ssot'
import {
  applyDayTextsToSchedule,
  generateRegisterDayTexts,
  type DayTextGenerate,
  type DayTextGenerateOutcome,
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
  reason?: string
  /** 쓰기 전 값(백업용): 대상 일차의 원래 글 */
  before: Array<{ day: number; text: string }>
}

type Db = Pick<PrismaClient, 'product' | 'fitItineraryMaster' | 'fitItineraryDay'>

export async function runRegisterDayTextsForProduct(
  db: Db,
  productId: string,
  generate: DayTextGenerate,
  opts: { dryRun?: boolean } = {},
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
  const out = await generateRegisterDayTexts(input, generate)
  if (out.status !== 'generated') return { ...base, status: out.status, surface, targetDays: out.targets.length, reason: 'reason' in out ? out.reason : undefined }
  const before = out.targets.map((x) => ({ day: x.day, text: String(rows.find((r, i) => (Number(r.day) || i + 1) === x.day)?.description ?? '') }))
  const failedDays = out.results.filter((r) => !r.ok).map((r) => r.day)
  if (surface === 'fit') {
    const written: number[] = []
    for (const r of out.results.filter((x) => x.ok)) {
      const d = fitDays.find((f) => f.dayNumber === r.day)
      if (!d) continue
      await db.fitItineraryDay.update({ where: { id: d.id }, data: { summary: r.text } })
      written.push(r.day)
    }
    return { ...base, status: 'generated', surface, targetDays: out.targets.length, written, failedDays, before }
  }
  const { schedule: next, changedDays } = applyDayTextsToSchedule(schedule, out.results)
  if (changedDays.length) await db.product.update({ where: { id: productId }, data: { schedule: JSON.stringify(next) } })
  return { ...base, status: 'generated', surface, targetDays: out.targets.length, written: changedDays, failedDays, before }
}

/** 실제 Gemini 호출 하나(키는 환경변수 — gemini-client). 응답 문자열만 돌려준다 */
export async function geminiDayTextGenerate(prompt: string): Promise<string> {
  const { geminiTimeoutOpts, getGenAI, getModelName } = await import('@/lib/gemini-client')
  const model = getGenAI().getGenerativeModel({ model: getModelName(), generationConfig: { responseMimeType: 'application/json' } })
  const r = await model.generateContent(prompt, geminiTimeoutOpts())
  return r.response.text()
}
