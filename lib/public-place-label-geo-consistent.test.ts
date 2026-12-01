import { describe, expect, it } from 'vitest'
import {
  resolveGeoConsistentDestinationFields,
  resolveGeoContradictedPlaceLabel,
  resolvePublicProductPlaceLabel,
} from '@/lib/public-region-place-label'
import {
  resolvePublicBrowseCardTitle,
  resolvePublicDetailHeroTitles,
} from '@/lib/bongtour-product-display-title-ssot'
import { resolvePublicProductHeroSeoKeywordOverlay } from '@/lib/public-product-hero-seo-keyword'
import {
  applyGeoConsistentPlaceLabelsToDetailModel,
  detailPlaceGeoFromRow,
} from '@/lib/product-public-detail/geo-consistent-place-render'
import type { ProductPublicDetailRenderModel } from '@/lib/product-public-detail/types'
import { deriveTripNightsDays } from '@/lib/derive-trip-nights-days'
import { resolveYbtourRegisterDestination } from '@/lib/ybtour-register-destination-from-paste'
import { resolveKyowontourRegisterDestination } from '@/lib/kyowontour-register-api-parse'
import { resolveModetourRegisterDestination } from '@/lib/modetour-register-destination-from-paste'
import { resolveLottetourRegisterDestination } from '@/lib/lottetour-register-destination-from-paste'
import { resolveHanatourRegisterDestination } from '@/lib/hanatour-register-destination-from-paste'
import { resolveVerygoodtourRegisterDestination } from '@/lib/verygoodtour-register-destination-from-paste'
import { alignDestinationToMegaMenuLeaf } from '@/lib/align-destination-to-mega-menu-leaf'
import { matchProductToOverseasNode } from '@/lib/match-overseas-product'
import { resolveOverseasCountryRowLabelForBrowse } from '@/lib/overseas-display-buckets'
import {
  resolveOverseasHubMegaSubgroupDisplayLabel,
  resolveOverseasMegaMenuSubgroupLabelForBrowse,
  resolveOverseasMegaMenuSubgroupLabelFromCountryRow,
} from '@/lib/overseas-mega-region-city-group'
import { buildOverseasHubCatalogFetchQueryKey } from '@/lib/products-browse-hub-query'
import { OVERSEAS_HUB_CATALOG_CLIENT_VERSION } from '@/lib/overseas-hub-catalog-version'
import { buildPublicProductDescription } from '@/lib/site-metadata'

/**
 * 사장님 2026-12-01 18:21 「https://bongtour.com/products/pkg-lt-0076 왜 이게 프랑스 7박 10일일까?」
 * 롯데관광 pkg-lt-0076 = 코카서스 3개국 10일(아제르바이잔 바쿠·셰키 → 조지아 트빌리시·카즈베기 → 아르메니아 예레반).
 * DB primaryDestination·destination·destinationRaw 가 「프랑스」(제목 「비즈니스」 속 「니스」를 니스(프랑스)로 읽은 옛 값).
 * 기준: 상세 큰 제목 = 도시(다국가는 좁은 권역)+N박N일, 실제 일정과 맞을 것. DB·title 은 바꾸지 않는다.
 */

