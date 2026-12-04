/**
 * 지역분류 12/04 — 실제 상품(DB 읽기 전용 조회값)으로 재현한 오분류와 그 교정을 고정한다.
 *  · 「[비즈니스]」→「니스」(프랑스), 「사막사파리」→「파리」 접두 붙여쓰기 오매칭으로 아프리카·남미·그리스·이집트·중동 상품이 서유럽 섹션에 들어감
 *  · 그리스·튀르키예·두바이 상품이 메가메뉴에 자기 중분류가 있는데 서유럽에 표시
 *  · 제목이 「서유럽 3개국」인데 스페인이 끼어 스페인/포르투갈 섹션에 표시
 */
import { describe, expect, it } from 'vitest'
import { termAppearsInHaystack } from '@/lib/geo-haystack-match'
import { createOverseasBrowseGeoResolver } from '@/lib/overseas-browse-geo-fields'
import { resolveOverseasHubMegaSubgroupDisplayLabel, isMegaMenuRegionCityGroupTabId } from '@/lib/overseas-mega-region-city-group'
import type { OverseasProductMatchInput } from '@/lib/match-overseas-product'

type Fx = {
  slug: string
  title: string
  pd: string
  os: string
  dr: string
  dest: string
  country: string
  city: string
  ck: string
  cok: string
  cik: string
  nk: string
  ct: string // "country/node,country/node"
  cit: string // "city,city"
}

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

function section(f: Fx): { tab: string | null; label: string | null } {
  const g = createOverseasBrowseGeoResolver()(toInput(f), [], null)
  const tab = g.browseMegaRegionTabId
  const label =
    tab && isMegaMenuRegionCityGroupTabId(tab)
      ? resolveOverseasHubMegaSubgroupDisplayLabel(
          { browseMegaSubgroupLabel: g.browseMegaSubgroupLabel, countryRowLabel: g.countryRowLabel },
          tab,
        )
      : null
  return { tab, label }
}

const F: Record<string, Fx> = {
  'pkg-lt-0043': { slug: 'pkg-lt-0043', title: '[비즈니스][EK]『행운의 주문, 잠보! 하쿠나마타타!』아프리카 일주 6개국 13일', pd: '아프리카', os: 'lottetour', dr: '아프리카', dest: '아프리카', country: 'africa-browse-countries', city: '', ck: 'africa', cok: '', cik: '', nk: '', ct: '', cit: '' },
  'pkg-vg-0058': { slug: 'pkg-vg-0058', title: '4구간 비즈니스 [UPGRADE+최다모객상품] 남미일주+파타고니아 17일 (실시간항공)', pd: '칠레', os: 'verygoodtour', dr: '칠레', dest: '칠레', country: '중남미 · 카리브', city: 'lima', ck: 'latin-caribbean', cok: '', cik: 'lima', nk: 'south-america', ct: 'brazil/-,peru/-,bolivia/-,argentina/-', cit: 'lima' },
  'pkg-lt-0103': { slug: 'pkg-lt-0103', title: '[비즈니스]『Romance in Greece♥』 그리스 일주 10일', pd: '', os: 'lottetour', dr: '', dest: '그리스', country: '그리스', city: '', ck: 'greece', cok: 'europe', cik: '', nk: '', ct: 'greece/greece,united-arab-emirates/-', cit: 'athens,santorini,dubai' },
  'pkg-hn-0052': { slug: 'pkg-hn-0052', title: '두바이/아부다비 7일 #2인이상 출발 #5성 럭셔리 호캉스 #단독 사막사파리 #대통령궁 #그랜드모스크', pd: '아부다비', os: 'hanatour', dr: '아부다비', dest: '아부다비', country: '아랍에미리트', city: '아부다비', ck: 'united-arab-emirates', cok: 'middle-east', cik: 'abudhabi', nk: 'abudhabi', ct: 'united-arab-emirates/abudhabi', cit: 'abudhabi,dubai' },
  'pkg-vg-0030': { slug: 'pkg-vg-0030', title: '[터키항공직항]튀르키예 일주 10일 #괴베클리테페#국내선2회#전문인솔자#210유로 옵션', pd: '이스탄불', os: 'verygoodtour', dr: '이스탄불', dest: '이스탄불', country: '튀르키예', city: 'istanbul', ck: 'turkey', cok: 'middle-east', cik: 'istanbul', nk: '', ct: 'turkey/turkey,italy/italy', cit: 'istanbul,cappadocia' },
  'pkg-yb-0062': { slug: 'pkg-yb-0062', title: '서유럽 3개국 10일 OZ #아름다운 풍경이 가득한 여행 #융프라우 #루체른/리기산 #나/폼/소', pd: '스위스', os: 'ybtour', dr: '스위스', dest: '스위스', country: '스위스', city: '스위스', ck: 'switzerland', cok: 'europe', cik: 'ch', nk: 'ch', ct: 'spain/spain,france/france,italy/italy,switzerland/switzerland', cit: 'ch,es' },
  'pkg-lt-0058': { slug: 'pkg-lt-0058', title: '[NO옵션&NO쇼핑]『지중해의 숨은 보석』시칠리아 + 몰타 10일', pd: '지중해', os: 'lottetour', dr: '지중해', dest: '지중해', country: '이탈리아', city: '시칠리아', ck: 'italy', cok: 'europe', cik: 'sicily', nk: 'sicily', ct: 'turkey/turkey,italy/italy', cit: 'sicily,istanbul' },
  'pkg-ky-0012': { slug: 'pkg-ky-0012', title: '남프랑스 스페인 포르투갈 12일 #남프랑스3DAY #남프랑스8대도시 #칸 #아비뇽 #엑상프로방스 #최단동선 #리스본IN-니스OUT', pd: '스페인', os: 'kyowontour', dr: '스페인', dest: '스페인', country: '스페인', city: '코트다쥐르', ck: 'spain', cok: 'europe', cik: 'cotedazur', nk: 'cotedazur', ct: 'france/france,spain/spain,portugal/portugal', cit: 'cotedazur,pt,es' },
  'pkg-nl-0035': { slug: 'pkg-nl-0035', title: '이집트+요르단 11일 #노쇼핑&노옵션#월드체인 5성특급호텔+디럭스크루즈#항공이동#페트라#와디럼', pd: '요르단', os: 'naeiltour', dr: '요르단', dest: '요르단', country: '이집트', city: '이집트', ck: 'egypt', cok: 'africa', cik: 'egypt', nk: 'egypt', ct: 'egypt/egypt', cit: 'egypt,cairo,luxor' },
  'pkg-lt-0086': { slug: 'pkg-lt-0086', title: '[비즈니스/클래스] 『피라미드에서 시작된 전설, 페트라에서 완성되다』 이집트&요르단 13일', pd: '카이로', os: 'lottetour', dr: '카이로', dest: '카이로', country: '이집트', city: '이집트', ck: 'egypt', cok: 'africa', cik: 'egypt', nk: 'egypt', ct: 'egypt/egypt', cit: 'egypt,cairo,luxor' },
}

