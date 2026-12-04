/**
 * 인천공항(ICN) 항공사별 여객터미널(T1/T2) 판정 SSOT — 터미널만 판정한다(체크인 카운터·미팅 시간·장소 문구 없음).
 *
 * 근거(모두 인천국제공항공사 공식 경로, 확인일 2026-12-04 KST):
 * - 현행 배정: 공사 '취항정보' https://www.airport.kr/ap_ko/881/subview.do
 *   (전월 여객·화물 정기편 기준, 내항기 제외. T1 71곳·T2 14곳 + 화물 전용 24곳. 화물 전용(Cargo)은 여객 터미널 판정에서 제외)
 * - 변경 이력(보도자료 airport.kr/co_ko/664):
 *   · 2018-01-18 T2 개장: 대한항공·델타·에어프랑스·KLM T2 (국토부 보도자료 2018-01-09)
 *   · 2018-10-28: 가루다인도네시아·샤먼항공·아에로멕시코·중화항공 T2 (아에로플로트·알리탈리아·체코항공 포함 7곳 이전 — 현행 목록에는 없음)
 *   · 2023-07-01: 진에어 T2 (공사 2023-05-11)
 *   · 2025-07-29: 에어부산 T2 (공사 2025-06-17)
 *   · 2025-09-09: 에어서울 T2 (에어서울 공지 2025-07-17, 공사 2025-12-16 보도자료)
 *   · 2025-09-13: 스칸디나비아항공 신규 취항 — T2 (공사 2025-09-16)
 *   · 2026-01-14 00:00(KST): 아시아나항공 T1→T2 (공사 2026-01-09·01-13, 아시아나 공지)
 *   · 2026-03-29: 버진 애틀랜틱 신규 취항 — T2 (현행 취항정보 T2. 취항일은 2차 자료(위키)라 '확인 필요' 경계로만 사용)
 * - 예정 변경: 2026-12-04 현재 공사가 발표한 T1↔T2 추가 이전 없음(확인 못 한 것을 '없음'으로 단정하지 않음 — 공식 보도자료 목록 확인 범위).
 *   2026-12-17부터 아시아나 편이 대한항공 편명으로 통합 운항되지만 터미널은 T2 그대로(항공사 공지, 공사 발표 없음).
 *
 * 규칙:
 * - 공동운항(코드셰어)로 표기된 상품·구간('(공동운항)'·코드셰어)은 판매 항공사로 터미널을 정하지 않고 '터미널 확인 필요'(사장님 2026-12-04 17:47).
 * - 체크인 카운터·구역(A~K 등) 문구는 공식 근거가 없어 고객 화면에 내지 않는다.
 * REGRESSION-FREEZE[icn-terminal-1204]
 * REGRESSION-FREEZE[icn-terminal-mixed-weekly-1204]
 * - 목록에 없는 항공사, 날짜상 취항 전, 입력 없음, 둘 이상으로 해석되는 입력은 추측하지 않고 '터미널 확인 필요'를 돌려준다.
 * - 날짜는 한국시간(KST) 기준 YYYY-MM-DD. 변경일 00:00부터 새 터미널.
 * - 항공사 표를 고치면 ICN_TERMINAL_TABLE_VERIFIED_AT 도 같이 갱신한다.
 */

export type IcnTerminalCode = 'T1' | 'T2'

/** 공식 표를 마지막으로 대조한 날(KST). */
export const ICN_TERMINAL_TABLE_VERIFIED_AT = '2026-12-04'
export const ICN_TERMINAL_SOURCE_URL = 'https://www.airport.kr/ap_ko/881/subview.do'
export const ICN_TERMINAL_NEEDS_CHECK_LABEL = '터미널 확인 필요'
export const ICN_CODESHARE_NOTE = '공동운항편은 실제 운항 항공사 터미널 기준'

/** 판매 항공사명에 공동운항·코드셰어 표기가 있으면 터미널을 그 항공사로 단정하지 않는다. */
export function isIcnCodeshareAirlineLabel(name: string | null | undefined): boolean {
  const s = String(name ?? '').trim()
  if (!s) return false
  if (s.includes('(공동운항)') || /공동\s*운항/.test(s)) return true
  if (/코드\s*[셰쉐]어|codeshare/i.test(s)) return true
  return false
}

/** 근거 없는 체크인 구역(A~Z, '체크인 A, B, C 구역') 문구. */
export const ICN_UNVERIFIED_CHECKIN_ZONE_RE =
  /(?:\s*[·,.]?\s*)?체크인\s+[A-Z](?:\s*,\s*[A-Z])*(?:\s*구역)?\.?/g

