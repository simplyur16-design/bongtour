/** 해외 허브 sessionStorage·hubCatalog 쿼리 SSOT — bump 시 구 클라이언트 카탈로그 무효 */
// REGRESSION-FREEZE[product-listing-cache-revalidate]: hubCatalog 버전 SSOT — manifest
// REGRESSION-FREEZE[public-place-label-geo-consistent]: 권역 라벨 교정(PR204·12/01) 후 구 카탈로그(섹션 「유럽」) 무효 — 10→11 — manifest
// 사장님 12/01 19:06 「메가메뉴로 유럽들어가면 그래」: PR204 배포 뒤에도 같은 URL(hubCatalog=10)의 옛 카탈로그
// (서버 unstable_cache 1h·응답 s-maxage=3600/stale-while-revalidate=86400·sessionStorage 10분)가 남아 섹션 「유럽」 표시.
// 봉실장 12/01 19:54: 카드 제목 교정(동유럽 N일·B분류) 배포 즉시 새 카탈로그 — 11→12
// 지역분류 12/04: 오키나와 본섬·시드니 고아 섹션, 서유럽 오분류 교정 반영 — 구 카탈로그(1h 서버·SWR·세션) 즉시 무효 — 12→13
// 나라 페이지 12/04: geoTextCountryKeys로 복합상품 오염 태그 제외 — 구 카탈로그(필드 없음=제외 안 함, 1h 서버·SWR·세션) 즉시 무효 — 13→14
export const OVERSEAS_HUB_CATALOG_CLIENT_VERSION = '14'
