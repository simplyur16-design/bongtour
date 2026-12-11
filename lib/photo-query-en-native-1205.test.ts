/**
 * REGRESSION-FREEZE[photo-query-en-native-1205]
 * 사장님 12/05 13:45 '대기열 사진 가져오기 한글로 하면 받을 수 있는 것 없다. 영어와 현지(원어)로 찾아서 넣어야 한다.'
 * - Pixabay·Openverse 로 한글 검색어를 보내지 않는다(옛 한글 폴백 제거).
 * - 영문 명소명 + 확인된 자료(위키데이터 QID)의 현지어 표기만, 현지어는 Pixabay 문서 허용 lang 으로.
 */
import { testPhotoApiGate } from '@/lib/photo-api-gate-testing'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildPixabaySlotQueries, nativeQueryForSight, sightNamesCityOffDay, slotQueryIsUsable, slotSearchAttempts, PHOTO_SLOT_MAX_ATTEMPTS } from '@/lib/photo-slot-query-1204'
import { normalizePixabayLang, pixabayLangForNativeText, queryHasHangul, nativeLangForDestination, PIXABAY_SEARCH_LANGS } from '@/lib/photo-query-language-1205'
import { SOURCED_SIGHT_NAMES_1205, sourcedSightByEnglish } from '@/lib/photo-sight-native-names-1205'
import { sightSearchQueries, stripCityWordsFromQuery } from '@/lib/photo-autofill-sight'
import { PIXABAY_API_KEY_ENV, __resetPixabayCacheForTest, searchPixabayCandidates } from '@/lib/pixabay-service'
import { searchOpenverseCc0 } from '@/lib/photo-autofill-openverse'
import { autoHealRegisterProduct, collectOpenPhotoSlots } from '@/lib/register-gate-v2-heal'

type Row = { day: number; title: string; routeText: string; description?: string; imageUrl?: string | null }

function attemptsFor(rows: Row[], day: number, destinationText: string): string[] {
  const row = rows.find((r) => r.day === day)!
  const plan = buildPixabaySlotQueries(row, { destinationText, maxDay: rows.length, allRows: rows })
  return slotSearchAttempts(plan).map((x) => (x.lang ? `${x.q}[${x.lang}]` : x.q))
}

// 대기열 실제 일정 원문(제목·동선) — pkg-yb-0185(치앙마이)·pkg-vg-0152(나트랑·달랏)·pkg-yb-0223(하노이·사파)
const YB0185: Row[] = [
  { day: 1, title: '태국공항 입국 & 가이드', routeText: '태국공항 입국 & 가이드' },
  { day: 2, title: '매땡 코끼리 캠프 · 삼왕동상', routeText: '매땡 코끼리 캠프 - 코끼리 먹이주기 및 코끼리 쇼 관람 - 란나 왕국 고대 유적지 둘러보기 - 왓 체디 루엉 - 북부 최대크기의 불탑이 있는 사원 - 타페 게이트의 성벽 - 삼왕동상' },
  { day: 3, title: '치앙라이 · 음료 1잔 또는 맥주 1잔 제공', routeText: '치앙라이 - 왓롱 쓰아 땐(블루사원) - 왓롱쿤(백색사원) - 매력적인 사원 - 싱하파크 - 매카찬 족욕 온천 후 치앙마이 - 음료 1잔 또는 맥주 1잔 제공' },
  { day: 4, title: '왓프라탓 도이수텝 · 치앙마이', routeText: '왓프라탓 도이수텝 - 073M에 위치 - 반캉왓 ( 사원 옆에 있는 집 ) - 공연 등 예술적인 느낌 만끽 - 싼캄팽 수공예단지 - 치앙마이' },
  { day: 5, title: '치앙마이', routeText: '치앙마이' },
]
const VG0152: Row[] = [
  { day: 1, title: '나트랑', routeText: '나트랑' },
  { day: 2, title: '나트랑 갈리나 머드온천 · 달랏 야시장', routeText: '나트랑 갈리나 머드온천 - 포나가르 사원 - 쓰엉흐엉 호수 - 달랏 야시장' },
  { day: 3, title: '달랏 · 다딴라 폭포 & 레일바이크', routeText: '달랏 - 랑비앙 전망대 - 린푸옥 사원 - 죽림 사원 - 다딴라 폭포 & 레일바이크' },
  { day: 4, title: '달랏 · 나트랑 야간 시티', routeText: '달랏 - 바오다이 황제의 여름별장 - 크레이지 하우스 - 롱선사 - 나트랑 대성당 - 나트랑 야간 시티' },
  { day: 5, title: '나트랑', routeText: '나트랑' },
]
const YB0223: Row[] = [
  { day: 1, title: '하노이', routeText: '하노이' },
  { day: 2, title: '사파 여행자의 거리 & 야시장', routeText: '사파 여행자의 거리 & 야시장' },
  { day: 3, title: '사파 · 트래킹 약 2시간', routeText: '사파 - 트래킹 약 2시간' },
  { day: 4, title: '하노이 대성당', routeText: '하노이 대성당' },
  { day: 5, title: '하노이', routeText: '하노이' },
]