/** DB 실제 값(2026-12-01 18:3x KST SELECT) 그대로 — pkg-lt-0076 */
const LT0076 = {
  title: '[비즈니스/클래스] [EK] 『신과 인간의 경계, 카즈베기를 마주하다!』코카서스 3개국 10일',
  duration: '7박 10일',
  primaryDestination: '프랑스',
  destination: '프랑스',
  destinationRaw: '프랑스',
  primaryRegion: null,
  country: 'caucasus',
  countryKey: 'caucasus',
  cityKey: null,
  countryTags: [{ countryKey: 'georgia' }, { countryKey: 'azerbaijan' }, { countryKey: 'armenia' }],
  publicImageHeroSeoLine: '비즈니스 · 클래스 · 7박10일',
  publicImageHeroSeoKeywordsJson: '["비즈니스","클래스","7박10일"]',
  /** ItineraryDay 1~10 (hotelText) — 1일 인천 23:55 출발 기내, 9일 예레반→두바이·10일 03:40 두바이 출발 */
  itineraryHotels: [
    null,
    '[바쿠] 윈드햄 바쿠(Wyndham Baku)',
    '[셰키] 팰리스 호텔(Sheki Palace Hotel)',
    '[트빌리시] 쉐라톤 트빌리시(Sheraton Grand Tbilisi Metechi Palace)',
    null, // 5일 카즈베기 — rawMeta dayHotelPlans 「상세보기」(숙박 있음, 이름 미기재)
    '[트빌리시] 쉐라톤 트빌리시(Sheraton Grand Tbilisi Metechi Palace)',
    '[예레반] 그랜드 호텔(Grand Hotel Yerevan - Small Luxury Hotels of the World)',
    '[예레반] 그랜드 호텔(Grand Hotel Yerevan - Small Luxury Hotels of the World)',
    null,
    '숙박 없음(귀국)',
  ],
}
const geo0076 = {
  title: LT0076.title,
  country: LT0076.country,
  countryKey: LT0076.countryKey,
  countryTagKeys: LT0076.countryTags.map((t) => t.countryKey),
}

describe('pkg-lt-0076 프랑스 7박 10일 — 목적지 나라가 상품 국가와 모순', () => {
  it('수정 전 동작 기록: DB 값 그대로면 상세 큰 제목이 「프랑스 7박 10일」', () => {
    const h = resolvePublicDetailHeroTitles({
      title: LT0076.title,
      duration: LT0076.duration,
      primaryDestination: LT0076.primaryDestination,
      destination: LT0076.destination,
      primaryRegion: null,
    })
    expect(h.heroTitle).toBe('프랑스 7박 10일')
  })

  it('프랑스는 태그(조지아·아제르바이잔·아르메니아)·countryKey(caucasus)·제목 어디에도 없다 → 코카서스 3국', () => {
    expect(resolveGeoContradictedPlaceLabel('프랑스', geo0076)).toBe('코카서스 3국')
    expect(resolvePublicProductPlaceLabel('프랑스', geo0076)).toBe('코카서스 3국')
    // 상세 화면처럼 태그 없이 countryKey만 있어도 같은 결과
    // 국가 태그 없이 countryKey만이면 판단하지 않는다(다국가 오판 방지)
    expect(resolveGeoContradictedPlaceLabel("프랑스", { title: LT0076.title, countryKey: "caucasus" })).toBeNull()
  })

  it('교정 값으로 상세 큰 제목 = 「코카서스 3국 7박 10일」 (박일은 그대로 — 일정 10일·호텔 7박)', () => {
    const fixed = resolveGeoConsistentDestinationFields(
      { primaryDestination: LT0076.primaryDestination, destination: LT0076.destination, destinationRaw: LT0076.destinationRaw },
      geo0076,
    )
    expect(fixed).toEqual({ primaryDestination: '코카서스 3국', destination: '코카서스 3국', destinationRaw: '코카서스 3국' })
    const h = resolvePublicDetailHeroTitles({
      title: LT0076.title,
      duration: LT0076.duration,
      primaryDestination: fixed.primaryDestination,
      destination: fixed.destination,
      primaryRegion: null,
    })
    expect(h.heroTitle).toBe('코카서스 3국 7박 10일')
    expect(h.heroTitle).not.toContain('프랑스')
    // 옆 정보 카드의 원 상품명은 Product.title 그대로
    expect(h.listingTitle).toContain('코카서스 3개국 10일')
  })

  it('박일 근거: 일정 10일 = 제목 10일, 숙박 있는 날 7일(2~8일), 1·9일 기내 → 7박 10일 유지', () => {
    expect(LT0076.itineraryHotels.length).toBe(10)
    const nightsWithStay = LT0076.itineraryHotels
      .slice(0, 9)
      .filter((h, i) => (h != null && !/숙박\s*없음|기내/.test(h)) || i === 4).length
    expect(nightsWithStay).toBe(7)
    expect(deriveTripNightsDays({ duration: LT0076.duration, title: LT0076.title }).label).toBe('7박 10일')
  })

  it('목록 카드 제목도 같은 교정 값으로 「코카서스 3국 7박 10일」', () => {
    const fixed = resolveGeoConsistentDestinationFields(
      { primaryDestination: LT0076.primaryDestination, destination: LT0076.destination, destinationRaw: LT0076.destinationRaw },
      geo0076,
    )
    const card = resolvePublicBrowseCardTitle(
      {
        title: LT0076.title,
        duration: LT0076.duration,
        primaryDestination: resolvePublicProductPlaceLabel(fixed.primaryDestination, geo0076),
        destination: fixed.destination,
        destinationRaw: fixed.destinationRaw,
        primaryRegion: null,
        countryRowLabel: LT0076.country,
        cityKey: null,
        countryKey: LT0076.countryKey,
      },
      LT0076.title,
    )
    expect(card.cardTitle).toBe('코카서스 3국 7박 10일')
  })

  it('사진 위 문구 첫 토큰도 프랑스가 아니다 (상세 build·목록 입력: country·countryKey·국가 태그)', () => {
    const o = resolvePublicProductHeroSeoKeywordOverlay({
      storedRegisterSeoKeywordsJson: LT0076.publicImageHeroSeoKeywordsJson,
      storedRegisterSeoLine: LT0076.publicImageHeroSeoLine,
      seoCaptionFromAsset: null,
      title: LT0076.title,
      primaryDestination: LT0076.primaryDestination,
      destination: LT0076.destination,
      duration: LT0076.duration,
      originSource: 'lottetour',
      country: LT0076.country,
      countryKey: LT0076.countryKey,
      countryTagKeys: geo0076.countryTagKeys,
    })
    expect(String(o ?? '')).toBe('코카서스 3국 · 비즈니스 · 클래스 · 7박10일')
  })
})

