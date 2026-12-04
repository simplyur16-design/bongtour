import { describe, expect, it } from 'vitest'
import {
  ICN_TERMINAL_NEEDS_CHECK_LABEL,
  ICN_TERMINAL_TABLE,
  findIcnAirline,
  isIcnCodeshareAirlineLabel,
  kstTodayYmd,
  resolveIcnTerminal,
  shouldSuppressIcnTerminalGuide,
  stripUnverifiedIcnCheckinZoneText,
  summarizeIcnTerminals,
  titleIndicatesGimpoDeparture,
  toKstYmd,
} from '@/lib/icn-terminal'

function term(name: string | null, date?: string | Date | null, iata?: string | null) {
  const r = resolveIcnTerminal({ name, iata, date })
  return r.status === 'confirmed' ? r.terminal : r.status
}

describe('icn-terminal — 공식 취항정보(2026-12-04) 배정', () => {
  it('공사 표: T2 14곳·T1 71곳, 중복 IATA 없음', () => {
    const today = '2026-12-04'
    const t2 = ICN_TERMINAL_TABLE.filter((r) => resolveIcnTerminal({ iata: r.iata, date: today }).terminal === 'T2')
    const t1 = ICN_TERMINAL_TABLE.filter((r) => resolveIcnTerminal({ iata: r.iata, date: today }).terminal === 'T1')
    expect(t2.map((r) => r.iata).sort()).toEqual(
      ['AF', 'AM', 'BX', 'CI', 'DL', 'GA', 'KE', 'KL', 'LJ', 'MF', 'OZ', 'RS', 'SK', 'VS'].sort()
    )
    expect(t1).toHaveLength(71)
    expect(new Set(ICN_TERMINAL_TABLE.map((r) => r.iata)).size).toBe(ICN_TERMINAL_TABLE.length)
  })

  it('별칭이 서로 다른 항공사로 겹치지 않는다', () => {
    const seen = new Map<string, string>()
    for (const r of ICN_TERMINAL_TABLE) {
      for (const n of [r.nameKo, r.officialName, ...r.aliases]) {
        const k = n.toLowerCase().replace(/[^0-9a-z\uAC00-\uD7A3]/g, '')
        if (!k) continue
        const prev = seen.get(k)
        expect(prev === undefined || prev === r.iata, `${n}: ${prev} vs ${r.iata}`).toBe(true)
        seen.set(k, r.iata)
      }
    }
  })

  it('국내 항공사: T2 = 대한·아시아나·진에어·에어부산·에어서울, T1 = 제주·이스타·트리니티·에어프레미아·에어로케이·파라타', () => {
    const d = '2026-12-04'
    for (const n of ['대한항공', '아시아나항공', '진에어', '에어부산', '에어서울']) expect(term(n, d)).toBe('T2')
    for (const n of ['제주항공', '이스타항공', '트리니티항공', '에어프레미아', '에어로케이', '파라타항공']) {
      expect(term(n, d)).toBe('T1')
    }
  })

  it('DB에서 실제로 보이는 표기 변형을 같은 항공사로 읽는다', () => {
    const d = '2026-12-04'
    expect(term('트리니티항공(구)티웨이항공', d)).toBe('T1')
    expect(term('티웨이항공', d)).toBe('T1')
    expect(term('제주에어', d)).toBe('T1')
    expect(term('파라타 항공', d)).toBe('T1')
    expect(term('에어로케이 항공', d)).toBe('T1')
    expect(term('에미레이트 항공', d)).toBe('T1')
    expect(term('터키 항공', d)).toBe('T1')
    expect(term('스칸디나비아항공', d)).toBe('T2')
    expect(term('스칸디나비아 항공', d)).toBe('T2')
    expect(term('에어프랑스', d)).toBe('T2')
    expect(term('KLM', d)).toBe('T2')
    expect(term('가루다항공', d)).toBe('T2')
    expect(term('중국하문항공', d)).toBe('T2')
    expect(term('LOT폴란드 항공', d)).toBe('T1')
  })

  it('IATA 코드만 와도 판정한다(carrierName 에 KE/OZ/7C 가 들어온 경우 포함)', () => {
    expect(term(null, '2026-12-04', 'KE')).toBe('T2')
    expect(term('OZ', '2026-12-04')).toBe('T2')
    expect(term('7C', '2026-12-04')).toBe('T1')
    expect(term('tw', '2026-12-04')).toBe('T1')
  })

  it('트리니티항공(구)티웨이항공 처럼 이전 상호 괄호는 공동운항이 아니다', () => {
    expect(isIcnCodeshareAirlineLabel('트리니티항공(구)티웨이항공')).toBe(false)
    expect(term('트리니티항공(구)티웨이항공', '2026-12-04')).toBe('T1')
  })
})

