import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  evaluatePixabaySlotGuard,
  filterPixabayCandidatesByGuard,
  PIXABAY_BLOCKED_ORIGINALS_1204,
  PIXABAY_SLOT_GUARD_SKIP_KIND,
  pixabaySlotGuardSkipLog,
} from '@/lib/pixabay-slot-guard-1204'

// 17:30 회차에서 실제로 잘못 들어가 18:28에 비운 6칸(clear-mismatch-backup-1204.json).
const GUAM = { productId: 'cmwtf84xa1tmpqx3afchjgbq3', productText: '★선착순 4석 특가★ 괌 5일 #성인2+소인2 패밀리팩 #진에어 #PIC리조트', primaryPlace: '초콜렛 하우스 있고 많은' }
const CEBU_A = { productId: 'cmwtfh43o1ucuqx3aqi3n761e', productText: '세부 5일#대한항공 #솔레아#노팁#노쇼핑#노옵션#오슬롭고래상어#호핑투어', primaryPlace: '세부' }
const CEBU_B = { productId: 'cmwtfo12q1vf7qx3ats3kwrse', productText: '세부 5일 #세부퍼시픽 #샹그릴라 #노팁 #호핑투어 #전신마사지 #프리미엄', primaryPlace: '세부' }
const SH_A = { productId: 'cmwuvi7eo2ha4qx3ae4h9dccs', productText: '[메가세일][상해에어텔/조식포함] [저녁출발] 상해 징안 만신호텔 3박4일', primaryPlace: '상해' }
const SH_B = { productId: 'cmwuvkdpo2hhjqx3azekjs1hx', productText: '[상해에어텔/조식포함][저녁출발] 상해 노보텔 쑤닝 호텔 3박4일 (준5성)', primaryPlace: '인천 국제공항 출발' }
const IBERIA = { productId: 'cmwz06rmi0007k3snxe53lawd', productText: '스페인/포르투갈 일주 9일＃직항 #포르투/리스본/오비두스 #바르셀로나자유시간', primaryPlace: '바르셀로나' }

const SPAIN_SQUARE = { id: 'pb-7346597', pageUrl: 'https://pixabay.com/photos/spain-andalusia-province-of-cadiz-7346597/', originalLink: 'https://pixabay.com/photos/spain-andalusia-province-of-cadiz-7346597/', tags: ['spain', 'andalusia', 'province of cadiz'] }
const SPICES = { id: 'pb-3936731', pageUrl: 'https://pixabay.com/photos/spices-kk-malaysia-organization-3936731/', originalLink: 'https://pixabay.com/photos/spices-kk-malaysia-organization-3936731/', tags: ['spices', 'malaysia'] }
const WOMAN = { id: 'pb-3816733', pageUrl: 'https://pixabay.com/photos/beauty-maiden-female-night-3816733/', originalLink: 'https://pixabay.com/photos/beauty-maiden-female-night-3816733/', tags: ['beauty', 'maiden', 'female', 'night'] }
const MADRID = { id: 'pb-328114', pageUrl: 'https://pixabay.com/photos/madrid-spain-capital-city-museum-328114/', originalLink: 'https://pixabay.com/photos/madrid-spain-capital-city-museum-328114/', tags: ['madrid', 'spain', 'capital city', 'museum'] }