describe('termAppearsInHaystack — 남의 단어 속 니스·파리 오매칭 금지', () => {
  it('비즈니스·사파리 속에서는 니스·파리로 잡히지 않는다', () => {
    expect(termAppearsInHaystack('니스', '[비즈니스] 아프리카 일주')).toBe(false)
    expect(termAppearsInHaystack('파리', '단독 사막사파리 두바이')).toBe(false)
  })
  it('지명으로 쓰인 니스·파리는 계속 잡힌다', () => {
    expect(termAppearsInHaystack('니스', '리스본IN-니스OUT')).toBe(true)
    expect(termAppearsInHaystack('니스', '남프랑스 니스 3일')).toBe(true)
    expect(termAppearsInHaystack('파리', '파리 3박 5일')).toBe(true)
    expect(termAppearsInHaystack('파리', '#파리 야경')).toBe(true)
  })
})

describe('허브 하위분류 — 실제 상품 재현', () => {
  it.each([
    ['pkg-lt-0043', 'europe-me', '아프리카'],
    ['pkg-vg-0058', 'south-america', '페루'],
    ['pkg-lt-0103', 'europe-me', '그리스'],
    ['pkg-hn-0052', 'europe-me', '중동'],
    ['pkg-vg-0030', 'europe-me', '튀르키예'],
    ['pkg-yb-0062', 'europe-me', '서유럽'],
    ['pkg-lt-0086', 'europe-me', '이집트'],
  ])('%s → %s / %s', (slug, tab, label) => {
    expect(section(F[slug]!)).toEqual({ tab, label })
  })

  it('그리스+튀르키예 복합인데 목적지(pd)가 비어도 서유럽으로 되돌아가지 않고 제목에 먼저 나온 나라로 간다', () => {
    const base = F['pkg-lt-0103']!
    const mk = (title: string, pd: string): Fx => ({ ...base, slug: 'mun-synth', title, pd, dr: pd, dest: pd, ck: '', cik: '', nk: '', ct: '', cit: '' })
    expect(section(mk('그리스/튀르키예(터키) 2개국 일주 10일', ''))).toEqual({ tab: 'europe-me', label: '그리스' })
    expect(section(mk('튀르키예/그리스 2개국 일주 10일', ''))).toEqual({ tab: 'europe-me', label: '튀르키예' })
    // pd가 있으면 기존대로 pd 우선(그리스/튀르키예 pd=카파도키아 → 튀르키예)
    expect(section(mk('그리스/튀르키예(터키) 2개국 일주 9일', '카파도키아'))).toEqual({ tab: 'europe-me', label: '튀르키예' })
  })

  it('바뀌면 안 되는 상품은 그대로다(시칠리아·남프랑스스페인·이집트+요르단)', () => {
    expect(section(F['pkg-lt-0058']!)).toEqual({ tab: 'europe-me', label: '서유럽' })
    expect(section(F['pkg-ky-0012']!)).toEqual({ tab: 'europe-me', label: '스페인/포르투갈' })
    expect(section(F['pkg-nl-0035']!)).toEqual({ tab: 'europe-me', label: '이집트' })
  })
})