describe('icn-terminal — 날짜 경계', () => {
  it('아시아나: 2026-01-13 T1, 2026-01-14 T2 (00:00 KST 경계)', () => {
    expect(term('아시아나항공', '2026-01-13')).toBe('T1')
    expect(term('아시아나항공', '2026-01-14')).toBe('T2')
    expect(term('OZ', '2026-12-16')).toBe('T2')
    expect(term('OZ', '2026-12-17')).toBe('T2') // 대한항공 편명 통합 후에도 T2
  })

  it('에어서울 2025-09-08 T1 → 09-09 T2, 에어부산 2025-07-28 T1 → 07-29 T2, 진에어 2023-06-30 T1 → 07-01 T2', () => {
    expect(term('에어서울', '2025-09-08')).toBe('T1')
    expect(term('에어서울', '2025-09-09')).toBe('T2')
    expect(term('에어부산', '2025-07-28')).toBe('T1')
    expect(term('에어부산', '2025-07-29')).toBe('T2')
    expect(term('진에어', '2023-06-30')).toBe('T1')
    expect(term('진에어', '2023-07-01')).toBe('T2')
  })

  it('T2 개장(2018-01-18)·2차 이전(2018-10-28)', () => {
    expect(term('대한항공', '2018-01-17')).toBe('T1')
    expect(term('대한항공', '2018-01-18')).toBe('T2')
    expect(term('중화항공', '2018-10-27')).toBe('T1')
    expect(term('중화항공', '2018-10-28')).toBe('T2')
  })

  it('신규 취항 전 날짜는 추측하지 않는다(SK 2025-09-13, VS 2026-03-29)', () => {
    expect(term('스칸디나비아항공', '2025-09-12')).toBe('needs_check')
    expect(term('스칸디나비아항공', '2025-09-13')).toBe('T2')
    expect(term('버진 애틀랜틱', '2026-03-28')).toBe('needs_check')
    expect(term('버진 애틀랜틱', '2026-03-29')).toBe('T2')
  })

  it('Date 입력은 한국시간 날짜로 본다 (UTC 2026-01-13T15:00Z = KST 01-14 00:00)', () => {
    expect(toKstYmd(new Date('2026-01-13T14:59:59Z'))).toBe('2026-01-13')
    expect(toKstYmd(new Date('2026-01-13T15:00:00Z'))).toBe('2026-01-14')
    expect(term('아시아나항공', new Date('2026-01-13T14:59:59Z'))).toBe('T1')
    expect(term('아시아나항공', new Date('2026-01-13T15:00:00Z'))).toBe('T2')
  })

  it('date 생략·해석 불가는 오늘(KST)로 판정', () => {
    const today = kstTodayYmd()
    const r = resolveIcnTerminal({ name: '아시아나항공' })
    expect(r.status).toBe('confirmed')
    if (r.status === 'confirmed') expect(r.asOf).toBe(today)
    const r2 = resolveIcnTerminal({ name: '아시아나항공', date: 'not-a-date' })
    if (r2.status === 'confirmed') expect(r2.asOf).toBe(today)
  })
})

