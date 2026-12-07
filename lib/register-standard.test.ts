/**
 * 공통 등록 기준 검사 하나 — 저장된 표본 파일(기존 12/7 이전 등록분 6개 + 한진 오늘 채움 2개의 칸 값)과
 * 한진 저장 화면 원문(screen-raw-KW41B17-trim.json)에 같은 검사를 돌린다. 공급사별 테스트는 두지 않는다.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkDayDisplayStandard, checkRegisterStandard, registerStandardKind, type RegisterStandardInput } from '@/lib/register-standard'
import { extractHanjintourContent } from '@/lib/parse2/hanjintour/content'
import { hanjintourContentRawFromScreen } from '@/lib/parse2/hanjintour/screen-content-compare'
import { val } from '@/lib/parse2/common/spec'
import { planHanjinContentFill } from '@/lib/parse2/hanjintour/content-fill-plan'

type Sample = { code: string; group: string; input: RegisterStandardInput }
const samples: Sample[] = JSON.parse(readFileSync('lib/__fixtures__/register-standard-samples.json', 'utf8'))

/**
 * 한진 오늘 채움 표본의 알려진 빠진 칸(2026-12-07 22:55 DB 기준). 한진 내용 칸을 채우면 이 목록을 비워야 테스트가 통과한다 —
 * 기준 미달을 조용히 두지 않으려는 장치.
 */
const HANJIN_KNOWN_GAPS_1207: Record<string, string[]> = {
  KW36252: ['includedText', 'excludedText', 'shopping', 'hotelSummary', 'duration', 'itineraryDays', 'itineraryDayHotel', 'itineraryDayMeal'],
  KW25349: ['includedText', 'excludedText', 'shopping', 'hotelSummary', 'duration', 'itineraryDays', 'itineraryDayHotel', 'itineraryDayMeal', 'recommendedItinerary'],
}

describe('공통 등록 기준 — 기존 12/7 이전 등록분은 통과, 어느 공급사든 같은 잣대', () => {
  it('기존 등록분 표본은 모두 기준을 통과한다(패키지·자유여행)', () => {
    for (const s of samples.filter((x) => x.group.startsWith('baseline'))) {
      const r = checkRegisterStandard(s.input)
      expect({ code: s.code, missing: r.missing, fmt: r.recommendedFormatIssues }).toEqual({ code: s.code, missing: [], fmt: [] })
    }
  })
  it('자유여행/패키지 판별은 listingKind·productType 로만 한다', () => {
    expect(registerStandardKind({ listingKind: 'air_hotel_free' })).toBe('free_travel')
    expect(registerStandardKind({ productType: 'airtel' })).toBe('free_travel')
    expect(registerStandardKind({ listingKind: 'travel', productType: 'travel' })).toBe('package')
  })
  it('한진 오늘 채움 표본: 빠진 칸이 알려진 목록과 정확히 같다(칸을 채우면 목록을 비워야 함)', () => {
    for (const s of samples.filter((x) => x.group.startsWith('hanjin'))) {
      expect({ code: s.code, missing: checkRegisterStandard(s.input).missing }).toEqual({ code: s.code, missing: HANJIN_KNOWN_GAPS_1207[s.code] })
    }
  })
  it('추천일정 형식: 문장 수·시각/가격·목록 기호가 있으면 기준 미달', () => {
    const base = samples.find((s) => s.code === 'EEF1032-261026KE00')!.input
    const bad = checkRegisterStandard({ ...base, recommendedDaySummaries: ['프라하 성에 가 보세요.', '- 카를교\n- 구시가지 광장 오후 세 시에 만나요. 입장료 무료예요.'] })
    expect(bad.ok).toBe(false)
    expect(bad.recommendedFormatIssues.map((x) => x.day)).toEqual([1, 2])
  })
})

