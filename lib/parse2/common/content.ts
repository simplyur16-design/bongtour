/**
 * parse2 내용 칸 규격(공급사 공통) — 일차 식사(조·중·석 각각)·호텔(이름·등급·주소)·포함·불포함·선택관광·쇼핑·1인실·기타 안내.
 * 칸마다 값 또는 사유(spec.ts 의 Got). 값은 저장 원문에서 읽은 것만(추정·LLM 보정 없음).
 */
import type { Got } from './spec'

export type Parse2MealSlot = 'breakfast' | 'lunch' | 'dinner'

export type Parse2ContentDay = {
  day: number
  breakfast: Got<string>
  lunch: Got<string>
  dinner: Got<string>
  hotelName: Got<string>
  hotelGrade: Got<string>
  hotelAddress: Got<string>
}

export type Parse2OptionalTour = {
  name: string
  adult: Got<number>
  child: Got<number>
  currency: Got<string>
  /** 새 파서가 원문 설명 글에서 읽은 값이 저장값(0·통화 없음)과 다를 때 — 재수집하면 채워지는 칸 */
  storedMismatch?: string
}

export type Parse2SingleRoom = {
  /** 1인실 추가요금(금액·통화) 또는 사유(문의 등) */
  surcharge: Got<{ amount: number; currency: string; raw: string }>
  /** 불포함 목록에 1인실 사용금액이 들어 있는지(있어야 함) */
  inExcluded: boolean
  /** 포함 목록에 1인실 사용금액이 잘못 들어 있는 줄 수(0 이어야 함) */
  includedWrongLines: number
}

export type Parse2Content = {
  days: Parse2ContentDay[]
  included: Got<string[]>
  excluded: Got<string[]>
  singleRoom: Parse2SingleRoom
  optionalTours: { count: Got<number>; rows: Parse2OptionalTour[] }
  shopping: { count: Got<number>; items: Got<string[]>; places: Got<string[]> }
  notices: {
    mustKnow: Got<number>
    highlight: Got<string>
    meeting: Got<string>
    optionalNotice: Got<string>
    shoppingNotice: Got<string>
    hotelSummary: Got<string>
    minimumDeparture: Got<string>
    guideLeader: Got<string>
    reservationNotice: Got<string>
    childAgeBasis: Got<string>
  }
}

/** 1인실 사용금액(추가요금) 줄 — '1인 1실 기준'(숙박 기준 안내)은 제외 */
export const SINGLE_ROOM_SURCHARGE_LINE_RE =
  /(객실\s*1인|1인\s*(?:객실|실)\s*(?:사용|추가)|1인\s*객실|1인\s*사용|싱글\s*(?:룸)?\s*(?:차지|추가|사용|supplement)|싱글룸|독방)/i
/** 숙박 기준 안내(예: '2인1실 기준', '1인 1실 기준') — 1인실 추가요금이 아님 */
export const ROOM_BASIS_ONLY_RE = /\d\s*인\s*\d?\s*실\s*기준/

export const isSingleRoomSurchargeLine = (line: string): boolean =>
  SINGLE_ROOM_SURCHARGE_LINE_RE.test(line) && !(ROOM_BASIS_ONLY_RE.test(line) && !/사용료|추가|차지|원|USD/i.test(line.replace(ROOM_BASIS_ONLY_RE, '')))

/** 저장 식사 칸이 '조식'·'중식'·'석식' 이름뿐 — 포함·불포함 원문이 빠진 값 */
export const BARE_MEAL_LABEL_RE = /^(조식|중식|석식)$/