describe('icn-terminal — 모르는 항공사는 추측하지 않는다', () => {
  it("모르는 이름·코드는 '터미널 확인 필요'", () => {
    const r = resolveIcnTerminal({ name: '없는항공', iata: 'ZZ' })
    expect(r).toMatchObject({ status: 'needs_check', terminal: null, reason: 'unknown_airline' })
    if (r.status === 'needs_check') expect(r.label).toBe(ICN_TERMINAL_NEEDS_CHECK_LABEL)
  })

  it('공식 여객 목록에 없는 항공사(화물로만 표시된 JL·NH, 미등재 VZ·SU·NZ·QF·LATAM)는 확인 필요', () => {
    for (const n of ['일본항공', 'JL', 'ANA', '전일본공수', '타이비엣젯', '아에로플로트', '에어뉴질랜드', '콴타스항공', '라탐항공']) {
      expect(term(n, '2026-12-04'), n).toBe('needs_check')
    }
  })

  it('빈 입력·null 은 no_input', () => {
    expect(resolveIcnTerminal({})).toMatchObject({ status: 'needs_check', reason: 'no_input' })
    expect(resolveIcnTerminal({ name: '  ' })).toMatchObject({ status: 'needs_check', reason: 'no_input' })
  })

  it('이름이 서로 다른 두 항공사를 가리키면 ambiguous (대한항공+아시아나 IATA·이름 불일치)', () => {
    expect(findIcnAirline({ iata: 'KE', name: '제주항공' })).toMatchObject({ record: null, reason: 'ambiguous' })
  })

  it('노이즈가 붙은 원문(망고빙수 썬푸꾸옥항공 등)은 추측하지 않는다', () => {
    expect(term('망고빙수 썬푸꾸옥항공', '2026-12-04')).toBe('needs_check')
    expect(term('NO팁 말레이시아항공', '2026-12-04')).toBe('needs_check')
    expect(term('선박', '2026-12-04')).toBe('needs_check')
    expect(term('미표기', '2026-12-04')).toBe('needs_check')
  })
})

describe('summarizeIcnTerminals — 상품 단위 안내문', () => {
  const d = '2026-12-04'
  it('한 항공사: 터미널 + 공동운항 기준 안내, 카운터 문구 없음', () => {
    const s = summarizeIcnTerminals([{ name: '대한항공', date: d }])
    expect(s.kind).toBe('single')
    expect(s.text).toContain('인천공항 제2터미널 출발 예정')
    expect(s.text).toContain('대한항공')
    expect(s.text).toContain('공동운항편은 실제 운항 항공사 터미널 기준')
    expect(s.text).not.toMatch(/카운터|구역/)
  })

  it('T1·T2 섞이면 항공사별로 나눠 보여 준다', () => {
    const s = summarizeIcnTerminals([
      { name: '대한항공', date: d },
      { name: '제주항공', date: d },
      { name: '아시아나항공', date: d },
    ])
    expect(s.kind).toBe('mixed')
    expect(s.byTerminal).toEqual({ T1: ['제주항공'], T2: ['대한항공', '아시아나항공'] })
    expect(s.text).toContain('제2터미널: 대한항공, 아시아나항공')
    expect(s.text).toContain('제1터미널: 제주항공')
  })

  it('판정 못 한 항공사는 숨기지 않고 확인 필요로 덧붙인다', () => {
    const s = summarizeIcnTerminals([
      { name: '제주항공', date: d },
      { name: '타이비엣젯', date: d },
    ])
    expect(s.kind).toBe('single')
    expect(s.text).toContain('타이비엣젯: 터미널 확인 필요')
  })

  it('전부 모르면 unconfirmed(text null), 입력이 없으면 none', () => {
    expect(summarizeIcnTerminals([{ name: '타이비엣젯' }])).toMatchObject({ kind: 'unconfirmed', text: null })
    expect(summarizeIcnTerminals([{ name: null }, {}])).toMatchObject({ kind: 'none', text: null })
  })

  it('항공사 5곳 넘으면 외 N곳으로 줄인다', () => {
    const s = summarizeIcnTerminals(
      ['제주항공', '이스타항공', '트리니티항공', '에어프레미아', '에어로케이', '파라타항공'].map((name) => ({ name, date: d }))
    )
    expect(s.text).toContain('외 2곳')
  })
})

