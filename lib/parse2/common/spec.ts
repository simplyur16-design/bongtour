/**
 * parse2 공통 출력 규격 — 5개 공급사 새 파서가 똑같이 내는 모양.
 * 모든 칸은 값(value) 또는 사유(reason) 둘 중 하나. 빈 문자열·null 단독 금지.
 * 값은 원문에서 읽은 것만(가격 추정·LLM 보정 없음). src 로 원문 위치를 남겨 원문 대조 검사에 쓴다.
 */
import type { Parse2FreeDay, Parse2Stay } from '@/lib/parse2/common/free-day'
import type { Parse2Geo } from '@/lib/parse2/common/geo'

export const PARSE2_REASON_CODES = [
  'NOT_IN_RAW', // 원문에 그 값이 없음(원문 확인됨)
  'RAW_HAS_VALUE_PARSED_EMPTY', // 원문에 있는데 파서가 못 읽음 → fail
  'RAW_NOT_STORED', // 원문이 저장돼 있지 않음 → 재수집 대상
  'NO_FUTURE_DEPARTURE', // 저장 출발일이 모두 지남 → 재수집 대상
  'FLIGHT_NOT_INCLUDED', // 항공 불포함 상품
  'LOCAL_DEPARTURE', // 현지 출발·합류 상품
  'SHIP_TRANSPORT', // 배편
  'PER_DEPARTURE_VARIES', // 출발일마다 달라 상품 단위 값 없음
  'FOREIGN_CURRENCY', // 원화 아님 — 원문 통화 그대로
  'NOT_TARGET_DOMESTIC',
  'NOT_TARGET_OTHER',
  'AMBIGUOUS_IN_RAW', // 원문에 후보가 둘 이상, 고를 근거 없음
] as const
export type Parse2Reason = (typeof PARSE2_REASON_CODES)[number]

/** 원문 위치: 저장 원문 종류/id + 경로 */
export type RawRef = { raw: string; path?: string }
export type Got<T> = { value: T; src: RawRef } | { reason: Parse2Reason; detail?: string; src?: RawRef }

export const val = <T>(value: T, src: RawRef): Got<T> => ({ value, src })
export const why = <T = never>(reason: Parse2Reason, detail?: string, src?: RawRef): Got<T> =>
  detail ? { reason, detail, ...(src ? { src } : {}) } : { reason, ...(src ? { src } : {}) }
export const hasValue = <T>(g: Got<T> | undefined | null): g is { value: T; src: RawRef } =>
  !!g && 'value' in g
export const reasonOf = (g: Got<unknown> | undefined | null): Parse2Reason | null =>
  g && 'reason' in g ? g.reason : null

export type Parse2Supplier = 'hanatour' | 'modetour' | 'verygoodtour' | 'ybtour' | 'hanjintour' | 'kyowontour' | 'lottetour'
export type Parse2Target = 'package' | 'land_only' | 'airtel' | 'domestic' | 'other'
export type Parse2DepartureStatus = 'available' | 'confirmed' | 'soldout' | 'closed' | 'other'

export type Parse2Departure = {
  date: string // YYYY-MM-DD
  status: Got<{ code: Parse2DepartureStatus; raw: string }>
  adult: Got<number>
  child: Got<number>
  infant: Got<number>
  eventCode?: string
  /** 출발일별 항공사(옛 hanjintour-register.ts:138 carrierName). 행사 목록(event) 응답에 있을 때만 */
  airline?: Got<string>
}

export type Parse2Place = { country: Got<string>; city: Got<string>; name: Got<string> }

export type Parse2Day = {
  day: number
  title: Got<string>
  body: Got<string>
  meals: Got<{ breakfast: string | null; lunch: string | null; dinner: string | null }>
  hotel: Got<string>
  places: Parse2Place[]
  placesReason?: Parse2Reason
  /** 이미지 키워드 — 일정 원문 장소(장소명·도시·나라)에서만 만든다(상품명·제목·생성 문장 사용 안 함) */
  imageKeyword?: Got<string>
  /** 일정 설명(우리가 다시 쓴 글)이 원문 사실과 어긋나는 항목 — 비어야 한다 */
  bodyFacts?: { composed: boolean; contradictions: string[] }
  /** 자유일정 여부(파서는 표시만, 추천일정 작성은 이후 단계) */
  free?: Parse2FreeDay
  /** 그날 머무는 도시·나라 */
  stay?: Parse2Stay
}

export type Parse2Leg = {
  flightNo: Got<string>
  airline: Got<string>
  depAirport: Got<string>
  arrAirport: Got<string>
  depAt: Got<string> // 'YYYY-MM-DD HH:mm' 또는 'HH:mm'(날짜 원문 없음)
  arrAt: Got<string>
  /** 비행 소요(예: '약 14시간 25분'). 공급사 원문에 소요 칸이 있을 때만(없으면 생략) */
  duration?: Got<string>
}

export type Parse2Flights = { out: Got<Parse2Leg>; back: Got<Parse2Leg> }

export type Parse2Product = {
  supplier: Parse2Supplier
  supplierCode: string
  /** 이 결과를 만든 원문들 (예: 'db:Product.schedule', 'api:event-detail/OP…') */
  raws: string[]
  target: Got<Parse2Target>
  departures: Parse2Departure[]
  departuresReason?: Parse2Reason
  departuresDetail?: string
  /** 대표 가격: 남은 출발일 성인 원문 가격 중 최저(추정 없음). 없으면 사유 */
  priceFrom?: Got<number>
  dayCount: Got<number>
  nightCount: Got<number>
  days: Parse2Day[]
  daysReason?: Parse2Reason
  /** 출발일 키별 항공. 상품 공통이면 '*' */
  flights: Record<string, Parse2Flights>
  flightsReason?: Parse2Reason
  flightsDetail?: string
  /** 상품 단위 해외 여부·나라·목적지·listingKind·출발공항 (lib/parse2/common/geo.ts). 일정 원문·기존 등록 규칙에서만 */
  geo?: Parse2Geo
}