export function hasUnverifiedIcnCheckinZone(text: string | null | undefined): boolean {
  if (!text) return false
  ICN_UNVERIFIED_CHECKIN_ZONE_RE.lastIndex = 0
  return ICN_UNVERIFIED_CHECKIN_ZONE_RE.test(text)
}

export function stripUnverifiedIcnCheckinZoneText(text: string): string {
  ICN_UNVERIFIED_CHECKIN_ZONE_RE.lastIndex = 0
  return text
    .replace(ICN_UNVERIFIED_CHECKIN_ZONE_RE, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[·.]\s*$/g, '')
    .trim()
}

const STRONG_LOCAL_DEPARTURE_RE =
  /(?:\[\s*(?:부산|대구|청주|제주)\s*\]|\[\s*(?:부산|대구|청주|제주)\s*출발\s*\]|(?:부산|대구|청주|제주|김해)\s*출발)/u
const STRONG_GIMPO_DEPARTURE_RE =
  /(?:\[\s*김포\s*(?:출발|出)\s*\]|<\s*김포출발\s*>|#\s*김포출발|김포출발|\bGMP\s*출발)/u
const GIMPO_AIRPORT_RE = /(?:김포(?:국제)?\s*공항|\bGMP\b)/iu

/** DB 라벨이 김포(카드에는 안 나오는 'gimpo')이거나 지방(부산·대구·청주·제주)이면 인천 터미널 안내를 내지 않는다. */
export function isGimpoAirportLabel(label: string | null | undefined): boolean {
  const t = String(label ?? '').trim().toLowerCase()
  return t === 'gimpo' || t === 'gmp' || t === '김포' || t === '김포공항'
}

export function isLocalOrGimpoAirportLabel(label: string | null | undefined): boolean {
  if (isGimpoAirportLabel(label)) return true
  const t = String(label ?? '').trim().toLowerCase()
  return t === 'busan' || t === 'daegu' || t === 'cheongju' || t === 'jeju'
}

/** 제목의 강한 김포출발 표기. 같은 제목에 부산·대구·청주·제주 출발이 있으면 오탐으로 보지 않는다. */
export function titleIndicatesGimpoDeparture(title: string | null | undefined): boolean {
  const t = String(title ?? '')
  if (!t.trim()) return false
  if (STRONG_LOCAL_DEPARTURE_RE.test(t)) return false
  return STRONG_GIMPO_DEPARTURE_RE.test(t)
}

export function textLooksLikeGimpoAirport(text: string | null | undefined): boolean {
  return Boolean(text && GIMPO_AIRPORT_RE.test(text))
}

export function shouldSuppressIcnTerminalGuide(input: {
  airportLabel?: string | null
  title?: string | null
  localDepartureTags?: readonly string[] | null
  departureAirports?: readonly (string | null | undefined)[]
}): boolean {
  if (isLocalOrGimpoAirportLabel(input.airportLabel)) return true
  if (input.localDepartureTags && input.localDepartureTags.some((t) => String(t ?? '').trim())) return true
  if (titleIndicatesGimpoDeparture(input.title)) return true
  const airports = (input.departureAirports ?? []).map((a) => String(a ?? '').trim()).filter(Boolean)
  if (airports.length === 0) return false
  const hasGimpo = airports.some((a) => textLooksLikeGimpoAirport(a) || isGimpoAirportLabel(a))
  // 사장님 2026-12-04 18:22: 인천+김포 혼합 출발도 상담 안내(인천 터미널을 단정하지 않음).
  return hasGimpo
}


export type IcnTerminalHistoryEntry = {
  /** 이 날(KST, 포함)부터 적용. null = 처음부터(알려진 변경 없음). */
  from: string | null
  terminal: IcnTerminalCode
}

export type IcnAirlineRecord = {
  iata: string
  /** 공개 표시명 */
  nameKo: string
  /** 공사 취항정보 표기 */
  officialName: string
  /** from 오름차순. 첫 항목 from 이 날짜면 그 전 날짜는 '확인 필요'. */
  history: IcnTerminalHistoryEntry[]
  aliases: string[]
}

export const ICN_TERMINAL_TABLE: readonly IcnAirlineRecord[] = [
  { iata: 'KL', nameKo: 'KLM네덜란드항공', officialName: 'KLM네덜란드항공', history: [{ from: null, terminal: 'T1' }, { from: '2018-01-18', terminal: 'T2' }], aliases: ['klm', 'klm royal dutch airlines', 'klm 네덜란드 항공', 'klm네덜란드항공'] },
  { iata: 'GA', nameKo: '가루다인도네시아', officialName: '가루다인도네시아', history: [{ from: null, terminal: 'T1' }, { from: '2018-10-28', terminal: 'T2' }], aliases: ['garuda', 'garuda indonesia', '가루다항공', '가루다인도네시아항공', '가루다 인도네시아'] },
  { iata: 'KE', nameKo: '대한항공', officialName: '대한항공', history: [{ from: null, terminal: 'T1' }, { from: '2018-01-18', terminal: 'T2' }], aliases: ['korean air', 'koreanair', '코리안에어', '대한 항공'] },
  { iata: 'DL', nameKo: '델타항공', officialName: '델타항공', history: [{ from: null, terminal: 'T1' }, { from: '2018-01-18', terminal: 'T2' }], aliases: ['delta air lines', 'delta airlines', 'delta', '델타 항공'] },
  { iata: 'QV', nameKo: '라오항공', officialName: '라오항공', history: [{ from: null, terminal: 'T1' }], aliases: ['lao', 'lao airlines'] },
  { iata: 'BI', nameKo: '로얄브루나이항공', officialName: '로얄브루나이항공', history: [{ from: null, terminal: 'T1' }], aliases: ['royal brunei', 'royal brunei airlines', '브루나이항공', '로열 브루나이 항공', '로얄브루나이항공'] },
  { iata: 'LH', nameKo: '루프트한자', officialName: '루프트한자 독일항공', history: [{ from: null, terminal: 'T1' }], aliases: ['lufthansa', '루프트한자독일항공', '루프트한자 독일항공'] },
  { iata: 'MP', nameKo: '마틴에어카고', officialName: '마틴에어카고', history: [{ from: null, terminal: 'T1' }], aliases: [] },
  { iata: 'MH', nameKo: '말레이시아항공', officialName: '말레이시아 항공', history: [{ from: null, terminal: 'T1' }], aliases: ['malaysia airlines', 'malaysia', '말레이시아 항공'] },
  { iata: 'OM', nameKo: '몽골항공', officialName: '몽골항공', history: [{ from: null, terminal: 'T1' }], aliases: ['miat', 'miat 몽골항공', 'mongolian airlines'] },
  { iata: '8M', nameKo: '미얀마국제항공', officialName: '미얀마국제항공', history: [{ from: null, terminal: 'T1' }], aliases: ['myanmar'] },
  { iata: 'OD', nameKo: '바틱 에어 말레이시아', officialName: '바틱 에어 말레이시아', history: [{ from: null, terminal: 'T1' }], aliases: [] },
  { iata: 'VS', nameKo: '버진 애틀랜틱', officialName: '버진 애틀랜틱 항공', history: [{ from: '2026-03-29', terminal: 'T2' }], aliases: ['virgin atlantic', '버진애틀랜틱', '버진 애틀랜틱 항공'] },
  { iata: 'VN', nameKo: '베트남항공', officialName: '베트남항공', history: [{ from: null, terminal: 'T1' }], aliases: ['vietnam airlines', '베트남 항공'] },
  { iata: 'VJ', nameKo: '비엣젯항공', officialName: '비엣젯항공', history: [{ from: null, terminal: 'T1' }], aliases: ['vietjet', 'vietjet air', '비엣젯', '비엣젯 항공'] },
  { iata: '3U', nameKo: '사천항공', officialName: '사천항공', history: [{ from: null, terminal: 'T1' }], aliases: ['중국사천항공', 'sichuan airlines'] },
  { iata: 'SC', nameKo: '산동항공', officialName: '산동항공', history: [{ from: null, terminal: 'T1' }], aliases: ['산동 항공', 'shandong airlines'] },
  { iata: 'FM', nameKo: '상하이항공', officialName: '상하이항공', history: [{ from: null, terminal: 'T1' }], aliases: ['shanghai airlines'] },
  { iata: 'MF', nameKo: '샤먼항공', officialName: '샤먼항공', history: [{ from: null, terminal: 'T1' }, { from: '2018-10-28', terminal: 'T2' }], aliases: ['xiamen airlines', 'xiamenair', '중국하문항공', '샤먼 항공'] },
  { iata: '5J', nameKo: '세부퍼시픽항공', officialName: '세부퍼시픽항공', history: [{ from: null, terminal: 'T1' }], aliases: ['cebu pacific', 'cebu', '세부퍼시픽', '세부퍼시픽항공'] },
  { iata: 'C6', nameKo: '센트럼항공', officialName: '센트럼항공', history: [{ from: null, terminal: 'T1' }], aliases: [] },
  { iata: 'UL', nameKo: '스리랑카항공', officialName: '스리랑카항공', history: [{ from: null, terminal: 'T1' }], aliases: ['스리랑카 항공', 'srilankan airlines'] },
  { iata: 'LX', nameKo: '스위스 국제항공', officialName: '스위스 국제항공', history: [{ from: null, terminal: 'T1' }], aliases: ['swiss', 'swiss international', '스위스국제항공'] },
  { iata: 'ZA', nameKo: '스카이 앙코르 항공', officialName: '스카이 앙코르 항공', history: [{ from: null, terminal: 'T1' }], aliases: ['skyangkor'] },
  { iata: 'SK', nameKo: '스칸디나비아항공', officialName: '스칸디나비아항공', history: [{ from: '2025-09-13', terminal: 'T2' }], aliases: ['scandinavian airlines', 'sas', '스칸디나비아 항공'] },
  { iata: 'DV', nameKo: '스캇항공', officialName: '스캇항공', history: [{ from: null, terminal: 'T1' }], aliases: [] },
  { iata: 'TR', nameKo: '스쿠트항공', officialName: '스쿠트 항공', history: [{ from: null, terminal: 'T1' }], aliases: ['scoot', '스쿠트 항공'] },
  { iata: 'ZH', nameKo: '심천항공', officialName: '심천항공', history: [{ from: null, terminal: 'T1' }], aliases: ['shenzhen', 'shenzhen airlines', '선전항공'] },
  { iata: 'SQ', nameKo: '싱가포르항공', officialName: '싱가포르항공', history: [{ from: null, terminal: 'T1' }], aliases: ['singapore airlines'] },
  { iata: '9G', nameKo: '썬푸꾸옥항공', officialName: '썬푸꾸옥항공', history: [{ from: null, terminal: 'T1' }], aliases: ['썬푸꾸옥', '썬푸꾸옥 항공', 'sun phu quoc airways'] },
  { iata: 'AA', nameKo: '아메리칸항공', officialName: '아메리칸항공', history: [{ from: null, terminal: 'T1' }], aliases: ['american', 'american airlines'] },
  { iata: 'OZ', nameKo: '아시아나항공', officialName: '아시아나항공', history: [{ from: null, terminal: 'T1' }, { from: '2026-01-14', terminal: 'T2' }], aliases: ['asiana airlines', 'asiana', '아시아나', '아시아나 항공'] },
  { iata: 'AM', nameKo: '아에로멕시코', officialName: '아에로멕시코', history: [{ from: null, terminal: 'T1' }, { from: '2018-10-28', terminal: 'T2' }], aliases: ['aeromexico', 'aeromexico', '아에로 멕시코'] },
  { iata: 'AS', nameKo: '알래스카항공', officialName: '알래스카 항공', history: [{ from: null, terminal: 'T1' }], aliases: ['alaska', 'alaska airlines'] },
  { iata: 'EK', nameKo: '에미레이트항공', officialName: '에미레이트항공', history: [{ from: null, terminal: 'T1' }], aliases: ['emirates', '에미레이트', '에미레이트 항공'] },
  { iata: 'BR', nameKo: '에바항공', officialName: '에바항공', history: [{ from: null, terminal: 'T1' }], aliases: ['eva', 'eva air'] },
  { iata: 'KC', nameKo: '에어 아스타나', officialName: '에어 아스타나', history: [{ from: null, terminal: 'T1' }], aliases: ['airastana', '에어아스타나'] },
  { iata: 'AF', nameKo: '에어프랑스', officialName: '에어 프랑스', history: [{ from: null, terminal: 'T1' }, { from: '2018-01-18', terminal: 'T2' }], aliases: ['air france', '에어 프랑스'] },
  { iata: 'M0', nameKo: '에어로 몽골리아', officialName: '에어로 몽골리아', history: [{ from: null, terminal: 'T1' }], aliases: ['에어로몽골리아', 'aero mongolia'] },
  { iata: 'RF', nameKo: '에어로케이항공', officialName: '에어로케이항공', history: [{ from: null, terminal: 'T1' }], aliases: ['aero k', 'aerok', '에어로케이', '에어로케이 항공'] },
  { iata: 'NX', nameKo: '에어마카오', officialName: '에어마카오', history: [{ from: null, terminal: 'T1' }], aliases: ['airmacau', 'air macau'] },
  { iata: 'BX', nameKo: '에어부산', officialName: '에어부산', history: [{ from: null, terminal: 'T1' }, { from: '2025-07-29', terminal: 'T2' }], aliases: ['air busan', 'airbusan'] },
  { iata: 'RS', nameKo: '에어서울', officialName: '에어서울', history: [{ from: null, terminal: 'T1' }, { from: '2025-09-09', terminal: 'T2' }], aliases: ['air seoul', 'airseoul'] },
  { iata: 'AK', nameKo: '에어아시아 버하드', officialName: '에어아시아 버하드', history: [{ from: null, terminal: 'T1' }], aliases: ['airasia', '에어아시아', 'air asia'] },
  { iata: 'D7', nameKo: '에어아시아엑스', officialName: '에어아시아엑스', history: [{ from: null, terminal: 'T1' }], aliases: ['에어아시아 x', '에어아시아x', '에어아시아엑스'] },
  { iata: 'AI', nameKo: '에어인디아', officialName: '에어인디아 리미티드', history: [{ from: null, terminal: 'T1' }], aliases: ['air india', '에어인디아'] },
  { iata: 'NQ', nameKo: '에어재팬', officialName: '에어재팬', history: [{ from: null, terminal: 'T1' }], aliases: ['air japan'] },
  { iata: 'AC', nameKo: '에어캐나다', officialName: '에어캐나다', history: [{ from: null, terminal: 'T1' }], aliases: ['air canada', '캐나다항공'] },
  { iata: 'YP', nameKo: '에어프레미아', officialName: '에어프레미아', history: [{ from: null, terminal: 'T1' }], aliases: ['air premia', 'airpremia', '에어프레미아 항공'] },
  { iata: 'ET', nameKo: '에티오피아항공', officialName: '에티오피아항공', history: [{ from: null, terminal: 'T1' }], aliases: ['ethiopian', '에티오피아'] },
  { iata: 'EY', nameKo: '에티하드항공', officialName: '에티하드 항공', history: [{ from: null, terminal: 'T1' }], aliases: ['etihad', '에티하드', '에티하드 항공'] },
  { iata: 'HY', nameKo: '우즈베키스탄항공', officialName: '우즈베키스탄항공', history: [{ from: null, terminal: 'T1' }], aliases: ['uzbekistan', 'uzbekistan airways'] },
  { iata: 'WS', nameKo: '웨스트젯', officialName: '웨스트젯', history: [{ from: null, terminal: 'T1' }], aliases: ['westjet'] },
  { iata: 'UA', nameKo: '유나이티드항공', officialName: '유나이티드항공', history: [{ from: null, terminal: 'T1' }], aliases: ['united', 'united airlines'] },
  { iata: 'ZE', nameKo: '이스타항공', officialName: '이스타항공', history: [{ from: null, terminal: 'T1' }], aliases: ['eastar jet', 'eastar', '이스타', '이스타 항공'] },
  { iata: '7C', nameKo: '제주항공', officialName: '제주항공', history: [{ from: null, terminal: 'T1' }], aliases: ['jeju air', '제주에어', '제주 항공'] },
  { iata: 'JQ', nameKo: '젯스타', officialName: '젯스타', history: [{ from: null, terminal: 'T1' }], aliases: ['jetstar', '젯스타항공'] },
  { iata: 'CA', nameKo: '중국국제항공', officialName: '중국국제항공', history: [{ from: null, terminal: 'T1' }], aliases: ['air china'] },
  { iata: 'CZ', nameKo: '중국남방항공', officialName: '중국남방항공', history: [{ from: null, terminal: 'T1' }], aliases: ['china southern', '중국 남방 항공'] },
  { iata: 'MU', nameKo: '중국동방항공', officialName: '중국동방항공', history: [{ from: null, terminal: 'T1' }], aliases: ['china eastern', '중국 동방 항공'] },
  { iata: 'HU', nameKo: '중국해남항공', officialName: '중국해남항공', history: [{ from: null, terminal: 'T1' }], aliases: [] },
  { iata: 'CI', nameKo: '중화항공', officialName: '중화항공', history: [{ from: null, terminal: 'T1' }, { from: '2018-10-28', terminal: 'T2' }], aliases: ['china airlines', '중화 항공'] },
  { iata: 'LJ', nameKo: '진에어', officialName: '진에어', history: [{ from: null, terminal: 'T1' }, { from: '2023-07-01', terminal: 'T2' }], aliases: ['jin air', 'jinair'] },
  { iata: 'ZG', nameKo: '집에어', officialName: '집에어', history: [{ from: null, terminal: 'T1' }], aliases: ['zipair', '집에어 도쿄', 'zipair tokyo'] },
  { iata: 'GS', nameKo: '천진항공', officialName: '천진항공', history: [{ from: null, terminal: 'T1' }], aliases: [] },
  { iata: 'QW', nameKo: '청도항공', officialName: '청도항공', history: [{ from: null, terminal: 'T1' }], aliases: ['qingdao airlines', '칭다오항공'] },
  { iata: '9C', nameKo: '춘추항공', officialName: '춘추항공', history: [{ from: null, terminal: 'T1' }], aliases: ['spring', 'spring airlines'] },
  { iata: 'HH', nameKo: '카놋샤크', officialName: '카놋샤크', history: [{ from: null, terminal: 'T1' }], aliases: [] },
  { iata: 'QR', nameKo: '카타르항공', officialName: '카타르항공', history: [{ from: null, terminal: 'T1' }], aliases: ['qatar', 'qatar airways', '카타르', '카타르 항공'] },
  { iata: 'CX', nameKo: '캐세이퍼시픽항공', officialName: '캐세이퍼시픽항공', history: [{ from: null, terminal: 'T1' }], aliases: ['cathay pacific', 'cathay pacific airways', '캐세이퍼시픽'] },
  { iata: 'IT', nameKo: '타이거에어 타이완', officialName: '타이거에어 타이완', history: [{ from: null, terminal: 'T1' }], aliases: ['tigerair', 'tigerair taiwan', '타이거에어타이완'] },
  { iata: 'SL', nameKo: '타이라이언에어', officialName: '타이라이언에어', history: [{ from: null, terminal: 'T1' }], aliases: ['thai lion air'] },
  { iata: 'FD', nameKo: '타이에어아시아', officialName: '타이에어아시아', history: [{ from: null, terminal: 'T1' }], aliases: ['타이 에어아시아', 'thai airasia'] },
  { iata: 'TG', nameKo: '타이항공', officialName: '타이항공', history: [{ from: null, terminal: 'T1' }], aliases: ['thai', 'thai airways'] },
  { iata: 'TK', nameKo: '터키항공', officialName: '터키항공', history: [{ from: null, terminal: 'T1' }], aliases: ['turkish', 'turkish airlines', '터키 항공'] },
  { iata: 'TW', nameKo: '트리니티항공', officialName: '트리니티항공', history: [{ from: null, terminal: 'T1' }], aliases: ['tway air', 't\'way air', 't way air', 'trinity air', 'trinity airlines', '트리니티', '트리니티 항공', '티웨이', '티웨이항공', '티웨이 항공', '트리니티항공(구)티웨이항공'] },
  { iata: 'WE', nameKo: '파라타항공', officialName: '파라타항공', history: [{ from: null, terminal: 'T1' }], aliases: ['파라타 항공', 'parata air'] },
  { iata: 'LO', nameKo: '폴란드항공', officialName: '폴란드항공', history: [{ from: null, terminal: 'T1' }], aliases: ['lot', 'lot polish', 'lot폴란드 항공', 'lot폴란드항공', '로트폴란드항공', '폴란드 항공', '폴란드항공(lot)'] },
  { iata: 'MM', nameKo: '피치항공', officialName: '피치항공', history: [{ from: null, terminal: 'T1' }], aliases: ['peach', 'peach aviation'] },
  { iata: 'AY', nameKo: '핀에어', officialName: '핀에어', history: [{ from: null, terminal: 'T1' }], aliases: ['finnair', '핀란드항공'] },
  { iata: 'Z2', nameKo: '필리핀에어아시아', officialName: '필리핀에어아시아', history: [{ from: null, terminal: 'T1' }], aliases: ['philippines airasia'] },
  { iata: 'PR', nameKo: '필리핀항공', officialName: '필리핀항공', history: [{ from: null, terminal: 'T1' }], aliases: ['philippine', 'philippine airlines'] },
  { iata: 'HA', nameKo: '하와이안항공', officialName: '하와이안 항공', history: [{ from: null, terminal: 'T1' }], aliases: ['hawaiian', '하와이안 항공'] },
  { iata: 'UO', nameKo: '홍콩익스프레스', officialName: '홍콩익스프레스', history: [{ from: null, terminal: 'T1' }], aliases: ['hkexpress', 'hong kong express'] },
  { iata: 'HX', nameKo: '홍콩항공', officialName: '홍콩항공', history: [{ from: null, terminal: 'T1' }], aliases: ['홍콩에어라인', 'hong kong airlines'] },
]

export type IcnTerminalNeedsCheckReason = 'no_input' | 'unknown_airline' | 'before_service' | 'ambiguous' | 'codeshare'

export type IcnTerminalResult =
  | {
      status: 'confirmed'
      terminal: IcnTerminalCode
      iata: string
      airlineNameKo: string
      /** 판정에 쓴 날짜(KST YYYY-MM-DD) */
      asOf: string
      verifiedAt: string
      source: string
    }
  | {
      status: 'needs_check'
      terminal: null
      reason: IcnTerminalNeedsCheckReason
      label: typeof ICN_TERMINAL_NEEDS_CHECK_LABEL
      input: string
    }

export function icnTerminalLabelKo(t: IcnTerminalCode): string {
  return t === 'T1' ? '제1터미널' : '제2터미널'
}

/** 한국시간 오늘 YYYY-MM-DD */
export function kstTodayYmd(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(now)
}

/** 'YYYY-MM-DD…' 문자열 또는 Date → KST YYYY-MM-DD. 해석 불가면 null. */
export function toKstYmd(d: string | Date | null | undefined): string | null {
  if (d == null) return null
  if (d instanceof Date) {
    if (Number.isNaN(d.getTime())) return null
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(d)
  }
  const m = String(d).trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

/** 공백·구두점 제거, 영문 소문자. 괄호 안은 따로 후보로 쓴다. */
function squash(s: string): string {
  return s
    .replace(/\u00a0/g, ' ')
    .toLowerCase()
    .replace(/[^0-9a-z\uAC00-\uD7A3]/g, '')
}

const BY_IATA = new Map<string, IcnAirlineRecord>()
const BY_NAME = new Map<string, IcnAirlineRecord>()
for (const r of ICN_TERMINAL_TABLE) {
  BY_IATA.set(r.iata.toUpperCase(), r)
  for (const n of [r.nameKo, r.officialName, ...r.aliases]) {
    const k = squash(n)
    if (k) BY_NAME.set(k, r)
  }
}

function nameCandidates(name: string): string[] {
  const whole = squash(name)
  const noParen = squash(name.replace(/\([^)]*\)/g, ' '))
  const parenOnly = [...name.matchAll(/\(([^)]*)\)/g)].map((m) => squash(m[1] ?? ''))
  return [...new Set([whole, noParen, ...parenOnly].filter(Boolean))]
}

