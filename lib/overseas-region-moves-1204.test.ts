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
  ['switzerland', '스위스'], ['mexico', '멕시코'], ['peru', '페루'], ['argentina', '아르헨티나'], ['bolivia', '볼리비아'], ['brazil', '브라질'], ['czech', '체코'],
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