describe('photo-query-en-native-1205: 한글 검색어 0', () => {
  it('세 예시 상품 모든 일차의 검색어에 한글이 없다, 칸당 최대 시도 수 지킴', () => {
    for (const [rows, dest] of [[YB0185, '치앙마이 치앙마이 태국'], [VG0152, '나트랑 나트랑 베트남'], [YB0223, '하노이 하노이 베트남']] as const) {
      for (const r of rows) {
        const a = attemptsFor(rows as Row[], r.day, dest)
        expect(a.length).toBeLessThanOrEqual(PHOTO_SLOT_MAX_ATTEMPTS)
        for (const q of a) expect(queryHasHangul(q)).toBe(false)
      }
    }
  })
  it('pkg-yb-0185 4일차(왓프라탓 도이수텝) → Doi Suthep (명소 없음 → 기존 별칭 자료)', () => {
    expect(attemptsFor(YB0185, 4, '치앙마이 치앙마이 태국')).toEqual(['Doi Suthep'])
  })
  it('pkg-vg-0152 3·4일차: 린푸옥 사원 · 롱선사(Long Son 이 Long 으로 잘리지 않음), 도시 설명 검색어 없음', () => {
    expect(attemptsFor(VG0152, 3, '나트랑 나트랑 베트남')).toEqual(['Linh Phuoc Pagoda'])
    expect(attemptsFor(VG0152, 4, '나트랑 나트랑 베트남')).toEqual(['Long Son Pagoda'])
    for (const r of VG0152) for (const q of attemptsFor(VG0152, r.day, '나트랑 나트랑 베트남')) {
      expect(q).not.toMatch(/highland city|turquoise sea/i)
    }
  })
  it('pkg-yb-0223 사파 일차에 다른 도시(푸꾸옥 혼텀) 명소가 없다', () => {
    const d3 = attemptsFor(YB0223, 3, '하노이 하노이 베트남')
    expect(d3.length).toBeGreaterThan(0)
    for (const q of d3) expect(q).not.toMatch(/Hon Thom|Phu Quoc/i)
    expect(sightNamesCityOffDay('Phu Quoc Hon Thom Cable Car', '사파 - 트래킹 약 2시간 하노이 베트남')).toBe(true)
    expect(sightNamesCityOffDay('Fansipan Peak', '사파 - 트래킹 약 2시간 하노이 베트남')).toBe(false)
  })
  it('collectOpenPhotoSlots v2 searchQueries 에 한글이 없다(옛 한글 폴백 없음)', () => {
    const heal = autoHealRegisterProduct({
      title: '나트랑 달랏 5일', destination: '나트랑', primaryDestination: '나트랑', country: '베트남', countryKey: 'vietnam',
      schedule: VG0152.map((r) => ({ ...r, description: '', imageUrl: null })) as never, bgImageUrl: null,
    } as never)
    const slots = collectOpenPhotoSlots(heal, { slotQueryV2: true, destinationText: '나트랑 베트남' })
    expect(slots.length).toBeGreaterThan(0)
    expect(slots.some((s) => (s.searchQueries ?? []).length > 0)).toBe(true)
    for (const s of slots) for (const q of s.searchQueries ?? []) expect(queryHasHangul(q.q)).toBe(false)
  })
})

