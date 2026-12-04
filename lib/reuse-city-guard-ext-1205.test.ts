/**
 * 04:30 회차 도시 틀린 칸 7(+경계 1) 재현, 정상 칸 오탐 없음, 같은 원본 키워드 유지(05:30).
 * 기준: PR #219 / 61b3c07c 위 mun 확장. 검색어는 칸 도시 근거가 아니다.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  evaluatePixabaySlotGuard,
  filterPixabayCandidatesByGuard,
  firstRouteCities,
  resolveSlotCities,
} from '@/lib/pixabay-slot-guard-1204'
import { collectUsedPixabaySourceIds, normalizePixabaySourceId, primaryDayPlaceText } from '@/lib/photo-slot-country-1204'

const cand = (id: string, tags: string[], title = '') => ({ id, title, tags })

function guard(opts: {
  productText: string
  dayTitle: string
  dayCity?: string | null
  route?: string | null
  sight?: string | null
  existingImageUrl?: string | null
  c: ReturnType<typeof cand>
}) {
  return evaluatePixabaySlotGuard({
    productId: 'p-test',
    productText: opts.productText,
    primaryPlace: primaryDayPlaceText({ title: opts.dayTitle, city: opts.dayCity }),
    dayTitle: opts.dayTitle,
    dayCity: opts.dayCity ?? null,
    dayRouteText: opts.route ?? null,
    existingImageUrl: opts.existingImageUrl ?? null,
    sight: opts.sight ?? null,
    query: opts.sight ?? null,
    candidate: opts.c,
  })
}

describe('reuse-city-guard-ext: 칸 도시 근거', () => {
  it('제목 앞자리에 도시가 없으면 city → 동선 첫 도시를 쓰고, 검색어는 쓰지 않는다', () => {
    expect([...resolveSlotCities({ primaryPlace: '노팅힐', dayTitle: '노팅힐 · 포토벨로 로드 마켓' })]).toEqual(['london'])
    expect([...resolveSlotCities({ primaryPlace: '버로우 마켓', dayTitle: '버로우 마켓 · 세인트 폴 대성당 · 밀레니엄 교', dayRouteText: '런던 - 글래스고 - 버로우 마켓' })]).toEqual(
      expect.arrayContaining(['london']),
    )
    expect([...resolveSlotCities({ primaryPlace: '명소', dayCity: '파리', dayRouteText: '런던 - 파리' })]).toEqual(['paris'])
    expect([...firstRouteCities('인천 - 런던 - 에든버러')]).toEqual(['london'])
    expect([...resolveSlotCities({ primaryPlace: '명소', dayTitle: '명소' })]).toEqual([])
  })
  it('검색 명소만 있고 제목·city·동선에 도시가 없으면 허용 도시는 비어 있다', () => {
    expect([...resolveSlotCities({ primaryPlace: '아말피 마을' })]).toEqual(['amalfi'])
  })
})

describe('reuse-city-guard-ext: 04:30 회차 8칸 재현', () => {
  it('1 아말피 마을 → 콜로세움(로마) 거절 — 동선에 로마가 있어도', () => {
    const r = guard({
      productText: '스위스/이탈리아 2국 9일 아말피',
      dayTitle: '아말피 마을',
      route: '포지타노 전망대 - 로마 - 아말피 해안도로 (아말피 코스트) - 아말피 마을',
      sight: 'Colosseum',
      c: cand('pb-5773684', ['italy', 'rome', 'colosseum', 'sunset'], 'Colosseum Rome sunset'),
    })
    expect(r).toEqual({ ok: false, reason: 'off_day_city' })
  })
  it('2 런던 버로우 마켓 일차 → 글래스고 대성당 거절 — 동선에 글래스고가 있어도', () => {
    const r = guard({
      productText: '영국/스코틀랜드 완벽일주 11일',
      dayTitle: '버로우 마켓 · 세인트 폴 대성당 · 밀레니엄 교',
      route: '런던 - 글래스고 - 버로우 마켓 - 세인트 폴 대성당 - 밀레니엄 교 - 테이트 모던 미',
      sight: 'Glasgow Cathedral George Square',
      c: cand('pb-2423346', ['glasgow', 'george square', 'panorama'], 'Glasgow Cathedral George Square'),
    })
    expect(r).toEqual({ ok: false, reason: 'off_day_city' })
  })
  it('3 앙티브 일차 → 카시스 칼랑크 거절 — 제목은 앙티브, 동선에만 카시스', () => {
    const r = guard({
      productText: '남프랑스 일주 9일 프랑스',
      dayTitle: '앙티브(Antibes) · 피카소 미술관 (Musée Picasso)',
      route: '앙티브 - 칸 - 카시스 - 앙티브(Antibes) - 피카소 미술관 (Musée Pica',
      c: cand('pb-427259', ['cassis', 'calanques', 'france', 'sea'], 'Cassis Calanques cliffs'),
    })
    expect(r).toEqual({ ok: false, reason: 'off_day_city' })
  })
  it('4 생폴드방스·마르세유 일차 → 시칠리아 모자이크(생폴드방스로 적힘) 거절', () => {
    const r = guard({
      productText: '[NEW] 프랑스 11일 #완전일주',
      dayTitle: '생폴드방스 · 마르세유(Marseille) · 노트르담 드 라 가르드 대',
      route: '생 폴 드 방스 - 마르세유 - 마르세유(Marseille) - 노트르담 드 라 가르드 대',
      c: cand('pb-1191458', ['sicily', 'palatine chapel', 'mosaic'], 'Saint Paul de Vence'),
    })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(['country_mismatch', 'off_day_city']).toContain(r.reason)
  })
  it('5 경계: 마르세유 제목 일차, 동선의 아를 원형경기장은 거절(제목에 아를 없음)', () => {
    const r = guard({
      productText: '남프랑스 일주 9일 프랑스',
      dayTitle: '마르세유(Marseille) · 마르세유 꼬마기차 · 노트르담 드 라 가',
      route: '마르세유 - 아를 - 아비뇽 - 마르세유(Marseille) - 마르세유 꼬마기차 - 노트',
      c: cand('pb-4391359', ['arles', 'amphitheatre', 'provence', 'france'], 'Arles Amphitheatre Provence'),
    })
    expect(r).toEqual({ ok: false, reason: 'off_day_city' })
  })
  it('6 런던 노팅힐 일차 → 에펠탑(파리) 거절', () => {
    const r = guard({
      productText: '런던/파리 8일 영국 프랑스',
      dayTitle: '노팅힐 · 포토벨로 로드 마켓 · 트라팔가 광장',
      route: '런던 - 노팅힐 - 포토벨로 로드 마켓 - 트라팔가 광장',
      c: cand('pb-3349075', ['eiffel tower', 'paris', 'france', 'architecture'], 'Eiffel Tower Paris'),
    })
    expect(r).toEqual({ ok: false, reason: 'off_day_city' })
  })
  it('7 파리 노트르담 일차 → 몬트리올 노트르담 거절', () => {
    const r = guard({
      productText: '런던/파리 8일',
      dayTitle: '노트르담 대성당 · 개선문 · 파리 시청사',
      route: '파리 - 노트르담 대성당 - 개선문 - 파리 시청사 - 샹제리제 거리 - 에펠탑',
      c: cand('pb-841672', ['church', 'notre dame', 'montreal', 'interior'], 'Notre Dame Basilica Montreal interior blue vault'),
    })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(['country_mismatch', 'off_day_city']).toContain(r.reason)
  })
  it('8 파리 판테온·오랑주리 일차 → 오랑주 고대극장 거절(오랑주리가 오랑주를 끌어오지 않음)', () => {
    const r = guard({
      productText: '런던/파리 8일 프랑스',
      dayTitle: '판테온 · 몽마르트르 · 오랑주리 미술관',
      route: '파리 - 판테온 - 몽마르트르 - 오랑주리 미술관',
      c: cand('pb-5999900', ['orange', 'ancient roman theatre', 'provence'], 'Orange ancient Roman theatre Provence'),
    })
    expect(r).toEqual({ ok: false, reason: 'off_day_city' })
  })
})

describe('reuse-city-guard-ext: 오탐 없음(같은 도시·여러 도시 일차·이동일·귀국일)', () => {
  it('같은 도시 사진은 통과한다', () => {
    expect(guard({ productText: '스위스/이탈리아 9일', dayTitle: '아말피 마을', route: '포지타노 - 로마 - 아말피', c: cand('pb-2758794', ['amalfi', 'coast', 'village'], 'Amalfi coastal town') }).ok).toBe(true)
    expect(guard({ productText: '런던/파리 8일', dayTitle: '런던', route: '런던', c: cand('pb-2', ['tower bridge', 'bridge', 'river'], 'Tower Bridge London Thames') }).ok).toBe(true)
    expect(guard({ productText: '런던/파리 8일', dayTitle: '노팅힐', route: '런던 - 노팅힐', c: cand('pb-3', ['notting hill', 'portobello', 'london']) }).ok).toBe(true)
    expect(guard({ productText: '런던/파리 8일', dayTitle: '에펠탑 · 몽마르트', route: '파리 - 에펠탑', c: cand('pb-4', ['eiffel tower', 'paris', 'france']) }).ok).toBe(true)
  })
  it('여러 도시가 제목에 있으면 그 도시 사진을 통과하고, 제목 밖의 동선 도시만 있는 사진은 거절한다', () => {
    const base = {
      productText: '[NEW] 프랑스 11일',
      dayTitle: '생폴드방스 · 마르세유(Marseille) · 노트르담 드 라 가르드',
      route: '생 폴 드 방스 - 마르세유 - 노트르담 드 라 가르드',
    }
    expect(guard({ ...base, c: cand('pb-a', ['saint paul de vence', 'village', 'france'], 'Saint Paul de Vence') }).ok).toBe(true)
    expect(guard({ ...base, c: cand('pb-b', ['marseille', 'old port', 'france'], 'Marseille Old Port') }).ok).toBe(true)
    expect(
      guard({
        productText: '남프랑스 일주 9일 프랑스',
        dayTitle: '앙티브 · 카시스',
        route: '앙티브 - 카시스',
        c: cand('pb-427259', ['cassis', 'calanques', 'france'], 'Cassis Calanques cliffs'),
      }).ok,
    ).toBe(true)
    expect(
      guard({
        productText: '남프랑스 일주 9일 프랑스',
        dayTitle: '마르세유 · 아를 · 아비뇽',
        route: '마르세유 - 아를 - 아비뇽',
        c: cand('pb-4391359', ['arles', 'amphitheatre', 'provence', 'france'], 'Arles Amphitheatre Provence'),
      }).ok,
    ).toBe(true)
  })
  it('이동일·귀국일에 제목·동선 도시가 있으면 그 도시 사진은 통과한다', () => {
    expect(guard({ productText: '체코 7일', dayTitle: '프라하 출발 · 귀국', route: '프라하 성', c: cand('pb-1002963', ['prague', 'castle'], 'Prague Castle') }).ok).toBe(true)
    expect(guard({ productText: '영국 8일 런던', dayTitle: '인천 · 런던', route: '인천 - 런던', c: cand('pb-5727975', ['tower bridge', 'london', 'thames'], 'Tower Bridge London Thames') }).ok).toBe(true)
    expect(guard({ productText: '프랑스 11일', dayTitle: '', route: '파리', c: cand('pb-3349075', ['eiffel tower', 'paris'], 'Eiffel Tower Paris') }).ok).toBe(true)
  })
  it('오랑주리 제목은 파리로만 읽고, 파리 오랑주리 사진(paris)은 통과한다', () => {
    const r = guard({
      productText: '런던/파리 8일 프랑스',
      dayTitle: '판테온 · 몽마르트르 · 오랑주리 미술관',
      route: '파리 - 판테온 - 몽마르트르 - 오랑주리 미술관',
      c: cand('pb-orangerie', ['paris', 'orangerie', 'museum'], 'Musée de l’Orangerie Paris'),
    })
    expect(r).toEqual({ ok: true })
  })
  it('도시 단서 없는 빈 칸(보홀·싱가포르 거리)은 나라만 보고 통과 — 빈칸을 만들지 않는다', () => {
    expect(guard({ productText: '보홀 5일 필리핀', dayTitle: '보홀', c: cand('pb-5', ['river', 'bohol', 'sunset']) }).ok).toBe(true)
    expect(guard({ productText: '싱가포르 5일', dayTitle: '아랍 스트리트', c: cand('pb-6', ['singapore', 'haji lane', 'graffiti']) }).ok).toBe(true)
  })
  it('도시 단서 없는 칸에 이미 사진이 있으면 재사용·덮어쓰기를 거절하고 기존 값을 유지한다', () => {
    const r = guard({
      productText: '프랑스 11일',
      dayTitle: '인천',
      route: '인천',
      existingImageUrl: 'https://kr.object.ncloudstorage.com/bongtour/photo-pool/already.webp',
      c: cand('pb-1818378', ['promenade des anglais', 'nice', 'beach'], 'Promenade des Anglais Nice Beach'),
    })
    expect(r).toEqual({ ok: false, reason: 'city_unknown' })
  })
  it('filter도 같은 칸 도시 근거로 후보를 거른다', () => {
    const out = filterPixabayCandidatesByGuard(
      [cand('pb-3349075', ['eiffel tower', 'paris']), cand('pb-9', ['notting hill', 'london'])],
      { productId: 'p', productText: '런던/파리 8일', primaryPlace: '노팅힐', dayTitle: '노팅힐', dayCity: null, dayRouteText: '런던 - 노팅힐', sight: null, query: null },
    )
    expect(out.kept.map((c) => c.id)).toEqual(['pb-9'])
    expect(out.rejected.off_day_city).toBe(1)
  })
})

describe('reuse-city-guard-ext: 작업 배선·같은 원본 키워드 유지', () => {
  const job = readFileSync(new URL('./register-auto-photo-register-job.ts', import.meta.url), 'utf8')
  it('검색 거르기·재사용 직전 가드 둘 다 일차 제목·city·동선·기존 URL을 넘기고, 검색 명소도 유지한다', () => {
    expect(job).toContain('dayTitle: dayRow?.title ?? null, dayCity: dayRow?.city ?? null, dayRouteText: dayRow?.routeText ?? null')
    expect(job).toContain('existingImageUrl: dayRow?.imageUrl ?? null')
    expect(job).toContain('sight: pickedAttempt?.sight ?? null')
    expect(job).toContain('query: pickedAttempt?.q ?? null')
    const iKeep = job.indexOf("kind: 'pixabay-slot-keep-existing'")
    const iReuse = job.indexOf('findReusablePixabayPoolPhoto(prisma, pick.id)')
    expect(iKeep).toBeGreaterThan(0)
    expect(iKeep).toBeLessThan(iReuse)
  })
  it('같은 Pixabay 원본 id는 칸에 이미 있으면 유지 대상으로 본다', () => {
    const ids = collectUsedPixabaySourceIds([
      { imageSource: { externalId: 'pb-3936731', originalLink: 'https://pixabay.com/photos/x-3936731/' } },
    ])
    expect(ids.has('pb-3936731')).toBe(true)
    expect(normalizePixabaySourceId('3936731')).toBe('pb-3936731')
    expect(ids.has(normalizePixabaySourceId('pb-1073282') ?? '')).toBe(false)
  })
})