describe('한진 저장 화면 원문 → 기준 칸(빈 칸만 채우는 계획, 쓰기 없음)', () => {
  const raw = JSON.parse(readFileSync('lib/parse2/hanjintour/__fixtures__/screen-raw-KW41B17-trim.json', 'utf8'))
  const content = extractHanjintourContent(hanjintourContentRawFromScreen(raw))
  it('비어 있는 한진 칸은 원문 값으로 계획에 올라가고, 이미 값이 있는 칸은 건드리지 않는다', () => {
    const plan = planHanjinContentFill({}, content)
    expect(Object.keys(plan.patch).sort()).toEqual(['excludedText', 'hotelSummaryRaw', 'includedText', 'shoppingCount'])
    // 축소 표본 원문에는 박·일 값이 없다 — 지어내지 않고 사유로 남긴다
    expect(plan.notInRaw.duration).toBeTruthy()
    const kept = planHanjinContentFill({ includedText: '기존 값', hotelSummaryRaw: '기존 호텔' }, content)
    expect(kept.patch.includedText).toBeUndefined()
    expect(kept.patch.hotelSummaryRaw).toBeUndefined()
    expect(kept.keptExisting).toEqual(expect.arrayContaining(['includedText', 'hotelSummaryRaw']))
  })
  it('박·일 값이 원문에 있으면 "N박 M일"로 채운다', () => {
    const withPeriod = { ...content, period: val({ days: 8, nights: 6 }, { raw: 'event-detail', path: 'trPrdNody' }) }
    expect(planHanjinContentFill({}, withPeriod).patch.duration).toBe('6박 8일')
  })
  it('계획을 적용한 한진 행은 내용 칸(포함·불포함·쇼핑·호텔)에서 기준을 통과한다', () => {
    const plan = planHanjinContentFill({}, content)
    const filled: RegisterStandardInput = {
      ...samples.find((s) => s.code === 'KW36252')!.input,
      includedText: String(plan.patch.includedText ?? ''),
      excludedText: String(plan.patch.excludedText ?? ''),
      shoppingCount: typeof plan.patch.shoppingCount === 'number' ? plan.patch.shoppingCount : null,
      hotelSummaryRaw: String(plan.patch.hotelSummaryRaw ?? ''),
    }
    const missing = checkRegisterStandard(filled).missing
    for (const k of ['includedText', 'excludedText', 'shopping', 'hotelSummary']) expect(missing).not.toContain(k)
  })
})

/* 일차 표시 기준 — 표본: 12/7 이전 기존 패키지(AYP261260825AKH)·자유여행(NHA204OZ6U), 한진 오늘 등록 패키지(KW41285)·에어텔(KW25349). DB 읽기 2026-12-07 23:1x KST */
type DaySample = {
  code: string
  group: string
  listingKind: string
  scheduleDays: import('@/lib/register-standard').DayDisplayScheduleDay[]
  fitDays: import('@/lib/register-standard').DayDisplayFitDay[]
}
const daySamples: DaySample[] = JSON.parse(readFileSync('lib/__fixtures__/register-standard-day-samples.json', 'utf8'))
const dayCheck = (s: DaySample) =>
  checkDayDisplayStandard(registerStandardKind({ listingKind: s.listingKind, productType: null }), s.scheduleDays, s.fitDays)
const cells = (r: ReturnType<typeof checkDayDisplayStandard>) => r.issues.map((x) => `${x.day}:${x.cell}`)

/** 알려진 일차 빠짐(DB 기준). 채우면 비워야 통과 — 조용히 두지 않는 장치 */
const DAY_KNOWN_GAPS_1207: Record<string, string[]> = {
  NHA204OZ6U: ['4:photo', '6:photo'],
  KW41285: ['1:detailItems', '1:hotel', '2:detailItems', '3:detailItems', '4:detailItems', '5:detailItems', '6:detailItems', '7:detailItems', '8:detailItems', '8:hotel', '9:detailItems'],
  KW25349: ['0:fitDays'],
}