describe('상세 render model 후처리 — 저장 payload 캐시에도 적용', () => {
  const slimRow = {
    id: 'cmtd7xqv004tpea0fk278ipit',
    title: LT0076.title,
    country: LT0076.country,
    countryKey: LT0076.countryKey,
    countryTags: LT0076.countryTags,
  }
  const model = {
    variant: 'package',
    viewProduct: {
      title: LT0076.title,
      primaryDestination: '프랑스',
      destination: '프랑스',
      duration: '7박 10일',
      heroImageSeoKeywordOverlay: '프랑스 · 비즈니스 · 클래스 · 7박10일',
    },
    seo: {
      productDescription: `${LT0076.title} (프랑스)의 일정·출발 정보와 여행 안내를 확인할 수 있습니다.`,
    },
  } as unknown as ProductPublicDetailRenderModel

  it('slim 행에서 국가 값을 읽는다', () => {
    expect(detailPlaceGeoFromRow(slimRow)).toEqual({
      title: LT0076.title,
      country: 'caucasus',
      countryKey: 'caucasus',
      countryTagKeys: ['georgia', 'azerbaijan', 'armenia'],
    })
    expect(detailPlaceGeoFromRow({ id: 'x' })).toBeNull()
  })

  it('목적지·정보 줄·사진 위 문구·JSON-LD 설명의 프랑스 → 코카서스 3국', () => {
    const out = applyGeoConsistentPlaceLabelsToDetailModel(model, detailPlaceGeoFromRow(slimRow))
    const vp = out.viewProduct as unknown as Record<string, string>
    expect(vp.primaryDestination).toBe('코카서스 3국')
    expect(vp.destination).toBe('코카서스 3국')
    expect(vp.heroImageSeoKeywordOverlay).toBe('코카서스 3국 · 비즈니스 · 클래스 · 7박10일')
    expect((out.seo as unknown as Record<string, string>).productDescription).toContain('(코카서스 3국)의 일정')
    // 원 상품명·박일은 그대로
    expect(vp.title).toBe(LT0076.title)
    expect(vp.duration).toBe('7박 10일')
    const hero = resolvePublicDetailHeroTitles({
      title: vp.title,
      duration: vp.duration,
      primaryDestination: vp.primaryDestination,
      destination: vp.destination,
      primaryRegion: null,
    })
    expect(hero.heroTitle).toBe('코카서스 3국 7박 10일')
  })

  it('국가 값이 없으면 아무것도 바꾸지 않는다', () => {
    expect(applyGeoConsistentPlaceLabelsToDetailModel(model, null)).toBe(model)
  })
})