describe('icn-terminal — 공동운항 표기는 판매 항공사로 단정하지 않는다', () => {
  it("'(공동운항)'·코드셰어 표기는 터미널 확인 필요", () => {
    expect(term('대한항공(공동운항)', '2026-12-04')).toBe('needs_check')
    const r = resolveIcnTerminal({ name: '대한항공(공동운항)', date: '2026-12-04' })
    expect(r).toMatchObject({ status: 'needs_check', reason: 'codeshare', label: ICN_TERMINAL_NEEDS_CHECK_LABEL })
    expect(term('아시아나항공 코드셰어', '2026-12-04')).toBe('needs_check')
    expect(term('KE codeshare', '2026-12-04')).toBe('needs_check')
  })

  it('공동운항만 있는 상품은 터미널을 정하지 않고 확인 필요 문구를 낸다', () => {
    const s = summarizeIcnTerminals([{ name: '대한항공(공동운항)', date: '2026-12-04' }])
    expect(s.kind).toBe('unconfirmed')
    expect(s.text).toContain('대한항공(공동운항)')
    expect(s.text).toContain(ICN_TERMINAL_NEEDS_CHECK_LABEL)
    expect(s.text).not.toMatch(/제[12]터미널 출발 예정/)
    expect(s.text).not.toMatch(/체크인|구역/)
  })

  it('확정 항공사와 공동운항이 섞이면 확정만 터미널을 적고 공동운항은 확인 필요로 덧붙인다', () => {
    const s = summarizeIcnTerminals([
      { name: '제주항공', date: '2026-12-04' },
      { name: '대한항공(공동운항)', date: '2026-12-04' },
    ])
    expect(s.kind).toBe('single')
    expect(s.text).toContain('제1터미널')
    expect(s.text).toContain('대한항공(공동운항): 터미널 확인 필요')
  })
})

describe('icn-terminal — 김포·지방 출발 억제와 체크인 구역 제거', () => {
  it('라벨 gimpo·제목 [김포출발]은 인천 터미널 안내를 억제하고, 부산출발+김포出 은 김포로 오인하지 않는다', () => {
    expect(shouldSuppressIcnTerminalGuide({ airportLabel: 'gimpo' })).toBe(true)
    expect(shouldSuppressIcnTerminalGuide({ title: '[김포출발] 상해/디즈니 4일' })).toBe(true)
    expect(shouldSuppressIcnTerminalGuide({ title: '대만 3일 #특식2회 #김포출발 #ZE' })).toBe(true)
    expect(titleIndicatesGimpoDeparture('[부산출발] [대한항공+김포出] 북경 4일')).toBe(false)
    expect(shouldSuppressIcnTerminalGuide({ title: '[부산출발] [대한항공+김포出] 북경 4일' })).toBe(false)
    expect(shouldSuppressIcnTerminalGuide({ airportLabel: 'busan' })).toBe(true)
    expect(shouldSuppressIcnTerminalGuide({ departureAirports: ['GMP', '김포공항'] })).toBe(true)
    expect(shouldSuppressIcnTerminalGuide({ departureAirports: ['ICN'] })).toBe(false)
    // 사장님 2026-12-04 18:22: 인천+김포 혼합 출발도 상담 안내
    expect(shouldSuppressIcnTerminalGuide({ departureAirports: ['ICN', 'GMP'] })).toBe(true)
  })

  it('체크인 A~K 구역 문구를 고객 출력용으로 제거한다', () => {
    const raw = '인천공항 제2터미널 출발 예정 · 대한항공 체크인 A, B, C, D 구역.'
    expect(stripUnverifiedIcnCheckinZoneText(raw)).toBe('인천공항 제2터미널 출발 예정 · 대한항공')
    expect(stripUnverifiedIcnCheckinZoneText('트리니티항공 체크인 E, F, G 구역')).toBe('트리니티항공')
    expect(stripUnverifiedIcnCheckinZoneText('에어프레미아 체크인 J, K 구역.')).toBe('에어프레미아')
  })
})
