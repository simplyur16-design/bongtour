import { describe, expect, it } from 'vitest'
import { keyPointsFromStoredSignals, keyPointsModetour, keyPointsVerygood, keyPointsYbtour } from './key-points-text'

describe('저장 원문 핵심 포인트(글자 그대로)', () => {
  it('노랑 여행포인트 √ 줄', () => {
    const b = '남은좌석: 22석\n여행포인트 √ 전 일정 5성급 호텔 숙박\n√ 바나힐테마파크 + 골든브릿지\n방문도시\n인천'
    expect(keyPointsYbtour(b)).toBe('√ 전 일정 5성급 호텔 숙박\n√ 바나힐테마파크 + 골든브릿지')
  })
  it('모두 상품 핵심 포인트 첫 탭 내용', () => {
    const b = 'every one event banner\n상품 핵심 포인트\n스페셜 혜택\n관광\n보험\n스페셜 혜택\n[특전] 단독행사 보장\n[특전] 이웃섬 원데이투어 포함\n관광\n다른 내용\n포함/불포함 사항'
    expect(keyPointsModetour(b)).toBe('[특전] 단독행사 보장\n[특전] 이웃섬 원데이투어 포함')
  })
  it('참좋은 핵심 포인트 블록', () => {
    expect(keyPointsVerygood('핵심 3 핵심 포인트 1. 프랑스 1개국만 2. 완전 일주 핵심 4 호텔 - 일급')).toBe('1. 프랑스 1개국만 2. 완전 일주')
  })
  it('하나 mustKnowItems 핵심포인트', () => {
    const r = keyPointsFromStoredSignals('hanatour', { mustKnowItems: [{ title: '상품 핵심포인트', body: '① 캠퍼스투어' }] })
    expect(r?.text).toBe('① 캠퍼스투어')
  })
  it('없으면 null(짐작 없음)', () => {
    expect(keyPointsFromStoredSignals('ybtour', { detailBodySections: [{ text: '일정 안내' }] })).toBeNull()
  })
})
