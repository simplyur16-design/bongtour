/**
 * REGRESSION-FREEZE[schedule-image-keyword-dual-slot] — hanatour prebuild
 * REGRESSION-FREEZE[hanatour-schedule-image-keyword-landmark]
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { applyRegisterScheduleImageKeywordsBySupplier } from '../lib/register-schedule-image-keywords-apply'
import { isAirportOrHubPlace } from '../lib/parse2/common/keywords'
import { isRegisterScheduleCrossContinentHallucinationKeyword } from '../lib/register-schedule-cross-continent-keyword-guard'

/** 하나투어 등록 경로(live) — routeText SSOT + 일정 장소 키워드. 상품명·제목·설명·LLM 키워드는 읽지 않는다. */
const applyItineraryPlaceKeywordsToRows = <T extends Parameters<typeof applyRegisterScheduleImageKeywordsBySupplier>[0][number]>(rows: T[], opts: { productDestination?: string | null; [k: string]: unknown } = {}) =>
  applyRegisterScheduleImageKeywordsBySupplier(rows, { supplierKey: 'hanatour', productDestination: (opts.productDestination as string | null | undefined) ?? null })

describe('국내 출발지·공항은 키워드 후보에서 제외(isAirportOrHubPlace)', () => {
  it('국내 출발지 토큰을 true로', () => {
    for (const t of ['인천', '부산', '대구', '청주', 'ICN', '인천국제공항', '신치토세 공항']) assert.equal(isAirportOrHubPlace(t), true, t)
    assert.equal(isAirportOrHubPlace('Delhi'), false)
    assert.equal(isAirportOrHubPlace('델리'), false)
  })
})

describe('타대륙 환각 키워드 차단(공유 가드)', () => {
  it('인도 목적지에서 Paris/Eiffel/Forbidden City는 환각', () => {
    assert.equal(isRegisterScheduleCrossContinentHallucinationKeyword('Paris', 'India'), true)
    assert.equal(isRegisterScheduleCrossContinentHallucinationKeyword('Paris Eiffel Tower', '인도'), true)
    // 'Forbidden City'(옛 단독 함수의 LLM 환각 블랙리스트)는 키워드를 LLM에서 받지 않게 되어 해당 없음 — 공유 가드는 Paris류만 막는다
  })

  it('인도·일본 목적지에서 Taj Mahal/Fukuoka/Nagoya/Takayama는 환각 아님', () => {
    for (const [k, d] of [['Taj Mahal', 'India'], ['Delhi', 'India'], ['Fukuoka', 'Japan'], ['Nagoya', '일본'], ['Takayama', 'Japan'], ['Yarigatake', 'Japan']] as const) {
      assert.equal(isRegisterScheduleCrossContinentHallucinationKeyword(k, d), false, k)
    }
  })
})

describe('applyItineraryPlaceKeywordsToRows — LLM 2순위 우선 + routeText 영문 폴백', () => {
  const japanOpts = { productDestination: 'Japan' }
  const indiaOpts = { productDestination: 'India' }



  it('routeText 영문 둘째 세그먼트 → LLM 없을 때 2순위 폴백', () => {
    const out = applyItineraryPlaceKeywordsToRows(
      [
        {
          day: 4,
          title: '야리가다케',
          description: '야리가다케와 신호다카 온천 관광',
          routeText: 'Yarigatake - Shinhotaka Onsen - Hirayu',
          imageKeyword: 'Yarigatake',
          imageKeyword2: null,
        },
      ],
      japanOpts,
    )
    assert.equal(out[0]!.imageKeyword, 'Yarigatake')
    assert.equal(out[0]!.imageKeyword2, 'Shinhotaka Onsen')
  })


  it('routeText 타지마할 - 아그라성 영문 → 2순위 Agra Fort', () => {
    const out = applyItineraryPlaceKeywordsToRows(
      [
        {
          day: 2,
          title: '아그라',
          description: '타지마할과 아그라 성 관람',
          routeText: 'Taj Mahal - Agra Fort',
          imageKeyword: 'Taj Mahal',
          imageKeyword2: null,
        },
      ],
      indiaOpts,
    )
    assert.equal(out[0]!.imageKeyword, 'Taj Mahal')
    assert.equal(out[0]!.imageKeyword2, 'Agra Fort')
  })

  it('1순위 LLM Takayama — routeText 2번째 명소 야리가다케', () => {
    const out = applyItineraryPlaceKeywordsToRows(
      [
        {
          day: 3,
          title: '다카야마',
          description: '다카야마 시내와 산책',
          routeText: '다카야마 - 야리가다케',
          imageKeyword: 'Takayama',
          imageKeyword2: null,
        },
      ],
      japanOpts,
    )
    assert.equal(out[0]!.imageKeyword, 'Takayama')
    assert.equal(out[0]!.imageKeyword2, 'Mount Yari')
  })





  it('카미코치 LLM Kamikochi — 매핑 없이 그대로 통과', () => {
    const out = applyItineraryPlaceKeywordsToRows(
      [
        {
          day: 5,
          title: '카미코치',
          description: '카미코치 계곡 트레킹',
          routeText: '마츠모토 - 카미코치',
          imageKeyword: 'Kamikochi',
          imageKeyword2: null,
        },
      ],
      japanOpts,
    )
    assert.equal(out[0]!.imageKeyword, 'Kamikochi')
  })





  it('인도 LLM Paris 환각 — 블랙리스트 차단, routeText 델리로 목적 도시', () => {
    const out = applyItineraryPlaceKeywordsToRows(
      [
        {
          day: 1,
          title: '인천 출발',
          description: '인천국제공항 출발 후 델리 국제공항 도착',
          routeText: '인천 - 델리',
          imageKeyword: 'Paris',
          imageKeyword2: null,
        },
        {
          day: 2,
          title: '아그라',
          description: '타지마할',
          routeText: '델리 - 아그라',
          imageKeyword: '',
          imageKeyword2: null,
        },
      ],
      indiaOpts,
    )
    assert.equal(out[0]!.imageKeyword, 'Delhi')
    assert.notEqual(out[0]!.imageKeyword, 'Paris')
  })
})

