import { describe, expect, it } from 'vitest'
import {
  isSupraNationalRegionPlaceLabel,
  resolvePublicRegionPlaceLabel,
  resolveSingleCountryLabelForProduct,
} from '@/lib/public-region-place-label'
import { resolveOverseasCountryRowLabelForBrowse } from '@/lib/overseas-display-buckets'
import { matchProductToOverseasNode } from '@/lib/match-overseas-product'
import { resolvePublicProductHeroSeoKeywordOverlay } from '@/lib/public-product-hero-seo-keyword'
import { buildOverseasHubCatalogSectionsForUrl } from '@/lib/overseas-hub-catalog-sections'
import { resolveOverseasMegaMenuSubgroupLabelFromCountryRow } from '@/lib/overseas-mega-region-city-group'
import { buildRegisterPublicImageHeroSeoKeywords } from '@/lib/register-public-image-hero-seo-line-candidate'

/**
 * 사장님 2026-12-01 17:30 「아직도 봉투어 오스트리아가 유럽으로 나와」
 * 노랑풍선 pkg-yb-0175(동유럽 3국 9일, DB primaryDestination=유럽, country=오스트리아, 태그 체코·오스트리아·헝가리)가
 * 유럽/중동/아프리카 탭 목록에서 「유럽」 구역에, 사진 위 문구도 「유럽 · 2대궁전+2대야경 …」으로 나왔다.
 * 기준: 단일 국가 상품은 국가, 다국가 상품만 지역 묶음(넓은 「유럽」이 아니라 동유럽 같은 메뉴 열).
 */

/** DB 실제 값(2026-12-01 SELECT) 그대로 — pkg-yb-0175 */
const YB0175 = {
  title: '동유럽 3국 9일 OZ #특급호텔1박 #2대궁전+2대야경 #멜크수도원 #소도시',
  originSource: 'ybtour',
  primaryDestination: '유럽',
  destination: '유럽',
  destinationRaw: null,
  primaryRegion: null,
  country: '오스트리아',
  city: '오스트리아',
  countryKey: 'austria',
  continentKey: 'europe-me',
  cityKey: null,
  nodeKey: 'at',
  countryTags: [
    { countryKey: 'austria', nodeKey: 'austria' },
    { countryKey: 'hungary', nodeKey: 'hungary' },
    { countryKey: 'czech', nodeKey: 'czech' },
  ],
  cityTags: [],
  publicImageHeroSeoKeywordsJson: JSON.stringify(['2대궁전+2대야경', '멜크수도원', '소도시']),
  publicImageHeroSeoLine: '2대궁전+2대야경 · 멜크수도원 · 소도시',
}

/** 같은 목적지 값(유럽)인데 실제로는 오스트리아 한 나라만 가는 상품(가짜 데이터) */
const AUSTRIA_ONLY = {
  ...YB0175,
  title: '오스트리아 일주 8일 #비엔나 #잘츠부르크 #할슈타트',
  countryTags: [{ countryKey: 'austria', nodeKey: 'austria' }],
}

const tagKeys = (p: { countryTags: { countryKey: string }[] }) => p.countryTags.map((t) => t.countryKey)

describe('isSupraNationalRegionPlaceLabel', () => {
  it('권역 이름만 true — 도시·국가·일본 지방·중국 도시 묶음은 false', () => {
    for (const s of ['유럽', '동남아', '미주', '유럽/중동/아프리카', '유럽 · 중동 · 아프리카', '동유럽', '중남미', '지중해', '발트3국', '코카서스 3국']) {
      expect(isSupraNationalRegionPlaceLabel(s), s).toBe(true)
    }
    for (const s of ['오스트리아', '오사카', '간사이', '미서부', '하와이', '산동 · 칭다오 · 연태', '체코 · 프라하', '']) {
      expect(isSupraNationalRegionPlaceLabel(s), s).toBe(false)
    }
  })
})

