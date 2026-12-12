import { describe, expect, it } from 'vitest'
import { photoMatchesCardCity, photoPlaceVerdict, sourceTitleWords } from '@/lib/overseas-list-card-checks'

const P = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/'
const u = (leaf: string) => P + encodeURIComponent(leaf)

/**
 * 봉실장 12/12 21:43 눈 확인 — 저장 이름 첫 낱말(받아 온 상품 도시)·일차 꼬리표만 믿고 통과하던 사진.
 * 원인: lib/webp-filename.ts:29-33 buildWebpFilename(상품 도시, 검색어, 출처) — 첫 낱말은 사진 장소가 아니다.
 */
describe('목록 대표사진: 상품 도시 꼬리표만으로는 맞음이 아니다', () => {
  const wrong: Array<[string, string, string | null, string]> = [
    ['청도', '청도_Qingdao_West_Lake_Pixabay__mx1622sx.webp', 'West Lake', 'otherCityLandmark'],
    ['파타야', '방콕_파타야_Pattaya_Floating_Market_pexels__mpv216ot.webp', 'Wat Arun Temple', 'otherCityPrefix'],
    ['삿포로', '삿포로_탕롱_황성_하노이_Pexels__mwsn4drr.webp', null, 'otherCityName'],
    ['요나고', '요나고_Tamatsukuri_Onsen_Pexels__mw0q6abi.webp', null, 'noPlaceEvidence'],
    ['구이린', '구이린_계화공사_칠성공원_Pexels__mvvni0of.webp', null, 'contentMismatch'],
    ['여강', '여강_Tiger_Leaping_Pexels__mvvnt45t.webp', null, 'contentMismatch'],
    ['유후인', '일본_료칸_객실_-_원하는_유후인_pexels__mum6kdth.webp', 'Yufuin · 귀국', 'contentMismatch'],
    ['리마', '페루_Barranco_district_Lima_murals_Pixabay__mx1nmp83.webp', 'Lima', 'contentMismatch'],
  ]
  for (const [city, leaf, meta, why] of wrong) {
    it(city + ' ← ' + leaf, () => {
      const v = photoPlaceVerdict(u(leaf), city, meta)
      expect(v.ok).toBe(false)
      // 사유는 사전 내용에 따라 같은 원인 안에서 달라질 수 있다(다른 도시 첫 낱말·다른 도시 이름·다른 도시 명소·내용 불일치·장소 증거 없음)
      expect(['otherCityPrefix', 'otherCityName', 'otherCityLandmark', 'contentMismatch', 'noPlaceEvidence', 'noisyQuery']).toContain(v.why)
      if (why === 'contentMismatch') expect(v.why).toBe('contentMismatch')
    })
  }
  it('이름에 장소가 없고 일차 꼬리표만 있는 사진(장가계 정자)은 맞음이 아니다', () => {
    expect(photoMatchesCardCity('https://kr.object.ncloudstorage.com/bongtour/photo-pool/pkg-yb-0067_D1_pexels-7494076_b01r3.webp', '장가계', 'Zhangjiajie Avatar Mountains')).toBe(false)
  })
  it('검색어 부분이 카드 도시·그 도시 명소를 말하면 맞음', () => {
    expect(photoPlaceVerdict(u('청도_May_Fourth_Square_Qingdao_pexels__mpv20s9v.webp'), '청도', 'May Fourth Square').ok).toBe(true)
    expect(photoPlaceVerdict(u('구이린_Reed_Flute_Cave_Guilin_Pixabay__mx01rzq4.webp'), '구이린', null).ok).toBe(true)
    expect(photoPlaceVerdict(u('요나고_Mount_Daisen_Yonago_Pexels__mw0q5p8w.webp'), '요나고', null).ok).toBe(true)
    expect(photoPlaceVerdict(u('파타야_파타야_4_slot2_Pexels__mvvnsejx.webp'), '파타야', 'Sanctuary of Truth').ok).toBe(true)
  })
})

describe('원본 페이지 이름(사진 자체 제목)으로 내용 확인 — 봉실장 12/12 23:1x 오키나와 프라하 골목', () => {
  const OKI = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/%EC%98%A4%ED%82%A4%EB%82%98%EC%99%80_Kokusai_Street_Pixabay__mxd03a6a.webp'
  it('저장 이름은 Kokusai Street(검색어)지만 원본 페이지가 old-town-buildings-street-twilight 이면 아님', () => {
    expect(sourceTitleWords('https://pixabay.com/photos/old-town-buildings-street-twilight-6300696/')).toBe('old town buildings street twilight')
    expect(photoPlaceVerdict(OKI, '오키나와', null).ok).toBe(true) // 이름만 보면 통과하던 경우
    expect(photoPlaceVerdict(OKI, '오키나와', null, 'https://pixabay.com/photos/old-town-buildings-street-twilight-6300696/')).toEqual({ ok: false, why: 'sourceNoPlace' })
  })
  it('원본 페이지 이름이 카드 도시를 말하면 그대로, 다른 도시면 아님', () => {
    const CM = 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/%EC%B9%98%EC%95%99%EB%A7%88%EC%9D%B4_Chiang_Mai_Old_City_Pexels__t1.webp' // 내용 불일치 목록에 없는 이름
    expect(photoPlaceVerdict(CM, '치앙마이', null, 'https://www.pexels.com/photo/intricate-stone-carving-wall-in-chiang-mai-thailand-28902164/').ok).toBe(true)
    expect(photoPlaceVerdict(CM, '치앙마이', null, 'https://www.pexels.com/photo/old-street-in-prague-czech-republic-1234567/').ok).toBe(false)
    expect(sourceTitleWords('https://commons.wikimedia.org/wiki/File:Green_Lake_Park,_Kunming,_China_-_DSC01928.JPG')).toContain('Kunming')
    expect(sourceTitleWords(null)).toBe('')
  })
})
