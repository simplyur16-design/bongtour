/**
 * REGRESSION-FREEZE[ingest-region-guard-1204]: 오늘(12/04) 허브 섹션 이동 22건 + 버킷 이동 1건, 그리고 삭제한 오염 태그 13건을 고정한다.
 *  - 입력은 DB(읽기 전용) 값 그대로 — lib/__fixtures__/region-moves-1204.json (이동 후 태그 상태)
 *  - 수집 단계 지역 가드(strictGlue·비유 패턴·primary 보존)를 넣어도 섹션이 하나도 바뀌지 않아야 한다.
 */
import { describe, expect, it } from 'vitest'
import fixtures from '@/lib/__fixtures__/region-moves-1204.json'
import { createOverseasBrowseGeoResolver } from '@/lib/overseas-browse-geo-fields'
import { isMegaMenuRegionCityGroupTabId, resolveOverseasHubMegaSubgroupDisplayLabel } from '@/lib/overseas-mega-region-city-group'
import type { OverseasProductMatchInput } from '@/lib/match-overseas-product'
import { detectMultiCountryAutoPlan } from '@/lib/normalize-product-geo-master'
import { resetMegaMenuSsotCityKeysCache } from '@/lib/mega-menu-ssot-city-keys'

type Fx = (typeof fixtures)[number]

function toInput(f: Fx): OverseasProductMatchInput {
  const n = (x: string) => (x ? x : null)
  return {
    title: f.title,
    originSource: f.os,
    primaryDestination: n(f.pd),
    destinationRaw: n(f.dr),
    destination: n(f.dest),
    primaryRegion: null,
    country: n(f.country),
    city: n(f.city),
    countryKey: n(f.ck),
    continentKey: n(f.cok),
    cityKey: n(f.cik),
    nodeKey: n(f.nk),
    countryTags: f.ct ? f.ct.split(',').map((x) => ({ countryKey: x.split('/')[0]!, nodeKey: x.split('/')[1] === '-' ? null : x.split('/')[1]! })) : [],
    cityTags: f.cit ? f.cit.split(',').map((cityKey) => ({ cityKey })) : [],
  }
}

function section(f: Fx): string {
  const g = createOverseasBrowseGeoResolver()(toInput(f), [], null)
  const tab = g.browseMegaRegionTabId
  const label =
    tab && isMegaMenuRegionCityGroupTabId(tab)
      ? resolveOverseasHubMegaSubgroupDisplayLabel(
          { browseMegaSubgroupLabel: g.browseMegaSubgroupLabel, countryRowLabel: g.countryRowLabel },
          tab,
        )
      : null
  return `${tab} / ${label}`
}

describe('오늘 허브 섹션 이동 22건 고정', () => {
  const moved = fixtures.filter((f) => f.expect)
  it('이동 대상은 22건', () => {
    expect(moved).toHaveLength(22)
  })
  it.each(moved.map((f) => [f.slug, f.expect as string] as const))('%s → %s', (slug, expected) => {
    const f = fixtures.find((x) => x.slug === slug)!
    expect(section(f)).toBe(expected)
  })
  it('pkg-lt-0097(심천 골프)은 섹션 변화 없이 중국 버킷', () => {
    const f = fixtures.find((x) => x.slug === 'pkg-lt-0097')!
    const g = createOverseasBrowseGeoResolver()(toInput(f), [], null)
    expect(g.overseasBucket).toBe('china_hk_mo')
  })
})

const COUNTRIES = [
  ['greece', '그리스'], ['france', '프랑스'], ['italy', '이탈리아'], ['egypt', '이집트'], ['tunisia', '튀니지'],
  ['vietnam', '베트남'], ['indonesia', '인도네시아'], ['turkey', '튀르키예'], ['singapore', '싱가포르'],
  ['thailand', '태국'], ['malaysia', '말레이시아'], ['chile', '칠레'], ['netherlands', '네덜란드'], ['spain', '스페인'],
  ['switzerland', '스위스'], ['mexico', '멕시코'], ['peru', '페루'], ['argentina', '아르헨티나'], ['bolivia', '볼리비아'], ['brazil', '브라질'], ['czech', '체코'], ['germany', '독일'],
].map(([countryKey, koreanLabel]) => ({ countryKey, koreanLabel, isActive: true }))

