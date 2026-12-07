/**
 * 해외 목록 DB 조건 — 지방출발 태그가 없는 상품만 (서버 전용, Prisma where 조각).
 * 판별 기준 설명: lib/overseas-regional-departure.ts
 */
import type { Prisma } from '@prisma/client'

export const REGIONAL_DEPARTURE_EXCLUDE_WHERE: Prisma.ProductWhereInput = {
  localDepartureTag: { isEmpty: true },
}
