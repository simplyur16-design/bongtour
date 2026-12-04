import { describe, expect, it } from 'vitest'
import { applyIcnTerminalGuideToDetailModel } from '@/lib/product-public-detail/icn-terminal-render'
import { resolveOperationalMeetingDisplay } from '@/lib/meeting-airline-operational-ssot'
import { buildDepartureTerminalInfo } from '@/lib/meeting-terminal-rules'
import { DEFAULT_MEETING_FALLBACK } from '@/lib/meeting-operator-ssot'
import type { ProductPublicDetailRenderModel } from '@/lib/product-public-detail/types'

function model(vp: Record<string, unknown>): ProductPublicDetailRenderModel {
  return { variant: 'package', viewProduct: vp } as unknown as ProductPublicDetailRenderModel
}
const vpOf = (m: ProductPublicDetailRenderModel) => m.viewProduct as unknown as Record<string, unknown>

const OLD_KE = '인천공항 제2터미널 출발 예정 · 대한항공 체크인 A, B, C, D 구역.'

describe('applyIcnTerminalGuideToDetailModel — 캐시 payload 옛 문구 교정', () => {
  it('출발 회차 항공사가 T1·T2 섞이면 항공사별 안내로 바꾼다(대표 1곳만 보이던 오안내 제거)', () => {
    const m = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: OLD_KE,
        meetingFallbackText: null,
        departureKeyFactsByDate: {
          '2027-02-01': { airline: '대한항공' },
          '2027-02-02': { airline: '제주항공' },
          '2027-02-03': { airline: '진에어' },
        },
      })
    )
    const info = vpOf(m).meetingInfoRaw as string
    expect(info).toContain('제2터미널: 대한항공, 진에어')
    expect(info).toContain('제1터미널: 제주항공')
    expect(info).not.toMatch(/체크인|구역/)
    expect(vpOf(m).meetingFallbackText).toBeNull()
  })

  it('한 터미널뿐이면 체크인 구역 문구 없이 터미널·항공사만', () => {
    const m = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: '인천공항 제1터미널 출발 예정 · 트리니티항공 체크인 E, F, G 구역.',
        meetingFallbackText: null,
        departureKeyFactsByDate: { '2027-03-01': { airline: '트리니티항공(구)티웨이항공' } },
      })
    )
    expect(vpOf(m).meetingInfoRaw).toContain('인천공항 제1터미널 출발 예정 · 트리니티항공')
    expect(vpOf(m).meetingInfoRaw).not.toMatch(/체크인|구역/)
  })

  it('지방출발(부산 등)은 인천 터미널 문구를 걷어내고 기본 상담 안내로', () => {
    const m = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: '인천공항 제1터미널 출발 예정 · 제주항공 체크인 L, M 구역.',
        meetingFallbackText: null,
        departureAirportLabelDisplay: '부산공항',
        departureKeyFactsByDate: { '2027-03-01': { airline: '제주항공' } },
      })
    )
    expect(vpOf(m).meetingInfoRaw).toBeNull()
    expect(vpOf(m).meetingFallbackText).toBe(DEFAULT_MEETING_FALLBACK)
  })

  it('옛 캐시에 localDepartureDisplayTags 만 있어도 지방출발로 본다', () => {
    const m = applyIcnTerminalGuideToDetailModel(
      model({ meetingInfoRaw: OLD_KE, localDepartureDisplayTags: ['daegu'], departureKeyFactsByDate: {} })
    )
    expect(vpOf(m).meetingInfoRaw).toBeNull()
  })

  it('회차 항공사가 없으면 캐시 문구 속 항공사명으로만 재판정', () => {
    const m = applyIcnTerminalGuideToDetailModel(model({ meetingInfoRaw: OLD_KE, departureKeyFactsByDate: {} }))
    expect(vpOf(m).meetingInfoRaw).toBe(
      '인천공항 제2터미널 출발 예정 · 대한항공 (공동운항편은 실제 운항 항공사 터미널 기준)'
    )
  })

  it('이전에 대체 문구였던 상품도 항공사명이 확인되면(파라타 항공 등) 터미널 안내로', () => {
    const m = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: null,
        meetingFallbackText: DEFAULT_MEETING_FALLBACK,
        departureKeyFactsByDate: { '2027-03-01': { airline: '파라타 항공' } },
      })
    )
    expect(vpOf(m).meetingInfoRaw).toContain('제1터미널 출발 예정 · 파라타항공')
    expect(vpOf(m).meetingFallbackText).toBeNull()
  })

  it('모르는 항공사만 있으면 확정하지 않고 기본 안내 유지', () => {
    const m = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: null,
        meetingFallbackText: DEFAULT_MEETING_FALLBACK,
        departureKeyFactsByDate: { '2027-03-01': { airline: '타이비엣젯' } },
      })
    )
    expect(vpOf(m).meetingInfoRaw).toBeNull()
    expect(vpOf(m).meetingFallbackText).toBe(DEFAULT_MEETING_FALLBACK)
  })

  it('운영자가 쓴 터미널 문구가 아닌 미팅 문구는 건드리지 않는다', () => {
    const src = model({ meetingInfoRaw: '김포공항 국내선 3번 게이트 앞', departureKeyFactsByDate: { x: { airline: '대한항공' } } })
    expect(applyIcnTerminalGuideToDetailModel(src)).toBe(src)
  })

  it('같은 결과면 같은 객체를 돌려준다(불필요한 복사 없음)', () => {
    const once = applyIcnTerminalGuideToDetailModel(model({ meetingInfoRaw: OLD_KE, departureKeyFactsByDate: {} }))
    expect(applyIcnTerminalGuideToDetailModel(once)).toBe(once)
  })
})

