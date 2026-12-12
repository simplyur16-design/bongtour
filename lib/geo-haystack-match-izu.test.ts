import { describe, expect, it } from 'vitest'
import { termAppearsInHaystack } from '@/lib/geo-haystack-match'

describe('이즈(시즈오카 · 이즈)는 남의 낱말 속에서 맞지 않는다 — 12/12 규칙 3', () => {
  it('썬라이즈·사이즈 속 이즈는 지명 아님', () => {
    expect(termAppearsInHaystack('이즈', '태국 골프 5일# 차층사오 썬라이즈+스카이밸리 골프')).toBe(false)
    expect(termAppearsInHaystack('이즈', '킹사이즈 침대')).toBe(false)
  })
  it('이즈 반도·이즈 온천은 그대로 맞는다', () => {
    expect(termAppearsInHaystack('이즈', '이즈 반도 온천 3일')).toBe(true)
    expect(termAppearsInHaystack('이즈', '시즈오카/이즈 4일')).toBe(true)
  })
})