describe('photo-query-en-native-1205: 현지어(원어) 검색어', () => {
  it('Pixabay lang 은 문서 허용값만(ko 제외 — 한글 검색 금지)', () => {
    expect(normalizePixabayLang('ja')).toBe('ja')
    expect(normalizePixabayLang('vi')).toBe('vi')
    expect(normalizePixabayLang('ko')).toBeNull()
    expect(normalizePixabayLang('xx')).toBeNull()
    for (const l of ['cs', 'de', 'en', 'es', 'fr', 'it', 'ja', 'th', 'vi', 'zh']) expect(PIXABAY_SEARCH_LANGS.has(l)).toBe(true)
    expect(PIXABAY_SEARCH_LANGS.has('ko')).toBe(false)
  })
  it('나라 → 현지어: 일본 ja, 이탈리아 it, 베트남 vi, 태국 th', () => {
    expect(nativeLangForDestination('후쿠오카 일본')).toBe('ja')
    expect(nativeLangForDestination('로마 이탈리아')).toBe('it')
    expect(nativeLangForDestination('나트랑 베트남')).toBe('vi')
    expect(nativeLangForDestination('치앙마이 태국')).toBe('th')
    expect(pixabayLangForNativeText('福岡タワー', '후쿠오카 일본', null)).toBe('ja')
  })
  it('확인된 자료(위키데이터)의 현지어 표기 + lang: 일본·이탈리아·베트남·체코', () => {
    expect(nativeQueryForSight('Fukuoka Tower', '후쿠오카 일본')).toEqual({ q: '福岡タワー', lang: 'ja' })
    expect(nativeQueryForSight('Colosseum', '로마 이탈리아')).toEqual({ q: 'Colosseo', lang: 'it' })
    expect(nativeQueryForSight('Datanla falls', '달랏 베트남')).toEqual({ q: 'Thác Datanla', lang: 'vi' })
    expect(nativeQueryForSight('Charles Bridge', '프라하 체코')).toEqual({ q: 'Karlův most', lang: 'cs' })
  })
  it('자료 없는 명소는 현지어를 지어내지 않는다', () => {
    expect(nativeQueryForSight('Some Unknown Viewpoint', '나트랑 베트남')).toBeNull()
  })
  it('영어 → 같은 명소 현지어 순서', () => {
    const a = slotSearchAttempts({
      queries: [{ q: 'Fukuoka Tower', sight: 'Fukuoka Tower', cityTerms: [] }],
      nativeQueries: [{ q: '福岡タワー', sight: 'Fukuoka Tower', cityTerms: [], lang: 'ja', native: true }, { q: '후쿠오카 타워', sight: 'Fukuoka Tower', cityTerms: [], lang: 'ja', native: true }],
    })
    expect(a.map((x) => x.q)).toEqual(['Fukuoka Tower', '福岡タワー'])
  })
  it('표기 자료는 항목마다 위키데이터 QID 출처가 있고 현지어에 한글이 없다', () => {
    expect(SOURCED_SIGHT_NAMES_1205.length).toBeGreaterThan(0)
    for (const e of SOURCED_SIGHT_NAMES_1205) {
      expect(e.qid).toMatch(/^Q\d+$/)
      if (e.native) expect(queryHasHangul(e.native)).toBe(false)
      if (e.lang) expect(PIXABAY_SEARCH_LANGS.has(e.lang)).toBe(true)
    }
    expect(sourcedSightByEnglish('Kumamoto Castle')?.native).toBe('熊本城')
  })
})

