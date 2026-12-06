/**
 * 일일 가격 sweep due-select SSOT.
 * 5분 판매정책 회전 시각으로 due를 잡으면 hanatour/ybtour/verygoodtour 가 기아된다.
 * REGRESSION-FREEZE[supplier-sweep-due-last-price-observed]: due = lastPriceObservedAt — manifest
 */

import { AsyncLocalStorage } from 'node:async_hooks'

export const SUPPLIER_DAILY_SWEEP_DUE_DAYS = 1

/**
 * 02시 정기 가격 창(lib/price-window-0200.ts) 전용 여유.
 * 창이 몇 시간 걸리면 어제 늦게 처리된 상품이 오늘 02:00 에는 24시간이 안 지나 건너뛰어져 이틀에 한 번 도는 문제가 생긴다.
 * 창 안(AsyncLocalStorage)에서만 컷오프를 그만큼 앞당기고, 그 밖의 기본 컷오프(정확히 24시간)는 그대로다.
 */
const dueSlack = new AsyncLocalStorage<number>()

export function withSupplierDailySweepDueSlack<T>(slackMs: number, fn: () => Promise<T>): Promise<T> {
  return dueSlack.run(Math.max(0, slackMs), fn)
}

export function supplierDailySweepDueCutoff(nowMs: number = Date.now()): Date {
  return new Date(nowMs - SUPPLIER_DAILY_SWEEP_DUE_DAYS * 24 * 60 * 60 * 1000 + (dueSlack.getStore() ?? 0))
}

export function supplierDailySweepDueOr(cutoff: Date) {
  return [{ lastPriceObservedAt: null }, { lastPriceObservedAt: { lt: cutoff } }] as const
}

export function supplierDailySweepDueOrderBy() {
  return [
    { lastPriceObservedAt: { sort: 'asc' as const, nulls: 'first' as const } },
    { id: 'asc' as const },
  ]
}

/**
 * horizon sold-out 에서 priceFrom 을 비울지.
 * `marked: false`(DB 미래 출발 가드)면 비우지 않는다.
 * REGRESSION-FREEZE[sweep-sold-out-honor-db-future-guard]: sold-out 마커는 DB 가드 존중 — manifest
 */
export function horizonSoldOutPriceFromPatch(markers: {
  marked?: boolean
  noFutureDepartureConfirmedAt: Date | null
}): { priceFrom: null } | Record<string, never> {
  const soldOut = markers.marked ?? markers.noFutureDepartureConfirmedAt != null
  return soldOut ? { priceFrom: null } : {}
}
