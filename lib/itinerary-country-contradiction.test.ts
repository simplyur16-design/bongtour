import { describe, expect, it } from 'vitest'
import { itineraryCountryContradiction, countryFamily, fillEmptyCountry } from '@/lib/itinerary-country-contradiction'
import { fixAllItinCtx, planFixAll } from '@/lib/fix-all-1212'

const sched = (titles: string[]) => JSON.stringify(titles.map((title, i) => ({ day: i + 1, title })))
const cities = [
  { cityKey: 'es', countryKey: 'spain', koreanLabel: '스페인' },
  { cityKey: 'fr', countryKey: 'france', koreanLabel: '프랑스' },
  { cityKey: 'paris', countryKey: 'france', koreanLabel: '파리' },
]

// 저장 데이터(2026-12-12 DB) 두 상품의 일차 제목 그대로
const caucasus = {
  title: '[비즈니스/클래스] [EK] 『신과 인간의 경계, 카즈베기를 마주하다!』코카서스 3개국 10일',
  schedule: sched(['', '두바이 · 바쿠', '고부스탄 · 편안하고 여유로운 일정을 위한', '셰키 · 편안하고 여유로운 일정을 위한', '트빌리시 · 카즈베기', '카즈베기 · 트빌리시', '트빌리시 · 예레반', '예레반 · 가르니', '예레반 · 두바이 시티', '']),
  countryKey: 'caucasus', country: 'caucasus', destination: '프랑스', primaryDestination: '프랑스', cityKey: null,
}
const france = {
  title: '프랑스 완전일주 11일 [파리 루브르박물관 /노르망디 몽생미셀 /루아르 고성투어 /아비뇽 교황청 /남프랑스 니스해변 /프로방스 소도시투어 /스페인 바르셀로나투어>',
  schedule: sched(['파리 · 일정 한눈에 보기', '파리 · 샹제리제 거리', 'Rouen · 루앙 시계탑', '몽생미셸 대수도원 · 앙부아즈', '르와르 · 클레르몽페랑', '고르드 · 후씰리옹', '에즈 · 니스 해변', '마르세유 구항구 · 아비뇽 다리', '원형 경기장 (아를)', '바르셀로나 · 사그라다 파밀리아', '인천국제공항 도착 후 해산']),
  countryKey: 'spain', country: '스페인', destination: '프랑스', primaryDestination: '프랑스', cityKey: 'es',
}

describe('나라·목적지·cityKey 일정 어긋남(itinerary-country-contradiction-1212)', () => {
  it('코카서스 상품 목적지 "프랑스" → 코카서스 3국(나라 키는 그대로, 제목 그대로)', () => {
    const f = itineraryCountryContradiction(caucasus, fixAllItinCtx(cities))
    expect(f?.wrong).toEqual(['destination'])
    expect(f?.data).toEqual({ destination: '코카서스 3국', primaryDestination: '코카서스 3국' })
  })
  it('프랑스 상품 나라 스페인·cityKey es → 프랑스·fr (목적지는 이미 프랑스)', () => {
    const f = itineraryCountryContradiction(france, fixAllItinCtx(cities))
    expect(f?.wrong).toEqual(['countryKey', 'cityKey'])
    expect(f?.data).toEqual({ countryKey: 'france', country: '프랑스', cityKey: 'fr' })
  })
  it('planFixAll: 제목은 안 바꾸고 근거(쓰기 전→쓴 뒤·일정 나라 일수)를 남긴다', () => {
    const p = { id: 'x', originSource: 'modetour', originCode: 'EWP310TWCBP0SV', registrationStatus: 'registered', travelScope: 'overseas', departures: [], itineraryDays: [], tripNights: 9, ...france } as never
    const plan = planFixAll(p, null, fixAllItinCtx(cities))
    expect(plan.fields).toContain('countryItinerary')
    expect('title' in plan.data).toBe(false)
    expect(plan.evidence?.countryItinerary).toContain('before')
  })
  it('여러 나라 상품에서 제목 대표 나라·일정에 있는 나라는 어긋남 아님', () => {
    const p = { title: '스페인/포르투갈 9일', schedule: sched(['바르셀로나', '마드리드', '리스본', '세비야']), countryKey: 'spain', country: '스페인', destination: '포르투갈' }
    expect(itineraryCountryContradiction(p, fixAllItinCtx(cities))).toBeNull()
  })
  it('일본 권역·미국 주는 한 나라로 본다', () => {
    expect(countryFamily('jp-kansai')).toBe('japan')
    expect(countryFamily('hawaii')).toBe('united-states')
  })
  it('저장 나라 빈 칸(참좋은 APP748-261201BI5 브루나이): 도시 하나의 나라만 채운다', () => {
    const p = { title: '7성급 엠파이어호텔 3박+시내 특급호텔 1박_54H 5일', schedule: null, country: null, countryKey: null, destination: '반다르 세리 베가완 · 나이트 · 더 엠파이어 컨트리 클럽', primaryDestination: null }
    const e = fillEmptyCountry(p, fixAllItinCtx(cities))
    expect(e?.data).toEqual({ country: '브루나이', countryKey: 'brunei', primaryDestination: '브루나이' })
  })
  it('저장 나라 빈 칸이어도 여러 나라로 읽히면 채우지 않는다', () => {
    const p = { title: 'x', schedule: sched(['파리', '바르셀로나']), country: '', countryKey: null, destination: null }
    const e = fillEmptyCountry(p, fixAllItinCtx(cities))
    expect(e?.data).toBeNull()
  })
})
