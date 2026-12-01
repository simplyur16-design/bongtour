import { describe, expect, it } from 'vitest'
import {
  narrowMultiCountryRegionLabelOrNull,
  resolveGeoConsistentDestinationFields,
  resolveGeoContradictedPlaceLabel,
  resolvePublicProductPlaceLabel,
} from '@/lib/public-region-place-label'
import { isNonPlaceBenefitDestinationLabel, isPlaceContradictingProduct } from '@/lib/public-title-place-evidence'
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
import { deriveTripNightsDays, needsScheduleDayCountForTripLabel } from '@/lib/derive-trip-nights-days'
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

/**
 * 봉실장 12/01 19:54 (사장님 「당연히고쳐야지」): ① pkg-yb-0154·0175·0237 목록·메뉴 카드 제목도 상세와 같은 「동유럽 N일」
 * ② affected.csv B분류 제목 오류 — 일정·상품 데이터 근거로만 교정, 근거 불충분이면 그대로. 픽스처 = 실 DB 값(SELECT).
 */
describe('카드 제목 = 상세 규칙 — 다국가 좁은 권역 「동유럽 N일」(yb-0154·0175·0237)', () => {
  const ybCard = (title: string, countryKey: string, tags: string[]) => {
    const geo = { title, country: '오스트리아', countryKey, countryTagKeys: tags }
    const gd = resolveGeoConsistentDestinationFields({ primaryDestination: '유럽', destination: '유럽' }, geo)
    return resolvePublicBrowseCardTitle(
      {
        title,
        duration: '',
        primaryDestination: '오스트리아',
        destination: gd.destination,
        countryRowLabel: '오스트리아',
        countryKey,
        countryTagKeys: tags,
        multiCountryRegionPlace: narrowMultiCountryRegionLabelOrNull(gd.primaryDestination),
      },
      title,
    ).cardTitle
  }
  it('pkg-yb-0175 카드 = 동유럽 9일 (오스트리아 9일 아님)', () => {
    expect(ybCard('동유럽 3국 9일 OZ #특급호텔1박 #2대궁전+2대야경 #멜크수도원 #소도시', 'austria', ['austria', 'czech', 'hungary'])).toBe('동유럽 9일')
  })
  it('pkg-yb-0154 카드 = 동유럽 9일', () => {
    expect(ybCard('[부산출발] 동유럽 3국 9일 OZ #전일정1급호텔 #야경투어포함', 'austria', ['austria', 'czech', 'hungary'])).toBe('동유럽 9일')
  })
  it('pkg-yb-0237 카드 = 동유럽 8일', () => {
    expect(ybCard('동유럽 3국 8일 #짧고알차게 #쉔부른궁전 #2대야경투어 #인솔자동행', 'hungary', ['austria', 'czech', 'hungary', 'united-arab-emirates'])).toBe('동유럽 8일')
  })
  it('카드 제목 교정 배포 즉시 새 카탈로그 — 허브 카탈로그 버전 11 아님', () => {
    expect(OVERSEAS_HUB_CATALOG_CLIENT_VERSION).not.toBe('11')
    expect(buildOverseasHubCatalogFetchQueryKey()).toContain(`hubCatalog=${OVERSEAS_HUB_CATALOG_CLIENT_VERSION}`)
  })
  it('넓은 권역(유럽)·국가·도시는 카드 권역 제목으로 쓰지 않는다', () => {
    expect(narrowMultiCountryRegionLabelOrNull('유럽')).toBeNull()
    expect(narrowMultiCountryRegionLabelOrNull('오스트리아')).toBeNull()
    expect(narrowMultiCountryRegionLabelOrNull('동유럽')).toBe('동유럽')
  })
})