/** IATA 2자(+숫자) 또는 항공사명 → 항공사 레코드. 둘 이상으로 갈리면 'ambiguous'. */
export function findIcnAirline(input: {
  iata?: string | null
  name?: string | null
}): { record: IcnAirlineRecord } | { record: null; reason: 'no_input' | 'unknown_airline' | 'ambiguous' } {
  const iata = input.iata?.trim().toUpperCase() ?? ''
  const name = input.name?.trim() ?? ''
  if (!iata && !name) return { record: null, reason: 'no_input' }
  const hits = new Set<IcnAirlineRecord>()
  if (iata) {
    const r = BY_IATA.get(iata)
    if (r) hits.add(r)
  }
  if (name) {
    // 이름 자체가 IATA 2자 코드('KE', '7C')로 들어온 경우
    if (/^[0-9A-Za-z]{2}$/.test(name)) {
      const r = BY_IATA.get(name.toUpperCase())
      if (r) hits.add(r)
    }
    for (const k of nameCandidates(name)) {
      const r = BY_NAME.get(k)
      if (r) hits.add(r)
    }
  }
  if (hits.size === 1) return { record: [...hits][0]! }
  if (hits.size > 1) return { record: null, reason: 'ambiguous' }
  return { record: null, reason: 'unknown_airline' }
}