describe('pixabay slot guard 1204 — 실제 불일치 6건 재현', () => {
  it('괌 상품 2일차: 스페인 사진 거절(나라 불일치)', () => {
    // 이 사진은 원본 막이 없어도 나라 때문에 거절돼야 한다.
    const r = evaluatePixabaySlotGuard({ ...GUAM, productId: 'other-product', sight: 'Plaza de Espana', query: 'Plaza de Espana Guam', candidate: SPAIN_SQUARE })
    expect(r).toEqual({ ok: false, reason: 'country_mismatch' })
  })
  it('세부 2건: 말레이시아 향신료 거절(나라 불일치)', () => {
    for (const c of [CEBU_A, CEBU_B]) {
      const r = evaluatePixabaySlotGuard({ ...c, productId: 'other-product', sight: 'Cebu', query: 'Cebu island hopping', candidate: SPICES })
      expect(r).toEqual({ ok: false, reason: 'country_mismatch' })
    }
  })
  it('상해 2건: 여성 인물 사진 거절(나라 같아도 인물)', () => {
    for (const c of [SH_A, SH_B]) {
      const r = evaluatePixabaySlotGuard({ ...c, productId: 'other-product', sight: 'Shanghai', query: 'Shanghai skyline', candidate: WOMAN })
      expect(r).toEqual({ ok: false, reason: 'person_photo' })
    }
  })
  it('스페인/포르투갈 9일차 바르셀로나 칸: 마드리드 사진 거절(같은 나라, 다른 도시)', () => {
    const r = evaluatePixabaySlotGuard({ ...IBERIA, productId: 'other-product', sight: 'Barcelona', query: 'Barcelona skyline', candidate: MADRID })
    expect(r).toEqual({ ok: false, reason: 'off_day_city' })
  })
  it('비운 6칸 원본은 나라 검사와 상관없이 해당 상품에 다시 쓰지 않는다', () => {
    const cases: Array<[typeof GUAM, typeof SPAIN_SQUARE]> = [
      [GUAM, SPAIN_SQUARE],
      [CEBU_A, SPICES],
      [CEBU_B, SPICES],
      [SH_A, WOMAN],
      [SH_B, WOMAN],
      [IBERIA, MADRID],
    ]
    expect(cases).toHaveLength(6)
    for (const [prod, cand] of cases) {
      const r = evaluatePixabaySlotGuard({ ...prod, sight: null, query: null, candidate: { id: cand.id } })
      expect(r).toEqual({ ok: false, reason: 'blocked_original' })
    }
  })
  it('원본 막 표는 백업 파일의 상품id↔sourcePhotoId 6건과 같다', () => {
    expect(PIXABAY_BLOCKED_ORIGINALS_1204).toEqual({
      cmwtf84xa1tmpqx3afchjgbq3: ['pb-7346597'],
      cmwtfh43o1ucuqx3aqi3n761e: ['pb-3936731'],
      cmwtfo12q1vf7qx3ats3kwrse: ['pb-3936731'],
      cmwuvi7eo2ha4qx3ae4h9dccs: ['pb-3816733'],
      cmwuvkdpo2hhjqx3azekjs1hx: ['pb-3816733'],
      cmwz06rmi0007k3snxe53lawd: ['pb-328114'],
    })
  })
  it('원본 막은 그 상품에만 적용된다(다른 상품은 같은 원본이어도 나라가 맞으면 통과)', () => {
    const r = evaluatePixabaySlotGuard({ productId: 'someone-else', productText: '스페인 일주 7일', primaryPlace: '마드리드', sight: 'Madrid', query: 'Madrid museum', candidate: MADRID })
    expect(r).toEqual({ ok: true })
  })
})