describe('모순이 아니면 그대로 (실 DB 값)', () => {
  it('fim-yb-0001 동유럽 4국 — 오스트리아는 태그에 있음', () => {
    const geo = {
      title: '동유럽 4국 9일 (폴란드, 체코, 오스트리아, 헝가리)',
      country: '오스트리아',
      countryKey: 'austria',
      countryTagKeys: ['austria', 'czech', 'hungary', 'poland'],
    }
    expect(resolveGeoContradictedPlaceLabel('오스트리아', geo)).toBeNull()
  })

  it('fit-ky-0004 파리+스위스+이탈리아 — 프랑스는 태그에 있음', () => {
    const geo = {
      title: '[파리+스위스+이탈리아 12일][반자유] 공항픽업/가이드투어/세느강유람선',
      countryKey: 'italy',
      countryTagKeys: ['france', 'italy', 'switzerland'],
    }
    expect(resolveGeoContradictedPlaceLabel('프랑스', geo)).toBeNull()
  })

  it('태그가 빠져 있어도 제목에 그 나라 지명(프라하)이 나오면 공급사 원문 근거 — 그대로 (pkg-nl-0021)', () => {
    const geo = { title: '부다페스트 | 비엔나 | 프라하', country: '헝가리', countryKey: 'hungary', countryTagKeys: ['hungary'] }
    expect(resolveGeoContradictedPlaceLabel('체코', geo)).toBeNull()
  })

  it('상품 국가가 권역 키(서유럽)면 그 열의 나라는 모순 아님', () => {
    expect(
      resolveGeoContradictedPlaceLabel('프랑스', { title: '서유럽 3국 9일', countryKey: 'western-europe', countryTagKeys: ['western-europe'] }),
    ).toBeNull()
  })

  it('국가 데이터가 없거나 도시·권역 라벨이면 판단하지 않는다', () => {
    expect(resolveGeoContradictedPlaceLabel('프랑스', { title: '여행' })).toBeNull()
    expect(resolveGeoContradictedPlaceLabel('오사카', { title: 'x', countryKey: 'italy', countryTagKeys: ['italy'] })).toBeNull()
    expect(resolveGeoContradictedPlaceLabel('동유럽', { title: 'x', countryKey: 'italy', countryTagKeys: ['italy'] })).toBeNull()
  })

  it('pkg-yb-0108 오키나와(일본 지방 라벨)는 국가 대조 대상이 아니다', () => {
    expect(
      resolveGeoContradictedPlaceLabel('오키나와', {
        title: '#아시아나항공 #비치리조트연박 #돌고래쇼 #1일자유',
        country: '일본',
        countryKey: 'japan',
        countryTagKeys: ['japan'],
      }),
    ).toBeNull()
  })

  it('pkg-yb-0145 서유럽 3개국 — 이탈리아는 태그에 있음 (countryKey=switzerland 여도 그대로)', () => {
    expect(
      resolveGeoContradictedPlaceLabel('이탈리아', {
        title: '[부산출발] [옐로팡딜] 서유럽 3개국 10일 EK #밤출발 #A380탑승 #루체른 #리기산 #LOK7 #나/폼/소 #바티칸',
        country: '스위스',
        countryKey: 'switzerland',
        countryTagKeys: ['france', 'italy', 'spain', 'switzerland', 'united-arab-emirates'],
      }),
    ).toBeNull()
  })

  it('「비즈니스」 속 「니스」는 제목 언급이 아니다 (지명 경계)', () => {
    expect(resolveGeoContradictedPlaceLabel('프랑스', { title: '[비즈니스] 이집트 일주 10일', countryKey: 'egypt', countryTagKeys: ['egypt'] })).toBe('이집트')
  })
})

