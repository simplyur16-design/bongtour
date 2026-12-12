/**
 * 해외여행 목록 — 도시가 많은 나라는 나라 아래에 지역 제목을 두고 그 아래에 「도시 + N박M일」 카드를 둔다(사장님 2026-12-12 16:18
 * 「도시가 많은 지역은 분류하는게 어떠니?」「도시 많은 나라는 지역으로 나눠서 미리보기로 보여줘」).
 * - 지역 나눔은 이 지도 하나로만 정한다. 어느 나라에 지역을 둘지는 여기 나라 항목을 넣고 빼서 바꾼다(기준 숫자는 코드에 없음).
 * - 지역 이름·묶음은 실제 지리(일본 8지방·오키나와, 중국 7대 지구, 미국 권역, 태국 4권역, 베트남 북·중·남)를 따른다. 카드 묶음 규칙(도시+박일)·비교 페이지는 그대로.
 * - 도시를 못 정한 카드(도시 칸이 나라 이름)는 「도시 미정」 지역. 지도에 없는 새 도시는 「그 밖의 지역」 — 새 도시가 생기면 이 지도에 넣는다.
 * REGRESSION-FREEZE[overseas-list-group-split-audit-1212]
 */
export type OverseasListRegionDef = { name: string; cities: readonly string[] }
export type OverseasListRegionMap = Readonly<Record<string, readonly OverseasListRegionDef[]>>

export const REGION_UNKNOWN_CITY = '도시 미정'
export const REGION_OTHER = '그 밖의 지역'

export const OVERSEAS_LIST_REGION_MAP: OverseasListRegionMap = {
  일본: [
    { name: '홋카이도', cities: ['삿포로', '노보리베츠', '오타루', '아사히카와', '하코다테'] },
    { name: '도호쿠', cities: ['센다이', '아오모리', '아키타'] },
    { name: '간토', cities: ['도쿄', '가마쿠라', '하코네'] },
    { name: '주부·호쿠리쿠', cities: ['니가타', '가나자와', '다카야마', '시라카와고', '시즈오카'] },
    { name: '간사이', cities: ['오사카', '고베', '와카야마'] },
    { name: '주고쿠', cities: ['히로시마', '오카야마', '요나고'] },
    { name: '시코쿠', cities: ['다카마쓰', '도쿠시마', '마츠야마'] },
    { name: '규슈', cities: ['후쿠오카', '유후인', '벳부', '사가', '대마도'] },
    { name: '오키나와', cities: ['오키나와', '미야코지마', '이시가키'] },
    { name: REGION_UNKNOWN_CITY, cities: ['일본'] },
  ],
  중국: [
    { name: '화북', cities: ['북경', '천진', '내몽골'] },
    { name: '동북', cities: ['대련', '연길', '장백산'] },
    { name: '화동', cities: ['상해', '항주', '남경', '황산', '청도', '연태', '샤먼', '푸저우'] },
    { name: '화중', cities: ['정주', '태항산', '장가계'] },
    { name: '화남', cities: ['광주', '심천', '구이린', '마카오'] },
    { name: '서남', cities: ['곤명', '여강', '귀주', '중경'] },
    { name: '서북', cities: ['서안'] },
    { name: REGION_UNKNOWN_CITY, cities: ['중국'] },
  ],
  미국: [
    { name: '서부', cities: ['로스앤젤레스', '그랜드캐년'] },
    { name: '동부', cities: ['뉴욕', '나이아가라', '워싱턴', '마이애미'] },
    { name: '하와이', cities: ['호놀룰루', '빅아일랜드', '카우아이'] },
    { name: '알래스카', cities: ['알래스카'] },
  ],
  // 사장님 12/12 17:00 「일본·중국·미국에 태국·베트남까지 나눠」 — 태국 4권역·베트남 3권역(실제 지리).
  // 골프는 테마(사장님 17:42) — 카드 도시가 아니다. 골프 상품은 일정 도시(방콕 6 · 칸차나부리 1) 카드로 들어간다.
  // 칸차나부리: 방콕 서쪽 약 130km, 방콕 출발 권역이라 중부(방콕권).
  // 파타야: 방콕에서 가깝지만 촌부리 주(동부 해안)라 동부. 아유타야: 방콕 북쪽 중부 평원이라 중부.
  태국: [
    { name: '북부', cities: ['치앙마이'] },
    { name: '중부(방콕권)', cities: ['방콕', '아유타야', '칸차나부리'] },
    { name: '동부', cities: ['파타야'] },
    { name: '남부', cities: ['푸켓'] },
    { name: REGION_UNKNOWN_CITY, cities: ['태국'] },
  ],
  // 나트랑: 칸호아 주(남중부 해안, 달랏 포함 카드)라 중부. 푸꾸옥: 남서쪽 섬(끼엔장 주)이라 남부.
  베트남: [
    { name: '북부', cities: ['하노이'] },
    { name: '중부', cities: ['다낭', '나트랑'] },
    { name: '남부', cities: ['호치민', '푸꾸옥'] },
    { name: REGION_UNKNOWN_CITY, cities: ['베트남'] },
  ],
}

/** 나라 안 도시의 지역 이름. 그 나라가 지역 지도에 없으면 null(지역 제목 없음) */
export function regionNameOfCity(map: OverseasListRegionMap, country: string, city: string | null | undefined): string | null {
  const defs = map[country]
  if (!defs) return null
  const c = String(city ?? '').trim()
  if (!c) return REGION_UNKNOWN_CITY
  for (const d of defs) if (d.cities.includes(c)) return d.name
  return REGION_OTHER
}

/** 지도에서 한 도시가 두 지역에 들어 있는 경우(있으면 안 됨) */
export function regionMapDuplicateCities(map: OverseasListRegionMap): string[] {
  const dup: string[] = []
  for (const [country, defs] of Object.entries(map)) {
    const seen = new Set<string>()
    for (const d of defs) for (const c of d.cities) {
      if (seen.has(c)) dup.push(country + ':' + c)
      seen.add(c)
    }
  }
  return dup
}