describe('resolvePublicRegionPlaceLabel — 단일 국가=국가, 다국가=좁은 권역', () => {
  it('pkg-yb-0175(3국) 「유럽」 → 동유럽 (오스트리아도 유럽도 아님)', () => {
    expect(resolvePublicRegionPlaceLabel('유럽', { ...YB0175, countryTagKeys: tagKeys(YB0175) })).toBe('동유럽')
  })
  it('오스트리아 단독 상품 「유럽」 → 오스트리아', () => {
    expect(resolvePublicRegionPlaceLabel('유럽', { ...AUSTRIA_ONLY, countryTagKeys: tagKeys(AUSTRIA_ONLY) })).toBe('오스트리아')
  })
  it('단일 국가 판정: 제목에 「N국」이 있으면 태그가 1개여도 다국가', () => {
    expect(
      resolveSingleCountryLabelForProduct({ title: '동유럽 3국 9일', countryKey: 'austria', countryTagKeys: ['austria'] }),
    ).toBeNull()
    expect(resolveSingleCountryLabelForProduct({ title: '비엔나 8일', countryKey: 'austria', countryTagKeys: [] })).toBe(
      '오스트리아',
    )
  })
  it('태그는 다국가인데 제목 권역이 없으면 태그가 모두 속한 메뉴 열', () => {
    expect(
      resolvePublicRegionPlaceLabel('유럽', { title: '프라하·비엔나·부다페스트 9일', countryTagKeys: ['czech', 'austria', 'hungary'] }),
    ).toBe('동유럽')
  })
  it('단일 국가 + 다른 권역 이름(동남아·미주·아시아·아프리카)도 국가로', () => {
    expect(resolvePublicRegionPlaceLabel('동남아', { title: '다낭 5일', countryTagKeys: ['vietnam'] })).toBe('베트남')
    expect(resolvePublicRegionPlaceLabel('미주', { title: '뉴욕 7일', countryTagKeys: ['united-states'] })).toBe('미국')
    expect(resolvePublicRegionPlaceLabel('아시아', { title: '연태 골프 3일', countryTagKeys: ['china'] })).toBe('중국')
    expect(resolvePublicRegionPlaceLabel('동유럽', { title: '프라하 5일', countryTagKeys: ['czech'] })).toBe('체코')
  })
  it('다국가 + 이미 좁은 권역(코카서스 3국·중남미)은 그대로 지역 묶음', () => {
    expect(
      resolvePublicRegionPlaceLabel('코카서스 3국', { title: '코카서스 3국 10일', countryTagKeys: ['azerbaijan', 'georgia', 'armenia'] }),
    ).toBe('코카서스 3국')
    expect(
      resolvePublicRegionPlaceLabel('중남미', { title: '중남미 7개국 20일', countryTagKeys: ['mexico', 'peru', 'brazil'] }),
    ).toBe('중남미')
  })
  it('권역이 아닌 라벨은 손대지 않음', () => {
    for (const s of ['오사카', '간사이', '미서부', '산동 · 칭다오 · 연태 · 제남 · 위해', '체코']) {
      expect(resolvePublicRegionPlaceLabel(s, { title: 'x', countryTagKeys: ['japan'] })).toBe(s)
    }
  })
})

describe('목록 구역 라벨(countryRowLabel) — 수집·등록 공급사 무관 같은 SSOT', () => {
  it('pkg-yb-0175: 매칭이 권역(group)뿐이어도 「유럽」이 아니라 동유럽', () => {
    const match = matchProductToOverseasNode(YB0175 as never)
    expect(resolveOverseasCountryRowLabelForBrowse(YB0175 as never, match)).toBe('동유럽')
  })
  it('오스트리아 단독 + 목적지 「유럽」 → 오스트리아', () => {
    const match = matchProductToOverseasNode(AUSTRIA_ONLY as never)
    expect(resolveOverseasCountryRowLabelForBrowse(AUSTRIA_ONLY as never, match)).toBe('오스트리아')
  })
  it('국가 leaf 매칭 상품은 기존 그대로', () => {
    const p = { ...YB0175, title: '비엔나 5일', primaryDestination: '오스트리아', destination: '오스트리아' }
    const match = matchProductToOverseasNode(p as never)
    expect(resolveOverseasCountryRowLabelForBrowse(p as never, match)).toBe('오스트리아')
  })
})

describe('유럽/중동/아프리카 탭 목록 — 「유럽」 구역이 생기지 않음', () => {
  function item(id: string, p: typeof YB0175) {
    const match = matchProductToOverseasNode(p as never)
    const countryRowLabel = resolveOverseasCountryRowLabelForBrowse(p as never, match)
    return {
      id,
      title: p.title,
      originSource: p.originSource,
      primaryDestination: p.primaryDestination,
      countryRowLabel,
      // 같은 geo 키 두 번째 상품부터 쓰는 캐시 경로와 같은 계산
      browseMegaSubgroupLabel: resolveOverseasMegaMenuSubgroupLabelFromCountryRow('europe-me', countryRowLabel),
      overseasBucket: 'europe_me_af',
      sportsThemeTags: [],
    }
  }
  it('pkg-yb-0175 는 동유럽 구역, 오스트리아 단독은 동유럽(오스트리아=동유럽 열) 구역', () => {
    const sections = buildOverseasHubCatalogSectionsForUrl(
      [item('yb0175', YB0175), item('at-only', AUSTRIA_ONLY)] as never,
      new URLSearchParams('region=europe-me'),
    )
    const labels = sections.map((s) => s.label)
    expect(labels).not.toContain('유럽')
    const east = sections.find((s) => s.label === '동유럽')
    expect(east?.items.map((i) => i.id).sort()).toEqual(['at-only', 'yb0175'])
  })
})