function fakeDb() {
  return {
    country: { findMany: async () => COUNTRIES },
    city: { findMany: async () => [] },
    megaMenuGroupCardCity: { findMany: async () => [] },
  } as never
}

/** 삭제한 오염 태그 13건(원문 문구 그대로) — 지금 코드로 국가 감지에 그 나라가 들어오면 안 된다 */
const POLLUTED: Array<{ slug: string; title: string; pd: string; ck: string; text: string; forbidden: string }> = [
  { slug: 'fit-hn-0056/pkg-hn-0102/pkg-hn-0165', title: '[2030전용] 다낭 5일 #미케비치서핑 #호이안소원등', pd: '다낭', ck: 'vietnam', text: '조식을 드신 뒤 가이드와 함께 다낭의 작은 산토리니와 대표 재래시장\n손짜 마리나 카페 · 다낭에서 만나는 작은 산토리니', forbidden: 'greece' },
  { slug: 'pkg-yb-0132/0147/0169', title: '다낭/호이안 5일 #골든브릿지', pd: '다낭', ck: 'vietnam', text: '프랑스 식민지 시대에 지어진 핑크 다낭 대성당과 한시장', forbidden: 'france' },
  { slug: 'pkg-vg-0030/pkg-vg-0053', title: '[터키항공직항]튀르키예 일주 10일 #괴베클리테페', pd: '이스탄불', ck: 'turkey', text: '파묵칼레 · 로마 문명의 꽃, 에페소\n마니사와 로마 문명의 꽃, 에페소를 이어서 방문합니다.', forbidden: 'italy' },
  { slug: 'pkg-vg-0012', title: '튀니지 일주 10일 #소금호수', pd: '튀니지', ck: 'tunisia', text: '튀니스 - 두가 - 카이로우안', forbidden: 'egypt' },
  { slug: 'fit-hn-0044', title: '푸꾸옥 4일 #자유여행', pd: '푸꾸옥', ck: 'vietnam', text: '야생의 신비와 이탈리아의 낭만', forbidden: 'italy' },
  { slug: 'pkg-hn-0399', title: '[남미 완전정복] 남미 6개국과 프리미엄 크루즈 29일', pd: '중남미', ck: 'latin-caribbean', text: '호르헤 뉴베리 공항 - 엘 아테네오 서점 - 돈 훌리오\n부에노스아이레스 시내관광\n우유니 소금사막\n리오 데 자네이루', forbidden: 'greece' },
  { slug: 'pkg-mt-0499~0501', title: '[에어텔]쿠알라룸푸르 3박5일', pd: '쿠알라룸푸르', ck: 'malaysia', text: '말라카 · 세인트 폴 성당\n쿠알라룸푸르 - 말라카 시티 - 쳉훈텡 사원 - 그리스도 교회 - 세인트 폴 성당\n말라카 - 네덜란드 광장 - 산티아고 요새', forbidden: 'greece' },
]

describe('삭제한 오염 태그 13건 — 같은 원문이 다시 들어와도 그 나라가 감지되지 않는다', () => {
  it.each(POLLUTED.map((c) => [c.slug, c] as const))('%s', async (_slug, c) => {
    resetMegaMenuSsotCityKeysCache()
    const plan = await detectMultiCountryAutoPlan(
      fakeDb(),
      { title: c.title, primaryDestination: c.pd, destinationRaw: null, scheduleHaystack: c.text },
      c.ck,
    )
    const keys = plan.kind === 'multi' ? plan.countryKeys : []
    expect(keys).not.toContain(c.forbidden)
    if (c.slug.startsWith('pkg-mt-0499')) {
      expect(keys).not.toContain('chile')
      expect(keys).not.toContain('netherlands')
    }
  })

  it('정당한 다국가는 그대로 감지된다: 서유럽 3개국·남미 6개국(멕시코시티)', async () => {
    resetMegaMenuSsotCityKeysCache()
    const west = await detectMultiCountryAutoPlan(
      fakeDb(),
      { title: '스위스/프랑스/이탈리아 서유럽 3개국 10일', primaryDestination: '스위스', destinationRaw: null, scheduleHaystack: '루체른 - 파리 시내관광 - 로마 콜로세움' },
      'switzerland',
    )
    expect(west.kind === 'multi' ? west.countryKeys : []).toEqual(expect.arrayContaining(['switzerland', 'france', 'italy']))
    const sa = await detectMultiCountryAutoPlan(
      fakeDb(),
      { title: '중남미 4개국 일주 14일', primaryDestination: '중남미', destinationRaw: null, scheduleHaystack: '리마 시내관광\n멕시코시티 · 과달루페 성당\n우유니 소금사막\n이과수 폭포' },
      'latin-caribbean',
    )
    expect(sa.kind === 'multi' ? sa.countryKeys : []).toEqual(expect.arrayContaining(['mexico', 'peru', 'bolivia', 'argentina']))
  })
})

