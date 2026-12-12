/**
 * 02:00 창 신규 수집 — 비교 묶음 빈자리 우선 (2026-12-12).
 * 같은 유형(패키지/자유여행)·같은 도시·같은 박수에서 가격 있는 공개 상품이 2개 미만인 묶음이 있는 도시 칸을 먼저 본다.
 * DB 에 이미 읽은 행만 쓴다(공급사 요청 0, 쓰기 0). 칸을 버리거나 늘리지 않고 순서만 바꾼다 —
 * 공급사당 15·밤 105·공급사 순서·칸 상한 24·동시 1·간격·403/429 즉시 멈춤·재시도 0 은 그대로(이 파일은 건드리지 않음).
 */
import { deriveTripNightsDays } from '@/lib/derive-trip-nights-days'
import {
  ingestGeoSlotKey,
  ingestLaneFromProductRow,
  type RegisterPrePhotoIngestLane,
  type RegisterPrePhotoIngestProductRow,
} from '@/lib/register-pre-photo-ingest-geo-slots'

/** 비교 묶음이 '찼다'고 보는 가격 있는 상품 수 */
export const COMPARE_GAP_MIN_PRICED_PER_GROUP = 2

export type CompareGapProductRow = RegisterPrePhotoIngestProductRow & {
  priceFrom?: number | null
  tripNights?: number | null
  duration?: string | null
  title?: string | null
}

export function compareGapSlotKey(lane: RegisterPrePhotoIngestLane, countryKey: string, cityKey: string | null): string {
  return `${lane}|${ingestGeoSlotKey(countryKey, cityKey)}`
}

function nightsOf(p: CompareGapProductRow): number | null {
  if (typeof p.tripNights === 'number' && Number.isFinite(p.tripNights)) return p.tripNights
  const d = deriveTripNightsDays({ duration: p.duration ?? null, title: p.title ?? null })
  return typeof d.tripNights === 'number' ? d.tripNights : null
}

/**
 * 칸 키(유형|나라::도시) → 빈자리 묶음 수(가격 있는 상품 < 2 인 박수 묶음 수).
 * 묶음은 공개(registered) 상품으로만 만든다. 박수·나라를 모르는 상품은 묶지 않는다.
 */
export function buildRegisterIngestCompareGapScores(rows: readonly CompareGapProductRow[]): Map<string, number> {
  const groups = new Map<string, { slot: string; priced: number }>()
  for (const p of rows) {
    if (String(p.registrationStatus ?? '').trim() !== 'registered') continue
    const country = String(p.countryKey ?? '').trim()
    if (!country) continue
    const nights = nightsOf(p)
    if (nights == null) continue
    const city = String(p.cityKey ?? '').trim() || null
    const slot = compareGapSlotKey(ingestLaneFromProductRow(p), country, city)
    const gk = `${slot}|${nights}`
    let g = groups.get(gk)
    if (!g) {
      g = { slot, priced: 0 }
      groups.set(gk, g)
    }
    if (typeof p.priceFrom === 'number' && p.priceFrom > 0) g.priced += 1
  }
  const out = new Map<string, number>()
  for (const g of groups.values()) {
    if (g.priced < COMPARE_GAP_MIN_PRICED_PER_GROUP) out.set(g.slot, (out.get(g.slot) ?? 0) + 1)
  }
  return out
}

/** 안정 정렬 — 빈자리 묶음이 많은 칸 먼저, 같으면 들어온 순서(날짜 회전) 그대로. 길이·구성은 그대로. */
export function prioritizeRegisterIngestSlotsByCompareGap<
  T extends { lane: RegisterPrePhotoIngestLane; countryKey: string; cityKey: string | null },
>(slots: readonly T[], scores: ReadonlyMap<string, number>): T[] {
  return slots
    .map((s, i) => ({ s, i, score: scores.get(compareGapSlotKey(s.lane, s.countryKey, s.cityKey)) ?? 0 }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.s)
}
