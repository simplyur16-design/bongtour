/**
 * 다국가 판정(detectMultiCountryAutoPlan) — 일정 본문에서 방문 근거가 아닌 지명 토막을 지운다.
 * REGRESSION-FREEZE[geo-classify-evidence-1130]: 비방문 지명·경유 토막은 국가 근거 아님 — manifest
 * 사장님 2026-11-30 18:03 '가져올때 나라 도시 분류하는것도 손와야할거야' 대응.
 *
 * 1) 지명이 들어가지만 방문지가 아닌 고정 표현(실제 오분류 상품에서 확인한 것만):
 *    - 「로마의 휴일의 스페인 계단」(노랑 EWP2347·EWP2447·EWP2277 → spain 오태깅)
 *    - 「로마 문명의 꽃, 에페소」(참좋은 EPP200·EPP299 튀르키예 → italy 오태깅)
 *    - 「베트남 200년 전통의 밀라노 노천 카페」(노랑 AVP7185 나트랑 → italy 오태깅)
 *    - 「프랑스 식민지 시대에 지어진 핑크 다낭 대성당」(노랑 AVP4474 등 다낭 → france 오태깅)
 *    - 「프리미어 하바나 호텔」「Premier Havana Hotel」·제목 「#하바나호텔」(하나 AVB525270101TWH 등 나트랑 → cuba 오태깅)
 *    - 「사랑의 절벽과 스페인 광장」(하나 PGP351261207BX0 괌 → spain 오태깅)
 *    - 「몽골리안 BBQ」(롯데 C35A261012TW000 대만 → mongolia 오태깅)
 *    - 「송파 바쿠테」(내일 2AZZ2720 싱가포르 → azerbaijan 오태깅)
 *    - 「터키 항공은 이스탄불을 경유」(내일 2EZZ8359 프라하 → turkey 오태깅)
 *    - 「#비즈니스」 속 「니스」(한진 KW50A28 호주·KW50991 → france 오매칭)
 *    - 「썬라이즈」 속 「이즈」(한진 KWSEA0040 태국 골프 → japan 오매칭)
 *    - 「#크라이스트처치 내부관람」(한진 KWWEU0024 영국 남부 → newzealand 오태깅)
 *    - 「수하물 찾은 후에」(한진 KW41339·KW41C10 프랑스 → vietnam 「후에」 오매칭)
 *    - 「라페루즈(La Perouse)」 속 「페루」(참좋은 pkg-vg-0056 시드니 → peru 오태깅)
 *    - 「산티아고 요새」「네덜란드 광장」(말라카 명소), 「방콕의 키오산로드와 같이」(존커 스트리트 설명) (하나 pkg-hn-0026 쿠알라룸푸르 → chile·netherlands·thailand 오태깅)
 *    - 호텔 이름 「프리미어 하바나 호텔」「#하바나호텔」(하나 pkg-hn-0345·0349 나트랑 → cuba 오태깅)은 위 하바나 항목으로 계속 막는다
 * 2) 도시 태그와 같은 방문 근거 정리(`sanitizeCityVisitText`): 경유·환승·공항 토막, 안내문 줄, 비유 표현.
 *
 * 1)은 제목·목적지에도 적용, 2)는 일정 본문 전용(제목 해시태그는 건드리지 않음).
 */
import { sanitizeCityVisitText } from '@/lib/register-city-tag-guard'

const NON_VISIT_GEO_PHRASES: readonly RegExp[] = [
  /스페인\s*계단/g,
  /로마의\s*휴일/g,
  /고대\s*로마/g,
  /로마\s*(?:문명|시대|제국|유적)/g,
  /밀라노\s*노천/g,
  /프랑스\s*식민(?:지|시대)?/g,
  /(?:하바나|havana)\s*(?:호텔|hotel)/gi,
  // 「라페루즈(La Perouse)」 — 시드니 해안, 속 「페루」는 나라 아님
  /라\s*페루즈|La\s*Perouse/gi,
  // 말라카 명소 — 「산티아고 요새」(Porta de Santiago)·「네덜란드 광장」(Dutch Square)은 칠레·네덜란드 방문 근거 아님
  /산티아고\s*요새|Santiago\s*Fort|Porta\s*de\s*Santiago/gi,
  /네덜란드\s*광장|Dutch\s*Square/gi,
  // 「방콕의 키오산로드와 같이」 — 다른 도시 설명 속 비교 표현
  /방콕의\s*(?:키오산|카오산)\s*로드/g,
  /스페인\s*광장/g,
  /몽골리안/g,
  /바쿠테/g,
  /(?:터키|튀르키예)\s*항공/g,
  // 「#비즈니스」(비즈니스석) 속 「니스」(프랑스 Nice) 오매칭
  /비즈니스/g,
  // 「썬라이즈」 속 「이즈」(일본 Izu) 오매칭
  /(?:썬|선)\s*라이즈/g,
  // 영국 크라이스트처치 수도원 「#크라이스트처치 내부관람」(뉴질랜드 도시 아님)
  /크라이스트처치\s*(?:내부|수도원|대성당|성당|교회)/g,
  // 「~한 후에」「도착 후에」의 「후에」(베트남 Hue 아님)
  /(?<=[은는한된난온간본던]|도착|식사|체크인|관광|이동|투숙|휴식|조식|중식|석식|탑승|수속)\s*후에/g,
]

/**
 * REGRESSION-FREEZE[ingest-region-guard-1204]: 비유·수식 표현 — 문구 목록이 아니라 패턴으로 지운다(일정 본문 전용).
 * 「다낭의 작은 산토리니」「미니 파리」「프랑스식 정원」「이탈리아풍 건물」「이탈리아의 낭만」「유럽 같은 풍경」
 * 제목·목적지에는 적용하지 않는다(「파리의 낭만 5일」은 실제 파리 상품).
 */