describe('신규 등록 경로 — 모든 공급사 목적지 해석이 「비즈니스」를 프랑스로 읽지 않는다', () => {
  const titles = [
    LT0076.title,
    '[비즈니스] 코카서스 3국 10일',
    '비즈니스클래스 이집트 일주 10일',
  ]
  for (const t of titles) {
    it(t, () => {
      const got = [
        resolveYbtourRegisterDestination({ title: t }).primaryDestination,
        resolveKyowontourRegisterDestination(t).primaryDestination,
        resolveModetourRegisterDestination({ title: t }).primaryDestination,
        resolveLottetourRegisterDestination({ title: t }).primaryDestination,
        resolveHanatourRegisterDestination({ title: t }).primaryDestination,
        resolveVerygoodtourRegisterDestination({ title: t }).primaryDestination,
        alignDestinationToMegaMenuLeaf({ current: '', title: t }).destination,
      ]
      for (const g of got) expect(String(g ?? '')).not.toContain('프랑스')
    })
  }
})

/**
 * 봉실장 12/01 18:41 추가 범위 — 라이브 /products/pkg-yb-0175 상세 큰 제목 아래 줄 「유럽 9일」,
 * 정보 줄 「EEP1260 · 유럽 · 9일」(넓은 권역 유럽). PR204 기준: 다국가 = 좁은 권역(동유럽).
 * DB 실제 값(2026-12-01 SELECT) 그대로.
 */
const EAST_EU_TAGS = [
  { countryKey: 'austria' },
  { countryKey: 'czech' },
  { countryKey: 'hungary' },
]
const YB_EAST_EU = [
  {
    slug: 'pkg-yb-0175',
    title: '동유럽 3국 9일 OZ #특급호텔1박 #2대궁전+2대야경 #멜크수도원 #소도시',
    duration: '9일',
    country: '오스트리아',
    countryKey: 'austria',
    countryTags: EAST_EU_TAGS,
    hero: '동유럽 9일',
  },
  {
    slug: 'pkg-yb-0154',
    title: '[부산출발] 동유럽 3국 9일 OZ #전일정1급호텔 #야경투어포함',
    duration: '',
    country: '오스트리아',
    countryKey: 'austria',
    countryTags: EAST_EU_TAGS,
    hero: '동유럽 9일',
  },
  {
    slug: 'pkg-yb-0237',
    title: '동유럽 3국 8일 #짧고알차게 #쉔부른궁전 #2대야경투어 #인솔자동행',
    duration: '8일',
    country: '헝가리',
    countryKey: 'hungary',
    countryTags: [...EAST_EU_TAGS, { countryKey: 'united-arab-emirates' }],
    hero: '동유럽 8일',
  },
] as const