/**
 * 오늘 삭제한 turkey 국가 태그 6건(+ istanbul 도시 태그 4건) — 전부 인천↔유럽 터키항공 경유(이스탄불 환승)가 원문에 적힌 상품.
 * 원문(ItineraryDay 도시·요약) 그대로 다시 들어와도 turkey 가 방문국으로 감지되면 안 되고, 실제 방문국은 유지돼야 한다.
 * (백업: region-tree/tags-backup-turkey-1204.json — fit-nl-0007/0009, pkg-lt-0058, pkg-nl-0005/0018, pkg-vg-0116)
 */
const TURKEY_TRANSIT: Array<{ slug: string; title: string; pd: string; ck: string; text: string; keep: string[] }> = [
  { slug: 'fit-nl-0007', title: '이태리', pd: '이탈리아', ck: 'italy', keep: ['italy'], text: '이스탄불 · 로마\n로마와 피렌체를 둘러봅니다.\n로마 · 라스페치아\n라스페치아 · 피렌체\n피렌체 · 베니스\n베니스 · 밀라노\n밀라노 · 이스탄불\n밀라노와 이스탄불을 둘러봅니다. 이스탄불에서 주변을 이어서 둘러봅니다.' },
  { slug: 'fit-nl-0009', title: '프라하 | 체스키크룸로프', pd: '체코', ck: 'czech', keep: ['czech'], text: '프라하 구시가지 산책\n프라하 성 비투스 대성당\n체스키크룸로프 성\n터키 항공 카운터는 출발 3시간 전에는 도착해야 여유로운 수속이 가능합니다.' },
  { slug: 'pkg-lt-0058', title: '[NO옵션&NO쇼핑]『지중해의 숨은 보석』시칠리아 + 몰타 10일', pd: '지중해', ck: 'italy', keep: ['italy'], text: '카타니아 · 타오르미나\n카타니아 · 팔레르모\n팔레르모 · 아그리젠토\n시라쿠사 · 세인트 줄리앙\n세인트 줄리앙 · 이스탄불\n임디나와 이스탄불을 이어서 방문합니다.' },
  { slug: 'pkg-nl-0005', title: '스위스 일주', pd: '스위스', ck: 'switzerland', keep: ['switzerland'], text: '이스탄불 · 베른\n인천에서 출발해 이스탄불을 거쳐 취리히와 베른으로 이동\n루체른 · 인터라켄\n취리히 · 이스탄불\n23:40 이스탄불 공항 도착 후 환승\n02:20 이스탄불 공항 출발' },
  { slug: 'pkg-nl-0018', title: '[부산출발] [아테네+산토리니+미코노스 ] #산토리니미코노스항공 #에게해2대섬', pd: '산토리니', ck: 'greece', keep: ['greece'], text: '이스탄불 · 아테네\n인천에서 출발해 이스탄불에서 도착합니다.\n아테네 · 산토리니\n산토리니 · 미코노스\n이스탄불에서 일정을 마무리한 뒤 귀국 이동' },
  { slug: 'pkg-vg-0116', title: '향기로 물든 여름, 프로방스에서 토스카나까지 9일 #단2회한정 #발랑솔라벤더', pd: '단2회한정 · 발랑솔라벤더', ck: 'france', keep: ['france'], text: '인천에서 출발해 이스탄불에 도착합니다.\n이스탄불 - 마르세유 - 엑상프로방스\n엑상프로방스 - 고르드 - 루시옹\n그라스 - 투레트쉬르루 - 산레모\n산레모 - 라스페치아 - 루카\n시에나 - 볼로냐 - 이스탄불\n이스탄불에서 출발해 귀국합니다.' },
]