describe('B분류 — 짧은 제목 place ↔ 상품 국가 데이터 대조 (일정·상품 데이터 근거)', () => {
  it('pkg-lt-0037 「예술의 나라」→ 나라(일본) 아님, 일정 9일 = 제목 9일 → 이탈리아 9일 (duration 6박 8일 무시)', () => {
    const title = '『르네상스를 꽃피운 예술의 나라』이탈리아 9일'
    const card = resolvePublicBrowseCardTitle(
      { title, duration: '6박 8일', primaryDestination: '이탈리아', destination: '이탈리아', countryRowLabel: '이탈리아', countryKey: 'italy', cityKey: 'it', countryTagKeys: ['italy'], scheduleDayCount: 9 },
      title,
    )
    expect(card.cardTitle).toBe('이탈리아 9일')
    const hero = resolvePublicDetailHeroTitles({
      title, duration: '9일', primaryDestination: '이탈리아', destination: '이탈리아',
      placeEvidence: { countryKey: 'italy', countryTagKeys: ['italy'], countryRowLabel: '이탈리아', cityKey: 'it' },
    })
    expect(hero.heroTitle).toBe('이탈리아 9일')
  })
  it('일정 일수 근거 없으면 박일 그대로 (이탈리아 6박 8일), 제목·일정이 서로 다르면 그대로', () => {
    const title = '『르네상스를 꽃피운 예술의 나라』이탈리아 9일'
    const base = { title, duration: '6박 8일', primaryDestination: '이탈리아', destination: '이탈리아', countryRowLabel: '이탈리아', countryKey: 'italy', countryTagKeys: ['italy'] }
    expect(resolvePublicBrowseCardTitle(base, title).cardTitle).toBe('이탈리아 6박 8일')
    expect(resolvePublicBrowseCardTitle({ ...base, scheduleDayCount: 8 }, title).cardTitle).toBe('이탈리아 6박 8일')
    // pkg-yb-0034: 제목 10일 · 일정 9일 · duration 2박 3일(해시태그 누수) — 사장님 12/01 21:43 '카이로는 원문확인하라':
    // 노랑풍선 원문 상품명「이집트 일주 9일 …」(12/01 21:56 KST 1회 요청)·원문 일정 9일 → 일정 일수 9일 (박수 미발명)
    expect(
      deriveTripNightsDays({ duration: '2박 3일', title: '이집트 일주 10일 EK #국내선1회 #후르가다 2박3일', scheduleDayCount: 9 }).label,
    ).toBe('9일')
    // 일정 일수 근거가 없으면 제목 머리 10일 그대로(해시태그 2박3일 누수 금지)
    expect(deriveTripNightsDays({ duration: '2박 3일', title: '이집트 일주 10일 EK #국내선1회 #후르가다 2박3일' }).label).toBe('10일')
    expect(needsScheduleDayCountForTripLabel({ duration: '4박 6일', title: '하와이 6일' })).toBe(false)
  })
  it('pkg-vg-0057 「#동북지방」→ 대련(중국) 아님 → 센다이 6박 7일 (일본)', () => {
    const title = '#동북지방 #소도시 #대도시 #고급온천호텔2회'
    const card = resolvePublicBrowseCardTitle(
      { title, duration: '6박 7일', primaryDestination: '대련', destination: '센다이', destinationRaw: '센다이', countryRowLabel: '일본', countryKey: 'japan', cityKey: 'hakodate', countryTagKeys: ['japan'] },
      title,
    )
    expect(card.cardTitle).toBe('센다이 6박 7일')
  })
  it('국가 데이터가 틀린 상품(나고야인데 united-states)은 공급사 목적지와 같은 place 를 바꾸지 않는다', () => {
    const title = '나고야 자유여행 4일 #오후출발'
    const card = resolvePublicBrowseCardTitle(
      { title, duration: '3박 4일', primaryDestination: '나고야', destination: '나고야', countryRowLabel: '미국', countryKey: 'united-states', cityKey: 'dc', countryTagKeys: ['united-states'] },
      title,
    )
    expect(card.cardTitle).toBe('나고야 3박 4일')
  })
  it('같은 메가메뉴 탭 안(짐바브웨 ↔ 프랑스 태그)은 데이터 누락일 수 있어 모순으로 보지 않는다', () => {
    expect(isPlaceContradictingProduct('짐바브웨', { countryKey: 'africa', countryTagKeys: ['france'] })).toBe(false)
    expect(isPlaceContradictingProduct('나라', { countryKey: 'italy', countryTagKeys: ['italy'] })).toBe(true)
    expect(isPlaceContradictingProduct('나라', {})).toBe(false)
  })
  it('pkg-lt-0096·lt-0098·vg-0182 원문 상품명 폴백 대신 상품명 속 목적지 + 박일', () => {
    const t1 = '【HIGH&】[비즈니스]【브루나이】7성급 황금빛 궁전, 엠파이어 호텔 3색골프 3박4일(54H) #NO쇼핑/NO팁/NO옵션 #세계 100대 골프클럽 #나이트투어'
    expect(resolvePublicBrowseCardTitle({ title: t1, duration: '3박 4일', primaryDestination: '브루나이', destination: '브루나이', countryRowLabel: '브루나이', countryKey: 'brunei', cityKey: 'brunei', countryTagKeys: ['brunei'] }, t1).cardTitle).toBe('브루나이 3박 4일')
    const t2 = '【HIGH&】[비즈니스]【괌】두짓타니 리조트 디럭스 오션프론트룸 2색골프 3박5일 레이트 체크아웃 CC'
    expect(resolvePublicDetailHeroTitles({ title: t2, duration: '3박 5일', primaryDestination: '괌', destination: '괌' }).heroTitle).toBe('괌 3박 5일')
  })
  it('pkg-yb-0108 박일 근거 없음(duration 빈칸·schedule 1일 ≠ 일정표 4일) → 「여행」 대신 목적지만, 일수는 붙이지 않음', () => {
    const title = '#아시아나항공 #비치리조트연박 #돌고래쇼 #1일자유'
    const card = resolvePublicBrowseCardTitle(
      { title, duration: '', primaryDestination: '오키나와', destination: '오키나와', countryRowLabel: '일본', countryKey: 'japan', cityKey: 'okinawa-main', countryTagKeys: ['japan'] },
      title,
    )
    expect(card.cardTitle).toBe('오키나와')
  })
})

