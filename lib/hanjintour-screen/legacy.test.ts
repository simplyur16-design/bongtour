import { describe, expect, it } from 'vitest'
import { runHanjintourLegacyVerifyScenarios } from '@/lib/hanjintour-screen/legacy/hanjintour-verify-scenarios'

describe('옛 한진 화면 수집 검증 시나리오 1~6 (7ac7c8e0^ DEV/lib/hanjintour-verify-scenarios.ts 그대로)', () => {
  it('시나리오 전부 통과', () => {
    expect(() => runHanjintourLegacyVerifyScenarios()).not.toThrow()
  })
})