describe('photo-query-en-native-1205: 잘린 이름·도시 설명 검색어', () => {
  it('도시 이름 빼기: Da Lat·Da Nang 통째로, Long Son 은 유지', () => {
    expect(stripCityWordsFromQuery('Linh Phuoc Pagoda Da Lat')).toBe('Linh Phuoc Pagoda')
    expect(stripCityWordsFromQuery('Marble Mountains Da Nang')).toBe('Marble Mountains')
    expect(sightSearchQueries('Long Son Pagoda Nha Trang')[0]).toBe('Long Son Pagoda')
  })
  it('도시를 빼면 한 낱말만 남는 공식명은 자료의 공식 영문명 그대로(Otaru Canal)', () => {
    expect(sightSearchQueries('Otaru Canal')).toEqual(['Otaru Canal'])
  })
  it('도시 설명 문구는 검색어가 아니다', () => {
    expect(slotQueryIsUsable('highland city')).toBe(false)
    expect(slotQueryIsUsable('beach turquoise sea')).toBe(false)
    expect(slotQueryIsUsable('Linh Phuoc Pagoda')).toBe(true)
  })
})

describe('photo-query-en-native-1205: 호출 경계', () => {
  afterEach(() => __resetPixabayCacheForTest())
  it('Pixabay: 한글 검색어는 fetch 하지 않고, 현지어는 lang 을 붙인다', async () => {
    const urls: string[] = []
    const fetchImpl = (async (u: string) => {
      urls.push(String(u))
      return new Response(JSON.stringify({ hits: [] }), { status: 200, headers: { 'x-ratelimit-remaining': '50', 'x-ratelimit-reset': '10' } })
    }) as unknown as typeof fetch
    const env = { [PIXABAY_API_KEY_ENV]: 'test-key-not-logged' }
    const cachePath = join(process.cwd(), '.vitest-no-such-dir-1205', 'c.json')
    const gate = testPhotoApiGate()
    expect(await searchPixabayCandidates('후쿠오카 타워', 5, { env, fetchImpl, cachePath, gate })).toEqual([])
    expect(urls).toHaveLength(0)
    await searchPixabayCandidates('福岡タワー', 5, { env, fetchImpl, cachePath, lang: 'ja', gate })
    expect(urls).toHaveLength(1)
    expect(new URL(urls[0]!).searchParams.get('lang')).toBe('ja')
    await searchPixabayCandidates('Fukuoka Tower', 5, { env, fetchImpl, cachePath, gate })
    expect(new URL(urls[1]!).searchParams.get('lang')).toBeNull()
    await searchPixabayCandidates('Fukuoka Tower', 5, { env, fetchImpl, cachePath, lang: 'ko', gate })
    expect(urls).toHaveLength(2) // ko 는 허용 안 함 → 영어 캐시 그대로
  })
  it('Openverse: 한글 검색어는 fetch 하지 않는다', async () => {
    let calls = 0
    const fetchImpl = (async () => {
      calls += 1
      return new Response(JSON.stringify({ results: [] }), { status: 200 })
    }) as unknown as typeof fetch
    expect(await searchOpenverseCc0('후쿠오카 타워', 5, fetchImpl, { gate: testPhotoApiGate() })).toEqual([])
    expect(calls).toBe(0)
  })
  it('등록대기 사진 작업에 옛 한글 검색어 폴백이 없다', () => {
    const src = readFileSync(join(process.cwd(), 'lib/register-auto-photo-register-job.ts'), 'utf8')
    expect(src).toContain('REGRESSION-FREEZE[photo-query-en-native-1205]')
    expect(src).not.toMatch(/searchQueries\s*\?\?\s*\[\s*\{\s*q:\s*slot\.query/)
    expect(src).toContain('await searchPixabayCandidates(attempt.q, 10, { lang: attempt.v2.lang })')
  })
})