describe('사진 위 문구(목록·상세 공통 resolvePublicProductHeroSeoKeywordOverlay)', () => {
  const base = (p: typeof YB0175, withGeo: boolean) => ({
    storedRegisterSeoKeywordsJson: p.publicImageHeroSeoKeywordsJson,
    storedRegisterSeoLine: p.publicImageHeroSeoLine,
    seoCaptionFromAsset: null,
    title: p.title,
    primaryDestination: p.primaryDestination,
    destination: p.destination,
    duration: '9일',
    originSource: p.originSource,
    ...(withGeo ? { country: p.country, countryKey: p.countryKey, countryTagKeys: tagKeys(p) } : {}),
  })
  it('pkg-yb-0175: 「유럽 · 2대궁전+2대야경 …」 → 「동유럽 · 2대궁전+2대야경 · 멜크수도원 · 소도시」', () => {
    expect(resolvePublicProductHeroSeoKeywordOverlay(base(YB0175, true))).toBe('동유럽 · 2대궁전+2대야경 · 멜크수도원 · 소도시')
    // 국가 값이 없는 호출처(제목만)도 제목 권역으로 같은 결과
    expect(resolvePublicProductHeroSeoKeywordOverlay(base(YB0175, false))).toBe('동유럽 · 2대궁전+2대야경 · 멜크수도원 · 소도시')
  })
  it('오스트리아 단독: 첫 토큰 오스트리아', () => {
    expect(resolvePublicProductHeroSeoKeywordOverlay(base(AUSTRIA_ONLY, true))).toBe(
      '오스트리아 · 2대궁전+2대야경 · 멜크수도원 · 소도시',
    )
  })
  it('키워드 안의 권역 토큰도 교정·중복 제거(영국 단독 「유럽/중동/아프리카」 토큰 → 영국, 중복이라 빠짐)', () => {
    expect(
      resolvePublicProductHeroSeoKeywordOverlay({
        storedRegisterSeoKeywordsJson: JSON.stringify(['일정표 기재 식사', '전용 차량비', '유럽/중동/아프리카']),
        title: '영국 일주 9일',
        primaryDestination: '영국',
        destination: '영국',
        originSource: 'lottetour',
        countryKey: 'united-kingdom',
        countryTagKeys: ['united-kingdom'],
      }),
    ).toBe('영국 · 일정표 기재 식사 · 전용 차량비')
  })
  it('저장 한 줄 경로(키워드 JSON 없음)도 첫 토큰 권역 교정', () => {
    expect(
      resolvePublicProductHeroSeoKeywordOverlay({
        storedRegisterSeoLine: '유럽 · 직항 · 야경투어포함',
        title: '[부산출발] 동유럽 3국 9일 OZ #전일정1급호텔 #야경투어포함',
        primaryDestination: '유럽',
        originSource: 'ybtour',
        countryTagKeys: ['austria', 'czech', 'hungary'],
      }),
    ).toBe('동유럽 · 직항 · 야경투어포함')
  })
  it('권역이 없는 문구는 그대로', () => {
    expect(
      resolvePublicProductHeroSeoKeywordOverlay({
        storedRegisterSeoKeywordsJson: JSON.stringify(['가성비추천', '도톤보리즐기기', '교토산책']),
        title: '오사카/교토 4일',
        primaryDestination: '오사카',
        originSource: 'hanatour',
        countryTagKeys: ['japan'],
      }),
    ).toBe('오사카 · 가성비추천 · 도톤보리즐기기 · 교토산책')
  })
})

describe('등록 경로(모든 공급사 공통 buildRegisterPublicImageHeroSeoKeywords) — 넓은 권역은 키워드로 저장 안 함', () => {
  it('목적지 「유럽」만 있는 신규 상품: 키워드에 「유럽」 없음', () => {
    const kws = buildRegisterPublicImageHeroSeoKeywords({
      rawBodyText: '',
      title: '동유럽 3국 9일 OZ #특급호텔1박 #2대궁전+2대야경 #멜크수도원 #소도시',
      primaryDestination: '유럽',
      destination: '유럽',
      duration: '7박 9일',
      originSourceForFallback: 'ybtour',
    } as never)
    expect(kws ?? []).not.toContain('유럽')
  })
})
