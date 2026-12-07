/**
 * 교원 r7 저장 원문 4상품(2026-12-07, 공급사 요청 0) — 칸표 빠짐 9칸 + 일차 머무는 도시 + 자유일 표시 검증.
 * fixtures/r7-<코드>.json: 탭 1·2·3·7 전체 + 상세 HTML 중 예약현황·가격표 발췌(tel·사진 칸 제거, 공급사 사진 주소 없음).
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { hasValue, reasonOf, type Got } from '../common/spec'
import { parseKyowontourContent } from './content'

const load = (code: string) => {
  const raw = fs.readFileSync(path.join(__dirname, 'fixtures', `r7-${code}.json`), 'utf8')
  const f = JSON.parse(raw) as { tabs: Record<string, unknown>; detailHtmlExcerpt: string }
  return { raw, c: parseKyowontourContent({ core: f.tabs.core, schedule: f.tabs.schedule, reservation: f.tabs.reservation, optShop: f.tabs.optShop, detailHtml: f.detailHtmlExcerpt }) }
}
const v = <T,>(g: Got<T> | undefined): T | undefined => (g && hasValue(g) ? g.value : undefined)
const CODES = ['AVP023261208VJ01', 'AVP170261208OZ01', 'ESP514261210EY01', 'ESP513261210EY01'] as const
const A1 = load(CODES[0]), A2 = load(CODES[1]), B1 = load(CODES[2]), B2 = load(CODES[3])

describe('교원 r7 4상품 — 공급사 사진 0', () => {
  it('fixture·파서 출력에 사진 태그·이미지 주소 없음', () => {
    for (const x of [A1, A2, B1, B2]) {
      expect(x.raw).not.toMatch(/<img/i)
      expect(x.raw).not.toMatch(/https?:\/\/[^"\s]*\.(jpe?g|png|webp|gif)/i)
      expect(JSON.stringify(x.c)).not.toMatch(/\.(jpe?g|png|webp|gif)/i)
    }
  })
})

describe('교원 r7 4상품 — 빠짐 9칸', () => {
  it('최소 출발 인원(상세 HTML 예약현황)', () => {
    expect([A1, A2, B1, B2].map((x) => v(x.c.notices.minimumDeparture))).toEqual(['최소 6명', '최소 4명', '최소 20명', '최소 20명'])
  })
  it('현재 예약 인원·남은 좌석 — 마감 상품은 좌석 문구 없음(NOT_IN_RAW)', () => {
    expect([A1, A2, B1, B2].map((x) => v(x.c.notices.currentBooked))).toEqual([0, 0, 0, 0])
    expect(reasonOf(A1.c.notices.remainingSeats)).toBe('NOT_IN_RAW')
    expect(reasonOf(A2.c.notices.remainingSeats)).toBe('NOT_IN_RAW')
    expect(v(B1.c.notices.remainingSeats)).toBe(35)
    expect(v(B2.c.notices.remainingSeats)).toBe(32)
  })
  it('호텔 등급(star) — 일차별', () => {
    expect(v(A1.c.days[0]!.hotelGrade)).toBe('4성')
    expect(v(A1.c.days[1]!.hotelGrade)).toBe('5성')
    expect(v(A2.c.days[0]!.hotelGrade)).toBe('5성')
    expect(v(B1.c.days[1]!.hotelGrade)).toBe('4성')
    expect(v(B2.c.days[0]!.hotelGrade)).toBe('5성')
    expect(reasonOf(A1.c.days[4]!.hotelGrade)).toBe('NOT_IN_RAW') // 귀국일 호텔 행 없음
  })
  it('호텔 주소 — 있으면 원문 그대로(엔티티만 풀어서), 호텔 행에 주소 칸이 없으면 NOT_IN_RAW', () => {
    expect(v(A1.c.days[0]!.hotelAddress)).toContain('Hà Nội')
    expect(v(A1.c.days[1]!.hotelAddress)).toContain('ha long city')
    expect(v(A2.c.days[0]!.hotelAddress)).toContain('Hoi An')
    expect(reasonOf(B1.c.days[1]!.hotelAddress)).toBe('NOT_IN_RAW')
    expect(reasonOf(B2.c.days[2]!.hotelAddress)).toBe('NOT_IN_RAW')
  })
  it('호텔 요약 — 호텔 행 이름을 일차 순서로 합침(같은 호텔 중복 없음)', () => {
    expect(v(A1.c.notices.hotelSummary)).toContain('윈덤가든하노이')
    expect(v(A1.c.notices.hotelSummary)).toContain('윈덤솔레일 하롱')
    expect(v(A2.c.notices.hotelSummary)).toBe('더 펄 호이안 리조트')
    expect(v(B1.c.notices.hotelSummary)!.startsWith('HOTEL PRAGA / HOTEL VILA GALE PORTO')).toBe(true)
    expect(v(B2.c.notices.hotelSummary)!.startsWith('ASIANA HOTEL / HOTEL PRAGA')).toBe(true)
  })
  it('선택관광 안내문 — 불포함 비고, 선택관광 없는 상품(노옵션)은 NOT_IN_RAW', () => {
    expect(reasonOf(A1.c.notices.optionalNotice)).toBe('NOT_IN_RAW')
    expect(reasonOf(A2.c.notices.optionalNotice)).toBe('NOT_IN_RAW')
    expect(v(B1.c.notices.optionalNotice)).toContain('선택관광 선택 시 별도 비용이 발생되며')
    expect(v(B2.c.notices.optionalNotice)).toContain('선택관광 선택 시 별도 비용이 발생되며')
  })
  it('쇼핑 안내문 — 쇼핑 행 환불·취소 안내(같은 글 한 번)', () => {
    expect(v(A1.c.notices.shoppingNotice)).toBe('조건부가능(15일이내)')
    expect(v(A2.c.notices.shoppingNotice)).toContain('조건부가능(15일이내)')
    const b = v(B1.c.notices.shoppingNotice)!
    expect(b).toContain('환불수수료10%')
    expect(b).toContain('환불 불가하므로 주의 부탁드립니다.')
    expect(b.split('환불수수료10%').length).toBe(2)
  })
  it('아동·유아 나이 기준(가격표 글자)', () => {
    for (const x of [A1, A2, B1, B2]) expect(v(x.c.notices.childAgeBasis)).toBe('성인 만 12세 이상 / 아동 만 12세 미만 / 유아 24개월 미만')
  })
  it('빠짐 9칸 어느 것도 RAW_HAS_VALUE_PARSED_EMPTY 가 아니다(인솔자는 이번 9칸 밖)', () => {
    for (const x of [A1, A2, B1, B2]) {
      const n = x.c.notices
      for (const g of [n.minimumDeparture, n.currentBooked!, n.remainingSeats!, n.hotelSummary, n.optionalNotice, n.shoppingNotice, n.childAgeBasis, ...x.c.days.flatMap((d) => [d.hotelGrade, d.hotelAddress])]) {
        expect(reasonOf(g)).not.toBe('RAW_HAS_VALUE_PARSED_EMPTY')
        expect(reasonOf(g)).not.toBe('RAW_NOT_STORED')
      }
    }
  })
})

const stay = (x: typeof A1, day: number) => {
  const s = x.c.days.find((d) => d.day === day)!.stay!
  return { city: v(s.city), country: v(s.country) }
}

describe('교원 r7 — 일차 머무는 도시(숙박 호텔 행 → 이동 도착 → 방문)', () => {
  it('ESP513 2일차: 아부다비 공항으로 이동은 거점 이동이라 도시가 아님 → 그날 방문한 두바이', () => {
    expect(stay(B2, 2)).toEqual({ city: '두바이', country: '아랍에미리트' })
  })
  it('ESP513 4일차: 포르투갈(나라명)이 아니라 이동 도착 도시 포르투', () => {
    expect(stay(B2, 4)).toEqual({ city: '포르투', country: '포르투갈' })
  })
  it('도시 칸에 나라명이 한 번도 나오지 않는다', () => {
    const countries = new Set(['포르투갈', '스페인', '베트남', '아랍에미리트'])
    for (const x of [A1, A2, B1, B2]) for (const d of x.c.days) expect(countries.has(v(d.stay!.city) ?? '')).toBe(false)
  })
  it('ESP513 일차별 전체', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((d) => stay(B2, d).city)).toEqual(['두바이', '두바이', '마드리드', '포르투', '파티마', '세비야', '그라나다', '그라나다', '바르셀로나', '바르셀로나'])
    expect(reasonOf(B2.c.days.find((d) => d.day === 11)!.stay!.city)).toBe('NOT_IN_RAW')
    expect(reasonOf(B2.c.days.find((d) => d.day === 12)!.stay!.city)).toBe('NOT_IN_RAW')
  })
  it('AVP023: 호텔 행 도시(하노이) · 이동 도착(하롱베이·하노이, "A > B로 이동"의 B), 귀국일은 NOT_IN_RAW', () => {
    expect([1, 2, 3, 4].map((d) => stay(A1, d).city)).toEqual(['하노이', '하롱베이', '하롱베이', '하노이'])
    expect(stay(A1, 1).country).toBe('베트남')
    expect(reasonOf(A1.c.days.find((d) => d.day === 5)!.stay!.city)).toBe('NOT_IN_RAW')
  })
  it('AVP170: 호텔 행 도시 호이안, 4일차는 방문 도시 다낭(2글자 도시)', () => {
    expect([1, 2, 3, 4].map((d) => stay(A2, d).city)).toEqual(['호이안', '호이안', '호이안', '다낭'])
  })
  it('ESP514: 이동 도착 도시(마드리드·포르투·파티마·세비야·그라나다·바르셀로나)', () => {
    expect([2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((d) => stay(B1, d).city)).toEqual(['마드리드', '포르투', '포르투', '파티마', '세비야', '그라나다', '그라나다', '바르셀로나', '바르셀로나', '바르셀로나'])
  })
})

describe('교원 r7 — 자유일 표시', () => {
  const free = (x: typeof A1) => x.c.days.filter((d) => d.freeDay!.isFree).map((d) => `${d.day}:${d.freeDay!.scope}`)
  it('AVP170: 2·3일차 오전 자유시간(일부), 나머지 아님', () => {
    expect(free(A2)).toEqual(['2:partial', '3:partial'])
  })
  it('ESP514: 4일차 포르투 자유시간·11일차 바르셀로나 자유시간(일부)', () => {
    expect(free(B1)).toEqual(['4:partial', '11:partial'])
  })
  it('AVP023·ESP513: 자유일 없음(자유식은 자유일정이 아님)', () => {
    expect(free(A1)).toEqual([])
    expect(free(B2)).toEqual([])
  })
})
