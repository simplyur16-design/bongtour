/**
 * REGRESSION-FREEZE[register-after-photo-1205]: 사진 채운 뒤 등록까지 — 영문 명소 다리·쓰기 조건·사유 보존 — manifest
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  dayPhotoLabelMatchesDayPlan,
  dayPlanTerms,
  dropOwnRouteIssuesOnDayPlan,
  englishPhotoLabelOnDayPlan,
  evaluatedRowWriteGuard,
  koreanLabelCopiedFromDayText,
  pixabaySlotImageFields,
} from '@/lib/register-after-photo-1205'
import { textCityKeys } from '@/lib/register-gate-v2-heal'

const rows = [
  { day: 1, title: '인천 출발 - 다낭 도착', routeText: '인천 - 다낭' },
  { day: 2, title: '바나힐 - 골든브릿지', routeText: '다낭 - 바나힐 - 골든브릿지', description: '바나산 국립공원 바나힐 테마파크 관광' },
  { day: 3, title: '오사카성 - 도톤보리', routeText: '오사카' },
]

describe('register-after-photo-1205 영문 명소 다리', () => {
  it('그날 일정에서 뽑은 영문 명소·도시만 인정', () => {
    const plan = dayPlanTerms(rows[1], rows, '다낭')
    expect(plan.sights).toContain('Golden Bridge')
    expect(englishPhotoLabelOnDayPlan('Golden Bridge', plan)).toBe(true)
    expect(englishPhotoLabelOnDayPlan('Eiffel Tower', plan)).toBe(false)
    expect(englishPhotoLabelOnDayPlan('골든브릿지', plan)).toBe(false)
    expect(englishPhotoLabelOnDayPlan('Da Nang', plan)).toBe(false)
    expect(englishPhotoLabelOnDayPlan('Da Nang', plan, { allowCity: true })).toBe(true)
    expect(englishPhotoLabelOnDayPlan('Hanoi', plan, { allowCity: true })).toBe(false)
  })

  it('generic 명소(오사카성)도 같은 이름이면 인정, 다른 일차 명소는 불인정', () => {
    const row3 = { ...rows[2], imageKeyword: 'Osaka Castle', imageSource: { sight: 'Osaka Castle' } }
    expect(dayPhotoLabelMatchesDayPlan(row3, rows, '오사카')).toBe(true)
    const row2wrong = { ...rows[1], imageKeyword: 'Osaka Castle', imageSource: { sight: 'Osaka Castle' } }
    expect(dayPhotoLabelMatchesDayPlan(row2wrong, rows, '다낭')).toBe(false)
  })

  it('한글 라벨이 그날 제목·동선에서 옮긴 것인지', () => {
    expect(koreanLabelCopiedFromDayText('바나힐', rows[1])).toBe(true)
    expect(koreanLabelCopiedFromDayText('오사카성', rows[1])).toBe(false)
    expect(koreanLabelCopiedFromDayText('Golden Bridge', rows[1])).toBe(false)
  })

  it('own_route 사유는 그날 명소·제목 복사 키워드만 빼고 나머지는 남긴다', () => {
    const sched = JSON.stringify([
      rows[0],
      { ...rows[1], imageKeyword: 'Golden Bridge' },
      { ...rows[2], imageKeyword: 'Eiffel Tower' },
    ])
    expect(
      dropOwnRouteIssuesOnDayPlan(['day2_keyword_not_on_own_route', 'day3_keyword_not_on_own_route', 'day1_missing'], sched, '다낭 오사카'),
    ).toEqual(['day3_keyword_not_on_own_route', 'day1_missing'])
    const sched2 = JSON.stringify([rows[0], { ...rows[1], imageKeyword: '바나힐' }])
    expect(dropOwnRouteIssuesOnDayPlan(['day2_keyword_not_on_own_route'], sched2, '다낭')).toEqual([])
  })
})

describe('register-after-photo-1205 쓰기 조건', () => {
  it('판정에 쓴(방금 저장한) 값으로 조건을 건다', () => {
    const first = { schedule: 'S0', rawMeta: 'R0', bgImageUrl: 'B0' }
    expect(evaluatedRowWriteGuard(first, { schedule: 'S1', rawMeta: 'R1', bgImageUrl: 'B1' })).toEqual({ schedule: 'S1', rawMeta: 'R1', bgImageUrl: 'B1' })
    expect(evaluatedRowWriteGuard(first, {})).toEqual(first)
  })

  it('job 이 등록·사유 기록 조건에 writeGuard 를 쓰고 0건이면 로그를 남긴다', () => {
    const src = readFileSync('lib/register-auto-photo-register-job.ts', 'utf8')
    expect(src).toContain('REGRESSION-FREEZE[register-after-photo-1205]')
    expect(src).toContain('schedule: writeGuard.schedule')
    expect(src).toContain('rawMeta: writeGuard.rawMeta ?? undefined')
    expect(src).toContain("register-write-skipped")
    expect(src).toContain("record-write-skipped")
    expect(src).toContain('wroteReady.persistedRawMeta')
    expect(src).toContain('pixabaySlotImageFields(')
    expect(src).not.toContain('imageKeyword: saved.attractionName')
  })
})

describe('register-after-photo-1205 Pixabay 칸 필드', () => {
  it('표시는 한글, 키워드·명소는 영문, 태그·제목 근거 저장', () => {
    const f = pixabaySlotImageFields({
      displayName: '골든브릿지',
      sight: 'Golden Bridge',
      candidate: { id: 'pixabay-1', pageUrl: 'https://pixabay.com/photos/golden-bridge-1/', tags: ['golden bridge', 'da nang', 'vietnam'], title: 'golden bridge' },
    })
    expect(f.imageDisplayName).toBe('골든브릿지')
    expect(f.imageKeyword).toBe('Golden Bridge')
    expect(f.imageSource).toMatchObject({ sight: 'Golden Bridge', source: 'Pixabay', cityMatch: 'meta', tags: ['golden bridge', 'da nang', 'vietnam'] })
  })
  it('영문 명소가 없으면(옛 한글 검색) 예전처럼 표시 이름, cityMatch 없음', () => {
    const f = pixabaySlotImageFields({ displayName: '바나힐', sight: null, candidate: { id: 'x' } })
    expect(f.imageKeyword).toBe('바나힐')
    expect(f.imageSource.cityMatch).toBeUndefined()
  })
})

describe('register-after-photo-1205 짧은 도시 별칭', () => {
  it("'han'(하노이) 같은 3글자 별칭은 낱말 단위로만 — zhangjiajie 를 베트남으로 보지 않는다", () => {
    expect([...textCityKeys('zhangjiajie tianmen mountain')]).not.toContain('hanoi')
    expect([...textCityKeys('Hanoi old quarter')]).toContain('hanoi')
  })
})

describe('register-after-photo-1205 셀프힐 사유 보존', () => {
  it('대기→대기는 사유를 지우지 않고, 차단→대기일 때만 비운다', () => {
    const src = readFileSync('lib/register-pending-pre-photo-self-heal.ts', 'utf8')
    expect(src).toContain("nextStatus === 'pending' && currentStatus === REGISTER_PRE_PHOTO_BLOCKED_STATUS")
  })
})
