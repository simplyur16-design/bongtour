/**
 * parse2 공통 — 일차의 '자유일정 여부'와 '그날 머무는 도시·나라' 표시(사장님 12/7 02:34).
 * 파서는 표시만 한다. 추천일정(자유일정 날 방문지 추천) 작성은 파서 일이 아니라 이후 단계다.
 * 판정 규칙은 기존 코드의 규칙을 그대로 옮겼다(새 규칙 없음):
 *  - 자유 문구: lib/register-schedule-day-summary-finalize.ts:848 REGISTER_SCHEDULE_FREE_TIME_RE (+ 공급사 「추천일정」 표식: lib/photo-day-save-gate-1128.ts:12 FREE_DAY_RE)
 *  - 자유식(식사)은 자유일정이 아니다(정규식에 '자유식' 없음)
 *  - 환승·이동일은 자유일정이 아니다: lib/register-pre-photo-verify.ts:377 isRegisterScheduleMovementOrTransitDay (부분 자유시간일 때만 제외, 전일 자유는 유지)
 */
import { placeCountryLabel } from '@/lib/parse2/common/places'
import { hasValue, val, why, type Got, type Parse2Place } from '@/lib/parse2/common/spec'

/** lib/register-schedule-day-summary-finalize.ts:848 와 같은 값(테스트가 일치를 확인) */
export const FREE_TIME_RE = /자유\s*(?:일정|시간|관광|여행|투어)|(?:반나절|전일|하루|종일|오전|오후)\s*자유|free\s*(?:day|time)/iu
/** 공급사가 자유시간 날에 붙이는 「추천일정」 표식(한진 tripList·일정 줄) */
export const RECOMMENDED_MARK_RE = /추천\s*일정/u
/** lib/register-pre-photo-verify.ts:377-381 와 같은 환승·이동 문구 */
export const TRANSIT_RE = /환승|경유|이동\s*(?:일|만|중심)|출국|귀국편|귀국일|비행기|항공\s*이동|layover|transit/i
const PARTIAL_RE = /반나절|오전|오후|일부\s*시간/u
const FULL_RE = /전일|하루|종일|전\s*일정|full\s*day/iu

export type Parse2FreeDay = {
  isFree: boolean
  /** 하루 종일이면 full, 일부 시간이면 partial. 자유일정 아니면 null */
  scope: 'full' | 'partial' | null
  /** 어디서 읽었나 */
  basis: 'title' | 'route' | 'recommended_mark' | 'body' | null
  /** 판정에 쓴 원문 조각(처음 80자) */
  evidence: string | null
  /** 자유 문구가 있었지만 환승·이동일(부분 자유)이라 자유일정에서 뺀 경우 */
  excludedTransit?: boolean
}

export type Parse2Stay = { city: Got<string>; country: Got<string> }

export type FreeDayInput = { title?: string | null; route?: string | null; body?: string | null; spots?: string[] | null }

function snip(s: string, re: RegExp): string {
  const m = s.match(re)
  if (!m || m.index == null) return s.slice(0, 80)
  return s.slice(Math.max(0, m.index - 10), m.index + 70).replace(/\s+/g, ' ').trim()
}

export function detectFreeDay(d: FreeDayInput): Parse2FreeDay {
  const title = String(d.title ?? '')
  const route = String(d.route ?? '')
  const body = String(d.body ?? '')
  const spots = (d.spots ?? []).map(String)
  const hay = [title, route, body, ...spots].join('\n')
  const cands: { basis: NonNullable<Parse2FreeDay['basis']>; text: string; re: RegExp }[] = [
    { basis: 'title', text: title, re: FREE_TIME_RE },
    { basis: 'route', text: route, re: FREE_TIME_RE },
    { basis: 'recommended_mark', text: [...spots, body].join('\n'), re: RECOMMENDED_MARK_RE },
    { basis: 'body', text: body, re: FREE_TIME_RE },
  ]
  const hit = cands.find((c) => c.text && c.re.test(c.text))
  if (!hit) return { isFree: false, scope: null, basis: null, evidence: null }
  // 범위(전일/일부)는 자유 문구가 나온 줄과 그 앞뒤 한 줄만 본다(그날 다른 줄의 '석식 후' 같은 말이 섞이지 않게)
  const lines = [title, route, ...hit.text.split(/\n|_@@_/u)].map((x) => x.trim()).filter(Boolean)
  const at = lines.findIndex((l) => hit.re.test(l))
  const win = lines.slice(Math.max(0, at - 1), at + 2).join(' ')
  const scope: 'full' | 'partial' = PARTIAL_RE.test(win) ? 'partial' : FULL_RE.test(win) || /자유\s*일정/u.test(win) ? 'full' : 'partial'
  if (scope === 'partial' && TRANSIT_RE.test(hay)) {
    return { isFree: false, scope: null, basis: hit.basis, evidence: snip(hit.text, hit.re), excludedTransit: true }
  }
  return { isFree: true, scope, basis: hit.basis, evidence: snip(hit.text, hit.re) }
}

/** 그날 머무는 도시·나라 = 그날 방문 장소 중 마지막 도시(숙박 도시). 나라는 그 장소의 나라, 없으면 그날 첫 나라. 원문에 없으면 사유 */
export function deriveDayStay(places: Parse2Place[]): Parse2Stay {
  const withCity = places.filter((p) => hasValue(p.city))
  const last = withCity[withCity.length - 1]
  const city: Got<string> = last && hasValue(last.city) ? val(last.city.value, last.city.src) : why('NOT_IN_RAW', '그날 장소에 도시 없음')
  const ctry = (last && hasValue(last.country) ? last.country : places.map((p) => p.country).find((c) => hasValue(c))) as Got<string> | undefined
  const country: Got<string> = ctry && hasValue(ctry) ? val(placeCountryLabel(ctry.value), ctry.src) : why('NOT_IN_RAW', '그날 장소에 나라 없음')
  return { city, country }
}