describe('일차 표시 기준 — 패키지·자유여행(에어텔) 같은 배치, 공급사 무관', () => {
  it('기존 패키지 표본은 모든 일차가 제목·장소 줄·일정 요약·자세한 일정·숙소·식사를 갖는다', () => {
    const s = daySamples.find((x) => x.group === 'baseline-package')!
    expect(cells(dayCheck(s))).toEqual([])
  })
  it('표본별 빠진 일차 칸은 알려진 목록과 정확히 같다', () => {
    for (const s of daySamples) expect({ code: s.code, gaps: cells(dayCheck(s)) }).toEqual({ code: s.code, gaps: DAY_KNOWN_GAPS_1207[s.code] ?? [] })
  })
  it('에어텔(air_hotel_free)은 자유여행 배치로 검사한다 — Fit 일차가 없으면 미달', () => {
    expect(registerStandardKind({ listingKind: 'air_hotel_free', productType: null })).toBe('free_travel')
    expect(checkDayDisplayStandard('free_travel', [{ day: 1, title: 'a', hasImage: true }], []).issues).toEqual([{ day: 0, cell: 'fitDays' }])
  })
  it('패키지 자유일정 일차는 추천일정 형식(3~4문장, 시간표·가격 금지)을 지켜야 한다', () => {
    const base = { day: 1, title: '자유일', routeText: '방콕', detailItems: 1, hotelText: 'h', breakfastText: '호텔식', isFreeDay: true }
    const good = '방콕 시내에서는 왓아룬과 차이나타운을 천천히 걸어 보세요. 강변 노을이 특히 아름답습니다. 저녁에는 똠얌꿍과 팟타이를 맛보세요.'
    expect(checkDayDisplayStandard('package', [{ ...base, description: good }, { day: 2, title: 't', routeText: 'r', description: 'd', detailItems: 1, lunchText: 'x' }], null).ok).toBe(true)
    const bad = checkDayDisplayStandard('package', [{ ...base, description: '09:00 호텔 출발. 자유시간입니다.' }, { day: 2, title: 't', routeText: 'r', description: 'd', detailItems: 1, lunchText: 'x' }], null)
    expect(bad.issues.some((x) => x.cell.startsWith('freeDayFormat:'))).toBe(true)
  })
})

describe('일차 표시 기준 — 등록 경로 출력이 같은 배치로 나온다', () => {
  it('한진 일차 행(hanjintourScheduleRow)은 자세한 일정 원문(supplierOriginal)을 원문 그대로 담아 패키지 일차 기준을 통과한다', async () => {
    const { hanjintourScheduleRow } = await import('@/lib/hanjintour-itinerary')
    const mk = (day: number) =>
      hanjintourScheduleRow({
        day,
        cities: ['베른'],
        spots: ['베른 구시가지', '장미공원'],
        descriptions: ['베른 구시가지를 둘러봅니다.', '장미공원에서 시내 전망을 봅니다.'],
        hotels: day === 2 ? [] : ['노보텔 베른'],
        meals: { breakfast: '호텔식', lunch: '현지식', dinner: null },
      }) as Record<string, unknown>
    const rows = [mk(1), mk(2)]
    const so = rows[0].supplierOriginal as { source: string; items: Array<{ name: string | null; text: string | null }> }
    expect(so.source).toBe('hanjintour')
    expect(so.items.map((x) => x.name ?? x.text)).toEqual(['베른 구시가지', '장미공원', '베른 구시가지를 둘러봅니다.', '장미공원에서 시내 전망을 봅니다.'])
    const days = rows.map((r) => ({
      day: Number(r.day),
      title: r.title as string,
      routeText: r.routeText as string,
      description: r.description as string,
      detailItems: (r.supplierOriginal as { items: unknown[] }).items.length,
      hotelText: (r.hotelText as string) ?? null,
      breakfastText: (r.breakfastText as string) ?? null,
      lunchText: (r.lunchText as string) ?? null,
      dinnerText: (r.dinnerText as string) ?? null,
    }))
    expect(checkDayDisplayStandard('package', days, null)).toEqual({ ok: true, issues: [] })
  })
})