describe('상세 큰 제목·정보 줄 — 넓은 권역(유럽)은 PR204 좁은 권역으로 (pkg-yb-0175 등)', () => {
  for (const p of YB_EAST_EU) {
    it(`${p.slug}: 수정 전 큰 제목은 「… 유럽 N일」 조합 깨짐, 수정 후 「${p.hero}」·정보 줄 동유럽`, () => {
      const before = resolvePublicDetailHeroTitles({
        title: p.title,
        duration: p.duration,
        primaryDestination: '유럽',
        destination: '유럽',
        primaryRegion: null,
      })
      expect(before.heroTitle).not.toBe(p.hero)

      const model = {
        viewProduct: {
          title: p.title,
          duration: p.duration,
          primaryDestination: '유럽',
          destination: '유럽',
          heroImageSeoKeywordOverlay: '동유럽 · 2대궁전+2대야경 · 멜크수도원 · 소도시',
        },
        seo: { productDescription: `${p.title} (유럽)의 일정·출발 정보` },
      } as unknown as ProductPublicDetailRenderModel
      const geo = detailPlaceGeoFromRow({
        title: p.title,
        country: p.country,
        countryKey: p.countryKey,
        countryTags: [...p.countryTags],
      })
      const out = applyGeoConsistentPlaceLabelsToDetailModel(model, geo) as unknown as {
        viewProduct: Record<string, string>
        seo: Record<string, string>
      }
      // 정보 줄(destination)·큰 제목 입력(primaryDestination)
      expect(out.viewProduct.destination).toBe('동유럽')
      expect(out.viewProduct.primaryDestination).toBe('동유럽')
      // 사진 문구는 PR204 로 이미 동유럽 — 그대로
      expect(out.viewProduct.heroImageSeoKeywordOverlay).toBe('동유럽 · 2대궁전+2대야경 · 멜크수도원 · 소도시')
      expect(out.seo.productDescription).toContain('(동유럽)의 일정')

      const after = resolvePublicDetailHeroTitles({
        title: p.title,
        duration: p.duration,
        primaryDestination: out.viewProduct.primaryDestination,
        destination: out.viewProduct.destination,
        primaryRegion: null,
      })
      expect(after.heroTitle).toBe(p.hero)
      expect(after.heroTitle).not.toMatch(/(^|\s)유럽\s/)
      expect(after.listingTitle).toBe(p.title)
    })
  }

  it('단일 국가 상품의 넓은 권역 목적지는 국가명으로 (PR204 단일 국가=국가)', () => {
    const model = {
      viewProduct: { title: '스위스 일주 8일', duration: '8일', primaryDestination: '유럽', destination: '유럽' },
      seo: {},
    } as unknown as ProductPublicDetailRenderModel
    const geo = detailPlaceGeoFromRow({
      title: '스위스 일주 8일',
      country: '스위스',
      countryKey: 'switzerland',
      countryTags: [{ countryKey: 'switzerland' }],
    })
    const out = applyGeoConsistentPlaceLabelsToDetailModel(model, geo) as unknown as { viewProduct: Record<string, string> }
    expect(out.viewProduct.destination).toBe('스위스')
  })

  it('공백·줄바꿈만 다른 목적지 문자열은 건드리지 않는다', () => {
    const v = '일본 지방세\n\n항공\n출국'
    const model = {
      viewProduct: { title: '일본 3일', duration: '3일', primaryDestination: v, destination: v },
      seo: {},
    } as unknown as ProductPublicDetailRenderModel
    const geo = detailPlaceGeoFromRow({ title: '일본 3일', country: '일본', countryKey: 'japan', countryTags: [{ countryKey: 'japan' }] })
    const out = applyGeoConsistentPlaceLabelsToDetailModel(model, geo)
    expect(out).toBe(model)
  })

  it('넓은 권역(유럽) 그대로면 상세 큰 제목 단축 규칙은 쓰지 않는다 (좁은 권역만)', () => {
    const r = resolvePublicDetailHeroTitles({
      title: '동유럽 3국 9일 OZ',
      duration: '9일',
      primaryDestination: '코카서스 3국',
      destination: '코카서스 3국',
      primaryRegion: null,
    })
    expect(r.heroTitle).toBe('코카서스 3국 9일')
  })
})

/**
 * 사장님 12/01 19:06 「메가메뉴로 유럽들어가면 그래」 — 메가메뉴 유럽(europe-me) 목록 화면 섹션 제목 「유럽」·사진 위 「유럽 · …」.
 * 원인: PR204 이전 코드로 만든 허브 전량 카탈로그(같은 URL hubCatalog=10, 서버 캐시 키 products-browse-v22)가 배포 뒤에도
 * 재사용됨(옛 payload countryRowLabel=「유럽」 → 섹션 「유럽」). 현재 코드 그룹핑은 동유럽 — 여기서 고정하고, 캐시 버전을 올려 옛 카탈로그를 끊는다.
 */

