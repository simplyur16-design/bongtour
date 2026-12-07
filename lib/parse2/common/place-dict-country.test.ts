import { describe, expect, it } from 'vitest'
import { PLACE_DICT_CITIES, PLACE_DICT_COUNTRIES, PLACE_DICT_SUPPLEMENT } from './place-dict'

/** 2026-12-07 나라 점검으로 고친 줄 — 되돌아가지 않게 고정 */
const FIXED: Record<string, string> = {
  블레드: 'slovenia', 브로츠와프: 'poland', 비오그라드: 'croatia',
  스플리트: 'croatia', 오파티아: 'croatia', 자다르: 'croatia', 트로기르: 'croatia', 차브타트: 'croatia', '플리트비체 레이크': 'croatia',
  취리히: 'switzerland', 루체른: 'switzerland', 바젤: 'switzerland', 라우터브루넨: 'switzerland', 마이링엔: 'switzerland', 샤프하우젠: 'switzerland', '생 갈렌': 'switzerland',
  리스본: 'portugal', 포르투: 'portugal', 파티마: 'portugal', 오비두스: 'portugal',
  마운트쿡: 'newzealand', '밀포드 사운드': 'newzealand', 퀸스타운: 'newzealand', 타우포: 'newzealand', 해밀턴: 'newzealand',
  메테오라: 'greece', 에기나: 'greece', 드레스덴: 'germany', 밤베르크: 'germany', 몬트제: 'austria', 인스브루크: 'austria',
  런던: 'united-kingdom', 필라델피아: 'united-states', 선전: 'china', 김포시: 'korea', 청주시: 'korea',
}

describe('place-dict 나라 값', () => {
  it('고친 줄이 그대로다', () => {
    for (const [city, country] of Object.entries(FIXED)) expect(PLACE_DICT_SUPPLEMENT[city], city).toBe(country)
  })
  it('리가·탈린은 리투아니아가 아니다', () => {
    expect(PLACE_DICT_CITIES.find((c) => c.label === '리가')?.countryKey).toBe('latvia')
    expect(PLACE_DICT_CITIES.find((c) => c.label === '탈린')?.countryKey).toBe('estonia')
  })
  it('도시·보충 표가 쓰는 나라 키는 모두 나라 표에 있다', () => {
    const missing = new Set<string>()
    for (const c of PLACE_DICT_CITIES) if (!PLACE_DICT_COUNTRIES[c.countryKey]) missing.add(c.countryKey)
    for (const v of Object.values(PLACE_DICT_SUPPLEMENT)) if (!PLACE_DICT_COUNTRIES[v]) missing.add(v)
    expect([...missing]).toEqual([])
  })
  it('롯데 일차 도시 7곳(2026-12-07)이 나라와 함께 있다', () => {
    const want: Record<string, string> = { 타이페이: 'taiwan', 지우펀: 'taiwan', 스펀: 'taiwan', 단수이: 'taiwan', 다마즈쿠리: 'japan', 미사사: 'japan', 쿠라요시: 'japan' }
    for (const [city, country] of Object.entries(want)) expect(PLACE_DICT_SUPPLEMENT[city], city).toBe(country)
    expect(PLACE_DICT_CITIES.find((c) => c.label === '타이베이')?.countryKey).toBe('taiwan')
  })
})
