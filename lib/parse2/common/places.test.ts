import { describe, expect, it } from 'vitest'
import { extractDayPlaces, findDictLabelInName, routeTextToItems } from './places'
import { dayBodyFactCheck } from './stored'
import { val, hasValue, type Got } from './spec'

const S = { raw: 'db:Product.schedule', path: 'day1' }
const KR = val('austria', { raw: 'db:Product.countryKey' })
const run = (items: Array<{ name?: string | null; text?: string | null; label?: string | null }>, prevCity: string | null = null, countryKey: Got<string> = KR) => extractDayPlaces({ day: 3, items, prevCity, countryKey, S })
const v = (g: Got<string>) => (hasValue(g) ? g.value : `reason:${(g as { reason: string }).reason}`)
const row = (r: ReturnType<typeof run>) => r.places.map((p) => `${v(p.name)}|${v(p.city)}|${v(p.country)}`)

describe('일차 장소 — 일정 원문에서만', () => {
  it('라벨 있는 원문: 이동 줄 순서대로 방문지마다 그 시점 도시(빈 → 체스키)', () => {
    const r = run([
      { name: '체스키 부데요비치', label: '이동' },
      { name: '체스키 부데요비치 → 체스키 크룸로프', label: '이동' },
      { name: '체스키 크룸로프', label: '이동' },
      { name: "붉은 기와지붕의 유네스코 세계유산, '체스키크룸로프'", label: '관광' },
      { name: '체스키 크룸로프 → 잘츠부르크', label: '이동' },
      { name: '잘츠부르크', label: '이동' },
      { name: '음악의 도시, 잘츠부르크', label: '관광' },
      { name: '※ 잘츠부르크는 축제 또는 행사 등 현지 사정으로 숙박 도시가 변경될 수 있습니다.' },
    ])
    expect(row(r)).toEqual(['체스키크룸로프|체스키 크룸로프|czech', '잘츠부르크|잘츠부르크|austria'])
    expect(r.skippedNotices).toBe(1)
  })
  it('이름 안에 그날 도시가 있으면 그 도시, 도시가 하나면 그 도시', () => {
    const r = run([{ text: '오타루' }, { text: '오타루 - 삿포로' }, { text: '삿포로' }, { name: '오타루 운하(Otaru Canal)' }, { name: '홋카이도 시계탑' }], null, val('japan', { raw: 'x' }))
    expect(row(r)[0]).toBe('오타루 운하|오타루|japan')
    expect(v(r.places[1]!.city)).toContain('AMBIGUOUS_IN_RAW')
    const one = run([{ text: '하코다테' }, { name: '하코다테 로프웨이' }, { name: '하치만자카' }], null, val('japan', { raw: 'x' }))
    expect(row(one)).toEqual(['하코다테 로프웨이|하코다테|japan', '하치만자카|하코다테|japan'])
  })
  it('안내 카드는 방문지가 아니다', () => {
    const r = run([{ text: '코타키나발루' }, { name: '코타키나발루 에어아시아 이용안내' }, { name: '라오스 입국시 안내사항' }, { name: '괌/한국 입국 규정' }, { name: '가야 스트리트' }], null, val('malaysia', { raw: 'x' }))
    expect(row(r)).toEqual(['가야 스트리트|코타키나발루|malaysia'])
    expect(r.skippedNotices).toBe(3)
  })
  it('방문지 없는 이동일은 도시 줄의 도시가 장소, 한국 출발지만 있으면 그 공항', () => {
    expect(row(run([{ text: '인천' }, { text: '코타키나발루' }], null, val('malaysia', { raw: 'x' })))).toEqual(['인천|인천|korea', '코타키나발루|코타키나발루|malaysia'])
    expect(run([{ text: '인천' }]).kind).toBe('city_only')
  })
  it('이동 줄이 없는 날은 전날 도시, 명소 사전은 여러 도시 날의 애매를 푼다', () => {
    expect(row(run([{ name: '가나모리 아카렌가 창고' }], '하코다테', val('japan', { raw: 'x' })))).toEqual(['가나모리 아카렌가 창고|하코다테|japan'])
    expect(row(run([{ text: '리장 - 쿤밍' }, { name: '관도고진' }], null, val('china', { raw: 'x' })))).toEqual(['관도고진|쿤밍|china'])
  })
})

describe('롯데 대만·일본 일차 도시(2026-12-07 사전 보충)', () => {
  it('타이페이 표기도 타이베이와 같은 도시로 보고, 지우펀·단수이는 대만', () => {
    const tw = val('taiwan', { raw: 'x' })
    expect(row(run([{ text: '타이베이 - 지우펀' }, { name: '타이페이 101 전망대' }], null, tw))).toEqual(['타이페이 101 전망대|타이베이|taiwan'])
    expect(row(run([{ text: '단수이' }, { text: '스펀' }], null, val('japan', { raw: 'x' })))).toEqual(['단수이|단수이|taiwan', '스펀|스펀|taiwan'])
  })
  it('미사사·쿠라요시·다마즈쿠리는 일본(상품 나라 칸이 비어도 사전으로)', () => {
    const none = val('', { raw: 'x' })
    expect(row(run([{ text: '미사사' }, { text: '쿠라요시' }, { text: '다마즈쿠리' }], null, none))).toEqual(['미사사|미사사|japan', '쿠라요시|쿠라요시|japan', '다마즈쿠리|다마즈쿠리|japan'])
  })
})