describe('pixabay slot guard 1204 — 규칙', () => {
  it('검색어 나라가 상품 나라와 다르면 칸을 비운다', () => {
    const r = evaluatePixabaySlotGuard({ ...GUAM, productId: 'x', sight: 'Plaza de Espana', query: 'Plaza de Espana Spain', candidate: { id: 'pb-100000', tags: ['plaza'] } })
    expect(r).toEqual({ ok: false, reason: 'query_country_mismatch' })
  })
  it('괌 상품에 괌 사진은 통과(스페인광장 이름이 같아도 괌이 같이 있으면 허용)', () => {
    const r = evaluatePixabaySlotGuard({ ...GUAM, productId: 'x', sight: 'Plaza de Espana', query: 'Plaza de Espana Guam', candidate: { id: 'pb-100001', title: 'Plaza de España Hagatna Guam', tags: ['guam', 'plaza'] } })
    expect(r).toEqual({ ok: true })
  })
  it('바르셀로나 칸에 바르셀로나 사진은 통과, 여러 나라 일주 상품에서 포르투갈 사진도 포르투갈 칸이면 통과', () => {
    expect(evaluatePixabaySlotGuard({ ...IBERIA, productId: 'x', sight: 'Sagrada Familia', query: 'Barcelona Sagrada Familia', candidate: { id: 'pb-200000', tags: ['barcelona', 'church'] } })).toEqual({ ok: true })
    expect(evaluatePixabaySlotGuard({ ...IBERIA, productId: 'x', primaryPlace: '리스본', sight: 'Lisbon', query: 'Lisbon tram', candidate: { id: 'pb-200001', tags: ['lisbon', 'portugal'] } })).toEqual({ ok: true })
  })
  it.each(['person', 'woman', 'man', 'girl', 'boy', 'portrait', 'people'])('인물 태그 %s 는 비운다', (tag) => {
    const r = evaluatePixabaySlotGuard({ ...SH_A, productId: 'x', sight: 'Shanghai', query: 'Shanghai bund', candidate: { id: 'pb-300000', tags: ['shanghai', tag] } })
    expect(r).toEqual({ ok: false, reason: 'person_photo' })
  })
  it('나라를 알 수 없는 상품은 나라 검사를 건너뛰고(빈칸 남발 방지), 인물·원본 검사는 그대로', () => {
    expect(evaluatePixabaySlotGuard({ productId: 'x', productText: '특가 5일', primaryPlace: '', sight: null, query: null, candidate: { id: 'pb-1000001', tags: ['beach'] } })).toEqual({ ok: true })
    expect(evaluatePixabaySlotGuard({ productId: 'x', productText: '특가 5일', primaryPlace: '', sight: null, query: null, candidate: { id: 'pb-1000002', tags: ['woman'] } })).toEqual({ ok: false, reason: 'person_photo' })
  })
  it('filter 는 통과한 후보만 남기고 거른 이유를 센다', () => {
    const { kept, rejected } = filterPixabayCandidatesByGuard([SPAIN_SQUARE, { id: 'pb-100001', title: 'Tumon Bay Guam', tags: ['guam'] }, WOMAN], { ...GUAM, productId: 'x', sight: 'Guam', query: 'Tumon Bay Guam' })
    expect(kept.map((c) => c.id)).toEqual(['pb-100001'])
    expect(rejected).toEqual({ country_mismatch: 1, person_photo: 1 })
  })
  it('로그 키는 pixabay-slot-guard-skip 이고 키·URL 필드가 없다', () => {
    const l = pixabaySlotGuardSkipLog({ productId: 'p1', day: 2, rejected: { country_mismatch: 1 }, stage: 'search' })
    expect(l.kind).toBe(PIXABAY_SLOT_GUARD_SKIP_KIND)
    expect(PIXABAY_SLOT_GUARD_SKIP_KIND).toBe('pixabay-slot-guard-skip')
    expect(Object.keys(l).sort()).toEqual(['day', 'kind', 'productId', 'reasons', 'source', 'stage'])
  })
})

describe('pixabay slot guard 1204 — 채움 루프 연결(소스 확인)', () => {
  const src = readFileSync(resolve(__dirname, 'register-auto-photo-register-job.ts'), 'utf8')
  it('검색 결과는 가드를 지난 뒤에만 고르고, 재사용·내려받기 앞에서도 한 번 더 지난다', () => {
    const iSearch = src.indexOf('filterPixabayCandidatesByGuard(rawRows')
    const iPick = src.indexOf('pickPixabayForSlotQuery(rows')
    const iFinal = src.indexOf('evaluatePixabaySlotGuard({ productId: id')
    const iReuse = src.indexOf('findReusablePixabayPoolPhoto(prisma, pick.id)')
    const iDownload = src.indexOf('pixabayFillRun.waitForImageDownload()')
    expect(iSearch).toBeGreaterThan(0)
    expect(iSearch).toBeLessThan(iPick)
    expect(iFinal).toBeGreaterThan(iPick)
    expect(iFinal).toBeLessThan(iReuse)
    expect(iReuse).toBeLessThan(iDownload)
    expect(src).toContain("stage: 'search'")
    expect(src).toContain("stage: 'reuse'")
  })
  it('재사용 경로도 pixabay-slot-filled 로그를 남긴다(다운로드 경로와 같은 함수)', () => {
    const iReuseLog = src.indexOf("'[register-gate-v2] pixabay-slot-reuse'")
    const iFilledInReuse = src.indexOf('pixabaySlotFilledLog(', iReuseLog)
    const iDownloadWait = src.indexOf('pixabayFillRun.waitForImageDownload()')
    expect(iReuseLog).toBeGreaterThan(0)
    expect(iFilledInReuse).toBeGreaterThan(iReuseLog)
    expect(iFilledInReuse).toBeLessThan(iDownloadWait)
    expect(src.match(/pixabaySlotFilledLog\(/g)?.length).toBeGreaterThanOrEqual(2)
  })
})
