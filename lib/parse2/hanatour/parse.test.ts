import { reasonOf } from '@/lib/parse2/common/spec'
import { describe, expect, it } from 'vitest'
import stored from '@/lib/parse2/hanatour/__fixtures__/stored-8.json'
import { judgeParse2Product } from '@/lib/parse2/common/check'
import { isComposedScheduleBody } from '@/lib/parse2/common/stored'
import {
  hanatourCodeDepartureDate,
  parseHanatourPriceRowsText,
  parseHanatourStoredToSpec,
  type HanatourStoredRow,
} from '@/lib/parse2/hanatour/parse'
import { buildHanatourFlightStructuredFromFactLegs, hanatourProdInfoToFactFlightLegs } from '@/lib/register-facts/hanatour-register-fact-flights'

const TODAY = '2026-12-07'
const rows = stored as unknown as HanatourStoredRow[]
const byCode = Object.fromEntries(rows.map((r) => [r.code, r]))
const st = (code: string) => judgeParse2Product(parseHanatourStoredToSpec(byCode[code]!, TODAY), TODAY)

describe('parse2 하나투어 저장분 → 공통 규격', () => {
  it('AYP295270103AKM: 다섯 칸 ok, 항공 키 = 상품코드 출발일, 원문 줄 아동·유아가', () => {
    const p = parseHanatourStoredToSpec(byCode.AYP295270103AKM!, TODAY)
    expect(Object.values(judgeParse2Product(p, TODAY)).every((x) => x.status === 'ok')).toBe(true)
    expect(Object.keys(p.flights)).toEqual(['2027-01-03'])
    const f = p.flights['2027-01-03']!
    expect('value' in f.out && f.out.value.flightNo).toMatchObject({ value: 'AK1624' })
    expect('value' in f.back && f.back.value.flightNo).toMatchObject({ value: 'AK1623' })
    const d = p.departures.find((x) => x.date === '2026-11-20')!
    expect(d.child).toMatchObject({ value: 519300, src: { raw: 'db:rawMeta.structuredSignals.priceTableRawText' } })
    expect(d.infant).toMatchObject({ value: 150000 })
    expect(p.extra.flightDateMatchesCode).toBe(true)
  })

  it('APX721…(코드 3번째 X=현지투어): 항공 빈칸이 아니라 LOCAL_DEPARTURE', () => {
    expect(st('APX72126120200B').flights).toMatchObject({ status: 'reason', code: 'LOCAL_DEPARTURE' })
  })

  it('JTP159…: flightStructured 없음 → RAW_NOT_STORED, 지난 출발일만 → NO_FUTURE_DEPARTURE, 원문 아동 0원은 NOT_IN_RAW', () => {
    const p = parseHanatourStoredToSpec(byCode.JTP15926120300M!, TODAY)
    const v = judgeParse2Product(p, TODAY)
    expect(v.flights).toMatchObject({ status: 'reason', code: 'RAW_NOT_STORED' })
    expect(v.departures).toMatchObject({ status: 'reason', code: 'NO_FUTURE_DEPARTURE' })
    expect(p.departures[0]!.child).toMatchObject({ reason: 'NOT_IN_RAW', detail: '원문 아동 0원' })
  })

  it('AKP616…(철원 당일, travelScope=overseas 로 잘못 저장): 공통 국내 판정으로 NOT_TARGET_DOMESTIC', () => {
    expect(st('AKP616261212003').target).toMatchObject({ status: 'reason', code: 'NOT_TARGET_DOMESTIC' })
  })

  it('ARP201…: 원문 줄 아동 899,000(DB 는 유아가 150,000) — 원문 값, 원문 줄 없는 날짜의 아동=유아는 AMBIGUOUS_IN_RAW', () => {
    const p = parseHanatourStoredToSpec(byCode.ARP201261225TWA!, TODAY)
    expect(p.departures.find((d) => d.date === '2026-12-24')!.child).toMatchObject({ value: 899000 })
    expect(p.departures.find((d) => d.date === '2027-02-07')!.child).toMatchObject({ reason: 'AMBIGUOUS_IN_RAW' })
    expect(p.extra.price.childMismatch).toBeGreaterThan(0)
  })

  it('JTP135…(2030 성인 전용): 원문 줄의 아동·유아는 원문 값 그대로(대입 아님)', () => {
    const p = parseHanatourStoredToSpec(byCode.JTP135261213ZER!, TODAY)
    expect(p.extra.adultOnly2030).toBe(true)
    expect(p.departures[0]!.child).toMatchObject({ value: 599900 })
    expect(p.departures[0]!.infant).toMatchObject({ value: 45450 })
  })

  it('모든 칸이 값 또는 사유(fail 0)', () => {
    for (const row of rows) for (const x of Object.values(st(row.code))) expect(['ok', 'reason']).toContain(x.status)
  })

  it('원문 줄 해석(register-facts-to-paste-text.ts:79-95 의 역): 빠진 칸은 null', () => {
    const r = parseHanatourPriceRowsText('출발일 가격\n2026-12-01 성인 250,000원 아동 250,000원 유아 100,000원\n2026-12-02 성인 1,000원 상태 예약가능 잔여 3석 최소 2명 항공 제주항공')
    expect(r).toEqual([
      { date: '2026-12-01', adult: 250000, child: 250000, infant: 100000, status: null, seats: null, minPax: null, carrier: null },
      { date: '2026-12-02', adult: 1000, child: null, infant: null, status: '예약가능', seats: 3, minPax: 2, carrier: '제주항공' },
    ])
    expect(hanatourCodeDepartureDate('AYP295270103AKM')).toBe('2027-01-03')
    expect(hanatourCodeDepartureDate('JKB130270103TWS')).toBe('2027-01-03')
  })

  it('등록 마무리 합성문은 본문 원문이 아님(register-schedule-day-summary-finalize.ts 틀 문장)', () => {
    expect(isComposedScheduleBody('고석정과 노동당사를 둘러봅니다. 이어서 한탄강 물윗길, 철원역사문화공원도 방문합니다. 식사는 중식 개별중식입니다.')).toBe(true)
    expect(isComposedScheduleBody('가야스트리트 내 카페를 둘러봅니다. 숙소는 The Magellan Sutera Resort입니다.')).toBe(true)
    expect(isComposedScheduleBody('현지에 도착한 뒤 도심을 걸으며 일정 리듬을 맞추는 첫날입니다.')).toBe(false)
  })

  // 이식: lib/register-facts/hanatour-register-fact-flights.test.ts 'pkgAirSeqList → fact legs → flightStructured with both flightNos'
  it('이식(fact-flights): pkgAirSeqList 로 만든 flightStructured 를 새 파서가 그대로 가는편 7C2501·오는편 7C2502 로 낸다', () => {
    const prodInfo = {
      depDay: '20260805',
      pkgAirSeqList: [
        { segSeq: '1', airlCd: '7C', airlNm: '제주항공', flgtNm: '2501', depHm: '0830', arrHm: '1155', depAptCd: 'ICN', depAptNm: '인천 국제공항', arrAptCd: 'CEB', arrAptNm: '세부 막탄 국제공항', depBassFlxbDt: '0', arrBassFlxbDt: '0' },
        { segSeq: '2', airlCd: '7C', airlNm: '제주항공', flgtNm: '2502', depHm: '1255', arrHm: '1820', depAptCd: 'CEB', depAptNm: '세부 막탄 국제공항', arrAptCd: 'ICN', arrAptNm: '인천 국제공항', depBassFlxbDt: '4', arrBassFlxbDt: '4' },
      ],
    }
    const fs = buildHanatourFlightStructuredFromFactLegs(hanatourProdInfoToFactFlightLegs(prodInfo))
    const base = byCode.AYP295270103AKM!
    const p = parseHanatourStoredToSpec({ ...base, code: 'APP000260805AAA', ss: { ...base.ss, flightStructured: fs as never, flightManualCorrection: null, routeRaw: null } }, TODAY)
    const f = Object.values(p.flights)[0]!
    expect('value' in f.out && f.out.value.flightNo).toMatchObject({ value: '7C2501' })
    expect('value' in f.back && f.back.value.flightNo).toMatchObject({ value: '7C2502' })
    expect(p.extra.flightDateMatchesCode).toBe(true)
  })

  it('원문(routeRaw)에 편명이 있는데 구간이 비면 RAW_HAS_VALUE_PARSED_EMPTY(fail)', () => {
    const base = byCode.AYP295270103AKM!
    const fs = { ...(base.ss!.flightStructured as object), inbound: { flightNo: null, departureTime: null, departureAirport: null } }
    const p = parseHanatourStoredToSpec({ ...base, ss: { ...base.ss, flightStructured: fs as never, flightManualCorrection: null } }, TODAY)
    expect(judgeParse2Product(p, TODAY).flights).toMatchObject({ status: 'fail', code: 'RAW_HAS_VALUE_PARSED_EMPTY' })
  })
})

