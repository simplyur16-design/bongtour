import { describe, expect, it } from 'vitest'
import { parseModetourContentFromStored } from './content'
import { modetourPlaceItems, parseModetourStoredToSpec, type ModetourStoredRow } from './parse'

const reasonOf = (x: unknown) => (x as { reason?: string }).reason
const valOf = (x: unknown) => (x as { value?: unknown }).value

describe('모두투어 내용 칸 — 저장분', () => {
  it("호텔: '예정 호텔(출발 전 확정)' 안내는 호텔명이 아니고, 이름 뒤 '(출발 전 확정)' 표기는 떼고 값으로 읽는다", () => {
    const r = parseModetourContentFromStored({
      code: 'X',
      idays2: [
        { day: 1, hotel: '예정 호텔(출발 전 확정)', b: null, l: '기내식', d: '기내식' },
        { day: 2, hotel: '발리 특급 아야나 세가라 리조트(출발 전 확정)', b: '리조트식', l: '불포함', d: '불포함' },
      ],
    })
    expect(reasonOf(r.days[0]!.hotelName)).toBe('NOT_IN_RAW')
    expect(valOf(r.days[1]!.hotelName)).toBe('발리 특급 아야나 세가라 리조트')
    expect(reasonOf(r.days[0]!.breakfast)).toBe('NOT_IN_RAW')
    expect(valOf(r.days[1]!.lunch)).toBe('불포함')
  })
  it('쇼핑 품목·장소는 shoppingStops(itemType·placeName)에서 읽는다', () => {
    const r = parseModetourContentFromStored({
      code: 'X',
      shopvisit: 1,
      ss: { shoppingVisitCount: 1, shoppingStops: JSON.stringify([{ itemType: '보석', placeName: '홍콩 보석' }]) },
    })
    expect(valOf(r.shopping.items)).toEqual(['보석'])
    expect(valOf(r.shopping.places)).toEqual(['홍콩 보석'])
  })
  it('선택관광 통화는 저장된 통화(API 칸)를 그대로 읽고, 문구와 다르면 표시', () => {
    const r = parseModetourContentFromStored({ code: 'X', optstruct: JSON.stringify([{ tourName: '나이트투어', adultPrice: 30, currency: 'USD', priceText: '성인 USD 30 / 아동 USD 30' }]), ss: { optionalTourCount: 1 } })
    expect(valOf(r.optionalTours.rows[0]!.currency)).toBe('USD')
    expect(r.optionalTours.rows[0]!.storedMismatch).toBeUndefined()
  })
})

const day = (n: number, over: Record<string, unknown>) => ({ day: n, title: '', description: '', routeText: '', ...over })
const row = (sch: unknown[]): ModetourStoredRow => ({ code: 'X', title: 't', duration: '4일', airline: null, countryKey: 'austria', sch: sch as never, idays: [], deps: [], ss: null })

describe('모두투어 일차 장소·자유일·머무는 도시', () => {
  it('안내 문구·공항·테마 줄은 방문지에서 빼고 이동 줄은 도시 줄로 둔다', () => {
    const sch = modetourPlaceItems([
      day(1, { supplierOriginal: { items: [{ name: '인천', text: null }, { name: '일정 한눈에 보기', text: null }, { name: '크리스마스 시즌', text: null }, { name: '비엔나', text: null }, { name: null, text: '비엔나로 이동 [약 2시간 소요]' }, { name: null, text: '체코 대표 아울렛 자유시간' }] } }),
    ] as never)!
    const names = sch[0]!.supplierOriginal!.items!.map((i) => i.name ?? `(${i.text})`)
    expect(names).toEqual(['비엔나', '(비엔나)'])
  })
  it("'전일 자유일정' 줄이 있으면 전일 자유, 마지막 날은 일정에 적힌 출발지에 머문다", () => {
    const p = parseModetourStoredToSpec(
      row([
        day(1, { title: '발리', supplierOriginal: { items: [{ name: '발리', text: null }] } }),
        day(2, { title: '발리', supplierOriginal: { items: [{ name: null, text: '발리선택관광 /전일 자유일정' }, { name: '발리', text: null }] } }),
        day(3, { title: '발리 출발 · 귀국', supplierOriginal: { items: [{ name: '인천', text: null }] } }),
      ]),
      '2026-12-07',
    )
    expect(p.days[1]!.free).toMatchObject({ isFree: true, scope: 'full' })
    expect(valOf(p.days[1]!.stay!.city)).toBe('발리')
    expect(valOf(p.days[2]!.stay!.city)).toBe('인천')
    expect(valOf(p.days[2]!.stay!.country)).toBe('대한민국')
  })
  it('도시 이름 그대로인 마지막 방문지가 머무는 도시(명소 사전 오매칭 방지)', () => {
    const p = parseModetourStoredToSpec(
      row([day(1, { title: '비엔나 · 쉔부른궁전', supplierOriginal: { items: [{ name: '비엔나', text: null }, { name: '쉔부른궁전', text: null }, { name: '부다페스트', text: null }] } })]),
      '2026-12-07',
    )
    expect(valOf(p.days[0]!.stay!.city)).toBe('부다페스트')
  })
})
