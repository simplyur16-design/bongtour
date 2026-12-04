/**
 * 셀프힐 큐 선택 순서 (06:15·14:15·22:15 healPendingRegisterPrePhoto).
 * 예전: 대기·차단·공개(registered)를 한 줄로 updatedAt asc 80건 → 오래 안 건드린 공개 상품이 앞서
 *       새로 들어온 한진트래블 대기·차단 53건이 한 번도 큐에 못 들어갔다(14:15 회차: 스캔 80건 전부 registered).
 * 지금: ① 대기·차단(registrationStatus null·''·pending·pre_photo_blocked) 중 일정표(ItineraryDay) 행이 0개인 상품(힐 보강이 채워야 다음 단계로 가는 상품),
 *       ② 나머지 대기·차단, ③ 자리가 남으면 공개(registered) — 각 단계 안에서는 기존 순서(updatedAt asc), 합쳐서 limit 건.
 *       (대기·차단만 먼저 두면 오래 안 바뀐 다른 대기 73건이 앞을 차지해 한진트래블 53건 중 7건만 들어간다.)
 *       공개 상품 쓰기 규칙은 바꾸지 않는다(REGRESSION-FREEZE[heal-write-guard-registered] 그대로 — 이 파일은 읽기 쿼리만 한다).
 */
import type { Prisma } from '@prisma/client'

export const HEAL_QUEUE_OPEN_STATUSES = [null, '', 'pending', 'pre_photo_blocked'] as const

export const HEAL_QUEUE_OPEN_WHERE: Prisma.ProductWhereInput = {
  OR: [
    { registrationStatus: null },
    { registrationStatus: '' },
    { registrationStatus: 'pending' },
    { registrationStatus: 'pre_photo_blocked' },
  ],
}

/** ① 대기·차단 + ItineraryDay 0행 */
export const HEAL_QUEUE_OPEN_NO_ITINERARY_WHERE: Prisma.ProductWhereInput = {
  AND: [HEAL_QUEUE_OPEN_WHERE, { itineraryDays: { none: {} } }],
}

/** ② 대기·차단 + ItineraryDay 1행 이상(① 과 겹치지 않음) */
export const HEAL_QUEUE_OPEN_WITH_ITINERARY_WHERE: Prisma.ProductWhereInput = {
  AND: [HEAL_QUEUE_OPEN_WHERE, { itineraryDays: { some: {} } }],
}

export const HEAL_QUEUE_REGISTERED_WHERE: Prisma.ProductWhereInput = { registrationStatus: 'registered' }

export type HealQueueFindManyArgs = {
  where: Prisma.ProductWhereInput
  orderBy: { updatedAt: 'asc' }
  take: number
}

/** findMany 는 호출 쪽이 select 를 붙여 넘긴다. 읽기 전용 호출만 한다(쓰기 없음). */
export async function selectHealQueueOpenFirst<T>(
  findMany: (args: HealQueueFindManyArgs) => Promise<T[]>,
  limit: number,
): Promise<{ rows: T[]; noItineraryCount: number; openCount: number; registeredCount: number }> {
  const tiers = [
    HEAL_QUEUE_OPEN_NO_ITINERARY_WHERE,
    HEAL_QUEUE_OPEN_WITH_ITINERARY_WHERE,
    HEAL_QUEUE_REGISTERED_WHERE,
  ] as const
  const picked: T[][] = []
  let left = limit
  for (const where of tiers) {
    const rows = left > 0 ? await findMany({ where, orderBy: { updatedAt: 'asc' }, take: left }) : []
    picked.push(rows)
    left -= rows.length
  }
  return {
    rows: picked.flat(),
    noItineraryCount: picked[0].length,
    openCount: picked[0].length + picked[1].length,
    registeredCount: picked[2].length,
  }
}
