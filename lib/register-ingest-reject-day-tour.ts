/**
 * 1일 현지 투어(0박1일·당일) 수집·등록 제외 — 사장님 2026-12-11 15:17 동의 「1일 현지 투어는 해외 패키지도 자유여행도 아니므로 별도 목록을 만들지 않고 수집에서 뺀다」,
 * 12/12 12:46 「부분적으로 고치는게 아니라는것 확실하게하라」. 새 유형·새 메뉴 없음.
 * 판정은 원문 글자만: 여행기간·제목 머리의 「0박 1일」, 제목 머리의 「당일」·「1일 투어」·「일일 투어」·「데이투어」, 또는 원문 박·일이 0박 1일.
 * 「1일 자유」「1일차」처럼 일정 안 하루를 말하는 글자는 1일 투어가 아니다.
 * REGRESSION-FREEZE[register-ingest-reject-day-tour-1212]: 1일 현지 투어 수집·등록 제외 — manifest
 */
import { titleHeadBeforeHashtag } from '@/lib/derive-trip-nights-days'

export const REGISTER_INGEST_DAY_TOUR_REJECT_REASON = 'day_tour_rejected' as const

const ZERO_NIGHT_ONE_DAY = /(?<!\d)0\s*박\s*1\s*일/
const DAY_TOUR_HEAD = /(?:^|[\s\]\)])(?:당일(?!\s*(?:귀국|출발|도착))|(?<!\d)1\s*일\s*(?:버스\s*)?투어|일일\s*(?:버스\s*)?투어|데이\s*투어)/
const HAS_NIGHTS = /(?<!\d)([1-9]\d?)\s*박/

export function isOneDayLocalTour(p: { title?: string | null; duration?: string | null; tripNights?: number | null; tripDays?: number | null }): boolean {
  if (p.tripNights === 0 && p.tripDays === 1) return true
  const head = titleHeadBeforeHashtag(p.title)
  const dur = String(p.duration ?? '')
  if (HAS_NIGHTS.test(dur) || HAS_NIGHTS.test(head)) return false
  if (ZERO_NIGHT_ONE_DAY.test(dur) || ZERO_NIGHT_ONE_DAY.test(head)) return true
  return DAY_TOUR_HEAD.test(head)
}
