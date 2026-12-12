/**
 * 관리자 보류(on_hold) 처리 때 보류 사유 필수 (2026-12-12).
 * Product 에는 보류 사유 전용 칸이 없다(rejectReason 은 반려 전용이라 on_hold 로 바꿀 때 비워지고, autoRegisterBlockReason 은 자동 검사가 덮어씀).
 * 스키마를 바꾸지 않으므로 사유는 저장하지 않고 API·화면에서 비어 있지 않은지만 강제한다.
 * 이미 on_hold 인 기존 행은 건드리지 않는다(이 검사는 on_hold 로 바꾸는 PATCH 요청에만 걸림).
 */
export const ADMIN_HOLD_REASON_MAX = 200

/** PATCH body 의 holdReason — 공백만이면 null */
export function adminHoldReasonFromBody(body: Record<string, unknown>): string | null {
  const v = body.holdReason
  if (typeof v !== 'string') return null
  const t = v.trim().slice(0, ADMIN_HOLD_REASON_MAX)
  return t || null
}

export const ADMIN_HOLD_REASON_REQUIRED_ERROR = '보류 사유를 입력해야 보류할 수 있습니다.'