describe('parse2 공통 저장분 — 12-07 전수·라이브 1상품 대조로 고친 규칙', () => {
  it('경로형 일차 제목이 원문 items 에 없는 토큰을 가지면 AMBIGUOUS_IN_RAW (HCZ112270419ACZ 8일차: 1일차 밴쿠버 일정 복사)', async () => {
    const { storedDaysToSpec } = await import('@/lib/parse2/common/stored')
    const days = storedDaysToSpec(
      [
        { day: 1, title: '밴쿠버 - 스탠리 공원', supplierOriginal: { items: [{ text: '인천' }, { text: '밴쿠버' }, { name: '스탠리 공원' }] } },
        { day: 8, title: '밴쿠버 - 스탠리 공원 - 개스타운', supplierOriginal: { items: [{ text: '캘거리' }, { text: '밴쿠버' }] } },
        { day: 9, title: '장가계 출발 · 귀국', supplierOriginal: { items: [{ text: '인천' }] } },
      ],
      [],
      'canada',
      { titleVsItems: true },
    )
    expect(days[0]!.title).toMatchObject({ value: '밴쿠버 - 스탠리 공원' })
    expect(reasonOf(days[1]!.title)).toBe('AMBIGUOUS_IN_RAW')
    expect(days[2]!.title).toMatchObject({ value: '장가계 출발 · 귀국' })
  })

  it("식사 칸이 '조식' 이름뿐이면 포함·불포함 미저장 → RAW_NOT_STORED (라이브 원문 '조식 불포함')", async () => {
    const { storedDaysToSpec } = await import('@/lib/parse2/common/stored')
    const [d] = storedDaysToSpec([{ day: 8, breakfastText: '조식' }], [], 'canada')
    expect(reasonOf(d!.meals)).toBe('RAW_NOT_STORED')
    const [e] = storedDaysToSpec([{ day: 2, breakfastText: '로키마운티니어 특급 요리' }], [], 'canada')
    expect(e!.meals).toMatchObject({ value: { breakfast: '로키마운티니어 특급 요리' } })
  })

  it('구간 편명이 비면 같은 구간 원문 줄의 편명, 날짜 요일 괄호는 뗌 (AVP241260605VNB)', async () => {
    const { storedFlightsToSpec } = await import('@/lib/parse2/common/stored')
    const f = storedFlightsToSpec(
      {
        outbound: { flightNo: null, departureDate: '2026-06-05 (금)', departureTime: '10:35', arrivalDate: '2026-06-05 (금)', arrivalTime: '18:40' },
        inbound: { flightNo: 'VN0416', departureDate: '2026-06-09 (화)', departureTime: '23:35' },
        debug: { selectedOutRaw: '출발 : 2026.06.05(금) 10:35 2026.06.05(금) 18:40 VN0409총 10시간 05분 소요(경유 1회)' },
      },
      null,
      ['VN0409 인천 국제공항 → 떤선녓 국제공항 / VN0836 씨엠립 앙코르 국제공항 → 노이바이 국제공항'],
      '베트남항공',
    )
    const out = (f.out as { value: { flightNo: unknown; depAt: unknown } }).value
    expect(out.flightNo).toMatchObject({ value: 'VN0409' })
    expect(out.depAt).toMatchObject({ value: '2026-06-05 10:35' })
  })
})
