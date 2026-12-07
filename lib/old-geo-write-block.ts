/**
 * 옛 지역 쓰기 경로 차단 — 해외 여부·나라·목적지(cityKey·태그)·listingKind·출발공항을 제목·본문 추측으로 쓰던 운영 스크립트가
 * 다시 DB 에 쓰지 못하게 진입점에서 멈춘다. 이 칸들의 쓰기는 새 파서(parse2) 출력 경로(lib/register-parse2-geo.ts) 하나뿐이다.
 * REGRESSION-FREEZE[register-parse2-geo-single-path]: 이 함수를 지우거나 호출을 빼면 freeze 테스트가 실패한다 — manifest
 */
export function blockOldGeoWrite(label: string): never {
  throw new Error(
    `[old-geo-write-blocked] ${label}: 지역 칸(해외 여부·나라·목적지·listingKind·출발공항) 쓰기는 새 파서 경로(lib/register-parse2-geo.ts)만 허용합니다.`,
  )
}