describe('메가메뉴 유럽(europe-me) 권역 목록 그룹핑 — 섹션 제목·사진 문구에 넓은 권역 「유럽」 없음', () => {
  for (const p of YB_EAST_EU) {
    it(`${p.slug}: 섹션 = 동유럽 (서버 첫 계산·캐시 재사용·클라이언트 폴백 세 경로 모두)`, () => {
      const mi = {
        title: p.title,
        originSource: 'ybtour',
        primaryDestination: '유럽',
        destinationRaw: '유럽',
        destination: '유럽',
        primaryRegion: null,
        country: p.country,
        city: p.country,
        countryKey: p.countryKey,
        continentKey: 'europe',
        cityKey: p.countryKey === 'austria' ? 'at' : 'hu',
        nodeKey: p.countryKey === 'austria' ? 'at' : 'hu',
        countryTags: p.countryTags.map((t) => ({ countryKey: t.countryKey, isPrimary: t.countryKey === p.countryKey })),
        cityTags: [{ cityKey: 'at' }, { cityKey: 'cz' }, { cityKey: 'hu' }],
      }
      const match = matchProductToOverseasNode(mi as never)
      const row = resolveOverseasCountryRowLabelForBrowse(mi as never, match)
      expect(row).toBe('동유럽')
      const uncached = resolveOverseasMegaMenuSubgroupLabelForBrowse(mi as never, match, 'europe-me', row)
      const cached = resolveOverseasMegaMenuSubgroupLabelFromCountryRow('europe-me', row)
      for (const preset of [uncached, cached, null]) {
        const section = resolveOverseasHubMegaSubgroupDisplayLabel(
          { browseMegaSubgroupLabel: preset, countryRowLabel: row },
          'europe-me',
        )
        expect(section).toBe('동유럽')
        expect(section).not.toBe('유럽')
      }
      // 카드 사진 위 문구(목록) 첫 토큰도 넓은 권역 아님
      const overlay = resolvePublicProductHeroSeoKeywordOverlay({
        storedRegisterSeoKeywordsJson: null,
        storedRegisterSeoLine: '2대궁전+2대야경 · 멜크수도원 · 소도시',
        seoCaptionFromAsset: null,
        title: p.title,
        primaryDestination: '유럽',
        destination: '유럽',
        duration: p.duration,
        originSource: 'ybtour',
        country: p.country,
        countryKey: p.countryKey,
        countryTagKeys: p.countryTags.map((t) => t.countryKey),
      } as never)
      expect(String(overlay ?? '').split(' · ')[0]).not.toBe('유럽')
    })
  }

  it('옛 「유럽」 카탈로그를 끊도록 허브 카탈로그 버전이 올라가 있다 (hubCatalog=10 아님)', () => {
    expect(OVERSEAS_HUB_CATALOG_CLIENT_VERSION).not.toBe('10')
    expect(buildOverseasHubCatalogFetchQueryKey()).toContain(`hubCatalog=${OVERSEAS_HUB_CATALOG_CLIENT_VERSION}`)
  })
})

describe('상세 meta·og description — 「(유럽)의 일정·출발 정보」 없음 (pkg-yb-0175, 봉실장 19:06)', () => {
  it('메타 설명은 PR204 교정 목적지(동유럽)를 쓴다', () => {
    const p = YB_EAST_EU[0]
    const geo = { title: p.title, country: p.country, countryKey: p.countryKey, countryTagKeys: p.countryTags.map((t) => t.countryKey) }
    const before = buildPublicProductDescription({ title: p.title, primaryDestination: '유럽', destination: '유럽' })
    expect(before).toContain('(유럽)의 일정')
    const g = resolveGeoConsistentDestinationFields({ primaryDestination: '유럽', destination: '유럽' }, geo)
    const after = buildPublicProductDescription({ title: p.title, primaryDestination: g.primaryDestination, destination: g.destination })
    expect(after).toContain('(동유럽)의 일정·출발 정보')
    expect(after).not.toContain('(유럽)')
  })

  it('pkg-lt-0076 메타 설명도 프랑스 아님', () => {
    const geo = detailPlaceGeoFromRow(LT0076)
    const g = resolveGeoConsistentDestinationFields({ primaryDestination: '프랑스', destination: '프랑스' }, geo)
    const d = buildPublicProductDescription({ title: LT0076.title, primaryDestination: g.primaryDestination, destination: g.destination })
    expect(d).toContain('(코카서스 3국)의 일정')
  })
})
