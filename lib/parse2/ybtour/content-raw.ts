/**
 * parse2 노랑풍선 내용 — 상세 원문(1207 수집 러너가 저장한 notice·schedule, 사진 제거본)에서 읽는 칸.
 * 옛 수집 코드가 저장하지 않거나(미팅·최소 출발 인원·인솔자·예약 안내) 슬롯을 틀리게 저장하던 칸(식사)을 원문에서 직접 읽는다.
 *
 * 식사: 원문 scheduleDetail 의 foodB·foodL·foodD 를 칸 그대로 읽는다(빈 칸은 빈 채로).
 *   옛 저장본은 ① 같은 상품이라도 수집한 출발일(evCd)이 원문 수집과 달라 식사 내용이 다르고(식사는 출발일별),
 *   ② 아침이 빈 날(출국일)은 비어 있지 않은 식사만 모아 앞 칸부터 다시 채워 중식·석식이 한 칸씩 앞으로 밀린다.
 *   ②의 코드: lib/register-facts/ybtour.ts:34(식사 목록을 빈 값 제거로 만듦) → lib/ybtour-register-api-schedule.ts:467
 *   parseFactMealsListToScheduleFields → lib/register-schedule-meal-parse.ts:46·84-90 nextEmptyMealSlot(첫 빈 칸부터 순서대로 채움).
 */
import type { Parse2ContentDay } from '../common/content'
import { HOTEL_UNDECIDED_NOTICE_RE } from '../common/stored'
import { type Got, type RawRef, val, why } from '../common/spec'

export type YbtourRawScheduleRow = { dayNo?: number | null; accommNm?: string | null; accommNote?: string | null; foodB?: string | null; foodL?: string | null; foodD?: string | null }
export type YbtourRawTmRow = { dayNo?: number | null; meetAirPlace?: string | null; meetAirTm?: string | null; meetAirNote?: string | null }
export type YbtourRawBundle = {
  notice?: { essenInfo?: string | null; miscInfo?: string | null; goodsInfo?: string | null; refeInfo?: string | null; inclInfo?: string | null } | null
  schedule?: { scheduleDetail?: YbtourRawScheduleRow[] | null; scheduleDetailTm?: YbtourRawTmRow[] | null } | null
}

const nz = (s: unknown): string => (typeof s === 'string' ? s.trim() : '')
export const stripRawHtml = (s: unknown): string =>
  nz(s)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

const R = (p: string): RawRef => ({ raw: 'raw:ybtour detail', path: p })

/** 일차 호텔·식사 — 원문 칸 그대로 */
export function ybtourRawDays(raw: YbtourRawBundle): Parse2ContentDay[] {
  return (raw.schedule?.scheduleDetail ?? [])
    .filter((r) => typeof r.dayNo === 'number')
    .slice()
    .sort((a, b) => (a.dayNo as number) - (b.dayNo as number))
    .map((r) => {
      const S = R(`schedule.scheduleDetail day${r.dayNo}`)
      const meal = (v: unknown, label: string): Got<string> => (nz(v) ? val(nz(v), S) : why('NOT_IN_RAW', `원문 ${label} 칸이 비어 있음`, S))
      const nm = nz(r.accommNm)
      const note = stripRawHtml(r.accommNote)
      const name = nm || note
      const undecided = !!name && HOTEL_UNDECIDED_NOTICE_RE.test(name)
      const noName = (d: string) => why<string>('NOT_IN_RAW', d, S)
      const grade = name.match(/(\d(?:\.\d)?)\s*성급?/u)
      return {
        day: r.dayNo as number,
        breakfast: meal(r.foodB, '조식'),
        lunch: meal(r.foodL, '중식'),
        dinner: meal(r.foodD, '석식'),
        hotelName: !name ? noName('원문 accommNm·accommNote 가 비어 있음') : undecided ? noName(`호텔 미확정 안내문('${name.slice(0, 24)}…') — 호텔명 아님`) : val(name, S),
        hotelGrade: !name || undecided ? noName('호텔명 없음') : grade ? val(`${grade[1]}성`, S) : why('NOT_IN_RAW', '호텔명에 성급 표기 없음', S),
        hotelAddress: noName('원문 일차 행에 주소 칸 없음'),
      }
    })
}

