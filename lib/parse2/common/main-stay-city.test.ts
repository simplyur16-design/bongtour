import { describe, expect, it } from 'vitest'
import { isCountryOnlyCityKey, isDictCityKey, mainStayCity, mainStayDaysFromStored } from '@/lib/parse2/common/main-stay-city'
import { mainStayCityPlan } from '@/lib/fix-all-1212'

const day = (routeText: string, title = '') => ({ routeText, title, city: null })

describe('일정 원문 대표 도시(가장 많이 묵는 도시) — 카드 이름은 도시', () => {
  it('나라 이름 항목은 도시가 아니다', () => {
    expect(isCountryOnlyCityKey('ch')).toBe(true)
    expect(isCountryOnlyCityKey('at')).toBe(true)
    expect(isCountryOnlyCityKey('singapore')).toBe(false)
    expect(isDictCityKey('ch')).toBe(false)
  })
  it('가장 많이 묵는 도시, 같으면 앞 도시. 마지막 날(귀국)은 세지 않는다', () => {
    const r = mainStayCity([day('인천 - 취리히'), day('취리히 - 루체른'), day('루체른'), day('루체른 - 인터라켄'), day('인터라켄'), day('취리히 공항 - 인천')], { countryKey: 'switzerland', title: '스위스 일주 6일' })
    expect(r?.label).toBe('루체른')
  })
  it('경유·공항 도시와 여행 나라 밖 도시(아부다비)는 묵는 도시가 아니다', () => {
    const r = mainStayCity([day('인천 - 아부다비'), day('아부다비 - 리스본'), day('리스본'), day('리스본 - 포르투'), day('귀국')], { countryKey: 'portugal', title: '포르투갈 5일' })
    expect(r?.label).toBe('리스본')
  })
  it('원문에 묵는 도시가 없으면 비운다(짐작 0)', () => {
    expect(mainStayCity([day('리조트 휴식'), day('리조트 휴식'), day('귀국')], { countryKey: 'maldives', title: '몰디브 리조트' })).toBeNull()
  })
  it('fix-all: 나라 이름 cityKey 상품은 일정 대표 도시로, 도시 cityKey 상품은 그대로', () => {
    const schedule = [day('인천 - 비엔나'), day('비엔나'), day('비엔나 - 잘츠부르크'), day('귀국')]
    const a = mainStayCityPlan({ cityKey: 'at', countryKey: 'austria', title: '오스트리아 4일', schedule, itineraryDays: [] } as never)
    expect(a.need).toBe(true)
    expect(a.city?.label).toBe('비엔나')
    const b = mainStayCityPlan({ cityKey: 'osaka', countryKey: 'japan', title: '오사카 3일', schedule: [], itineraryDays: [] } as never)
    expect(b.need).toBe(false)
    expect(mainStayDaysFromStored(null, [])).toEqual([])
  })
})
