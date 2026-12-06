import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hasValue } from '@/lib/parse2/common/spec'
import { extractHanjintourContent } from '@/lib/parse2/hanjintour/content'
import { countriesOfCity } from '@/lib/parse2/hanjintour/places'
import { hanjintourContentRawFromScreen } from '@/lib/parse2/hanjintour/screen-content-compare'
import { findDictCityInName } from '@/lib/parse2/common/places'

/** 저장 원문(사진 주소 제거본, 한진 요청 0건) 5상품으로 일차별 도시·나라를 확인한다. 2026-12-07 */
const load = (f: string) => extractHanjintourContent(hanjintourContentRawFromScreen(JSON.parse(readFileSync(`lib/parse2/hanjintour/__fixtures__/${f}`, 'utf8'))))
const stay = (c: ReturnType<typeof load>) =>
  c.days.map((d) => `${d.day}:${d.stay && hasValue(d.stay.city) ? d.stay.city.value : '-'}|${d.stay && hasValue(d.stay.country) ? d.stay.country.value : '-'}`)

describe('한진 일차 장소 도시·나라(저장 원문)', () => {
  it('KW42678: 도나우 크루즈 일차마다 나라가 채워지고 애매·빈 나라 0', () => {
    const c = load('places-raw-KW42678.json')
    expect(c.places.filter((p) => p.verdict === 'ambiguous')).toEqual([])
    expect(stay(c).slice(0, 9)).toEqual([
      '1:뮌헨|독일', '2:뮌헨|독일', '3:빌스호펜 안 데어 도나우|독일', '4:린츠|오스트리아', '5:크렘스안데어도나우|오스트리아',
      '6:비엔나|오스트리아', '7:브라티슬라바|슬로바키아', '8:부다페스트|헝가리', '9:부다페스트|헝가리',
    ])
  })
  it('KW42693: 4일차 스플리트(도시 칸 비고 장소명이 사전 도시)와 보히니 숙박은 슬로베니아', () => {
    const c = load('places-raw-KW42693.json')
    expect(c.places.filter((p) => p.verdict === 'ambiguous')).toEqual([])
    const d4 = c.places.filter((p) => p.day === 4)
    expect(d4.length).toBeGreaterThan(0)
    expect(d4.every((p) => p.city === '스플리트' && p.country === '크로아티아')).toBe(true)
    expect(stay(c).slice(0, 8)).toEqual([
      '1:그라츠|오스트리아', '2:보히니|슬로베니아', '3:자다르|크로아티아', '4:스플리트|크로아티아',
      '5:두브로브니크|크로아티아', '6:두브로브니크|크로아티아', '7:비엔나|오스트리아', '8:비엔나|오스트리아',
    ])
    // 플리트비체는 '플리트비체 레이크'의 별칭, 마카르스카는 크로아티아
    expect(c.places.find((p) => p.city === '플리트비체')).toMatchObject({ country: '크로아티아' })
    expect(c.places.find((p) => p.city === '마카르스카')).toMatchObject({ country: '크로아티아' })
  })
  it('KW41285: 1일차 인천은 한국(행사 나라 스위스를 붙이지 않음), 사전에 없는 숙박 도시(베른)는 단일 나라 상품이라 스위스', () => {
    const c = load('places-raw-KW41285.json')
    const d1 = c.places.filter((p) => p.day === 1 && p.city === '인천')
    expect(d1.length).toBeGreaterThan(0)
    for (const p of d1) {
      expect(p.country).toBe('대한민국')
      expect(p.countryBasis).toBe('korea-origin')
    }
    const s = stay(c)
    expect(s[0]).toBe('1:인천|대한민국')
    expect(s[6]).toBe('7:베른|스위스')
    expect(s[1]).toBe('2:인터라켄|스위스')
  })
  it('KW41B02·KW41B17은 그대로(빠짐 0, ETA 안내 줄 1)', () => {
    expect(load('places-raw-KW41B02.json').places.filter((p) => p.verdict === 'ambiguous')).toEqual([])
    expect(stay(load('places-raw-KW41B02.json'))[0]).toBe('1:브레시아|이탈리아')
    expect(load('screen-raw-KW41B17-trim.json').places.filter((p) => p.verdict === 'ambiguous').map((p) => p.name)).toEqual(['영국 ETA 발급 안내'])
  })
})

describe('도시→나라는 새 사전을 먼저, 없을 때만 옛 트리', () => {
  it('새 사전 도시', () => {
    expect(countriesOfCity('스플리트')).toEqual(['크로아티아'])
    expect(countriesOfCity('플리트비체')).toEqual(['크로아티아'])
    expect(countriesOfCity('브라티슬라바')).toEqual(['슬로바키아'])
    expect(countriesOfCity('빌스호펜 안 데어 도나우')).toEqual(['독일'])
    expect(countriesOfCity('입스 안 데어 도나우')).toEqual(['오스트리아'])
    expect(countriesOfCity('크렘스안데어도나우')).toEqual(['오스트리아'])
    expect(countriesOfCity('린츠')).toEqual(['오스트리아'])
    expect(countriesOfCity('마카르스카')).toEqual(['크로아티아'])
    expect(countriesOfCity('보히니')).toEqual(['슬로베니아'])
  })
  it('사전에 없는 도시는 만들지 않는다', () => {
    expect(countriesOfCity('없는도시xyz')).toEqual([])
    expect(findDictCityInName('없는 장소 관광')).toBeNull()
    expect(findDictCityInName('스플리트')).toBe('스플리트')
    expect(findDictCityInName('인천')).toBeNull()
  })
})