/** 미팅 — 일정 TM 의 meetAirPlace·meetAirTm·meetAirNote 중 가장 이른 일차의 첫 값(같은 문구는 한 번만) */
export function ybtourRawMeeting(raw: YbtourRawBundle): Got<string> {
  const rows = (raw.schedule?.scheduleDetailTm ?? [])
    .filter((t) => nz(t.meetAirPlace) || nz(t.meetAirTm) || nz(t.meetAirNote))
    .slice()
    .sort((a, b) => Number(a.dayNo ?? 0) - Number(b.dayNo ?? 0))
  const S = R('schedule.scheduleDetailTm meetAirPlace·meetAirTm·meetAirNote')
  const t = rows[0]
  if (!t) return why('NOT_IN_RAW', '원문 일정 TM 에 미팅 장소·시간·안내 모두 없음', S)
  const parts: string[] = []
  for (const x of [nz(t.meetAirPlace), nz(t.meetAirTm), nz(t.meetAirNote)]) if (x && !parts.some((p) => p.includes(x) || x.includes(p))) parts.push(x)
  return val(parts.join(' · '), S)
}

/** 원문 안내 칸 — 우선순위 순. poliInfo(출발 보증 일반 약관)·passportInfo(여권·출입국 규정)는 상품 값이 아니라 뺀다 */
const NOTICE_KEYS = ['essenInfo', 'miscInfo', 'refeInfo', 'goodsInfo', 'inclInfo'] as const
const MIN_DEP_RE = /최소\s*출발\s*인원\s*(?:기준\s*)?(?:은|는)?\s*[:：]?\s*(\d+)\s*명/u
const NO_LEADER_RE = /인솔자(?:가|는)?\s*동행(?:하지\s*않|이\s*없|없)[^.▣]{0,20}/u
const LEADER_RE = /인솔자\s*전\s*일정\s*동행|인솔자(?:가|는)?\s*동행\s*(?:합니다|하며|함)[^.▣]{0,20}/u
const AGE_RE = /만\s*\d+\s*세(?:\s*~\s*만\s*\d+\s*세)?\s*미만[^.▣※]{0,6}(?:소아|아동|유아)[^.▣※]{0,20}|(?:소아|아동|유아)[^.▣]{0,15}만\s*\d+\s*세[^.▣]{0,25}/u

export function ybtourRawNotices(raw: YbtourRawBundle): {
  minimumDeparture: Got<string>
  guideLeader: Got<string>
  reservationNotice: Got<string>
  childAgeBasis: Got<string>
} {
  const S = R('notice.essenInfo·miscInfo·refeInfo·goodsInfo·inclInfo')
  const texts = NOTICE_KEYS.map((k) => ({ k, t: stripRawHtml(raw.notice?.[k]) })).filter((x) => x.t)
  const first = <T>(f: (t: string) => T | null): { k: string; v: T } | null => {
    for (const x of texts) {
      const v = f(x.t)
      if (v != null) return { k: x.k, v }
    }
    return null
  }
  const min = first((t) => MIN_DEP_RE.exec(t)?.[1] ?? null)
  const no = first((t) => NO_LEADER_RE.exec(t)?.[0] ?? null)
  const yes = first((t) => LEADER_RE.exec(t)?.[0] ?? null)
  const age = first((t) => AGE_RE.exec(t)?.[0] ?? null)
  const at = (k: string): RawRef => ({ ...S, path: `notice.${k}` })
  const resv = [stripRawHtml(raw.notice?.essenInfo), stripRawHtml(raw.notice?.miscInfo)].filter(Boolean).join(' ')
  return {
    minimumDeparture: min ? val(`최소 ${min.v}명`, at(min.k)) : why('NOT_IN_RAW', '원문 안내에 「최소 출발 인원 N명」 문구 없음', S),
    guideLeader: no ? val(no.v.trim(), at(no.k)) : yes ? val(yes.v.trim(), at(yes.k)) : why('NOT_IN_RAW', '원문 안내에 인솔자 동행 여부 문구 없음', S),
    reservationNotice: resv ? val(resv, S) : why('NOT_IN_RAW', '원문 essenInfo·miscInfo 모두 비어 있음', S),
    childAgeBasis: age ? val(age.v.trim(), at(age.k)) : why('NOT_IN_RAW', '원문 안내에 소아·아동 나이 기준(만 N세 미만) 문구 없음', S),
  }
}
