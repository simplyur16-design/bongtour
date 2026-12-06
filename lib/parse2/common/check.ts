/**
 * parse2 완료 판정 — 규격 1~5(출발일·가격 / 대상 / 일차 / 항공 / 장소) 각각 ok·reason·fail.
 * fail 은 '값도 사유도 없음' 또는 'RAW_HAS_VALUE_PARSED_EMPTY'(원문에 있는데 못 읽음)만.
 */
import { hasValue, reasonOf, type Parse2Product } from '@/lib/parse2/common/spec'

export type Parse2ItemVerdict = { status: 'ok' | 'reason' | 'fail'; code?: string; detail?: string }
export type Parse2Verdict = {
  departures: Parse2ItemVerdict
  target: Parse2ItemVerdict
  days: Parse2ItemVerdict
  flights: Parse2ItemVerdict
  places: Parse2ItemVerdict
}

const ok = (): Parse2ItemVerdict => ({ status: 'ok' })
const reason = (code: string, detail?: string): Parse2ItemVerdict =>
  code === 'RAW_HAS_VALUE_PARSED_EMPTY' ? { status: 'fail', code, detail } : { status: 'reason', code, detail }
const fail = (detail: string): Parse2ItemVerdict => ({ status: 'fail', detail })

export function judgeParse2Product(p: Parse2Product, todayIso: string): Parse2Verdict {
  // 1. 출발일·가격: 오늘 이후 성인 원문 가격이 있는 출발일
  let departures: Parse2ItemVerdict
  const future = p.departures.filter((d) => d.date >= todayIso)
  if (future.some((d) => hasValue(d.adult))) departures = ok()
  else if (p.departuresReason) departures = reason(p.departuresReason, p.departuresDetail)
  else departures = fail(future.length ? '미래 출발일에 성인 가격 없음' : '출발일 없음·사유 없음')

  const target: Parse2ItemVerdict = hasValue(p.target) ? ok() : reason(reasonOf(p.target) ?? 'NOT_IN_RAW')

  // 3. 일차: 일차 수 값 + 일정 일차가 1..N 연속
  let days: Parse2ItemVerdict
  if (!hasValue(p.dayCount)) days = p.daysReason ? reason(p.daysReason) : reason(reasonOf(p.dayCount) ?? 'NOT_IN_RAW')
  else {
    const n = p.dayCount.value
    const seq = p.days.map((d) => d.day)
    const want = Array.from({ length: n }, (_, i) => i + 1)
    days = seq.length === n && seq.every((d, i) => d === want[i]) ? ok() : fail(`일차 수 ${n} vs 일정 [${seq.join(',')}]`)
  }

  // 4. 항공
  let flights: Parse2ItemVerdict
  const keys = Object.keys(p.flights)
  if (keys.length === 0) flights = p.flightsReason ? reason(p.flightsReason, p.flightsDetail) : fail('항공 값도 사유도 없음')
  else {
    const bad: string[] = []
    let reasonCode: string | null = null
    for (const k of keys) {
      const f = p.flights[k]
      for (const leg of [f.out, f.back]) {
        if (hasValue(leg)) {
          if (!hasValue(leg.value.flightNo)) {
            const r = reasonOf(leg.value.flightNo)
            if (r === 'RAW_HAS_VALUE_PARSED_EMPTY' || !r) bad.push(`${k} 편명`)
            else reasonCode = reasonCode ?? r
          }
        } else {
          const r = reasonOf(leg)
          if (r === 'RAW_HAS_VALUE_PARSED_EMPTY' || !r) bad.push(`${k} 구간`)
          else reasonCode = reasonCode ?? r
        }
      }
    }
    flights = bad.length ? { status: 'fail', code: 'RAW_HAS_VALUE_PARSED_EMPTY', detail: bad.join(',') } : reasonCode ? reason(reasonCode) : ok()
  }

  // 5. 장소: 첫날·마지막날 제외, 하루마다 장소명 또는 도시 값 1개 이상, 아니면 사유
  let places: Parse2ItemVerdict = ok()
  const mid = p.days.slice(1, -1)
  const noKw = mid.filter((d) => !d.placesReason && d.imageKeyword !== undefined && d.places.some((x) => hasValue(x.name)) && !hasValue(d.imageKeyword))
  const empty = mid.filter((d) => !d.placesReason && !d.places.some((x) => hasValue(x.name) || hasValue(x.city)))
  if (noKw.length) places = fail(`이미지 키워드 없음 일차 ${noKw.map((d) => d.day).join(',')}`)
  else if (empty.length) places = fail(`장소 없음 일차 ${empty.map((d) => d.day).join(',')}`)
  else if (mid.some((d) => d.placesReason)) places = reason(mid.find((d) => d.placesReason)!.placesReason!)

  return { departures, target, days, flights, places }
}
