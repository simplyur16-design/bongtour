/**
 * 일정(ItineraryDay) 도시 칸에서 "실제로 머문 곳" 문구만 모은다 — 나라 근거(geoTextCountryKeys)용.
 *
 * 환승·항공 경유만 하는 도시(이스탄불·두바이·아부다비 등)는 근거에서 뺀다:
 * - 첫날·마지막 날의 모든 칸 (출발·도착·귀국)
 * - 2일차 맨 앞 칸 (환승 도시에서 이어 출발)
 * - 끝에서 두 번째 날 맨 뒤 칸 (귀국 환승 도시로 이동)
 * 그 밖의 날(관광·숙박이 있는 가운데 날)에 나온 도시·관광지는 방문으로 본다.
 * 일정이 3일 미만이거나 도시 칸이 비어 있으면 빈 문자열(근거 없음 → 제목·목적지 판정만 쓴다).
 */
export type ItineraryDayCityInput = { day: number; city: string | null | undefined }

const SPLIT = /\s*(?:\s[-–—]\s|[·,→>~/])\s*/

export function splitItineraryCityTokens(city: string | null | undefined): string[] {
  return String(city ?? '')
    .split(SPLIT)
    .map((t) => t.replace(/^\d{1,2}:\d{2}\s*/, '').replace(/[*]+/g, '').trim())
    .filter((t) => t.length > 0)
}

export function itineraryVisitHaystack(days: readonly ItineraryDayCityInput[]): string {
  const sorted = [...days].filter((d) => Number.isFinite(d.day)).sort((a, b) => a.day - b.day)
  if (sorted.length < 3) return ''
  const first = sorted[0]!.day
  const last = sorted[sorted.length - 1]!.day
  const kept: string[] = []
  for (const d of sorted) {
    if (d.day === first || d.day === last) continue
    const tokens = splitItineraryCityTokens(d.city)
    if (tokens.length === 0) continue
    let from = 0
    let to = tokens.length
    if (d.day === first + 1 && tokens.length > 1) from = 1
    if (d.day === last - 1 && tokens.length > 1) to = tokens.length - 1
    kept.push(...tokens.slice(from, to))
  }
  return kept.join(' | ')
}
