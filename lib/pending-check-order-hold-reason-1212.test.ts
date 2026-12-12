/**
 * 등록대기 자동 검사 순서(한 번도 안 본 상품 먼저 → 오래전에 본 순, 상한 그대로) · 보류 사유 필수 (2026-12-12)
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { adminHoldReasonFromBody, ADMIN_HOLD_REASON_MAX } from '@/lib/admin-hold-reason'

const jobSrc = readFileSync('lib/register-auto-photo-register-job.ts', 'utf8')

/** Postgres ORDER BY "autoRegisterCheckedAt" ASC NULLS FIRST, "updatedAt" ASC 흉내 */
function pick<T extends { checked: number | null; updated: number }>(rows: T[], limit: number): T[] {
  return [...rows]
    .sort((a, b) => {
      if (a.checked == null && b.checked != null) return -1
      if (a.checked != null && b.checked == null) return 1
      if (a.checked != null && b.checked != null && a.checked !== b.checked) return a.checked - b.checked
      return a.updated - b.updated
    })
    .slice(0, limit)
}

describe('pending auto check order 1212', () => {
  it('조회 순서는 autoRegisterCheckedAt NULLS FIRST → updatedAt', () => {
    expect(jobSrc).toContain("{ autoRegisterCheckedAt: { sort: 'asc', nulls: 'first' } }")
    expect(jobSrc).toContain('orderBy: [...AUTO_PHOTO_PENDING_PICK_ORDER_BY]')
    expect(jobSrc).not.toMatch(/OR: \[\s*REGISTER_PRE_PHOTO_PENDING_QUEUE_WHERE[\s\S]{0,400}orderBy: \{ updatedAt: 'asc' \}/)
    // 상한 그대로(20 기본, 최대 100)
    expect(jobSrc).toContain('const limit = Math.max(1, Math.min(100, opts?.limit ?? 20))')
    expect(jobSrc).toMatch(/orderBy: \[\.\.\.AUTO_PHOTO_PENDING_PICK_ORDER_BY\],\s*take: limit,/)
  })

  it('픽스처: 한 번도 안 본 상품이 updatedAt 이 최근이어도 먼저, 그다음 오래전에 본 순', () => {
    const rows = [
      { id: 'checked-old', checked: 100, updated: 1 },
      { id: 'never-new', checked: null, updated: 999 },
      { id: 'checked-recent', checked: 500, updated: 0 },
      { id: 'never-old', checked: null, updated: 5 },
    ]
    expect(pick(rows, 3).map((r) => r.id)).toEqual(['never-old', 'never-new', 'checked-old'])
  })
})

describe('admin hold reason 1212', () => {
  it('빈 사유·공백·문자열 아님은 거절', () => {
    expect(adminHoldReasonFromBody({})).toBeNull()
    expect(adminHoldReasonFromBody({ holdReason: '   ' })).toBeNull()
    expect(adminHoldReasonFromBody({ holdReason: 3 })).toBeNull()
    expect(adminHoldReasonFromBody({ holdReason: ' 사진 확인 필요 ' })).toBe('사진 확인 필요')
    expect(adminHoldReasonFromBody({ holdReason: 'x'.repeat(500) })!.length).toBe(ADMIN_HOLD_REASON_MAX)
  })

  it('API 는 on_hold 로 바꿀 때 사유 없으면 400, 화면은 사유를 받아 보낸다', () => {
    const api = readFileSync('app/api/admin/products/[id]/route.ts', 'utf8')
    expect(api).toMatch(/data\.registrationStatus === 'on_hold' && !adminHoldReasonFromBody\(body\)/)
    expect(api).toContain('missing: { holdReason: true }')
    const ui = readFileSync('app/admin/pending/page.tsx', 'utf8')
    expect(ui).toContain("JSON.stringify({ registrationStatus: 'on_hold', holdReason })")
    expect(ui).toContain("window.prompt('보류 사유를 입력하세요(필수)')")
  })
})
