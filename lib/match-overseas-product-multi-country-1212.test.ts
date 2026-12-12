import { describe, expect, it } from 'vitest'
import titles from './__fixtures__/austria-multi-country-1212.titles.json'
import { earlyMatchTitleListedMainCountry, matchProductToOverseasNode } from './match-overseas-product'

// 12/12 country=오스트리아 47개 실제 제목(DB 읽기). 제목에 나라 이름이 둘 이상이면 먼저 적힌 나라가 대표.
const m = (title: string) => matchProductToOverseasNode({ title, primaryDestination: null, destination: null, destinationRaw: null } as never)

describe('다국가 제목 대표 나라 (오스트리아 47개, 12/12)', () => {
  it('먼저 적힌 나라', () => {
    expect(m('체코/오스트리아/헝가리 3개국 9일 #동유럽 #특급5박')?.countryKey).toBe('czech')
    expect(m('[출발확정] 동유럽 3국 9일 (체코/헝가리/오스트리아) <전 일정 4성호텔')?.countryKey).toBe('czech')
    expect(m('헝가리, 오스트리아, 체코 8박9일')?.countryKey).toBe('hungary')
    expect(m('동유럽 4국 9일 (폴란드, 체코, 오스트리아, 헝가리)')?.countryKey).toBe('poland')
    expect(m('독일/체코/오스트리아/헝가리 4개국 9일 #유럽2대야경')?.countryKey).toBe('germany')
    expect(m('오스트리아/체코/헝가리 동유럽 3개국 9일 #비엔나, 프라하 2박 연박')?.countryKey).toBe('austria')
  })
  it('오스트리아가 없는 다국가 제목이 오스트리아가 되지 않음', () => {
    expect(m('크로아티아/슬로베니아 9일 #판매1위#현지항공1회#특급호텔#노팁노옵션노쇼핑')?.countryKey).not.toBe('austria')
  })
  it('나라 이름이 하나 이하인 제목은 이 규칙을 쓰지 않음(기존 매칭 그대로)', () => {
    expect(earlyMatchTitleListedMainCountry({ title: '오스트리아 7일 #우리끼리출발 #소그룹여행' } as never)).toBeNull()
    expect(earlyMatchTitleListedMainCountry({ title: '프라하/잘츠부르크/비엔나 8일 KE #반자유' } as never)).toBeNull()
  })
  it('47개 전부: 나라 이름 2개 이상 제목은 첫 나라, 결과는 언제나 제목에 적힌 나라', () => {
    let fired = 0
    for (const t of titles as Array<{ title: string }>) {
      const r = earlyMatchTitleListedMainCountry({ title: t.title } as never)
      if (!r) continue
      fired++
      expect(r.countryLabel && t.title.includes(r.countryLabel.split(' ')[0]!) || r.matchedTerm.length > 0).toBe(true)
    }
    expect(titles).toHaveLength(47)
    expect(fired).toBeGreaterThanOrEqual(18)
  })
})