describe('resolveOperationalMeetingDisplay · buildDepartureTerminalInfo', () => {
  it('출발 회차 항공사 목록을 우선하고 지방출발은 인천 문구 없음', () => {
    const r = resolveOperationalMeetingDisplay('대한항공', {
      carriers: [
        { name: '아시아나항공', date: '2027-01-10' },
        { name: '에어프레미아', date: '2027-01-11' },
      ],
    })
    expect(r.meetingInfoRaw).toContain('제2터미널: 아시아나항공')
    expect(r.meetingInfoRaw).toContain('제1터미널: 에어프레미아')
    expect(resolveOperationalMeetingDisplay('대한항공', { localDeparture: true })).toMatchObject({
      meetingInfoRaw: null,
      meetingFallbackText: DEFAULT_MEETING_FALLBACK,
    })
  })

  it('회차 항공사가 비면 대표 항공사명으로, 모르는 항공사는 기본 안내', () => {
    expect(resolveOperationalMeetingDisplay('제주항공', { carriers: [{ name: null }] }).meetingInfoRaw).toContain('제1터미널')
    expect(resolveOperationalMeetingDisplay('없는항공').meetingFallbackText).toBe(DEFAULT_MEETING_FALLBACK)
  })

  it('buildDepartureTerminalInfo: ICN 만, 날짜 경계 반영, 모르면 확인 필요 문구', () => {
    expect(buildDepartureTerminalInfo('PUS', '대한항공')).toBeNull()
    expect(buildDepartureTerminalInfo('ICN', '아시아나항공', '2026-01-13')).toContain('제1터미널')
    expect(buildDepartureTerminalInfo('ICN', '아시아나항공', '2026-01-14')).toContain('제2터미널')
    expect(buildDepartureTerminalInfo('ICN', '없는항공')).toContain('터미널 확인 필요')
    expect(buildDepartureTerminalInfo('ICN', null)).toContain('터미널 확인 필요')
  })
})