/**
 * 항공사(IATA 또는 이름) + 출발일(KST)로 인천공항 여객터미널 판정.
 * 모르는 항공사·취항 전·입력 없음은 status:'needs_check' (추측 금지).
 * date 생략·해석 불가 → 오늘(KST).
 */
export function resolveIcnTerminal(input: {
  iata?: string | null
  name?: string | null
  date?: string | Date | null
}): IcnTerminalResult {
  const label = ICN_TERMINAL_NEEDS_CHECK_LABEL
  const raw = [input.iata, input.name].filter(Boolean).join(' / ')
  if (isIcnCodeshareAirlineLabel(input.name)) {
    return { status: 'needs_check', terminal: null, reason: 'codeshare', label, input: raw }
  }
  const found = findIcnAirline(input)
  if (!found.record) {
    return { status: 'needs_check', terminal: null, reason: found.reason, label, input: raw }
  }
  const asOf = toKstYmd(input.date ?? null) ?? kstTodayYmd()
  let hit: IcnTerminalHistoryEntry | null = null
  for (const h of found.record.history) {
    if (h.from === null || h.from <= asOf) hit = h
  }
  if (!hit) {
    return { status: 'needs_check', terminal: null, reason: 'before_service', label, input: raw }
  }
  return {
    status: 'confirmed',
    terminal: hit.terminal,
    iata: found.record.iata,
    airlineNameKo: found.record.nameKo,
    asOf,
    verifiedAt: ICN_TERMINAL_TABLE_VERIFIED_AT,
    source: ICN_TERMINAL_SOURCE_URL,
  }
}

