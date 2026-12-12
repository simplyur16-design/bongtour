/**
 * 출발공항 표시 — 비교표 「출발공항」 칸과 목록이 같이 쓴다. 저장된 칸만 읽는다(스키마·새 칸 없음, 공급사·외부 요청 0).
 * 순서: 지방출발 태그 → departureAirportLabel → 출발일 행 outboundDepartureAirport(여러 공항이면 모두). 아무 것도 없으면 '정보 없음' — 인천으로 짐작하지 않는다.
 */
import { airportOfKoreanText } from '@/lib/parse2/common/departure-raw'

const AIRPORT_KEYS = new Set(['incheon', 'gimpo', 'busan', 'daegu', 'cheongju', 'jeju', 'muan', 'yangyang', 'gwangju'])
const REGIONAL_TAGS = new Set(['busan', 'cheongju', 'daegu', 'jeju'])

export const AIRPORT_KO: Record<string, string> = {
  incheon: '인천',
  gimpo: '김포',
  busan: '부산(김해)',
  daegu: '대구',
  cheongju: '청주',
  jeju: '제주',
  muan: '무안',
  yangyang: '양양',
  gwangju: '광주',
}

export function departureAirportKeys(p: {
  localDepartureTag?: readonly string[] | null
  departureAirportLabel?: string | null
  departureAirports?: ReadonlyArray<string | null | undefined> | null
}): string[] {
  const tags = [...new Set((p.localDepartureTag ?? []).map((t) => String(t).trim().toLowerCase()).filter((t) => REGIONAL_TAGS.has(t)))].sort()
  if (tags.length) return tags
  const label = String(p.departureAirportLabel ?? '').trim().toLowerCase()
  if (AIRPORT_KEYS.has(label)) return [label]
  const fromRows = new Set<string>()
  for (const raw of p.departureAirports ?? []) {
    const s = String(raw ?? '').trim()
    if (!s) continue
    const k = AIRPORT_KEYS.has(s.toLowerCase()) ? s.toLowerCase() : airportOfKoreanText(s)
    if (k) fromRows.add(k)
  }
  return Object.keys(AIRPORT_KO).filter((k) => fromRows.has(k))
}

/** 비교표 칸 글자: '인천' / '인천·부산(김해)' / 모르면 '정보 없음' */
export function departureAirportDisplay(p: Parameters<typeof departureAirportKeys>[0]): string {
  const keys = departureAirportKeys(p)
  return keys.length ? keys.map((k) => AIRPORT_KO[k] ?? k).join('·') : '정보 없음'
}
