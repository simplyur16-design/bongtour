import { describe, expect, it, vi, beforeEach } from 'vitest'
import { detectMultiCountryAutoPlan } from '@/lib/normalize-product-geo-master'
import { resetMegaMenuSsotCityKeysCache } from '@/lib/mega-menu-ssot-city-keys'

function mockDb(countries: Array<{ countryKey: string; koreanLabel: string }>) {
  return {
    country: {
      findMany: vi.fn().mockResolvedValue(
        countries.map((c) => ({ ...c, isActive: true })),
      ),
    },
    city: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    megaMenuGroupCardCity: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  }
}

describe('detectMultiCountryAutoPlan', () => {
  beforeEach(() => {
    resetMegaMenuSsotCityKeysCache()
  })

  it('returns medium multi without N국 when tree tokens find 2+ countries', async () => {
    const db = mockDb([
      { countryKey: 'czech', koreanLabel: '체코' },
      { countryKey: 'hungary', koreanLabel: '헝가리' },
      { countryKey: 'austria', koreanLabel: '오스트리아' },
    ])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '프라하/비엔나/부다페스트 9일',
        primaryDestination: '부다페스트',
        destinationRaw: null,
      },
      'hungary',
    )
    expect(plan.kind).toBe('multi')
    if (plan.kind === 'multi') {
      expect(plan.confidence).toBe('medium')
      expect(plan.countryKeys).toContain('czech')
      expect(plan.countryKeys).toContain('hungary')
      expect(plan.countryKeys).toContain('austria')
    }
  })

  it('returns high when N국 matches found count', async () => {
    const db = mockDb([
      { countryKey: 'georgia', koreanLabel: '조지아' },
      { countryKey: 'azerbaijan', koreanLabel: '아제르바이잔' },
      { countryKey: 'armenia', koreanLabel: '아르메니아' },
    ])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '코카서스 3국 12일',
        primaryDestination: '조지아, 아제르바이잔, 아르메니아',
        destinationRaw: null,
      },
      'azerbaijan',
    )
    expect(plan.kind).toBe('multi')
    if (plan.kind === 'multi') {
      expect(plan.confidence).toBe('high')
      expect(plan.countryKeys.length).toBe(3)
    }
  })

  it('returns none for single country haystack', async () => {
    const db = mockDb([{ countryKey: 'japan', koreanLabel: '일본' }])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '도쿄 4일',
        primaryDestination: '도쿄',
        destinationRaw: null,
      },
      'japan',
    )
    expect(plan.kind).toBe('none')
  })

  // REGRESSION-FREEZE[santiago-compostela-not-chile]
  it('does not add chile for Santiago de Compostela pilgrimage', async () => {
    const db = mockDb([
      { countryKey: 'spain', koreanLabel: '스페인' },
      { countryKey: 'portugal', koreanLabel: '포르투갈' },
      { countryKey: 'chile', koreanLabel: '칠레' },
    ])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '산티아고 순례길+포르투갈 16일 #포르투갈관광',
        primaryDestination: '스페인, 포르투갈',
        destinationRaw: '스페인, 포르투갈',
      },
      'spain',
    )
    expect(plan.kind).toBe('multi')
    if (plan.kind === 'multi') {
      expect(plan.countryKeys).not.toContain('chile')
      expect(plan.countryKeys).toContain('spain')
      expect(plan.countryKeys).toContain('portugal')
    }
  })

  // REGRESSION-FREEZE[mega-menu-product-alignment]
  it('prefers title/dest countries over schedule transit US hub', async () => {
    const db = mockDb([
      { countryKey: 'argentina', koreanLabel: '아르헨티나' },
      { countryKey: 'chile', koreanLabel: '칠레' },
      { countryKey: 'peru', koreanLabel: '페루' },
      { countryKey: 'united-states', koreanLabel: '미국' },
    ])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '아르헨티나·칠레 12일 #파타고니아',
        primaryDestination: '아르헨티나, 칠레',
        destinationRaw: '아르헨티나, 칠레',
        scheduleHaystack:
          '인천에서 로스앤젤레스로 출발 로스앤젤레스를 거쳐 리마로 이동 부에노스아이레스',
      },
      null,
    )
    expect(plan.kind).toBe('multi')
    if (plan.kind === 'multi') {
      expect(plan.confidence).toMatch(/high|medium/)
      expect(plan.countryKeys).toEqual(expect.arrayContaining(['argentina', 'chile']))
      expect(plan.countryKeys).not.toContain('united-states')
      expect(plan.countryKeys).not.toContain('peru')
    }
  })

  // REGRESSION-FREEZE[mega-menu-product-alignment]
  it('null primary + 4개국 place hints → high multi', async () => {
    const db = mockDb([
      { countryKey: 'peru', koreanLabel: '페루' },
      { countryKey: 'bolivia', koreanLabel: '볼리비아' },
      { countryKey: 'brazil', koreanLabel: '브라질' },
      { countryKey: 'argentina', koreanLabel: '아르헨티나' },
    ])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '남미 12일 #4개국 #우유니 #이과수',
        primaryDestination: '남미',
        destinationRaw: '남미',
        scheduleHaystack: '리마 쿠스코 라파즈 우유니 리오데자네이로 이과수 부에노스아이레스',
      },
      null,
    )
    expect(plan.kind).toBe('multi')
    if (plan.kind === 'multi') {
      expect(plan.confidence).toBe('high')
      expect(plan.countryKeys).toEqual(
        expect.arrayContaining(['peru', 'bolivia', 'brazil', 'argentina']),
      )
      expect(plan.countryKeys).toHaveLength(4)
    }
  })

  it('returns medium multi when primary is caucasus tree cluster', async () => {
    const db = mockDb([
      { countryKey: 'georgia', koreanLabel: '조지아' },
      { countryKey: 'azerbaijan', koreanLabel: '아제르바이잔' },
      { countryKey: 'armenia', koreanLabel: '아르메니아' },
    ])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '코카서스 3국 12일',
        primaryDestination: '코카서스',
        destinationRaw: null,
      },
      'caucasus',
    )
    expect(plan.kind).toBe('multi')
    if (plan.kind === 'multi') {
      expect(plan.confidence).not.toBe('low')
      expect(plan.countryKeys).toEqual(
        expect.arrayContaining(['georgia', 'azerbaijan', 'armenia']),
      )
      expect(plan.countryKeys).toHaveLength(3)
    }
  })

  it('returns medium multi when primary is balkans tree cluster', async () => {
    const db = mockDb([
      { countryKey: 'austria', koreanLabel: '오스트리아' },
      { countryKey: 'czech', koreanLabel: '체코' },
      { countryKey: 'hungary', koreanLabel: '헝가리' },
      { countryKey: 'croatia', koreanLabel: '크로아티아' },
      { countryKey: 'slovenia', koreanLabel: '슬로베니아' },
    ])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '동유럽+발칸 5개국 9일',
        primaryDestination: '발칸',
        destinationRaw: null,
        scheduleHaystack: '비엔나 프라하 부다페스트 자그레브 류블랴나',
      },
      'balkans',
    )
    expect(plan.kind).toBe('multi')
    if (plan.kind === 'multi') {
      expect(plan.confidence).not.toBe('low')
      expect(plan.countryKeys).toEqual(
        expect.arrayContaining(['austria', 'czech', 'hungary', 'croatia', 'slovenia']),
      )
    }
  })
})

