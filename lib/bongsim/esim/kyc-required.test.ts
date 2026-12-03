import { describe, expect, it } from 'vitest'
import {
  getKycLabelDistribution,
  shouldShowBadge,
} from '@/lib/bongsim/esim/kyc-required'

function p(kyc: 'O' | 'X' | null) {
  return { flags: kyc != null ? { kyc } : {} }
}

describe('shouldShowBadge — 상품별 배지 비노출 (사장님 12/3 16:29)', () => {
  it('binary·required_only·not_required_only·none 모두 배지 없음', () => {
    expect(shouldShowBadge(p('X'), 'binary')).toBeNull()
    expect(shouldShowBadge(p('O'), 'binary')).toBeNull()
    expect(shouldShowBadge(p('O'), 'required_only')).toBeNull()
    expect(shouldShowBadge(p('X'), 'required_only')).toBeNull()
    expect(shouldShowBadge(p('X'), 'not_required_only')).toBeNull()
    expect(shouldShowBadge(p(null), 'none')).toBeNull()
  })

  it('중국 본토 단독 — 분포 계산은 유지, 배지는 없음', () => {
    const chinaO = { plan_name: '중국', flags: { kyc: 'O' as const } }
    expect(getKycLabelDistribution([chinaO])).toBe('not_required_only')
    expect(shouldShowBadge(chinaO, 'not_required_only')).toBeNull()
  })

  it('대만 O여도 배지 없음 (데이터 분포는 required_only)', () => {
    const twO = { plan_name: '대만', flags: { kyc: 'O' as const } }
    expect(getKycLabelDistribution([twO])).toBe('required_only')
    expect(shouldShowBadge(twO, 'required_only')).toBeNull()
  })
})
