/**
 * parse2 공통 — 출발일 상태 원문 → 공통 상태, 대표 가격(남은 출발일 성인 원문 가격 최저값, 추정 없음).
 */
import { hasValue, val, why, type Got, type Parse2Departure, type Parse2DepartureStatus } from '@/lib/parse2/common/spec'

export function departureStatusCode(raw: string | null | undefined): Parse2DepartureStatus {
  const s = String(raw ?? '').replace(/\s+/g, '')
  if (!s) return 'other'
  if (/출발확정|확정/.test(s)) return 'confirmed'
  if (/마감|완료|종료/.test(s)) return 'closed'
  if (/대기|매진/.test(s)) return 'soldout'
  if (/예약가능|가능|모객/.test(s)) return 'available'
  return 'other'
}

/** 남은(오늘 이후) 출발일 중 예약 가능 상태 성인 가격 최저. 마감·매진만 남으면 그중 최저. 없으면 NO_FUTURE_DEPARTURE. */
export function representativePrice(deps: Parse2Departure[], todayIso: string): Got<number> {
  const future = deps.filter((d) => d.date >= todayIso && hasValue(d.adult))
  if (!future.length) return why('NO_FUTURE_DEPARTURE', '남은 출발일에 성인 가격 없음')
  const open = future.filter((d) => !(hasValue(d.status) && (d.status.value.code === 'closed' || d.status.value.code === 'soldout')))
  const pool = open.length ? open : future
  let best = pool[0]
  for (const d of pool) if ((d.adult as { value: number }).value < (best.adult as { value: number }).value) best = d
  const a = best.adult as { value: number; src: { raw: string; path?: string } }
  return val(a.value, { ...a.src, path: `${a.src.path ?? ''}${a.src.path ? ' ' : ''}${best.date}` })
}