describe('detectMultiCountryAutoPlan — 비방문 지명·경유 허브 정리 (2026-11-30 오분류 점검)', () => {
  beforeEach(() => {
    resetMegaMenuSsotCityKeysCache()
  })

  const countries = [
    { countryKey: 'switzerland', koreanLabel: '스위스' },
    { countryKey: 'turkey', koreanLabel: '튀르키예' },
    { countryKey: 'italy', koreanLabel: '이탈리아' },
    { countryKey: 'france', koreanLabel: '프랑스' },
    { countryKey: 'spain', koreanLabel: '스페인' },
    { countryKey: 'egypt', koreanLabel: '이집트' },
    { countryKey: 'jordan', koreanLabel: '요르단' },
    { countryKey: 'united-arab-emirates', koreanLabel: '아랍에미리트' },
    { countryKey: 'vietnam', koreanLabel: '베트남' },
    { countryKey: 'cuba', koreanLabel: '쿠바' },
  ]
  const keysOf = (plan: Awaited<ReturnType<typeof detectMultiCountryAutoPlan>>) =>
    plan.kind === 'multi' ? plan.countryKeys : []

  it('스위스 일주 — 일정에만 있는 이스탄불(환승 허브)로 turkey를 넣지 않는다 (내일 2EZZ9873)', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '스위스 일주',
        primaryDestination: null,
        destinationRaw: null,
        scheduleHaystack:
          '이스탄불 · 종교개혁의 요람 그로스뮌스터 이스탄불 - 취리히 - 베른\n루체른 인터라켄 융프라우\n취리히 · 이스탄불 취리히 - 이스탄불',
      },
      'switzerland',
    )
    expect(keysOf(plan)).not.toContain('turkey')
  })

  it('허브 도시 시내관광 일차(같은 줄에 시내관광·명소)가 있으면 경유로 빼지 않는다', async () => {
    const db = mockDb([...countries, { countryKey: 'czech', koreanLabel: '체코' }])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '체코 일주 8일',
        primaryDestination: null,
        destinationRaw: null,
        scheduleHaystack: '두바이 시내관광 · 부르즈 할리파 전망대\n프라하 구시가지',
      },
      'czech',
    )
    expect(keysOf(plan)).toContain('united-arab-emirates')
  })

  it('「아부다비와 리스본을 둘러봅니다」 같은 자동 문장은 시내관광 근거가 아니다 (노랑 EMP1282)', async () => {
    const db = mockDb([...countries, { countryKey: 'portugal', koreanLabel: '포르투갈' }])
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '포르투갈 9일 #리스본/포르토 자유시간',
        primaryDestination: null,
        destinationRaw: null,
        scheduleHaystack: '아부다비 현장 - 아부다비\n아부다비와 리스본을 둘러봅니다. 코메르시우 광장\n리스본과 아부다비를 둘러봅니다.',
      },
      'portugal',
    )
    expect(keysOf(plan)).not.toContain('united-arab-emirates')
  })

  it('제목에 있는 나라는 허브 도시여도 그대로 둔다', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '스위스/튀르키예 12일',
        primaryDestination: null,
        destinationRaw: null,
        scheduleHaystack: '취리히 루체른\n이스탄불 - 인천',
      },
      'switzerland',
    )
    expect(keysOf(plan)).toEqual(expect.arrayContaining(['switzerland', 'turkey']))
  })

  it('튀르키예 일주 — 「로마 문명의 꽃, 에페소」로 italy를 넣지 않는다 (참좋은 EPP200)', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '튀르키예 일주 9일',
        primaryDestination: '튀르키예',
        destinationRaw: null,
        scheduleHaystack: '로마 문명의 꽃, 에페소 유적 관광\n카파도키아 파묵칼레',
      },
      'turkey',
    )
    expect(keysOf(plan)).not.toContain('italy')
  })

  it('서유럽 3개국 — 「로마의 휴일의 스페인 계단」으로 spain을 넣지 않는다 (노랑 EWP2347)', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '서유럽 3개국 10일 프랑스 스위스 이탈리아',
        primaryDestination: null,
        destinationRaw: null,
        scheduleHaystack: '파리 에펠탑\n융프라우\n로마 시내 · 로마의 휴일의 스페인 계단',
      },
      'italy',
    )
    expect(plan.kind).toBe('multi')
    expect(keysOf(plan)).toEqual(expect.arrayContaining(['france', 'switzerland', 'italy']))
    expect(keysOf(plan)).not.toContain('spain')
  })

  it('제목 「#하바나호텔」·일정 「Premier Havana Hotel」로 cuba를 넣지 않는다 (하나 AVB225270101ZEH)', async () => {
    const db = mockDb(countries)
    // DB 메가메뉴 카드 도시 havana(아바나) → City.countryKey cuba 로 이어지는 실제 경로를 재현
    db.megaMenuGroupCardCity.findMany = vi.fn().mockResolvedValue([{ cityKey: 'havana' }])
    db.city.findMany = vi.fn().mockImplementation(async (a?: { where?: { cityKey?: { in?: string[] } } }) =>
      (a?.where?.cityKey?.in ?? [])
        .filter((k) => k === 'havana')
        .map(() => ({ cityKey: 'havana', koreanLabel: '아바나', countryKey: 'cuba' })),
    )
    const plan = await detectMultiCountryAutoPlan(
      db as never,
      {
        title: '나트랑 자유여행 5일 #하바나호텔/디럭스오션뷰',
        primaryDestination: '나트랑',
        destinationRaw: null,
        scheduleHaystack: '숙소는 Premier Havana Hotel입니다. 나트랑 시내 관광',
      },
      'vietnam',
    )
    expect(keysOf(plan)).not.toContain('cuba')
  })

  it('대표 국가가 제목 국가와 다르면 low지만 제목 국가만으로 이뤄졌다는 표시(fromTitle)를 붙인다 (참좋은 EPM012)', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '[부산출발] 이집트/요르단 11일',
        primaryDestination: null,
        destinationRaw: null,
        scheduleHaystack: '이집트 카이로 피라미드\n요르단 페트라',
      },
      'united-arab-emirates',
    )
    expect(plan.kind).toBe('multi')
    if (plan.kind !== 'multi') return
    expect(plan.confidence).toBe('low')
    expect(plan.titleCountryKeys).toEqual(expect.arrayContaining(['egypt', 'jordan']))
    expect(plan.fromTitle).toBe(true)
  })

  it('일정에서만 잡힌 나라가 섞이면 fromTitle을 붙이지 않는다', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '이집트 일주 10일',
        primaryDestination: null,
        destinationRaw: null,
        scheduleHaystack: '이집트 카이로\n프랑스 파리 자유시간',
      },
      'united-arab-emirates',
    )
    if (plan.kind === 'multi') expect(plan.fromTitle).not.toBe(true)
  })
})

