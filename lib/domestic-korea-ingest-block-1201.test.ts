/**
 * REGRESSION-FREEZE[domestic-korea-ingest-block-1201]: 국내 상품 저장 금지 — 국가 태그 오류 국내도 일정 구간·항공·공급사 코드로 차단 — manifest
 * 사장님 2026-12-01 21:42 '국내상품은 삭제 국내상품은 취급하지 않는다.' / 21:43 '국내상품은 아예 가져오지 못하게하라.'
 * 픽스처는 2026-12-01 21:5x KST DB SELECT 실제 값(제목·목적지·countryKey·원문 구간).
 */
import { describe, expect, it } from 'vitest'
import {
  detectDomesticKoreaProduct,
  detectDomesticKoreaProductWriteData,
  isDomesticKoreaFlightLegs,
  isDomesticKoreaRouteSegments,
  isDomesticKoreaSupplierCode,
  isRegisterIngestDomesticKoreaProduct,
  registerFactBundleRouteSegments,
} from '@/lib/register-ingest-reject-domestic-korea'
import { registerDomesticKoreaSaveGateResponse } from '@/lib/register-domestic-korea-save-gate'

/** 국가 태그가 틀린 국내 상품(등록대기) — DB 값 그대로 */
const TAG_ERROR_DOMESTIC = [
  {
    slug: 'pkg-hn-0255',
    originCode: 'AKP711261201001',
    title: '[연합상품][KTX]남해/순천/여수 2일 #남쪽나라명소 #보리암 #독일마을 #오동도 #해상케이블카',
    destination: '금산 보리암 · 독일마을 외',
    countryKey: 'singapore',
    seg: ['서울 - 순천시'],
  },
  {
    slug: 'pkg-hn-0256',
    originCode: 'AKP552270105000',
    title:
      '[내나라여행] 다도해일주 3일 #해남/진도/목포/완도/강진/정읍 #슬로시티 청산도 #나만의막걸리빚기체험 #명량해상케이블카 #진도타워',
    destination: '명량 해상 케이블카 · 진도타워 외',
    countryKey: 'china',
    seg: ['서울 - 목포시'],
  },
  {
    slug: 'pkg-hn-0257',
    originCode: 'AKP715261202001',
    title: '[연합상품][KTX]거제/밀양/남해/여수 3일 #한려수도 #완전일주 #외도보타니아 #호텔숙박',
    destination: '영남루 · 외도해상농원 외',
    countryKey: null,
    seg: ['서울 - 밀양시', '사천시 - 남해군', '여수시 - 서울'],
  },
  {
    slug: 'pkg-hn-0258',
    originCode: 'AKP739261202002',
    title: '[연합상품][KTX] 영주/안동/봉화 2일#경북별미 #협곡열차 #월영교 #산타마을 #백두대간수목원',
    destination: '월영교 · 봉정사 외',
    countryKey: null,
    seg: ['서울 - 안동시'],
  },
  {
    slug: 'pkg-hn-0307',
    originCode: 'AKP607270130001',
    title: '[연합상품]태백 당일 #태백산눈축제 #태백석탄박물관 #만항재하늘숲',
    destination: '태백산 눈축제 · 태백산 당골계곡 눈꽃 트레킹',
    countryKey: null,
    seg: ['서울 - 태백시'],
  },
] as const

describe('국가 태그 오류 국내 상품(hn-0255·0256·0257·0258·0307) — 저장 차단', () => {
  for (const r of TAG_ERROR_DOMESTIC) {
    it(`${r.slug}: 일정 구간 모두 국내 → 국내`, () => {
      const d = detectDomesticKoreaProduct({
        title: r.title,
        destination: r.destination,
        countryKey: r.countryKey,
        routeSegments: [...r.seg],
      })
      expect(d).toEqual({ domestic: true, reason: 'route_all_korea' })
    })
    it(`${r.slug}: 일정 없이 공급사 코드만으로도 국내`, () => {
      const d = detectDomesticKoreaProduct({
        title: r.title,
        destination: r.destination,
        countryKey: r.countryKey,
        originSource: 'hanatour',
        originCode: r.originCode,
      })
      expect(d.domestic).toBe(true)
    })
  }

  it('hn-0307 태백 당일 — 제목만으로도 국내(기존 함수가 놓치던 사례)', () => {
    expect(isRegisterIngestDomesticKoreaProduct(TAG_ERROR_DOMESTIC[4].title, TAG_ERROR_DOMESTIC[4].destination, null)).toBe(true)
  })

  it('hn-0258 백두대간수목원은 백두산(해외 증거)이 아니다', () => {
    expect(isRegisterIngestDomesticKoreaProduct(TAG_ERROR_DOMESTIC[3].title, TAG_ERROR_DOMESTIC[3].destination, null)).toBe(true)
  })

  it('저장 데이터(Product.schedule JSON 원문 구간)로 판정', () => {
    const schedule = JSON.stringify([
      { day: 1, supplierOriginal: { items: [{ text: '서울 - 태백시' }, { text: '정선군 - 서울' }, { name: '태백산 눈축제' }] } },
    ])
    expect(
      detectDomesticKoreaProductWriteData({
        originSource: 'hanatour',
        title: '[연합상품]태백 당일 #태백산눈축제',
        countryKey: null,
        schedule,
      }),
    ).toEqual({ domestic: true, reason: 'route_all_korea' })
  })

  it('참좋은여행 국내 에어텔 KPP(pkg-vg-0178 에코랜드호텔 김포→제주) — 코드·국내선 항공', () => {
    expect(isDomesticKoreaSupplierCode('verygoodtour', 'KPP207-261125')).toBe(true)
    expect(
      detectDomesticKoreaProduct({
        title: '에코랜드호텔2박/항공/렌트',
        destination: '에코랜드호텔',
        flightLegs: [
          { departureCity: '김포', arrivalCity: '제주' },
          { departureCity: '제주', arrivalCity: '김포' },
        ],
      }),
    ).toEqual({ domestic: true, reason: 'flight_domestic_only' })
  })

  it('공급사 상품 URL의 코드로도 판정(목록 수집 단계)', () => {
    expect(
      isDomesticKoreaSupplierCode(
        'hanatour',
        null,
        'https://www.hanatour.com/trp/pkg/CHPC0PKG0200M200?pkgCd=AKP607270130001&prePage=major-products',
      ),
    ).toBe(true)
  })

  it('countryKey korea(pkg-hn-0180 양양 당일)', () => {
    expect(detectDomesticKoreaProduct({ title: '[연합상품]양양 당일 #설악산', countryKey: 'korea' }).domestic).toBe(true)
  })

  it('수집 사실 번들(scheduleDays 도시 칸)로 구간을 만든다', () => {
    const segs = registerFactBundleRouteSegments({
      scheduleDays: [{ cities: ['서울', '태백시'] }, { cities: ['정선군', '서울'] }],
    })
    expect(segs).toEqual(['서울 - 태백시', '정선군 - 서울'])
    expect(isDomesticKoreaRouteSegments(segs)).toBe(true)
  })

  it('저장 게이트는 422 + error=domestic_korea_rejected (수집 루프가 domestic 스킵으로 센다)', async () => {
    const res = registerDomesticKoreaSaveGateResponse(
      { originSource: 'hanatour', title: TAG_ERROR_DOMESTIC[0].title, countryKey: 'singapore' },
      { originCode: 'AKP711261201001' },
    )
    expect(res).not.toBeNull()
    expect(res!.status).toBe(422)
    const body = await res!.json()
    expect(body.success).toBe(false)
    expect(body.error).toBe('domestic_korea_rejected')
  })
})

