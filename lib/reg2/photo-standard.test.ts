import { describe, expect, it } from 'vitest'
import { IMAGE_MIN_WIDTH } from '@/lib/product-image-source-policy'
import { AUTOFILL_COVER_MAX_BYTES, AUTOFILL_DAY_MAX_BYTES, AUTOFILL_MIN_WIDTH } from '@/lib/photo-autofill-gate'
import { AUTO_REGISTER_CARD_MAX_BYTES, AUTO_REGISTER_DETAIL_MAX_BYTES } from '@/lib/register-auto-register-gate'
import {
  judgePhoto,
  judgeProductPhotos,
  REG2_COVER_MAX_BYTES,
  REG2_DAY_MAX_BYTES,
  REG2_MIN_WIDTH,
  type DayPlaceContext,
  type PhotoMeta,
} from '@/lib/reg2/photo-standard'
import { evaluatePhotoSubjectRules } from '@/lib/reg2/photo-subject-rules'

const GOLDEN = 'https://cdn.pixabay.com/photo/golden.jpg'
const rows = [
  { day: 1, title: '인천 출발 - 다낭 도착', routeText: '인천, 다낭', description: '인천 국제공항 출발. 다낭 도착 후 호텔 투숙' },
  {
    day: 2,
    title: '바나힐 골든브릿지',
    routeText: '다낭, 바나힐',
    description: '바나힐 국립공원 골든브릿지 관광',
    imageUrl: GOLDEN,
    imageSource: { source: 'Pixabay', sight: 'Golden Bridge Ba Na Hills', originalLink: 'https://pixabay.com/photos/golden-bridge-ba-na-hills-da-nang-4529471/', externalId: 'pb-4529471' },
  },
  { day: 3, title: '다낭 귀국', routeText: '다낭, 인천', description: '공항 이동 후 귀국' },
]
const ctx: DayPlaceContext = { productId: 't', title: '다낭 3일', destination: '다낭', primaryDestination: '다낭', schedule: JSON.stringify(rows), rows }
const day2: PhotoMeta = {
  kind: 'day',
  day: 2,
  url: GOLDEN,
  bytes: 300_000,
  width: 1600,
  source: 'Pixabay',
  sight: 'Golden Bridge Ba Na Hills',
  originalLink: 'https://pixabay.com/photos/golden-bridge-ba-na-hills-da-nang-4529471/',
  externalId: 'pb-4529471',
}
const cover: PhotoMeta = {
  kind: 'cover',
  day: null,
  url: 'https://x.pexels.com/a.jpg',
  bytes: 150_000,
  width: 1600,
  source: 'pexels',
  originalLink: 'https://www.pexels.com/photo/golden-bridge-da-nang-123/',
  placeLabel: 'Golden Bridge Da Nang',
  coverRehostLabel: 'Golden Bridge Da Nang',
}
const legacies = (j: ReturnType<typeof judgePhoto>) => (j.ok ? [] : j.fails.map((f) => f.legacy))

