import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { parseVerygoodContentFromText, pickHotelName, splitNumberedGroups, splitShoppingRow, storedOptionalJunk, verygoodFreeDay, type StoredOptRow } from './content'

type Fx = Record<string, { note: string; text: string; optstruct: StoredOptRow[]; ss: Record<string, unknown> }>
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, '__fixtures__/content-5.json'), 'utf8')) as Fx
const run = (code: string) => parseVerygoodContentFromText({ text: fx[code]!.text, optstruct: fx[code]!.optstruct, ss: fx[code]!.ss })
const v = (x: unknown) => (x as { value?: unknown }).value
const why = (x: unknown) => (x as { reason?: string }).reason

describe('참좋은 내용 파서 — 저장 원문(페이지 본문) 5샘플 발췌', () => {
  it('공급사 사진 주소가 fixture·결과 어디에도 없다', () => {
    for (const [code, f] of Object.entries(fx)) {
      expect(f.text).not.toMatch(/https?:\/\/|\.(?:jpg|jpeg|png|webp)/i)
      expect(JSON.stringify(run(code))).not.toMatch(/https?:\/\//)
    }
  })

  it('호텔 이름: 일정 줄의 「호텔 투숙 및 휴식」·이름 속 「호텔 OR 동급」에 속지 않는다', () => {
    expect(pickHotelName('호텔 이동 및 체크인 호텔 그랜드팔라조,헬스랜드,브라이튼 호텔 OR 동급[5성]')).toBe('그랜드팔라조,헬스랜드,브라이튼 호텔 OR 동급[5성]')
    expect(pickHotelName('호텔 온천욕 체험 (수영복 지참 필수) 호텔 투숙 및 휴 호텔 이도백하 금수학호텔 또는 동급호텔')).toBe('이도백하 금수학호텔 또는 동급호텔')
    expect(pickHotelName('호텔 JAL 시티 삿포로 나카지마 파크 or 뉴오타니인 호텔 (2인1실)')).toBe('JAL 시티 삿포로 나카지마 파크 or 뉴오타니인 호텔 (2인1실)')
    expect(pickHotelName('호텔 기내박')).toBe('기내박')
  })

  it('일차 식사: 조식·중식·석식을 각각 읽고 값에 공백·괄호·+ 가 있어도 자른다', () => {
    const r = run('APP9274-261118TW5')
    expect(r.days.map((d) => [v(d.breakfast), v(d.lunch), v(d.dinner)])).toEqual([
      ['불포함', '불포함', '기내식'],
      ['호텔식', '한식', '현지식+랭쎕'],
      ['호텔식', '무제한 삼겹살', '타이씨푸드드'],
      ['호텔식', '망고밥', '현지식'],
      ['기내식 불포함', '불포함', '불포함'],
    ])
    expect(v(run('JPP843-261119LJW').days[2]!.dinner)).toBe('호텔식(고급뷔페+노미호다이)')
  })

  it('호텔: 이름·성급([4성]/[5성])·미정 안내문은 호텔명이 아님·마지막 날 호텔 없음', () => {
    const a = run('APP9274-261118TW5')
    expect(v(a.days[0]!.hotelGrade)).toBe('4성')
    expect(v(a.days[1]!.hotelGrade)).toBe('5성')
    expect(why(a.days[4]!.hotelName)).toBe('NOT_IN_RAW')
    const e = run('EPP4119-261201EK')
    expect(why(e.days[1]!.hotelName)).toBe('NOT_IN_RAW') // '미정 (출발 1일 전 …)'
    expect(v(e.days[0]!.hotelName)).toBe('기내박')
    expect(e.days).toHaveLength(10)
    expect(e.days[9]!.day).toBe(10) // 10일차가 '0일차'로 잘리지 않음
  })

  it('자유일: APP1982 2·3·4일차 전일 자유, 자유 서류 안내·자유롭게·자유시간(관광 중)은 자유일이 아님', () => {
    const r = run('APP1982-2612037C35')
    expect(r.free.map((f) => f.scope)).toEqual([null, 'full', 'full', 'full', null])
    for (const code of ['APP9274-261118TW5', 'CPP255-270401', 'EPP4119-261201EK', 'JPP843-261119LJW'])
      expect(run(code).free.filter((f) => f.isFree)).toHaveLength(0)
    expect(verygoodFreeDay({ route: '프라하', body: '오전 관광 후 오후 자유일정' }).scope).toBe('partial')
    expect(verygoodFreeDay({ route: '방콕', body: '전일 자유일정' }).scope).toBe('full')
  })

  it('머무는 도시·나라: 경로 마지막 도시, 기내박·귀국 처리', () => {
    const r = run('APP1982-2612037C35')
    expect(r.stays.map((s) => v(s.city))).toEqual([undefined, '나트랑', '나트랑', '나트랑', '인천'])
    expect(v(r.stays[1]!.country)).toBeTruthy()
    const j = run('JPP843-261119LJW')
    expect(v(j.stays[0]!.city)).toBe('삿포로')
  })

  it('포함·불포함: 번호가 1로 돌아오는 곳부터 불포함, 숫자(2인1실·1억원)에 속지 않고, 1인실 금액은 가격표에서', () => {
    expect(splitNumberedGroups('1. 가 2. 호텔 2인 1실 3. 나 1. 다 2. 라')).toEqual([['가', '호텔 2인 1실', '나'], ['다', '라']])
    const r = run('CPP255-270401')
    expect(v(r.included)).toHaveLength(5)
    expect(v(r.excluded)).toEqual(['가이드/기사 경비 : 400위안/인(성인,아동 동일)', '개인비용 및 매너 팁'])
    expect(v(run('JPP843-261119LJW').excluded)).toHaveLength(3) // '3 유류할증료 변동'(마침표 없음)
    const amounts = ['APP1982-2612037C35', 'APP9274-261118TW5', 'CPP255-270401', 'EPP4119-261201EK', 'JPP843-261119LJW'].map((c) => (v(run(c).singleRoom.surcharge) as { amount: number }).amount)
    expect(amounts).toEqual([350000, 150000, 180000, 500000, 300000])
    expect(run('EPP4119-261201EK').singleRoom.includedWrongLines).toBe(0)
  })

  it('옛 코드 버그 1 — EPP4119 선택관광 통화: 원문 「80유로」 를 EUR 로 읽고 저장 「$」 불일치를 표시', () => {
    const r = run('EPP4119-261201EK')
    expect(v(r.optionalTours.count)).toBe(6)
    expect(r.optionalTours.rows.map((x) => v(x.adult))).toEqual([80, 80, 40, 50, 60, 100])
    expect(r.optionalTours.rows.every((x) => v(x.currency) === 'EUR')).toBe(true)
    expect(r.optionalTours.rows[0]!.name).toBe('블레드 섬 및 성')
    expect(r.optionalTours.rows[0]!.storedMismatch).toMatch(/저장 통화 '\$' ≠ 원문 '80유로'\(EUR\)/)
  })

  it('옛 코드 버그 2 — APP9274 쇼핑 안내가 선택관광으로 저장됨: 새 파서는 선택관광 0, 쇼핑 3회(라텍스·휴게소·보석)로 읽고 저장 오염 행을 가려낸다', () => {
    const r = run('APP9274-261118TW5')
    expect(r.optionalTours.rows).toHaveLength(0)
    expect(why(r.optionalTours.count)).toBe('NOT_IN_RAW')
    expect(v(r.shopping.count)).toBe(3)
    expect(v(r.shopping.items)).toEqual(['라텍스', '휴게소', '보석'])
    expect(v(r.shopping.places)).toEqual(['라텍스 샵', '휴게소', '보석샵'])
    expect(r.storedOptionalJunk).toEqual(['▶쇼핑센터(3회 방문) : 라텍스'])
    expect(storedOptionalJunk(fx['EPP4119-261201EK']!.optstruct)).toEqual([])
  })

  it('쇼핑: 장소가 모든 행에서 같으면 공통 끝말(이도백하 또는 연길), 행마다 다르면 나라, 한 행이면 일반어까지 떼어 읽는다', () => {
    const c = run('CPP255-270401')
    expect(v(c.shopping.items)).toEqual(['공진당 또는 동충화초', '보석 또는 차가버섯 또는 라텍스', '찻집 또는 농산품'])
    expect(v(c.shopping.places)).toEqual(['이도백하 또는 연길'])
    const e = run('EPP4119-261201EK')
    expect(v(e.shopping.count)).toBe(4)
    expect(v(e.shopping.items)).toEqual(['가이거,시계,기념품', '와인,비타민,기념품', '크리스탈,호박,가넷', '올리브,오일,비누,발사믹식초'])
    expect(v(e.shopping.places)).toEqual(['오스트리아', '헝가리', '체코', '크로아티아'])
    expect(splitShoppingRow('잡화 일본 시내현지 면세점')).toEqual({ item: '잡화', place: '일본 시내현지 면세점' })
    expect(why(run('APP1982-2612037C35').shopping.count)).toBe('NOT_IN_RAW')
  })

  it('선택관광: 「선택관광이 없습니다」·목록도 문구도 없는 경우는 값 없음(NOT_IN_RAW)', () => {
    expect(why(run('JPP843-261119LJW').optionalTours.count)).toBe('NOT_IN_RAW')
    expect(why(run('CPP255-270401').optionalTours.count)).toBe('NOT_IN_RAW')
  })

  it('안내 칸: 미팅·최소 출발 인원·인솔자·예약 안내·아동 기준·선택관광 안내를 페이지 문구에서 읽고, 없으면 NOT_IN_RAW(미파싱 사유 0)', () => {
    const n = (c: string) => run(c).notices
    expect(v(n('APP9274-261118TW5').meeting)).toBe('대구국제공항 2층 미팅 카운터 (19시00분) · 여정 표기: 대구공항 2층 미팅테이블 참좋은여행')
    expect(v(n('CPP255-270401').meeting)).toMatch(/^인천국제공항 제 2터미널 3층 1번 출입구 17-18번 카운터 \(06:00\)/)
    expect(v(n('EPP4119-261201EK').meeting)).toBe('인천국제공항 제1터미널(T1) 3층 N카운터 14번 출입구 앞 (20:00)')
    expect(v(n('JPP843-261119LJW').meeting)).toBe('부산 김해국제공항 2층 5번 GATE 앞 (출발 2시간전)')
    expect(why(n('APP1982-2612037C35').meeting)).toBe('NOT_IN_RAW') // 자유여행: 「공항 미팅 없습니다」
    expect(['APP1982-2612037C35', 'APP9274-261118TW5', 'CPP255-270401', 'EPP4119-261201EK', 'JPP843-261119LJW'].map((c) => v(n(c).minimumDeparture))).toEqual([undefined, '최소 2명', undefined, '최소 20명 (최대 45명)', undefined])
    expect(v(n('CPP255-270401').guideLeader)).toMatch(/인솔자는 동반하지 않습니다$/)
    expect(v(n('EPP4119-261201EK').guideLeader)).toBe('인솔자 전 일정 (인천공항 출국 ~ 귀국 시까지) 동행')
    expect(v(n('JPP843-261119LJW').guideLeader)).toBe('가이드 동행 (*10명 이상 출발 조건)')
    expect(v(n('JPP843-261119LJW').childAgeBasis)).toMatch(/^아동요금 기준 .*6세미만 성인요금의 90% 적용됩니다/)
    expect(v(n('APP9274-261118TW5').reservationNotice)).toMatch(/^예약 시 주의사항 \*최소출발 인원은 2명/)
    expect(v(n('APP9274-261118TW5').reservationNotice)).not.toMatch(/선택관광 안내/)
    expect(v(n('APP1982-2612037C35').mustKnow)).toBe(1)
    expect(v(n('EPP4119-261201EK').highlight)).toMatch(/^1\. 유럽 전문 인솔자 전 일정/)
    expect(v(n('APP9274-261118TW5').shoppingNotice)).toMatch(/^▶쇼핑센터\(3회 방문\)/)
    for (const c of Object.keys(fx)) {
      expect(v(n(c).optionalNotice), c).toMatch(/선택관광 참여여부는 자유롭게/)
      for (const [k, g] of Object.entries(n(c))) expect(['RAW_HAS_VALUE_PARSED_EMPTY', 'AMBIGUOUS_IN_RAW', 'RAW_NOT_STORED'], `${c}.${k}`).not.toContain(why(g))
    }
  })

  it('머무는 도시·나라: EPP4119 크란·오토차츠·그라츠도 나라가 값(사전 보충 3줄)', () => {
    const st = run('EPP4119-261201EK').stays
    expect(st.map((x) => v(x.city))).toEqual([undefined, '프라하', '체스키부데요비치', '크란', '오토차츠', '그라츠', '비엔나', '부다페스트', undefined, '인천'])
    expect([3, 4, 5].map((i) => v(st[i]!.country))).toEqual(['슬로베니아', '크로아티아', '오스트리아'])
  })
})

