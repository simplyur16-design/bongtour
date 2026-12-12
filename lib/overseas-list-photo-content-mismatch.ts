/**
 * 이름·메타로는 맞아 보이지만 사진 내용이 다른 곳인 저장 사진(눈으로 확인, 봉실장 12/12 21:43 · 오대리 재확인).
 * 저장 이름(검색어)만 맞고 사진 사이트가 엉뚱한 사진을 준 경우 — 목록 대표사진 후보와 검사에서 뺀다. 파일 이름(디코드) 그대로.
 */
export const PHOTO_CONTENT_MISMATCH: ReadonlySet<string> = new Set<string>([
  '페루_Barranco_district_Lima_murals_Pixabay__mx1nmp83.webp', // 리마: 밤 사막 텐트
  '여강_Tiger_Leaping_Pexels__mvvnt45t.webp', // 여강: 뛰어오르는 백호(호도협 아님)
  '구이린_계화공사_칠성공원_Pexels__mvvni0of.webp', // 구이린: 한국 사찰 일주문
  '일본_료칸_객실_-_원하는_유후인_pexels__mum6kdth.webp', // 유후인: 후쿠오카 타워
])
