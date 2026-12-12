/**
 * 목록 묶음 키 'ck:<cityKey>' 형식만 다루는 작은 모듈(클라이언트 목록 화면용 — 사전 데이터를 끌어오지 않음).
 * 이름 붙이기는 lib/similar-itinerary-compare-citykey-group.ts (공용 사전).
 */
export const CITYKEY_GROUP_PREFIX = 'ck:'

/** cityKey 형식(공급사 파서가 저장하는 소문자 slug) */
export function isCityKeyGroupParam(v: string | null | undefined): boolean {
  return /^[a-z][a-z0-9-]{1,60}$/.test(String(v ?? '').trim())
}

export function cityKeyFromGroupKey(key: string | null | undefined): string | null {
  const s = String(key ?? '')
  return s.startsWith(CITYKEY_GROUP_PREFIX) ? s.slice(CITYKEY_GROUP_PREFIX.length) : null
}
