/**
 * 관리자 화면 즉시 수집 차단 — 사장님 2026-12-12 09:09 「관리자 즉시 수집은 막아」.
 * 공급사 요청은 02:00 정기 창 안에서만 나가므로, 관리자 API 는 공급사를 부르기 전에 이유와 함께 423 으로 돌려준다(화면이 깨지지 않게 JSON).
 * REGRESSION-FREEZE[supplier-request-gate-1212]: manifest
 */
import { NextResponse } from 'next/server'
import { insideSupplierRegularJob } from '@/lib/supplier-request-gate'

export const ADMIN_SUPPLIER_COLLECT_BLOCKED_MESSAGE =
  '공급사 즉시 수집은 막혀 있습니다. 공급사 요청은 매일 02:00 정기 수집에서만 합니다(supplier request blocked: outside 02:00 regular job).'

export function adminSupplierCollectBlocked(via: string): NextResponse | null {
  if (insideSupplierRegularJob()) return null
  console.warn(`[supplier-request-gate] admin immediate collect blocked (${via})`)
  return NextResponse.json({ ok: false, blocked: true, error: ADMIN_SUPPLIER_COLLECT_BLOCKED_MESSAGE, via }, { status: 423 })
}
