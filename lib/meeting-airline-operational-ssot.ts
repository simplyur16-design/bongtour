/**
 * 미팅정보 최종 SSOT: 인천공항 터미널은 `lib/icn-terminal.ts`(공사 취항정보 기준·날짜별·모르면 '확인 필요')만 사용.
 * 체크인 카운터·구역 문구는 공식 근거가 없어 노출하지 않는다(2026-12-04).
 * 본문·입력란·rawMeta.meetingOperatorFinal·출발행 DB 미팅 필드는 노출에 사용하지 않는다.
 */
import { summarizeIcnTerminals, type IcnCarrierInput } from '@/lib/icn-terminal'
import { DEFAULT_MEETING_FALLBACK } from '@/lib/meeting-operator-ssot'

export function pickPrimaryAirlineNameForOperationalMeeting(args: {
  departureCarrierFirst: string | null | undefined
  structuredAirlineName: string | null | undefined
  productAirline: string | null | undefined
}): string | null {
  const a = args.departureCarrierFirst?.trim()
  if (a) return a
  const b = args.structuredAirlineName?.trim()
  if (b) return b
  return args.productAirline?.trim() || null
}

/**
 * @param airlineName 대표 항공사명(출발 회차 항공사가 없을 때만 의미 있음)
 * @param opts.carriers 출발 회차별 항공사(+출발일). 있으면 이것을 우선해 상품 전체 터미널을 요약한다.
 * @param opts.localDeparture 부산·대구·청주·제주 지방출발 또는 김포(GMP) 출발 — 인천공항 터미널을 안내하지 않고 상담 안내.
 */
export function resolveOperationalMeetingDisplay(
  airlineName: string | null | undefined,
  opts?: { carriers?: readonly IcnCarrierInput[]; localDeparture?: boolean }
): {
  meetingInfoRaw: string | null
  meetingPlaceRaw: string | null
  meetingNoticeRaw: string | null
  meetingFallbackText: string | null
} {
  const fallback = {
    meetingInfoRaw: null,
    meetingPlaceRaw: null,
    meetingNoticeRaw: null,
    meetingFallbackText: DEFAULT_MEETING_FALLBACK,
  }
  if (opts?.localDeparture) return fallback
  const named = (opts?.carriers ?? []).filter((c) => Boolean(c.name?.trim() || c.iata?.trim()))
  const carriers: IcnCarrierInput[] = named.length > 0 ? named : [{ name: airlineName ?? null }]
  const summary = summarizeIcnTerminals(carriers)
  if (!summary.text) return fallback
  return {
    meetingInfoRaw: summary.text,
    meetingPlaceRaw: null,
    meetingNoticeRaw: null,
    meetingFallbackText: null,
  }
}