describe('삭제한 turkey 태그 6건 — 경유지 이스탄불만 있는 원문은 turkey 로 감지되지 않는다', () => {
  it.each(TURKEY_TRANSIT.map((c) => [c.slug, c] as const))('%s', async (_slug, c) => {
    resetMegaMenuSsotCityKeysCache()
    const plan = await detectMultiCountryAutoPlan(
      fakeDb(),
      { title: c.title, primaryDestination: c.pd, destinationRaw: null, scheduleHaystack: c.text },
      c.ck,
    )
    const keys = plan.kind === 'multi' ? plan.countryKeys : [c.ck]
    expect(keys).not.toContain('turkey')
    for (const k of c.keep) expect(keys).toContain(k)
  })

  it('튀르키예 일주(제목·목적지에 튀르키예)는 turkey 가 그대로 유지된다', async () => {
    resetMegaMenuSsotCityKeysCache()
    const plan = await detectMultiCountryAutoPlan(
      fakeDb(),
      { title: '[터키항공직항]튀르키예 일주 10일', primaryDestination: '이스탄불', destinationRaw: null, scheduleHaystack: '이스탄불 시내관광\n카파도키아 열기구\n파묵칼레' },
      'turkey',
    )
    const keys = plan.kind === 'multi' ? plan.countryKeys : ['turkey']
    expect(keys).toContain('turkey')
  })
})

/**
 * 오늘 오염 태그 13행 삭제 때 불변으로 확인한 삭제 금지 대상 3건.
 * 원문(제목·목적지·ItineraryDay 도시·요약)을 다시 넣어도 현재 정당 국가 태그가 유지돼야 한다.
 * (pkg-yb-0039 스위스+독일, pkg-nl-0038 스위스+이탈리아, pkg-yb-0027 아르헨티나+칠레)
 */
