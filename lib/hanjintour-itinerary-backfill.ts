/**
 * 이미 등록대기 중인 한진 상품의 일차 title·routeText 와 ItineraryDay 를 저장된 schedule(원문 cities·spots)로 보강한다.
 * pending / pre_photo_blocked 만 쓴다(registered 는 건드리지 않는다). 원문 잠금 상품·동시 변경은 쓰지 않고 넘어간다.
 * 이미 ItineraryDay 가 있으면 다시 만들지 않는다. 사진·키워드는 건드리지 않는다.
 * REGRESSION-FREEZE[hanjintour-itinerary-day-rows]: manifest
 */
import type { PrismaClient } from '@prisma/client'
import { planHanjintourStoredScheduleBackfill } from '@/lib/hanjintour-itinerary'
import { HANJINTOUR_SUPPLIER_KEY } from '@/lib/hanjintour-supplier-key'
import { commitPendingOnlyProductScheduleWrite } from '@/lib/register-pending-write-guard'
import { isScheduleSupplierOriginalLocked } from '@/lib/schedule-supplier-original-lock'
import { upsertItineraryDays } from '@/lib/upsert-itinerary-days-hanatour'

export type HanjintourBackfillResult = {
  /** 이번에 바뀐 schedule(없으면 입력 그대로) */
  schedule: string | null
  scheduleWritten: boolean
  titleFilled: number
  routeFilled: number
  itineraryDaysCreated: number
  noSourceDays: number[]
  skipped: 'not_hanjintour' | 'status' | 'locked_or_race' | null
}

export async function backfillHanjintourPendingItinerary(
  prisma: PrismaClient,
  product: {
    id: string
    originSource: string | null
    registrationStatus: string | null
    schedule: string | null
    rawMeta?: string | null
  },
  opts: { dryRun?: boolean } = {},
): Promise<HanjintourBackfillResult> {
  const base: HanjintourBackfillResult = {
    schedule: product.schedule,
    scheduleWritten: false,
    titleFilled: 0,
    routeFilled: 0,
    itineraryDaysCreated: 0,
    noSourceDays: [],
    skipped: null,
  }
  if (String(product.originSource ?? '').trim() !== HANJINTOUR_SUPPLIER_KEY) return { ...base, skipped: 'not_hanjintour' }
  const status = String(product.registrationStatus ?? '').trim()
  if (status !== 'pending' && status !== 'pre_photo_blocked') return { ...base, skipped: 'status' }

  if (isScheduleSupplierOriginalLocked(product.rawMeta ?? null)) return { ...base, skipped: 'locked_or_race' }

  const plan = planHanjintourStoredScheduleBackfill(product.schedule)
  const out: HanjintourBackfillResult = {
    ...base,
    titleFilled: plan.titleFilled,
    routeFilled: plan.routeFilled,
    noSourceDays: plan.noSourceDays,
  }
  if (opts.dryRun) {
    const existing = await prisma.itineraryDay.count({ where: { productId: product.id } })
    return { ...out, schedule: plan.schedule, itineraryDaysCreated: existing === 0 ? plan.itineraryDays.length : 0 }
  }

  if (plan.scheduleChanged && plan.schedule) {
    const w = await commitPendingOnlyProductScheduleWrite({
      productId: product.id,
      expectedSchedule: product.schedule,
      nextSchedule: plan.schedule,
      prismaClient: prisma as never,
    })
    if (!w.ok) return { ...out, titleFilled: 0, routeFilled: 0, skipped: 'locked_or_race' }
    out.schedule = plan.schedule
    out.scheduleWritten = true
  }
  if (plan.itineraryDays.length > 0) {
    const existing = await prisma.itineraryDay.count({ where: { productId: product.id } })
    if (existing === 0) {
      await upsertItineraryDays(prisma, product.id, plan.itineraryDays)
      out.itineraryDaysCreated = plan.itineraryDays.length
    }
  }
  return out
}
