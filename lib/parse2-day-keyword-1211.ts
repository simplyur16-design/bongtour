/**
 * 2026-12-11 ④ (사장님 22:48 "키워드 새 파서 장소로 바꿔"): 일차 이미지 키워드의 출처를 새 파서(parse2)의 일차별 장소로 바꾼다.
 * - 장소는 저장 일정 원문에서 새 파서가 읽은 그날 장소(Parse2Day.places: 장소명·도시·나라)만 쓴다(상품명·생성 문장 사용 안 함).
 * - 한글 장소명 → 영어 이름은 외부 API 없이 기존 사전(일정 명소 사전·도시 사전)으로만 바꾼다. 사전에 없으면 그 장소는 후보가 아니다.
 * - 그날 후보는 장소명(명소) 먼저, 다음에 그날 도시. 기존 검사(verify)를 그대로 돌려 그날 사유가 0인 첫 후보를 고르고,
 *   통과하는 후보가 없으면 첫 후보를 넣는다(검사는 완화하지 않음 — 그대로 보류된다).
 * - 새 파서가 그날 장소를 못 읽었거나 사전에 영어 이름이 없는 날만 기존 키워드를 둔다.
 * 순수 함수(쓰기·네트워크 없음).
 */
import { storedDaysToSpec, type StoredScheduleDay } from '@/lib/parse2/common/stored'
import { hasValue, type Parse2Day } from '@/lib/parse2/common/spec'
import {
  collectRouteTextOrderedImageKeywords,
  collectRouteTextOrderedLandmarkKeywords,
} from '@/lib/register-schedule-route-text-image-keyword-ssot'
import { firstMatchingScheduleCityEn } from '@/lib/schedule-poi-regex-ssot'

/** 그날 새 파서 장소 → 영어 키워드 후보(명소 먼저, 그다음 도시). 중복 없음. */
export function parse2DayKeywordCandidates(day: Pick<Parse2Day, 'places'>): string[] {
  const out: string[] = []
  const add = (k: string | null | undefined) => {
    const v = String(k ?? '').trim()
    if (v && !out.includes(v)) out.push(v)
  }
  for (const p of day.places ?? []) {
    const name = hasValue(p.name) ? p.name.value : ''
    const city = hasValue(p.city) ? p.city.value : ''
    if (!name || name === city) continue
    for (const k of collectRouteTextOrderedLandmarkKeywords(name)) add(k)
    for (const k of collectRouteTextOrderedImageKeywords(name)) add(k)
  }
  for (const p of day.places ?? []) {
    const city = hasValue(p.city) ? p.city.value : ''
    if (city) add(firstMatchingScheduleCityEn(city))
  }
  return out
}

export type Parse2KeywordRow = { day: number; imageKeyword?: string | null; imageKeyword2?: string | null }

/**
 * rows 의 일차 키워드를 새 파서 장소 후보로 바꾼다. verifyIssues 는 기존 검사(issues 배열, 'dayN_…' 형식)를 돌려주는 함수.
 * 바꾼 날만 imageKeyword2 를 비운다(두 번째 키워드도 같은 출처가 아니면 섞지 않음).
 */
export function applyParse2PlaceKeywords<T extends Parse2KeywordRow>(
  rows: readonly T[],
  stored: readonly StoredScheduleDay[],
  opts: { countryKey: string | null | undefined; productTitle: string | null | undefined; verifyIssues: (rows: T[]) => readonly string[] },
): { rows: T[]; changedDays: number[] } {
  let spec: Parse2Day[] = []
  try {
    spec = storedDaysToSpec([...stored], null, opts.countryKey, { productTitle: opts.productTitle ?? null })
  } catch {
    return { rows: [...rows], changedDays: [] }
  }
  const candByDay = new Map(spec.map((d) => [Number(d.day), parse2DayKeywordCandidates(d)]))
  let cur: T[] = rows.map((r) => ({ ...r }))
  const changedDays: number[] = []
  for (let i = 0; i < cur.length; i++) {
    const dn = Number(cur[i]!.day)
    const cands = candByDay.get(dn) ?? []
    if (cands.length === 0) continue
    const tag = `day${dn}_`
    let pick = cands[0]!
    for (const c of cands) {
      const trial = cur.map((r, j) => (j === i ? { ...r, imageKeyword: c, imageKeyword2: null } : r))
      if (!opts.verifyIssues(trial).some((x) => String(x).startsWith(tag))) {
        pick = c
        break
      }
    }
    const prev = cur[i]!
    if (String(prev.imageKeyword ?? '') !== pick || (prev.imageKeyword2 ?? null) !== null) changedDays.push(dn)
    cur = cur.map((r, j) => (j === i ? { ...r, imageKeyword: pick, imageKeyword2: null } : r))
  }
  return { rows: cur, changedDays }
}