describe('applyItineraryPlaceKeywordsToRows — 인도 일정', () => {
  const indiaOpts = { productDestination: 'India' }

  const indiaRows = [
    {
      day: 1,
      title: '인천 출발',
      description: '인천국제공항 출발 후 델리 국제공항 도착',
      routeText: '인천 - 델리',
      imageKeyword: 'Paris Eiffel Tower',
      imageKeyword2: 'Forbidden City',
    },
    {
      day: 2,
      title: '델리 관광',
      description: '타지마할 외부 관람과 아그라 성 방문',
      routeText: 'Taj Mahal - Agra Fort',
      imageKeyword: 'Taj Mahal',
      imageKeyword2: null,
    },
    {
      day: 3,
      title: '아그라',
      description: '아그라 성 관람',
      routeText: '아그라 - 아그라 성',
      imageKeyword: 'Agra Fort',
      imageKeyword2: null,
    },
    {
      day: 5,
      title: '귀국',
      description: '델리 출발 및 인천국제공항 도착',
      routeText: '델리 - 인천',
      imageKeyword: 'Delhi',
      imageKeyword2: 'Incheon',
    },
  ]

  it('환각(파리/자금성) 차단·routeText 2순위·인천 키워드 없음', () => {
    const out = applyItineraryPlaceKeywordsToRows(indiaRows, indiaOpts)
    const d1 = out.find((r) => r.day === 1)!
    const d2 = out.find((r) => r.day === 2)!
    const d5 = out.find((r) => r.day === 5)!

    assert.equal(d1.imageKeyword, 'Delhi')
    assert.notEqual(d1.imageKeyword, 'Paris')
    assert.equal(d1.imageKeyword2, null)

    assert.equal(d2.imageKeyword, 'Taj Mahal')
    assert.equal(d2.imageKeyword2, 'Agra Fort')

    assert.equal(d5.imageKeyword, 'Delhi')
    assert.notEqual(d5.imageKeyword, 'Incheon')
    assert.equal(d5.imageKeyword2, null)
  })
})

describe('applyItineraryPlaceKeywordsToRows — 칭다오 한글 routeText', () => {
  const qingdaoOpts = { productDestination: '칭다오' }

  it('출입국·관광·마지막 일차 — routeText 명소 자동 추천', () => {
    const out = applyItineraryPlaceKeywordsToRows(
      [
        {
          day: 1,
          title: '출입국',
          description: '출입국 정보',
          routeText: '천주교당(성미카엘성당) - 잔교',
          imageKeyword: '',
          imageKeyword2: null,
        },
        {
          day: 2,
          title: '칭다오',
          description: '관광',
          routeText: '지모루 시장 - 칭다오 올림픽 요트경기장 - 청도 54광장',
          imageKeyword: '',
          imageKeyword2: null,
        },
        {
          day: 3,
          title: '청도',
          description: '청도',
          routeText: null,
          imageKeyword: '',
          imageKeyword2: null,
        },
      ],
      qingdaoOpts,
    )
    const d1 = out.find((r) => r.day === 1)!
    const d2 = out.find((r) => r.day === 2)!
    const d3 = out.find((r) => r.day === 3)!
    assert.match(d1.imageKeyword!, /Michael|Zhanqiao/i)
    assert.equal(d1.imageKeyword2, null)
    assert.match(d2.imageKeyword!, /Jimo/i)
    assert.ok(d2.imageKeyword2?.trim())
    assert.match(d3.imageKeyword!, /Zhanqiao|May Fourth|Olympic/i)
    assert.notEqual(d3.imageKeyword, 'Qingdao')
  })
})

describe('applyItineraryPlaceKeywordsToRows — 부산 출발', () => {
  it('Busan LLM은 국내허브로 거부, routeText 해외 도시(마츠야마)로 폴백', () => {
    const out = applyItineraryPlaceKeywordsToRows([
      {
        day: 1,
        title: '부산 출발',
        description: '부산에서 출발하여 마츠야마 도착',
        routeText: '부산 - 마츠야마',
        imageKeyword: 'Busan',
        imageKeyword2: null,
      },
    ])
    assert.equal(out[0]!.imageKeyword, 'Matsuyama')
    assert.notEqual(out[0]!.imageKeyword, 'Busan')
  })

})