describe('detectMultiCountryAutoPlan — 장소 이름 속 나라·도시 이름 오판 방지 (태그 오류 4건 실사례)', () => {
  beforeEach(() => {
    resetMegaMenuSsotCityKeysCache()
  })
  const countries = [
    { countryKey: 'malaysia', koreanLabel: '말레이시아' },
    { countryKey: 'netherlands', koreanLabel: '네덜란드' },
    { countryKey: 'thailand', koreanLabel: '태국' },
    { countryKey: 'chile', koreanLabel: '칠레' },
    { countryKey: 'peru', koreanLabel: '페루' },
    { countryKey: 'australia', koreanLabel: '호주' },
    { countryKey: 'vietnam', koreanLabel: '베트남' },
    { countryKey: 'cuba', koreanLabel: '쿠바' },
  ]
  const keysOf = (plan: Awaited<ReturnType<typeof detectMultiCountryAutoPlan>>) =>
    plan.kind === 'multi' ? plan.countryKeys : []

  it('pkg-vg-0056 시드니: 일정의 「라페루즈」는 peru 가 아니다', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '[시드니 타워 전망대+사막투어] 시드니 6일',
        primaryDestination: '호주/뉴질랜드',
        destinationRaw: null,
        scheduleHaystack: '시드니 - 라페루즈 - 바랑가루\n시드니와 라페루즈를 둘러봅니다. 라페루즈 (La Perouse) 내용보기 시드니 공항 인근',
      },
      'australia',
    )
    expect(keysOf(plan)).not.toContain('peru')
  })

  it('pkg-hn-0026 쿠알라룸푸르: 네덜란드 광장·산티아고 요새·방콕의 키오산로드는 netherlands·chile·thailand 가 아니다', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '쿠알라룸푸르/말라카/겐팅 5일 #5성급호텔 #전일관광',
        primaryDestination: '쿠알라룸푸르',
        destinationRaw: null,
        scheduleHaystack:
          '쿠알라룸푸르 - 말라카 - 네덜란드 광장 - 산티아고 요새 - 존커 스트리트\n쿠알라룸푸르와 말라카를 둘러봅니다. 네덜란드 광장과 산티아고 요새를 이어서 방문합니다.\n존커 스트리트 말라카에서 가장 유명한 시장 골목으로 방콕의 키오산로드와 같이 늘 여행객으로 북적이는 곳입니다.',
      },
      'malaysia',
    )
    const keys = keysOf(plan)
    expect(keys).not.toContain('netherlands')
    expect(keys).not.toContain('chile')
    expect(keys).not.toContain('thailand')
  })

  it('pkg-hn-0345·0349 나트랑: 호텔 이름 하바나(제목 #하바나호텔·일정 Premier Havana Hotel)는 cuba 가 아니다', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '나트랑 자유여행 5일 #하바나호텔/디럭스오션뷰 #시내중심5성호텔 #호텔조식',
        primaryDestination: '나트랑',
        destinationRaw: null,
        scheduleHaystack: 'Premier Havana Hotel / 프리미어 하바나 호텔\n나트랑 럭셔리 호핑투어 - 빈펄하버',
      },
      'vietnam',
    )
    expect(keysOf(plan)).not.toContain('cuba')
  })

  it('실제 페루·산티아고(칠레) 일정은 계속 잡는다', async () => {
    const plan = await detectMultiCountryAutoPlan(
      mockDb(countries) as never,
      {
        title: '페루/칠레 12일',
        primaryDestination: null,
        destinationRaw: null,
        scheduleHaystack: '리마 - 쿠스코 - 마추픽추\n산티아고 시내 관광',
      },
      'peru',
    )
    const keys = keysOf(plan)
    expect(keys).toContain('peru')
    expect(keys).toContain('chile')
  })
})
