import { describe, expect, it } from 'vitest'
import cases from '@/lib/parse2/hanjintour/__fixtures__/geo-cases-1207.json'
import { hasValue } from '@/lib/parse2/common/spec'
import { judgeParse2Geo, toCountryKey } from '@/lib/parse2/common/geo'
import { parseStoredGeoOnly, type StoredGeoRow } from '@/lib/parse2/common/stored-geo'
import { parseHanjintourStoredToSpec, type HanjintourStoredRow } from '@/lib/parse2/hanjintour/parse'

const TODAY = '2026-12-07'
const byCode = Object.fromEntries((cases as unknown as HanjintourStoredRow[]).map((r) => [r.code, r]))
const labels = (p: ReturnType<typeof parseHanjintourStoredToSpec>) => {
  const c = p.geo!.countries
  return hasValue(c) ? c.value.map((x) => x.label) : []
}

describe('parse2 상품 단위 지역 출력 — 한진 실제 저장분', () => {
  it('KW41B71 영국 일주: 영국만(옛 오답: 뉴질랜드 — 크라이스트처치 부분 일치)', () => {
    const p = parseHanjintourStoredToSpec(byCode.KW41B71!, TODAY)
    expect(labels(p)).toEqual(['영국'])
    expect(p.geo!.overseas).toMatchObject({ value: true })
    expect(p.geo!.destination).toMatchObject({ value: '영국' })
  })
  it('KW32559 퀘벡 크루즈: 캐나다·미국, 호주(노바스코샤 시드니 동명 도시)는 세지 않고 이유를 남긴다', () => {
    const p = parseHanjintourStoredToSpec(byCode.KW32559!, TODAY)
    expect(labels(p).sort()).toEqual(['미국', '캐나다'])
    expect(p.geo!.notCounted.some((n) => /시드니/.test(n.value))).toBe(true)
  })
  it('KW36254 미남부: 미국만(옛 오답: 조지아 나라 — 조지아주 스톤마운틴)', () => {
    const p = parseHanjintourStoredToSpec(byCode.KW36254!, TODAY)
    expect(labels(p)).toEqual(['미국'])
  })
  it('KWCSA0007 남미: 첫날·마지막날 로스앤젤레스 항공 일차는 방문 나라가 아니다', () => {
    const p = parseHanjintourStoredToSpec(byCode.KWCSA0007!, TODAY)
    expect(labels(p).sort()).toEqual(['볼리비아', '브라질', '아르헨티나', '페루'])
    expect(p.geo!.notCounted.some((n) => /로스앤젤레스/.test(n.value))).toBe(true)
  })
  it('KWCAU0003 조지아/아르메니아/아제르바이잔: 3국 모두(도시 줄 없이 방문지만 적힌 일차 포함)', () => {
    const p = parseHanjintourStoredToSpec(byCode.KWCAU0003!, TODAY)
    expect(labels(p).sort()).toEqual(['아르메니아', '아제르바이잔', '조지아'])
  })
  it('KWNEU0025 북대서양 크루즈: 도시 줄 없는 1일차 뉴욕 명소로 미국, 시드니(호주)는 제외', () => {
    const p = parseHanjintourStoredToSpec(byCode.KWNEU0025!, TODAY)
    expect(labels(p).sort()).toEqual(['미국', '아이슬란드', '캐나다'])
  })
  it('KWWEU0046 이탈리아/스위스: 체르마트는 앞 일차 도시(베로나)가 아니라 스위스', () => {
    const p = parseHanjintourStoredToSpec(byCode.KWWEU0046!, TODAY)
    expect(labels(p).sort()).toEqual(['스위스', '이탈리아'])
  })
  it('listingKind·출발공항은 기존 규칙 그대로(값 travel, 일차1 도시줄에 한국 출발지가 없으면 사유)', () => {
    const p = parseHanjintourStoredToSpec(byCode.KWWEU0046!, TODAY)
    expect(p.geo!.listingKind).toMatchObject({ value: 'travel' })
    const v = judgeParse2Geo(p)
    expect(v.overseas.status).toBe('ok')
    expect(v.countries.status).toBe('ok')
    expect(v.destination.status).toBe('ok')
  })
})

const base: StoredGeoRow = { code: 'T1', title: '테스트 상품', originSource: 'hanatour', sch: [] }
const day = (n: number, routeText: string, extra: Record<string, unknown> = {}) => ({ day: n, title: routeText, routeText, description: '', ...extra })