describe('reg2 judgePhoto — 기존 기준 이식(완화 없음)', () => {
  it('상수는 기존 게이트 값과 같다', () => {
    expect(REG2_MIN_WIDTH).toBe(IMAGE_MIN_WIDTH)
    expect(REG2_MIN_WIDTH).toBe(AUTOFILL_MIN_WIDTH)
    expect(REG2_COVER_MAX_BYTES).toBe(AUTOFILL_COVER_MAX_BYTES)
    expect(REG2_COVER_MAX_BYTES).toBe(AUTO_REGISTER_CARD_MAX_BYTES)
    expect(REG2_DAY_MAX_BYTES).toBe(AUTOFILL_DAY_MAX_BYTES)
    expect(REG2_DAY_MAX_BYTES).toBe(AUTO_REGISTER_DETAIL_MAX_BYTES)
  })

  it('그날 명소와 맞는 Pixabay 일차 사진·Pexels 대표 사진은 통과', () => {
    expect(judgePhoto(day2, ctx)).toEqual({ ok: true, fails: [] })
    expect(judgePhoto(cover, ctx)).toEqual({ ok: true, fails: [] })
  })

  it('해상도 1200px 미만·용량 상한 이상·측정 안 됨은 품질 사유', () => {
    const low = judgePhoto({ ...day2, width: 1199 }, ctx)
    expect(low.ok).toBe(false)
    expect(legacies(low)).toContain('day_photo_low_res')
    expect(legacies(judgePhoto({ ...day2, bytes: 400_000 }, ctx))).toContain('day_photo_over_detail_bytes')
    expect(judgePhoto({ ...day2, bytes: 399_999 }, ctx).ok).toBe(true)
    expect(legacies(judgePhoto({ ...cover, bytes: 200_000 }, ctx))).toContain('cover_over_card_bytes')
    const nm = judgePhoto({ ...day2, width: null }, ctx)
    expect(nm.ok === false && nm.code).toBe('PHOTO_QUALITY')
    expect(legacies(judgePhoto({ ...cover, bytes: null }, ctx))).toContain('cover_not_measured')
  })

  it('출처: Unsplash·새 iStock·CC BY·출처 불명·AI 는 불합격', () => {
    const uns = judgePhoto({ ...day2, source: 'unsplash', originalLink: 'https://unsplash.com/photos/golden-bridge-ba-na-hills' }, ctx)
    expect(uns.ok === false && uns.fails.some((f) => f.code === 'PHOTO_LICENSE' && f.detail.includes('L1-UNSPLASH-BANNED'))).toBe(true)
    expect(legacies(judgePhoto({ ...day2, license: 'CC BY-SA 4.0' }, ctx))).toContain('day_photo_policy_failed')
    expect(legacies(judgePhoto({ ...day2, source: 'istock', originalLink: 'https://www.istockphoto.com/photo/golden-bridge-ba-na-hills' }, ctx))).toContain('day_photo_policy_failed')
    expect(legacies(judgePhoto({ ...day2, isGenerated: true }, ctx))).toContain('photo_ai_generated')
    expect(legacies(judgePhoto({ ...cover, source: 'gemini', isGenerated: true }, ctx))).toContain('photo_ai_generated')
  })

  it('Wikimedia: 대표 사진은 금지, 일차는 CC0·PD 라이선스 기록분만', () => {
    const wm = { source: 'wikimedia', originalLink: 'https://commons.wikimedia.org/wiki/File:Golden_Bridge_Ba_Na_Hills.jpg' }
    expect(legacies(judgePhoto({ ...cover, ...wm }, ctx))).toContain('photo_banned_source')
    expect(legacies(judgePhoto({ ...day2, ...wm }, ctx))).toContain('photo_banned_source')
    expect(legacies(judgePhoto({ ...day2, ...wm, license: 'CC BY-SA 4.0' }, ctx))).toContain('photo_banned_source')
    const pd = judgePhoto({ ...day2, ...wm, license: 'CC0' }, ctx)
    expect(legacies(pd)).not.toContain('photo_banned_source')
    expect(pd.ok).toBe(true)
  })

  it('관리자가 고른 칸은 용량·금지 출처만 본다(기존과 같음)', () => {
    expect(judgePhoto({ ...day2, width: 800, source: 'unknown', locked: true }, ctx).ok).toBe(true)
    expect(legacies(judgePhoto({ ...day2, bytes: 500_000, locked: true }, ctx))).toEqual(['day_photo_over_detail_bytes'])
    expect(legacies(judgePhoto({ ...cover, source: 'manual', originalLink: 'https://commons.wikimedia.org/wiki/File:x.jpg' }, ctx))).toContain('photo_banned_source')
  })

  it('다른 날 명소 라벨은 장소 불일치', () => {
    const j = judgePhoto({ ...day2, sight: 'Marble Mountains', originalLink: 'https://pixabay.com/photos/marble-mountains-da-nang-111/' }, ctx)
    expect(j.ok === false && j.code).toBe('PHOTO_WRONG_PLACE')
  })

  it('상품 안 같은 사진(대표·앞 일차)은 중복', () => {
    const j = judgePhoto(day2, { ...ctx, earlierUrls: [GOLDEN], earlierKeys: ['ext:pb-4529471'] })
    expect(legacies(j)).toContain('cover_day_duplicate')
    expect(j.ok === false && j.fails.some((f) => f.code === 'PHOTO_DUPLICATE')).toBe(true)
  })

  it('빈 칸은 PHOTO_NOT_FOUND', () => {
    const j = judgePhoto({ ...day2, url: '' }, ctx)
    expect(j.ok === false && j.code).toBe('PHOTO_NOT_FOUND')
  })

  it('상품 단위: 빈 칸이 있어도 채워진 칸을 끝까지 검사한다', () => {
    const r = judgeProductPhotos({
      id: 't', title: '다낭 3일', destination: '다낭', primaryDestination: '다낭', schedule: JSON.stringify(rows), countryKey: 'vietnam',
      bgImageUrl: cover.url, bgImageSource: 'pexels', bgImageRehostSearchLabel: 'Golden Bridge Da Nang', bgImageSourceUrl: cover.originalLink,
      probes: { [cover.url]: { bytes: 150_000, width: 1600 }, [GOLDEN]: { bytes: 300_000, width: 800 } },
    })
    expect(r.ok).toBe(false)
    expect(r.missing.map((m) => m.day)).toEqual([1, 3])
    expect(r.codes).toEqual(['PHOTO_NOT_FOUND', 'PHOTO_QUALITY'])
  })
})