const KEEP_LEGIT: Array<{ slug: string; title: string; pd: string; ck: string; text: string; keep: string[] }> = [
  {
    slug: 'pkg-yb-0039',
    title: '스위스 일주 9일 OZ#인터라켄 자유시간 #바젤미술관 #겜미패스등정 #융프라우 #리기 #온천',
    pd: '스위스',
    ck: 'switzerland',
    keep: ['switzerland', 'germany'],
    text: [
      '인천 - 프랑크푸르트 - 스트라스부르 | 인천에서 출발해 프랑크푸르트에서 도착합니다. 스트라스부르 이동을 둘러보며 첫날 일정을 이어갑니다. 첫날 리듬을 맞추며 일정을 이어갑니다.',
      '스트라스부르 - 취리히 - 루체른 | 취리히 이동과 취리히를 둘러봅니다. 스위스의 리기산 등정을 이어서 방문합니다.',
      '루체른 - 인터라켄 | 루체른과 인터라켄 이동을 둘러봅니다. 인터라켄 이동에서 주변을 이어서 둘러봅니다.',
      '인터라켄 | 베른 열차 : 인터라켄 웨스트와 베른을 둘러봅니다. 융프라우 VIP패스 제공!!와 VIP 패스 혜택 : 무료 탑승 구간을 이어서 방문합니다.',
      '인터라켄 - 체르마트 - 태쉬 - 로이커바트 | 태쉬와 체르마트를 둘러봅니다. 로이커바트를 이어서 방문합니다.',
      '로이커바트 - 몽트뢰 - 라보 - 로잔 | 몽트뢰 이동과 물 위에 떠 있는 듯한 시옹성을 둘러봅니다. 레만 호 를 따라 호수 주변 산책과 라보를 이어서 방문합니다.',
      '로잔 - 베른 - 바젤 - 칼스루에 | 베른 이동과 베른을 둘러봅니다. 베른의 상징 곰 공원 및 장미 정원과 베른의 중세시대 대표 시계탑을 이어서 방문합니다.',
      '칼스루에 - 하이델베르크 - 프랑크푸르트 | 하이델베르크 이동과 세계를 둘러봅니다. 프랑크푸르트 공항 이동을 이어서 방문합니다.',
      '인천 | Interlaken에서 일정을 마무리한 뒤 귀국 이동으로 이어갑니다.',
    ].join('\n'),
  },
  {
    slug: 'pkg-nl-0038',
    title: '[ 스위스여행 9일] #알프스온천#융프라우VIP패스',
    pd: '스위스',
    ck: 'switzerland',
    keep: ['switzerland', 'italy'],
    text: [
      '밀라노 | 인천에서 출발해 밀라노에 도착합니다.',
      '밀라노 · 루체른 | 밀라노를 출발해 벨린초나와 취리히를 거쳐 루체른으로 이동합니다.',
      '루체른 · 리기 칼트바트 | 루체른에서 리기 칼트바트를 방문합니다.',
      '루체른 · 인터라켄 | 루체른을 출발해 그린델발트와 융프라우요흐를 거쳐 인터라켄으로 이동합니다.',
      '피르스트 · 그린델발트 | 피르스트와 그린델발트를 둘러봅니다.',
      '베른 · 시옹 | 베른과 몽트뢰, 시옹을 거쳐 이동합니다.',
      '시옹 · 로카르노 | 시옹을 출발해 태쉬와 체르마트를 거쳐 로카르노로 이동합니다.',
      '로카르노 · 밀라노 | 로카르노를 출발해 루가노를 거쳐 밀라노로 이동합니다.',
      '로카르노 · 밀라노 | 밀라노에서 일정을 마무리합니다.',
    ].join('\n'),
  },
  {
    slug: 'pkg-yb-0027',
    title: '아르헨티나·칠레 12일 #파타고니아 #빙하투어 #토레스델파이네',
    pd: '아르헨티나',
    ck: 'latin-caribbean',
    keep: ['argentina', 'chile'],
    text: [
      '인천 - 로스앤젤레스 | 인천에서 출발해 로스엔젤레스에서 도착합니다. 로스엔젤레스에서 첫날 일정을 이어갑니다. 첫날 리듬을 맞추며 일정을 이어갑니다.',
      '로스앤젤레스 - 리마 | 로스엔젤레스 출발과 리마를 둘러봅니다. 리마 출발을 이어서 방문합니다.',
      '부에노스아이레스 | 부에노스아이레스 시내를 둘러봅니다. 부에노스아이레스 시내에서 주변을 이어서 둘러봅니다.',
      '부에노스아이레스 - 우수아이아 | 부에노스 아이레스와 우수아이아를 둘러봅니다. 우수아이아에서 주변을 이어서 둘러봅니다.',
      '우수아이아 - 엘 깔라파테 | 우수아이아 출발과 티에라 델 푸에고 국립공원을 둘러봅니다. 깔라파테를 이어서 방문합니다.',
      '엘 깔라파테 | 빙하를 가장 가까이와 엘 깔라파테를 둘러봅니다. 빙하맛 아이스크림 시식을 이어서 방문합니다.',
      '엘 깔라파테 - 푸에르토 나탈레스 | 파타고니아 감성이 머무는 깔라파테 시내와 엘 깔라파테를 둘러봅니다. 국경 수속을 이어서 방문합니다.',
      '푸에르토 나탈레스 | 토레스 델 파이네 국립공원과 피츠로이로 향하는 길목을 둘러봅니다. 페오에 호수 전망대와 그레이 호수 전망대를 이어서 방문합니다.',
      '푸에르토 나탈레스 - 푼타아레나스 - 산티아고 | 푼타아레나스 출발과 산티아고를 둘러봅니다. 산티아고에서 주변을 이어서 둘러봅니다.',
      '산티아고 | 칠레 명문 산타리타 와이너리와 칠레 산티아고에 있는 대통령의 관저 모네다 궁을 둘러봅니다. 아름답고 유서깊은 건물들이 많은 아르마스 광장과 아르마스 광장의 서쪽에 자리 잡고 있는 대성당을 이어서 방문합니다.',
      '로스앤젤레스 | 로스엔젤레스 공항 도착 및 환승과 로스엔젤레스 출발을 둘러봅니다. 로스엔젤레스 출발에서 주변을 이어서 둘러봅니다.',
      '인천 | 아르헨티나에서 일정을 마무리한 뒤 귀국 이동으로 이어갑니다.',
    ].join('\n'),
  },
]

describe('삭제 금지 대상 3건 — 원문을 다시 넣어도 현재 정당 태그가 유지된다', () => {
  it.each(KEEP_LEGIT.map((c) => [c.slug, c] as const))('%s', async (_slug, c) => {
    resetMegaMenuSsotCityKeysCache()
    const plan = await detectMultiCountryAutoPlan(
      fakeDb(),
      { title: c.title, primaryDestination: c.pd, destinationRaw: null, scheduleHaystack: c.text },
      c.ck,
    )
    const keys = plan.kind === 'multi' ? plan.countryKeys : [c.ck]
    for (const k of c.keep) expect(keys).toContain(k)
  })
})