const FIGURATIVE_GEO_PATTERNS: readonly RegExp[] = [
  // 작은/미니/리틀 + 지명(최대 10자) — 「작은 산토리니」「미니 파리」
  /(?:작은|미니|리틀)\s*[가-힣A-Za-z]{2,10}/g,
  // 「X식」「X풍」(앞 2자 이상 한글, 뒤는 경계) — 「프랑스식」「이탈리아풍」(한식·일식·조식은 1자라 대상 아님)
  /[가-힣]{2,10}(?:식|풍)(?=$|[^\uac00-\ud7a3]|의|으로|을|를|이|가)/g,
  // 「X스타일」「X 같은」「X 처럼」「X 느낌/분위기」
  /[가-힣]{2,10}\s*(?:스타일|같은|처럼|느낌|분위기)/g,
  // 「X의 낭만/정취/향기/감성」
  /[가-힣]{2,10}의\s*(?:낭만|정취|향기|감성)/g,
  // 「그리스도 교회」(크라이스트처치) — 그리스(국가) 아님. 붙여쓰기 제한과 별개로 띄어쓴 표기도 차단
  /그리스도(?:\s*교회|교인|교)?/g,
  // 말라카 「네덜란드 광장」·로마 「스페인 광장」 등 나라 이름이 붙은 광장·요새는 그 나라 방문이 아님
  /(?:네덜란드|스페인|포르투갈|영국|프랑스|이탈리아)\s*(?:광장|요새)/g,
  // 말라카 「산티아고 요새」 — 칠레 산티아고 아님
  /산티아고\s*(?:요새|데\s*콤포스텔라)/g,
  // 「엘 아테네오」 서점 — 아테네(그리스) 아님
  /아테네오/g,
]

export function stripFigurativeGeoPhrases(text: string): string {
  let out = text
  for (const re of FIGURATIVE_GEO_PATTERNS) out = out.replace(re, ' ')
  return out
}

export function stripNonVisitGeoPhrases(text: string): string {
  let out = text
  for (const re of NON_VISIT_GEO_PHRASES) out = out.replace(re, ' ')
  return out
}

/** 일정 본문(title·description·routeText 합본) → 국가 판정용 텍스트 */
export function sanitizeScheduleTextForCountryDetection(
  text: string | null | undefined,
): string | null {
  const raw = String(text ?? '')
  if (!raw.trim()) return null
  const out = sanitizeCityVisitText(stripFigurativeGeoPhrases(stripNonVisitGeoPhrases(raw))).trim()
  return out || null
}

/**
 * 장거리 노선 환승 허브 도시 표기. 제목·목적지에 그 나라가 없고 근거가 이 표기뿐이면 경유지로 본다.
 * (내일 2EZZ9873 스위스 일주·롯데 E01A260918TK000 시칠리아+몰타 → turkey, 노랑 EWP2447 → UAE)
 */
export const TRANSIT_HUB_TERMS: readonly string[] = [
  '이스탄불',
  '두바이',
  '도하',
  '아부다비',
  '헬싱키',
  'Istanbul',
  'Dubai',
  'Doha',
  'Abu Dhabi',
  'Helsinki',
]

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 「인도하는」 같은 일반어 속 「도하」는 지우지 않는다 — 앞은 한글 경계, 2글자 표기는 뒤도 경계(조사 허용) */
const HUB_SUFFIX_OK = '(?=$|[^\\uac00-\\ud7a3]|의|에|에서|으로|로|와|과|을|를|경유|공항|국제공항|출발|도착|환승|이동|시내|관광|투어)'

export function blankTransitHubTerms(text: string): string {
  let out = text
  for (const t of TRANSIT_HUB_TERMS) {
    if (/[\uac00-\ud7a3]/.test(t)) {
      const suffix = [...t].length <= 2 ? HUB_SUFFIX_OK : ''
      out = out.replace(new RegExp(`(^|[^\\uac00-\\ud7a3])${escapeRegExp(t)}${suffix}`, 'g'), '$1 ')
    } else {
      out = out.replace(new RegExp(`\\b${escapeRegExp(t)}\\b`, 'gi'), ' ')
    }
  }
  return out
}

/**
 * 환승 허브 도시의 실제 시내관광 표현 — 같은 일차(줄)에 허브 표기와 함께 있을 때만 방문으로 본다.
 * 「아부다비와 리스본을 둘러봅니다」 같은 자동 문장(「둘러봅니다」「방문합니다」)은 근거로 보지 않는다.
 */
const HUB_CITY_TOUR_RE =
  /(시내\s*관광|시내\s*투어|시티\s*투어|city\s*tour|그랜드\s*모스크|셰이크\s*자이드|부르즈\s*(?:할리파|알\s*아랍)|두바이\s*(?:몰|프레임|크릭)|사막\s*사파리|루브르\s*아부다비|블루\s*모스크|아야\s*소피아|톱카프|그랜드\s*바자르|보스포러스|탁심|이슬람\s*예술\s*박물관|수크\s*와키프|카타르\s*국립\s*박물관|템펠리아우키오|시벨리우스)/i

/** 한 줄(일정 1일차)에 환승 허브 표기와 시내관광 표현이 함께 있는가 */
export function lineHasHubCityTour(line: string): boolean {
  if (!HUB_CITY_TOUR_RE.test(line)) return false
  return blankTransitHubTerms(line) !== line
}
