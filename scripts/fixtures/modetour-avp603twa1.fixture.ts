/**
 * 모두투어 AVP603TWA1 / 단체번호 99604825 — register 결정론 검증용 발췌.
 * @see https://www.modetour.com/package/99604825
 */
import '@/lib/supplier-request-gate' // 공급사 요청은 02:00 정기 창 안에서만(사장님 2026-12-12 08:42)
export const MODETOUR_AVP603_ORIGIN_CODE = 'AVP603TWA1'
export const MODETOUR_AVP603_GROUP_NO = '99604825'

export const MODETOUR_AVP603_FLIGHT_PASTE = `티웨이항공
출발 : 인천 2026.05.24(일) 21:35 → 다낭 2026.05.25(월) 00:25 TW013
도착 : 다낭 2026.05.28(목) 01:25 → 인천 2026.05.28(목) 08:15 TW014`

/** 관리자 가격표 붙여넣기 — 구분·금액 동일 행(모두투어 복붙). */
export const MODETOUR_AVP603_PRICE_PASTE = `상품가격
구분	상품가격
성인 (만 12세 이상)	549,000원 · 유류할증료 336,400원 포함 · 제세공과금 0원 포함
아동 Extra Bed (만 12세 미만)	539,000원 · 유류할증료 336,400원 포함 · 제세공과금 0원 포함
아동 No Bed (만 12세 미만)	529,000원 · 유류할증료 336,400원 포함 · 제세공과금 0원 포함
유아 (만 2세 미만)	150,000원 · 유류할증료 0원 포함`

export const MODETOUR_AVP603_HEADER_SNIPPET = `[출발확정][4성->5성호텔 무료UP] 다낭/바나힐/호이안/캔들라이트디너 3박5일
쇼핑 3회
선택관광
있음
가이드 경비
$40`