describe('B분류 — 목적지 필드 근거 교정 (cityKey·상품명·일정)', () => {
  const vgGeo = { title: '#5성 호텔 #42만원 상당 혜택 포함 #무제한 씨푸드 식사UP 5일', country: '베트남', countryKey: 'vietnam', countryTagKeys: ['vietnam'], cityKey: 'nhatrang' }
  const vgDays = ['나트랑 청주에서 출발해 나트랑에 도착합니다.', '나트랑 · 쑤언흐엉 호수 나트랑과 달랏을 둘러봅니다.', '랑비앙 산 짚차 · 달랏 야시장', '달랏 · 야시장 달랏과 나트랑을 둘러봅니다.', '나트랑에서 출발해 귀국합니다.']
  it('pkg-vg-0164 혜택 문구 목적지(5성 · 42만원 · 상당) → 일정 근거 나트랑 (상세·메타)', () => {
    expect(isNonPlaceBenefitDestinationLabel('5성 · 42만원 · 상당')).toBe(true)
    expect(isNonPlaceBenefitDestinationLabel('하롱베이')).toBe(false)
    const out = resolveGeoConsistentDestinationFields({ primaryDestination: '5성 · 42만원 · 상당', destination: '5성 · 42만원 · 상당' }, vgGeo, { scheduleDayTexts: vgDays })
    expect(out.primaryDestination).toBe('나트랑')
    const desc = buildPublicProductDescription({ title: vgGeo.title, primaryDestination: out.primaryDestination, destination: out.destination })
    expect(desc).toContain('(나트랑)의 일정')
    expect(desc).not.toContain('5성 · 42만원')
  })
  it('일정 근거가 없으면(상품명에도 도시 없음) 혜택 문구 목적지도 바꾸지 않는다', () => {
    const out = resolveGeoConsistentDestinationFields({ primaryDestination: '5성 · 42만원 · 상당' }, vgGeo)
    expect(out.primaryDestination).toBe('5성 · 42만원 · 상당')
  })
  it('경유 도시만(이스탄불 경유 프로방스·토스카나 일정)이면 근거 불충분 — 그대로', () => {
    const geo = { title: '향기로 물든 여름, 프로방스에서 토스카나까지 9일 #단2회한정 #발랑솔라벤더', country: '튀르키예', countryKey: 'turkey', countryTagKeys: ['turkey'], cityKey: 'istanbul' }
    const days = ['이스탄불 도착', '이스탄불 · 엑상프로방스', '엑상프로방스 · 루시용', '엑상프로방스 · 무스티에', '그라스', '산레모 · 시에나', '시에나 · 피엔차', '시에나 · 이스탄불', '이스탄불 출발 · 귀국']
    const out = resolveGeoConsistentDestinationFields({ primaryDestination: '단2회한정 · 발랑솔라벤더' }, geo, { scheduleDayTexts: days })
    expect(out.primaryDestination).toBe('단2회한정 · 발랑솔라벤더')
  })
  it('pkg-yb-0219 목적지 청도가 상품명에 없고 대표 도시 황산이 상품명에 있음 → 황산 4일', () => {
    const title = '프리미엄 황산 4일 #대한항공 #노팁노옵션노쇼핑 #산아래숙박 #황산동부코스 #동해+태평케이블카'
    const geo = { title, country: '중국', countryKey: 'china', countryTagKeys: ['china'], cityKey: 'huangshan' }
    const out = resolveGeoConsistentDestinationFields({ primaryDestination: '청도', destination: '청도' }, geo)
    expect(out.primaryDestination).toBe('황산')
    expect(resolvePublicDetailHeroTitles({ title, duration: '4일', primaryDestination: out.primaryDestination, destination: out.destination }).heroTitle).toBe('황산 4일')
  })
  it('상세 후처리: 혜택 문구 목적지 → 나트랑, 큰 제목 [청주출발] 앞머리는 상세 컴포넌트가 유지, 박일은 일정 근거', () => {
    const model = {
      viewProduct: {
        title: vgGeo.title,
        primaryDestination: '5성 · 42만원 · 상당',
        destination: '5성 · 42만원 · 상당',
        duration: '3박 5일',
        schedule: vgDays.map((d, i) => ({ day: i + 1, description: d })),
      },
      seo: { productDescription: `${vgGeo.title} (5성 · 42만원 · 상당)의 일정·출발 정보와 여행 안내를 확인할 수 있습니다.` },
    } as unknown as ProductPublicDetailRenderModel
    const out = applyGeoConsistentPlaceLabelsToDetailModel(model, detailPlaceGeoFromRow({ ...vgGeo, countryTags: [{ countryKey: 'vietnam' }] }))
    const vp = out.viewProduct as unknown as Record<string, unknown>
    expect(vp.primaryDestination).toBe('나트랑')
    expect((out.seo as { productDescription: string }).productDescription).toContain('(나트랑)의 일정')
    const hero = resolvePublicDetailHeroTitles({ title: vgGeo.title, duration: String(vp.duration), primaryDestination: String(vp.primaryDestination), destination: String(vp.destination) })
    expect(hero.heroTitle).toBe('나트랑 3박 5일')
  })
  it('상세 후처리: 근거를 넣으면 큰 제목이 달라지는 상품(lt-0037 나라)에만 publicPlaceEvidence 를 붙인다', () => {
    const geo = detailPlaceGeoFromRow({ title: '『르네상스를 꽃피운 예술의 나라』이탈리아 9일', country: '이탈리아', countryKey: 'italy', cityKey: 'it', countryTags: [{ countryKey: 'italy' }] })
    const mk = () =>
      ({ viewProduct: { title: '『르네상스를 꽃피운 예술의 나라』이탈리아 9일', primaryDestination: '이탈리아', destination: '이탈리아', duration: '6박 8일', schedule: Array.from({ length: 9 }, (_, i) => ({ day: i + 1 })) }, seo: {} }) as unknown as ProductPublicDetailRenderModel
    const vp = applyGeoConsistentPlaceLabelsToDetailModel(mk(), geo).viewProduct as unknown as Record<string, unknown>
    expect(vp.publicPlaceEvidence).toEqual({ countryKey: 'italy', countryTagKeys: ['italy'], countryRowLabel: '이탈리아', cityKey: 'it' })
    expect(vp.duration).toBe('9일')
    const hero = resolvePublicDetailHeroTitles({ title: String(vp.title), duration: String(vp.duration), primaryDestination: '이탈리아', destination: '이탈리아', placeEvidence: vp.publicPlaceEvidence as never })
    expect(hero.heroTitle).toBe('이탈리아 9일')
  })
  it('상세 후처리: pkg-lt-0037 박일 — 제목 9일 = 일정 9일이면 정보 줄 9일, 일정 수가 다르면 그대로', () => {
    const mk = (n: number) =>
      ({ viewProduct: { title: '『르네상스를 꽃피운 예술의 나라』이탈리아 9일', duration: '6박 8일', schedule: Array.from({ length: n }, (_, i) => ({ day: i + 1 })) }, seo: {} }) as unknown as ProductPublicDetailRenderModel
    expect((applyGeoConsistentPlaceLabelsToDetailModel(mk(9), null).viewProduct as unknown as { duration: string }).duration).toBe('9일')
    expect((applyGeoConsistentPlaceLabelsToDetailModel(mk(8), null).viewProduct as unknown as { duration: string }).duration).toBe('6박 8일')
  })
})
