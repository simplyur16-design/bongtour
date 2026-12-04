import { describe, expect, it } from 'vitest'
import { PHOTO_SLOT_MAX_QUERIES, buildPixabaySlotQueries, photoSlotQueryCityFallbackEnabled, photoSlotQueryV2Enabled, sightIsDeparturePortCityNotOnDay, slotQueryIsUsable } from '@/lib/photo-slot-query-1204'
import { pickPixabayForSlotQuery } from '@/lib/photo-slot-pick-1204'
import { collectOpenPhotoSlots, pixabayCandidateMatchesSight, autoHealRegisterProduct } from '@/lib/register-gate-v2-heal'

const rows = [
  { day: 1, title: '인천 출발 · 장사', routeText: '인천 - 장사', description: '' },
  { day: 2, title: '천문산코스 · 천문산사', routeText: '천문산코스 - 천문산 - 유리잔도 - 귀곡잔도 - 천문산사', description: '' },
  { day: 3, title: '장가계 출발 · 귀국', routeText: '장가계', description: '' },
]

describe('photo-slot-query-1204', () => {
  it('일차 명소를 영문 검색어로(한글·동선 전체 아님), 최대 2개', () => {
    const r = buildPixabaySlotQueries(rows[1]!, { destinationText: '장가계 중국', maxDay: 3, allRows: rows })
    expect(r.queries.length).toBeGreaterThan(0)
    expect(r.queries.length).toBeLessThanOrEqual(PHOTO_SLOT_MAX_QUERIES)
    expect(r.queries[0]!.q).toBe('Tianmen Mountain')
    for (const x of r.queries) expect(/[^\x20-\x7e]/.test(x.q)).toBe(false)
  })
  it('명소가 없는 날(마케팅 문구·도시 이름만)은 검색어가 없다(호출하지 않음)', () => {
    const none = { day: 2, title: '노쇼핑 #핵심투어 #참좋은 단독일정 핵심', routeText: '노쇼핑 #핵심투어 #참좋은 단독일정 핵심', description: '' }
    const r = buildPixabaySlotQueries(none, { destinationText: '타이베이 대만', maxDay: 3, allRows: [rows[0]!, none, rows[2]!] })
    expect(r.queries).toEqual([])
  })
  it('끊긴 조각·한글·일반명사 검색어는 쓰지 않는다', () => {
    expect(slotQueryIsUsable('Marble Mountains Da')).toBe(false)
    expect(slotQueryIsUsable('Thousand Islands St')).toBe(false)
    expect(slotQueryIsUsable('천문산')).toBe(false)
    expect(slotQueryIsUsable('Central Park')).toBe(false)
    expect(slotQueryIsUsable('Tianmen Mountain')).toBe(true)
  })
  it('BONGTOUR_PHOTO_SLOT_QUERY_V2=0 이면 끈다(기본 켬)', () => {
    expect(photoSlotQueryV2Enabled({})).toBe(true)
    expect(photoSlotQueryV2Enabled({ BONGTOUR_PHOTO_SLOT_QUERY_V2: '0' })).toBe(false)
  })
  it('도시 덧붙임 fallback 은 기본 꺼짐(동결 규칙), 켜면 마지막에 한 번만', () => {
    expect(photoSlotQueryCityFallbackEnabled({})).toBe(false)
    expect(photoSlotQueryCityFallbackEnabled({ BONGTOUR_PHOTO_SLOT_QUERY_CITY_FALLBACK: '1' })).toBe(true)
    const base = buildPixabaySlotQueries(rows[1]!, { destinationText: '장가계 중국', maxDay: 3, allRows: rows })
    const withCity = buildPixabaySlotQueries(rows[1]!, { destinationText: '장가계 중국', maxDay: 3, allRows: rows, cityFallback: true })
    expect(base.queries.every((x) => !/zhangjiajie/i.test(x.q))).toBe(true)
    expect(withCity.queries.length).toBeLessThanOrEqual(base.queries.length + 1)
    expect(withCity.queries.slice(0, base.queries.length)).toEqual(base.queries)
  })
  it('후보 판정: 검색한 명소가 후보 글에 있어야 하고 도시명만 같으면 거절', () => {
    const ok = { title: 'tianmen mountain zhangjiajie', tags: ['tianmen', 'mountain', 'zhangjiajie'], width: 1920, height: 1280 }
    const cityOnly = { title: 'zhangjiajie park forest', tags: ['zhangjiajie', 'china'], width: 1920, height: 1280 }
    expect(pixabayCandidateMatchesSight(ok as never, 'Tianmen Mountain', '장가계 중국')).toBe(true)
    expect(pixabayCandidateMatchesSight(cityOnly as never, 'Tianmen Mountain', '장가계 중국')).toBe(false)
    expect(pixabayCandidateMatchesSight({ ...ok, width: 800 } as never, 'Tianmen Mountain', '장가계 중국')).toBe(false)
  })
  it('collectOpenPhotoSlots: slotQueryV2 켜면 searchQueries, 끄면 옛 동작(undefined)', () => {
    const heal = autoHealRegisterProduct({
      title: '장가계 3일', destination: '장가계', primaryDestination: '장가계', country: '중국', countryKey: 'china',
      schedule: rows.map((r) => ({ ...r, imageUrl: null })) as never, bgImageUrl: null,
    } as never)
    const legacy = collectOpenPhotoSlots(heal)
    const v2 = collectOpenPhotoSlots(heal, { slotQueryV2: true, destinationText: '장가계 중국' })
    expect(legacy.every((s) => s.searchQueries === undefined)).toBe(true)
    expect(v2.length).toBe(legacy.length)
    expect(v2.every((s) => Array.isArray(s.searchQueries))).toBe(true)
    expect(legacy.map((s) => s.query)).toEqual(v2.map((s) => s.query))
  })
  it('고르기: 열차·역 사진과 도시 공통 한 낱말 지명(Chinatown)은 쓰지 않는다', () => {
    const train = { id: 'pb-1', source: 'Pixabay', url: 'https://x/1.jpg', width: 1920, height: 1280, photographer: 'a', originalLink: 'https://pixabay.com/photos/changsha-train-1/', title: 'changsha train station', tags: ['changsha', 'train', 'railway station'] }
    const ok = { ...train, id: 'pb-2', originalLink: 'https://pixabay.com/photos/changsha-orange-isle-2/', title: 'changsha orange isle', tags: ['changsha', 'orange isle', 'china'] }
    const q = { q: 'Changsha', sight: 'Changsha', cityTerms: ['changsha'] }
    expect(pickPixabayForSlotQuery([train], q, { productId: 'p', slotText: '장사 장가계 중국' }).pick).toBeNull()
    expect(pickPixabayForSlotQuery([train, ok], q, { productId: 'p', slotText: '장사 장가계 중국' }).pick?.id).toBe('pb-2')
    const cn = { ...ok, id: 'pb-3', title: 'chinatown asia city', tags: ['chinatown'] }
    expect(pickPixabayForSlotQuery([cn], { q: 'Chinatown', sight: 'Chinatown', cityTerms: ['yokohama'] }, { productId: 'p', slotText: '요코하마 차이나타운 일본' }).pick).toBeNull()
  })
  it('출발 항구(부산항 국제여객터미널) 때문에 고른 부산 명소는 대마도 일차에 쓰지 않고, 부산항 일차는 그대로 둔다', () => {
    const tsu = { day: 1, title: '대마도 · 에보시타케 전망대', routeText: '대마도 - 부산항 - 국제여객터미널 - 슈시편백(단풍)나무숲 - 와타즈미 신사 - 에보시타케 전망대', description: '' }
    const busan = { day: 2, title: '부산항', routeText: '부산항', description: '' }
    expect(sightIsDeparturePortCityNotOnDay('Busan Gamcheon Village', tsu)).toBe(true)
    expect(sightIsDeparturePortCityNotOnDay('Busan Gamcheon Village', busan)).toBe(false)
    // 항구 문구가 없는 일차·다른 나라 명소는 건드리지 않는다
    expect(sightIsDeparturePortCityNotOnDay('Busan Gamcheon Village', { title: '부산 · 감천문화마을', routeText: '부산 - 감천문화마을' })).toBe(false)
    expect(sightIsDeparturePortCityNotOnDay('Tsushima Kaneda Castle', tsu)).toBe(false)
    const allRows = [tsu, busan]
    const r = buildPixabaySlotQueries(tsu, { destinationText: '부산항 출발 · 소아루리조트', maxDay: 2, allRows })
    expect(r.queries.every((x) => !/busan/i.test(x.sight))).toBe(true)
  })
})