describe('reg2 내용 규칙 — 사장님 12/06 16:00 의심 4유형(ID 하드코딩 없음)', () => {
  const camRanh = 'https://commons.wikimedia.org/wiki/File:Open_storage_area_for_ammunition,_Cam_Ranh_Bay.jpg'
  const savage = 'https://commons.wikimedia.org/wiki/File:Michael-joseph-savage.jpg'
  const glass = 'https://commons.wikimedia.org/wiki/File:%E6%B3%A2%E6%B5%AA%E8%B0%B7%E7%8E%BB%E7%92%83%E6%A1%A5.jpg'
  const emmaus = 'https://pixabay.com/photos/dinner-jesus-emmaus-eucharist-3755204/'

  it('역사·군사 옛 사진(Cam Ranh Bay 탄약 야적장) → PHOTO_QUALITY', () => {
    expect(evaluatePhotoSubjectRules({ evidence: camRanh, sights: ['Cam Ranh Bay'] })?.legacy).toBe('irrelevant_subject')
    expect(evaluatePhotoSubjectRules({ evidence: 'Hue Citadel gate in 1932', sights: ['Hue Imperial City'] })?.legacy).toBe('irrelevant_subject')
    expect(evaluatePhotoSubjectRules({ evidence: 'navy soldiers parade harbour', sights: ['Victoria Harbour'] })?.legacy).toBe('irrelevant_subject')
  })
  it('인물·초상(Savage Memorial 칸에 인물 이름만) → PHOTO_QUALITY', () => {
    expect(evaluatePhotoSubjectRules({ evidence: savage, sights: ['Michael Joseph Savage Memorial Auckland'] })?.legacy).toBe('person_photo')
    expect(evaluatePhotoSubjectRules({ evidence: 'official portrait of the king', sights: ['Grand Palace'] })?.legacy).toBe('person_photo')
  })
  it('같은 종류 다른 장소(장가계 칸에 다른 협곡 유리다리) → PHOTO_WRONG_PLACE', () => {
    expect(evaluatePhotoSubjectRules({ evidence: glass, sights: ['Glass Bridge Zhangjiajie'] })?.legacy).toBe('other_place_landmark')
    expect(evaluatePhotoSubjectRules({ evidence: 'https://pixabay.com/photos/shiniuzhai-glass-bridge-hunan-123/', sights: ['Glass Bridge Zhangjiajie'] })?.legacy).toBe('other_place_landmark')
    // 12/06 379 대조 눈 확인: 말레이시아 바투 동굴 사진이 장가계 황룡동굴 칸에
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/inside-of-the-batu-caves-in-malaysia-14776432/', sights: ['Yellow Dragon Cave', 'Tianzi Mountain'], country: 'china' })?.legacy).toBe('other_place_landmark')
  })
  it('다른 대상(예수상 칸에 최후의 만찬·엠마오 그림 → PHOTO_QUALITY, 동상 칸에 도시 풍경 → PHOTO_WRONG_PLACE)', () => {
    expect(evaluatePhotoSubjectRules({ evidence: emmaus, sights: ['Blessing Jesus Statue Manado'] })?.legacy).toBe('not_photo')
    // 12/06 눈 확인: 'new york skyline' 로 적힌 사진이 실제로는 자유의 여신상 — 메타에 동상 낱말이 없다고 '다른 대상'으로 막지 않는다
    expect(evaluatePhotoSubjectRules({ evidence: 'https://pixabay.com/photos/new-york-skyline-new-york-city-1590176/', sights: ['Statue of Liberty New York'] })).toBeNull()
  })
  it('몸·물건이 주제인 사진(괌 칸의 페디큐어 발, 일차 칸의 은식기) → PHOTO_QUALITY', () => {
    expect(evaluatePhotoSubjectRules({ evidence: 'https://pixabay.com/photos/pedicure-ocean-beach-foot-friend-2244797/', sights: ['Guam Tumon Beach'] })?.legacy).toBe('person_photo')
    expect(evaluatePhotoSubjectRules({ evidence: 'cutlery silverware knives forks spoons teaspoons engraving', sights: ['Gion Kyoto'] })?.legacy).toBe('irrelevant_subject')
    expect(evaluatePhotoSubjectRules({ evidence: 'https://commons.wikimedia.org/wiki/File:Penglai_scene_in_a_copy_of_a_painting_by_Li_Sixun.jpg', sights: ['Penglai Pavilion'] })?.legacy).toBe('not_photo')
  })
  it('12/06 379 대조 오탐 고침: 현지어·포함 이름(나라 키가 맞을 때만), 일반 설명 사진은 막지 않음', () => {
    const nanputuo = 'https://commons.wikimedia.org/wiki/File:南普陀寺.jpg'
    expect(evaluatePhotoSubjectRules({ evidence: nanputuo, sights: ['Nanputuo Temple'], country: 'china' })).toBeNull()
    // 나라 키가 없거나 다르면 별칭표를 쓰지 않는다(DESIGN §0 나라 키 필수)
    expect(evaluatePhotoSubjectRules({ evidence: nanputuo, sights: ['Nanputuo Temple'] })?.legacy).toBe('other_place_landmark')
    expect(evaluatePhotoSubjectRules({ evidence: nanputuo, sights: ['Nanputuo Temple'], country: 'japan' })?.legacy).toBe('other_place_landmark')
    expect(evaluatePhotoSubjectRules({ evidence: 'https://pixabay.com/photos/banff-banff-national-park-10349707/', sights: ['Lake Louise', 'turquoise lake'], country: 'canada' })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: '日本 東京 原宿 鉄道駅 街 https://pixabay.com/ja/photos/x-1/', sights: ['Harajuku Takeshita street Tokyo'], country: 'japan' })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/winding-mountain-road-in-tianmen-national-park-346835/', sights: ['Avatar Hallelujah Mountain', '장가계'], country: 'china' })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'lucerne switzerland chapel bridge historical', sights: ['Lion Monument Lucerne', 'Chapel Bridge Lucerne'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'https://commons.wikimedia.org/wiki/File:Sapi_Island_3.jpg', sights: ['Tunku Abdul Rahman National Park'], country: 'malaysia' })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/scenic-view-of-chureito-pagoda-and-mount-fuji-3743803/', sights: ['Oshino Hakkai', 'Arakurayama Sengen Park Kawaguchiko'], country: 'japan' })).toBeNull()
    // 그날 명소가 도시 단위·한글뿐이면 비교 근거 없음
    expect(evaluatePhotoSubjectRules({ evidence: 'temple linh phuoc temple travel', sights: ['Da Lat Vietnam highland city'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'https://pixabay.com/photos/city-ho-chi-minh-street-vietnam-3371628/', sights: ['호치민'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'bled island church slovenia', sights: [] })).toBeNull()
    // 눈·메타 확인된 다른 장소는 계속 막는다
    expect(evaluatePhotoSubjectRules({ evidence: 'bled island church picturesque slovenia', sights: ['Chapel Bridge Lucerne', 'Lion Monument Lucerne'] })?.legacy).toBe('other_place_landmark')
    expect(evaluatePhotoSubjectRules({ evidence: 'https://pixabay.com/photos/antelope-canyon-canyon-9391418/', sights: ['Shuzhuang Garden Gulangyu', 'Sunlight Rock Gulangyu'], country: 'china' })?.legacy).toBe('other_place_landmark')
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/stunning-sunset-over-wat-arun-temple-in-bangkok-35981/', sights: ['Koh Chuang Sattahip snorkeling Thailand'], country: 'thailand' })?.legacy).toBe('other_place_landmark')
    // 이름 없는 일반 설명(눈 확인: 실제 그 장소 — 석림·천자산 설경·다낭 용다리 불꽃놀이)
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/ancient-architecture-in-a-temple-5505096/', sights: ['Stone Forest Kunming'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/mountain-covered-in-snow-and-frost-8138791/', sights: ['Tianzi Mountain'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'fireworks display city night river bridge', sights: ['Da Nang Dragon Bridge night'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/stunning-chinese-temple-with-ornate-architecture-3072/', sights: ['Cheng Hoon Teng Temple Malacca'] })).toBeNull()
  })
  it('대표 사진 나라 비교(12/06 눈 확인: 삿포로 상품 대표에 베트남 응온 사원 / 동유럽 3국 대표에 체스키크룸로프)', () => {
    const nom = 'https://www.pexels.com/photo/serene-view-of-nom-pagoda-courtyard-in-vietnam-376670/'
    expect(evaluatePhotoSubjectRules({ evidence: nom, sights: ['New Chitose Airport Hokkaido', '삿포로'], country: 'japan', cover: { productText: '북해도 삿포로 4일' } })?.legacy).toBe('other_place_landmark')
    const krumlov = 'https://www.pexels.com/photo/cesky-krumlov-castle-at-dusk-czech-republic-15220305/'
    expect(evaluatePhotoSubjectRules({ evidence: krumlov, sights: ['Hungarian Parliament', '헝가리'], country: 'austria', cover: { productText: '동유럽 3국7일 (체코/헝가리/오스트리아)' } })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/aerial-view-of-gulangyu-island-harbor-china-37714922/', sights: ['Zengcuoan Xiamen', '샤먼'], country: 'china', cover: { productText: '샤먼(하문) 골프&관광 4일' } })).toBeNull()
  })
  it('대표 사진 나라 비교 오탐 고침(12/06 눈 확인): 호주 상품의 austria 오기, 동유럽 묶음 상품의 오스트리아', () => {
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/opera-house-sydney-austria-2853638/', sights: ['Sydney Opera House', '호주/뉴질랜드'], country: 'newzealand', cover: { productText: '호주/뉴질랜드 남북섬 10일' } })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/aerial-view-of-melk-abbey-in-austria-31641849/', sights: ['Melk Abbey', '헝가리'], country: 'hungary', cover: { productText: '동유럽 3국 9일 헝가리' } })).toBeNull()
    // 눈 확인으로 틀린 대표: 후쿠오카 상품에 한국 해안 마을, 대마도 상품에 부산 감천마을(출발지), 칭다오 상품에 함부르크 성 미카엘 교회
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/aerial-view-of-a-coastal-town-in-south-korea-30966650/', sights: ['Yufuin', '유후인'], country: 'japan', cover: { productText: '후쿠오카/유후인/벳부 3일 유후인' } })?.legacy).toBe('other_place_landmark')
    expect(evaluatePhotoSubjectRules({ evidence: 'https://www.pexels.com/photo/historic-st-michael-s-church-in-hamburg-germany-34168/', sights: ['St Michaels Cathedral', '청도'], country: 'china', cover: { productText: '칭다오(청도) 5일 청도' } })?.legacy).toBe('other_place_landmark')
  })
  it('의심 사진(저장된 메타 그대로): 마나도 예수상 칸의 엠마오 그림', () => {
    const row = { day: 4, title: '마나도', routeText: 'Blessing Jesus Statue', imageUrl: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/x.webp',
      imageSource: { sight: 'Blessing Jesus Statue', source: 'Pixabay', cityMatch: 'meta', externalId: 'pb-3755204', sightMatch: 'core:blessing+jesus', originalLink: 'https://pixabay.com/photos/dinner-jesus-emmaus-eucharist-3755204/', photographer: 'RobertCheaib' } }
    const j = evaluatePhotoSubjectRules({ evidence: `${row.imageSource.originalLink}`, sights: [row.imageSource.sight] })
    expect(j?.legacy).toBe('not_photo')
  })
  it('judgePhoto 로도 같은 사유가 나온다', () => {
    const j1 = judgePhoto({ ...day2, source: 'wikimedia', license: 'CC0', originalLink: camRanh }, ctx)
    expect(j1.ok === false && j1.fails.some((f) => f.legacy === 'irrelevant_subject' && f.code === 'PHOTO_QUALITY')).toBe(true)
    const j2 = judgePhoto({ ...day2, originalLink: emmaus, sight: 'Golden Bridge Ba Na Hills' }, ctx)
    expect(j2.ok === false && j2.fails.some((f) => f.legacy === 'not_photo')).toBe(true)
  })
  it('대표 사진: 출처에 상품에 없는 나라(usa)가 적히면 다른 장소, 같은 나라·나라 표기 없음은 통과(일정이 한글이라 명소 이름 비교 안 함)', () => {
    const ok = judgePhoto({ ...cover, placeLabel: 'Dragon Bridge', originalLink: 'https://www.pexels.com/photo/da-nang-city-bridge-at-night-5/' }, ctx)
    expect(legacies(ok)).not.toContain('other_place_landmark')
    const bad = judgePhoto({ ...cover, placeLabel: 'Dragon Bridge', originalLink: 'https://www.pexels.com/photo/brooklyn-bridge-new-york-usa-6/' }, ctx)
    expect(bad.ok === false && bad.fails.some((f) => f.legacy === 'other_place_landmark' && f.code === 'PHOTO_WRONG_PLACE')).toBe(true)
  })
  it('오탐 방지: 맞는 사진은 막지 않는다', () => {
    expect(evaluatePhotoSubjectRules({ evidence: 'war remnants museum tanks aircraft', sights: ['War Remnants Museum'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'cu chi tunnels army bunker', sights: ['Cu Chi Tunnels'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'marienplatz munich marian column sculpture artwork', sights: ['Marienplatz'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'https://commons.wikimedia.org/wiki/File:dazaifu_tenmangu.jpg', sights: ['Dazaifu Tenmangu Shrine'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'zhangjiajie grand canyon glass bridge', sights: ['Glass Bridge Zhangjiajie'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: '张家界大峡谷玻璃桥', sights: ['Glass Bridge Zhangjiajie'], localNames: ['张家界'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'michael joseph savage memorial park auckland', sights: ['Michael Joseph Savage Memorial Auckland'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'blessing jesus statue manado', sights: ['Blessing Jesus Statue Manado'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'city time square nyc buildings', sights: ['Times Square'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: 'IMG_1955 golden bridge', sights: ['Golden Bridge'] })).toBeNull()
    expect(evaluatePhotoSubjectRules({ evidence: '', sights: ['Golden Bridge'] })).toBeNull()
  })
})