export type IcnCarrierInput = {
  name?: string | null
  iata?: string | null
  date?: string | Date | null
}

export type IcnTerminalSummary = {
  kind: 'none' | 'single' | 'mixed' | 'unconfirmed'
  /** 고객 노출 문구. none/unconfirmed 는 null (호출부가 기존 대체 문구 사용). */
  text: string | null
  byTerminal: { T1: string[]; T2: string[] }
  /** 판정 못 한 항공사 원문 */
  needsCheck: string[]
}

function joinNames(names: string[], max = 4): string {
  if (names.length <= max) return names.join(', ')
  return `${names.slice(0, max).join(', ')} 외 ${names.length - max}곳`
}

/**
 * 한 상품의 출발 항공사들을 모아 터미널 안내 한 줄을 만든다(ICN 출발 전용 — 호출부에서 지방출발은 거른다).
 * - 전부 같은 터미널: '인천공항 제N터미널 출발 예정 · 항공사들'
 * - T1·T2 섞임: 항공사별로 나눠 표시, 출발일 항공사 확인 안내
 * - 판정 못 한 항공사는 숨기지 않고 '터미널 확인 필요'로 덧붙임
 */
export function summarizeIcnTerminals(carriers: readonly IcnCarrierInput[]): IcnTerminalSummary {
  const T1 = new Set<string>()
  const T2 = new Set<string>()
  const needs = new Set<string>()
  let any = false
  for (const c of carriers) {
    const hasInput = Boolean(c.name?.trim() || c.iata?.trim())
    if (!hasInput) continue
    any = true
    const r = resolveIcnTerminal(c)
    if (r.status === 'confirmed') {
      ;(r.terminal === 'T1' ? T1 : T2).add(r.airlineNameKo)
    } else {
      needs.add((c.name ?? c.iata ?? '').trim())
    }
  }
  const byTerminal = { T1: [...T1], T2: [...T2] }
  const needsCheck = [...needs]
  if (!any) return { kind: 'none', text: null, byTerminal, needsCheck }
  if (T1.size === 0 && T2.size === 0) {
    const codeshareOnly = needsCheck.filter((n) => isIcnCodeshareAirlineLabel(n))
    if (codeshareOnly.length > 0) {
      return {
        kind: 'unconfirmed',
        text: `인천공항 출발 예정 · ${joinNames(needsCheck)}: ${ICN_TERMINAL_NEEDS_CHECK_LABEL}`,
        byTerminal,
        needsCheck,
      }
    }
    return { kind: 'unconfirmed', text: null, byTerminal, needsCheck }
  }
  const tail = needsCheck.length > 0 ? ` · ${joinNames(needsCheck)}: ${ICN_TERMINAL_NEEDS_CHECK_LABEL}` : ''
  if (T1.size > 0 && T2.size > 0) {
    return {
      kind: 'mixed',
      text:
        `인천공항 출발 항공사에 따라 이용 터미널이 다릅니다 · 제2터미널: ${joinNames(byTerminal.T2)} · 제1터미널: ${joinNames(byTerminal.T1)}` +
        `${tail} (선택하신 출발일의 항공사 기준으로 확인해 주세요. ${ICN_CODESHARE_NOTE})`,
      byTerminal,
      needsCheck,
    }
  }
  const t: IcnTerminalCode = T2.size > 0 ? 'T2' : 'T1'
  return {
    kind: 'single',
    text: `인천공항 ${icnTerminalLabelKo(t)} 출발 예정 · ${joinNames(byTerminal[t])}${tail} (${ICN_CODESHARE_NOTE})`,
    byTerminal,
    needsCheck,
  }
}