describe('parseStoredGeoOnly — 나라·목적지·출발공항 규칙', () => {
  it('나라가 아닌 이름(미국 동부·중앙아시아·아프리카 · 모리셔스)은 나라로 나오지 않는다', () => {
    for (const bad of ['미국 동부', '중앙아시아', '아프리카 · 모리셔스', '북유럽 · 발트']) expect(toCountryKey(bad)).toBeNull()
    expect(toCountryKey('일본')).toBe('japan')
    expect(toCountryKey('japan')).toBe('japan')
  })
  it('상품 DB 나라 칸(countryKey)은 근거가 아니다: 일정에 사전 도시가 없으면 나라는 빈 값+사유(추측 금지)', () => {
    const x = parseStoredGeoOnly({ ...base, countryKey: 'france', sch: [day(1, '에르미타주'), day(2, '알수없는곳')] })
    expect(x.geo.countries).toMatchObject({ reason: 'NOT_IN_RAW' })
    expect(x.geo.overseas).toMatchObject({ reason: 'NOT_IN_RAW' })
    expect(x.geo.destination).toMatchObject({ reason: 'NOT_IN_RAW' })
  })
  it('여러 나라: 등장 일차가 많은 나라가 먼저, 목적지는 나라를 · 로 이은 값, 대표 나라는 첫 항목', () => {
    const x = parseStoredGeoOnly({ ...base, sch: [day(1, '인천 - 파리'), day(2, '파리'), day(3, '파리'), day(4, '루체른'), day(5, '인천')] })
    const c = x.geo.countries
    expect(hasValue(c) && c.value.map((v) => v.key)).toEqual(['france', 'switzerland'])
    expect(x.geo.destination).toMatchObject({ value: '프랑스 · 스위스' })
    expect(x.geo.primaryDestination).toMatchObject({ value: '프랑스' })
  })
  it('한국 출발지(인천)는 나라로 세지 않는다', () => {
    const x = parseStoredGeoOnly({ ...base, sch: [day(1, '인천 - 다낭'), day(2, '다낭'), day(3, '호이안')] })
    const c = x.geo.countries
    expect(hasValue(c) && c.value.map((v) => v.key)).toEqual(['vietnam'])
  })
  it('다른 나라가 잡힌 상품에서 두바이 이름뿐인 나라는 경유지로 보고 세지 않는다', () => {
    const x = parseStoredGeoOnly({ ...base, sch: [day(1, '인천 - 두바이'), day(2, '두바이 - 튀니스'), day(3, '튀니스'), day(4, '수스'), day(5, '튀니스'), day(6, '두바이')] })
    const c = x.geo.countries
    expect(hasValue(c) && c.value.map((v) => v.key)).toEqual(['tunisia'])
  })
  it('listingKind: 중간 일차가 모두 자유시간이면 air_hotel_free, 구체 일정이 있으면 travel(기존 inferProductKindFromOriginalItinerary)', () => {
    const free = parseStoredGeoOnly({ ...base, sch: [day(1, '인천 - 후쿠오카'), day(2, '전일 자유일정'), day(3, '전일 자유일정'), day(4, '인천')] })
    expect(free.geo.listingKind).toMatchObject({ value: 'air_hotel_free' })
    const pkg = parseStoredGeoOnly({ ...base, sch: [day(1, '인천 - 후쿠오카'), day(2, '유후인 - 벳푸', { description: '유후인 긴린코 호수를 둘러봅니다' }), day(3, '후쿠오카', { description: '캐널시티 관광' }), day(4, '인천')] })
    expect(pkg.geo.listingKind).toMatchObject({ value: 'travel' })
  })
  it('일정 일차가 저장돼 있지 않으면 listingKind 는 빈 값+사유', () => {
    const x = parseStoredGeoOnly({ ...base, sch: [] })
    expect(x.geo.listingKind).toMatchObject({ reason: 'NOT_IN_RAW' })
  })
  it('출발공항: 제목에 부산 출발 표기가 있으면 busan, 일차1 도시 줄 인천이면 incheon, 둘 다 없으면 빈 값+사유', () => {
    const busan = parseStoredGeoOnly({ ...base, title: '[부산출발] 후쿠오카 4일', sch: [day(1, '후쿠오카'), day(2, '후쿠오카'), day(3, '후쿠오카'), day(4, '후쿠오카')] })
    expect(busan.geo.departureAirport).toMatchObject({ value: { airport: 'busan' } })
    const inc = parseStoredGeoOnly({ ...base, sch: [day(1, '인천 - 후쿠오카'), day(2, '후쿠오카'), day(3, '후쿠오카'), day(4, '후쿠오카')] })
    expect(inc.geo.departureAirport).toMatchObject({ value: { airport: 'incheon' } })
    const none = parseStoredGeoOnly({ ...base, sch: [day(1, '후쿠오카'), day(2, '후쿠오카'), day(3, '후쿠오카'), day(4, '후쿠오카')] })
    expect(none.geo.departureAirport).toMatchObject({ reason: 'NOT_IN_RAW' })
  })
  it('출발공항: 저장 항공 구조의 가는편 출발공항이 인천이면 incheon(기존 규칙은 인천을 태그 없음으로 둬 라벨이 비는 것을 보완), 부산이면 busan 태그', () => {
    const sch = [day(1, '후쿠오카'), day(2, '후쿠오카'), day(3, '후쿠오카'), day(4, '후쿠오카')]
    const inc = parseStoredGeoOnly({ ...base, sch, ss: { flightStructured: { outbound: { departureAirport: '인천국제공항 출발' } } } })
    expect(inc.geo.departureAirport).toMatchObject({ value: { airport: 'incheon', localDepartureTag: [] } })
    const bs = parseStoredGeoOnly({ ...base, sch, ss: { flightStructured: { outbound: { departureAirport: '김해 국제공항' } } } })
    expect(bs.geo.departureAirport).toMatchObject({ value: { airport: 'busan', localDepartureTag: ['busan'] } })
  })
  it('출발공항: 1일차 첫 방문지가 한국 공항 집결 표기면 그 공항', () => {
    const x = parseStoredGeoOnly({ ...base, sch: [day(1, '인천 국제공항 2터미널 피켓 앞 가이드'), day(2, '교토'), day(3, '교토'), day(4, '오사카')] })
    expect(x.geo.departureAirport).toMatchObject({ value: { airport: 'incheon' } })
  })
})