describe('해외 오판 0 — 출발지만 국내인 해외 상품은 그대로 저장', () => {
  it('[부산출발] 칭다오(청도) 골프 — 구간 부산 - 칭다오', () => {
    expect(
      detectDomesticKoreaProduct({
        title: '[부산출발] 칭다오 골프 3일#다색골프 #18홀*2회',
        destination: '청도',
        countryKey: 'china',
        originSource: 'hanatour',
        originCode: 'CAG330261020BXC',
        routeSegments: ['부산 - 칭다오'],
      }).domestic,
    ).toBe(false)
  })

  it('[청주출발] 다낭 — 구간 청주시 - 다낭', () => {
    expect(
      detectDomesticKoreaProduct({
        title: '[출발확정] [청주출발] 스타투어매니저와 함께하는 다낭 6일',
        routeSegments: ['청주시 - 다낭'],
        countryKey: 'vietnam',
      }).domestic,
    ).toBe(false)
  })

  it('제주 경유 해외(제주→상하이) — 국내 구간이 있어도 해외 구간이 있으면 해외', () => {
    expect(isDomesticKoreaRouteSegments(['김포 - 제주', '제주 - 상해'])).toBe(false)
    expect(
      isDomesticKoreaFlightLegs([
        { departureCity: '김포', arrivalCity: '제주' },
        { departureCity: '제주', arrivalCity: '상해' },
      ]),
    ).toBe(false)
    expect(
      detectDomesticKoreaProduct({
        title: '[제주출발] 상해/소주 4일',
        flightLegs: [
          { departureCity: '제주', arrivalCity: '상해' },
          { departureCity: '상해', arrivalCity: '제주' },
        ],
      }).domestic,
    ).toBe(false)
  })

  it('제주항공 세부·보홀 — 해외', () => {
    expect(
      detectDomesticKoreaProduct({
        title: '세부 3박5일 #제이파크 아일랜드 #디럭스가든뷰 #자유여행 #워터파크 #아동반값 #제주항공',
        destination: '세부',
        countryKey: 'philippines',
      }).domestic,
    ).toBe(false)
  })

  it('목적지 칸이 「제주」로 잘못 들어간 이집트 상품(pkg-yb-0082) — 해외', () => {
    expect(
      detectDomesticKoreaProduct({
        title: '이집트/요르단 10일 QR #도하투어 #국내선2회 #나일크루즈 #사해프라이빗비치 #페트라',
        destination: '제주',
        countryKey: 'egypt',
      }).domestic,
    ).toBe(false)
  })

  it('해외 현지 국내선(자카르타 국내선 이동) — 해외', () => {
    expect(
      detectDomesticKoreaProduct({
        title: '자카르타/족자카르타 6일 #따만미니케이블카 #세계문화유산투어 #국내선 이동포함',
        countryKey: 'indonesia',
      }).domestic,
    ).toBe(false)
  })

  it('모두투어 AKP 코드는 캄보디아(pkg-mt-0494) — 코드 규칙은 하나투어·참좋은여행만', () => {
    expect(isDomesticKoreaSupplierCode('modetour', 'AKP601TW51P0SI')).toBe(false)
  })

  it('[부산-광저우] 계림 — 광주(광저우) 겹침 없음', () => {
    expect(
      detectDomesticKoreaProduct({
        title: '□[부산-광저우][노팁/노옵션/노쇼핑][특급호텔+리무진] 부산에서 떠나는 계림 신선놀음, 3박5일',
        destination: '구이린',
        countryKey: 'china',
        routeSegments: ['부산 - 광저우', '광저우 - 계림'],
      }).domestic,
    ).toBe(false)
  })

  it('해외 일정 끝점이 하나라도 있으면 국내 아님(김해 - 마나도)', () => {
    expect(isDomesticKoreaRouteSegments(['부산 - 김해', '김해 - 마나도'])).toBe(false)
  })
})