describe('수집 때 저장한 방문지별 도시', () => {
  it('항목에 city 가 있으면 도시 줄이 여러 개여도 그 도시', () => {
    const r = run([{ text: '오타루' }, { text: '오타루 - 삿포로' }, { text: '삿포로' }, { name: '오타루 운하', city: '오타루' }, { name: '홋카이도 시계탑', city: '삿포로' }], null, val('japan', { raw: 'x' }))
    expect(row(r)).toEqual(['오타루 운하|오타루|japan', '홋카이도 시계탑|삿포로|japan'])
  })
})

describe('일차 설명(우리가 다시 쓴 글)은 원문 사실과 어긋나는지만 본다', () => {
  const raw = { names: ['쇤부른 궁전', '벨베데레 상궁'], cities: ['빈'], hotel: 'Hotel Imperial', meals: ['호텔식', '불포함', ''] }
  it('원문 장소·숙소·식사면 0건', () => {
    expect(dayBodyFactCheck('쇤부른 궁전과 벨베데레 상궁을 둘러봅니다. 숙소는 Hotel Imperial입니다. 식사는 호텔식입니다.', raw)).toEqual([])
  })
  it('다른 날 문장이 복사돼 원문에 없는 장소가 있으면 잡는다', () => {
    expect(dayBodyFactCheck('밴쿠버와 그랜빌 아일랜드를 둘러봅니다.', raw).length).toBe(2)
  })
})

describe('이름 안 사전 도시 — 부분 문자열 오류(2026-12-07 한진 150·하나 0026 점검)', () => {
  it('이름 속 비방문 지명·동음 지명은 도시로 읽지 않는다', () => {
    expect(findDictLabelInName('그랜빌 아일랜드')).toBeNull() // 나라 아일랜드가 아님
    expect(findDictLabelInName('네덜란드 광장')).not.toBe('네덜란드')
    expect(findDictLabelInName('산티아고 요새')).not.toBe('산티아고')
    expect(findDictLabelInName('옥스퍼드 크라이스트 처치 칼리지')).toBeNull() // 뉴질랜드 크라이스트처치 아님
    expect(findDictLabelInName('조지아 스톤 마운틴')).toBeNull() // 미국 조지아주
  })
  it('진짜 도시 이름은 그대로 찾는다', () => {
    expect(findDictLabelInName('하노이 시내 관광')).toBe('하노이')
    expect(findDictLabelInName('윈덤가든하노이')).toBe('하노이')
    expect(findDictLabelInName('그란 프리 쿠알라룸푸르')).toBe('쿠알라룸푸르')
  })
  it('명소만 적힌 일차: 이름이 가리키는 도시가 전날 도시 이어받기보다 먼저다(에펠탑→파리, 전날 로마여도)', () => {
    const r = run([{ name: '에펠탑 등정(2층) + 세느강 유람선' }, { name: '콩코드 광장' }], '로마', val('italy', { raw: 'db:Product.countryKey' }))
    expect(row(r)).toEqual(['에펠탑 등정 + 세느강 유람선|파리|france', '콩코드 광장|파리|france'])
  })
  it('이동 줄도 명소도 사전에도 없으면 전날 도시를 이어받는다(이어받음 표시 유지)', () => {
    const r = run([{ name: '알수없는 시장' }], '로마', val('italy', { raw: 'db:Product.countryKey' }))
    expect(row(r)).toEqual(['알수없는 시장|로마|italy'])
    const p = r.places[0]!
    expect(hasValue(p.city) && p.city.src.path).toMatch(/전날 도시 이어받음/)
  })
})

describe('routeText(저장된 도시·방문지 나열) 읽기', () => {
  it('" - "로 나눠 항목으로 만든다', () => {
    expect(routeTextToItems('프라하 - 체스키크룸로프', null).map((x) => x.name ?? x.text)).toEqual(['프라하', '체스키크룸로프'])
  })
  it('상품명·해시태그·숙박 없음 문구는 장소가 아니다', () => {
    const items = routeTextToItems('체코 일주 7일 #소그룹여행 #체코일주 #맞춤여행 체코', '체코 일주 7일 #소그룹여행 #체코일주 #맞춤여행')
    expect(items).toEqual([])
    expect(routeTextToItems('숙박 없음', null)).toEqual([])
    expect(routeTextToItems('※ 현지 사정에 따라 변경', null)).toEqual([])
  })
})