describe('applyIcnTerminalGuideToDetailModel — 김포·공동운항·일정표 구역', () => {
  it('김포(GMP) 출발은 지방출발과 같이 인천 터미널 문구 대신 상담 안내', () => {
    const byLabel = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: OLD_KE,
        meetingFallbackText: null,
        departureAirportLabel: 'gimpo',
        departureKeyFactsByDate: { '2027-03-01': { airline: '대한항공' } },
      })
    )
    expect(vpOf(byLabel).meetingInfoRaw).toBeNull()
    expect(vpOf(byLabel).meetingFallbackText).toBe(DEFAULT_MEETING_FALLBACK)

    const byTitle = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: '인천공항 제2터미널 출발 예정 · 아시아나항공 체크인 G, H, J 구역.',
        title: '[김포출발] 상해/디즈니 4일',
        departureKeyFactsByDate: { '2027-03-01': { airline: '아시아나항공' } },
      })
    )
    expect(vpOf(byTitle).meetingInfoRaw).toBeNull()
    expect(vpOf(byTitle).meetingFallbackText).toBe(DEFAULT_MEETING_FALLBACK)

    const byAirport = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: OLD_KE,
        departureKeyFactsByDate: {
          '2027-03-01': { airline: '대한항공', outbound: { departureAirport: 'GMP' } },
        },
      })
    )
    expect(vpOf(byAirport).meetingInfoRaw).toBeNull()

    // 사장님 2026-12-04 18:22: 인천+김포 혼합 출발도 상담 안내
    const mixed = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: OLD_KE,
        departureKeyFactsByDate: {
          '2027-03-01': { airline: '대한항공', outbound: { departureAirport: 'ICN' } },
          '2027-03-08': { airline: '아시아나항공', outbound: { departureAirport: 'GMP' } },
        },
      })
    )
    expect(vpOf(mixed).meetingInfoRaw).toBeNull()
    expect(vpOf(mixed).meetingFallbackText).toBe(DEFAULT_MEETING_FALLBACK)
  })

  it("공동운항 표기 상품은 판매 항공사 터미널을 쓰지 않고 '터미널 확인 필요'", () => {
    const m = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: OLD_KE,
        departureKeyFactsByDate: { '2027-03-01': { airline: '대한항공(공동운항)' } },
      })
    )
    expect(vpOf(m).meetingInfoRaw).toContain('터미널 확인 필요')
    expect(vpOf(m).meetingInfoRaw).toContain('대한항공(공동운항)')
    expect(vpOf(m).meetingInfoRaw).not.toMatch(/제[12]터미널 출발 예정/)
    expect(vpOf(m).meetingInfoRaw).not.toMatch(/체크인|구역/)
  })

  it('상세 미팅 안내와 일정표 meetingSummary 에서 체크인 구역(A~K)이 빠진다', () => {
    const m = applyIcnTerminalGuideToDetailModel(
      model({
        meetingInfoRaw: '인천공항 제1터미널 출발 예정 · 트리니티항공 체크인 E, F, G 구역.',
        departureKeyFactsByDate: {
          '2027-03-01': {
            airline: '트리니티항공',
            meetingSummary: '인천공항 제1터미널 출발 예정 · 트리니티항공 체크인 E, F, G 구역.',
          },
        },
        departureKeyFactsByDepartureId: {
          dep1: { airline: '트리니티항공', meetingSummary: '체크인 J, K 구역 앞에서 미팅' },
        },
      })
    )
    const vp = vpOf(m)
    expect(vp.meetingInfoRaw).toContain('제1터미널 출발 예정 · 트리니티항공')
    expect(vp.meetingInfoRaw).not.toMatch(/체크인|구역/)
    const facts = vp.departureKeyFactsByDate as Record<string, { meetingSummary: string | null }>
    expect(facts['2027-03-01']?.meetingSummary).toBe('인천공항 제1터미널 출발 예정 · 트리니티항공')
    const byId = vp.departureKeyFactsByDepartureId as Record<string, { meetingSummary: string | null }>
    expect(byId.dep1?.meetingSummary).toBe('앞에서 미팅')
  })

  it('resolveOperationalMeetingDisplay: 김포는 상담 안내, 공동운항은 확인 필요', () => {
    expect(resolveOperationalMeetingDisplay('대한항공', { localDeparture: true })).toMatchObject({
      meetingInfoRaw: null,
      meetingFallbackText: DEFAULT_MEETING_FALLBACK,
    })
    const cs = resolveOperationalMeetingDisplay(null, {
      carriers: [{ name: '대한항공(공동운항)', date: '2027-01-10' }],
    })
    expect(cs.meetingInfoRaw).toContain('터미널 확인 필요')
    expect(buildDepartureTerminalInfo('ICN', '대한항공(공동운항)')).toContain('터미널 확인 필요')
    expect(buildDepartureTerminalInfo('GMP', '대한항공')).toBeNull()
  })
})
