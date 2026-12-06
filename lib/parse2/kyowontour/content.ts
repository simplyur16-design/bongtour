/**
 * parse2 교원이지 내용 칸 — 뼈대(1207). 원문 4종(탭 1·2·3·7 의 detail)만 읽는다(공급사·DB 요청 없음, 공급사 사진 주소는 읽지도 저장하지도 않음).
 * 칸 목록·옛 코드 file:line: docs/parse2-kyowontour-field-list-1207.md. 읽는 규칙은 새로 만들지 않고 기존 파서 함수를 그대로 쓴다.
 *   탭 1(goodsEvtTab_1) 핵심·포함/불포함·1인실   → parseKyowontourCoreTabDetail        (lib/kyowontour-tour-event-tab-data.ts:474)
 *   탭 2(goodsEvtTab_2) 일정·식사·호텔·미팅     → parseKyowontourScheduleTabDetail    (같은 파일:341)
 *   탭 3(goodsEvtTab_3) 예약 안내               → parseKyowontourReservationTabDetail (같은 파일:538)
 *   탭 7(goodsEvtTab_7) 선택관광·쇼핑           → parseKyowontourOptShopTabDetail     (같은 파일:552)
 * 아직 읽는 곳이 없는 칸(호텔 등급·주소, 최소 출발 인원, 인솔자, 아동 나이 기준, 선택관광·쇼핑 안내문)은
 * 'RAW_HAS_VALUE_PARSED_EMPTY' + detail 'skeleton:not_implemented' 로 비워 둔다 — 5상품 원문 census 뒤 '원문에 없음(NOT_IN_RAW)'인지 읽을 수 있는지 가려 채운다.
 * (지금 단계에서 NOT_IN_RAW 로 단정하지 않는다.)
 */
import type { Parse2Content, Parse2ContentDay, Parse2OptionalTour } from '../common/content'
import { type Got, type RawRef, val, why } from '../common/spec'
import {
  parseKyowontourCoreTabDetail,
  parseKyowontourOptShopTabDetail,
  parseKyowontourReservationTabDetail,
  parseKyowontourScheduleTabDetail,
} from '@/lib/kyowontour-tour-event-tab-data'

export type KyowonRawTabs = { core: unknown | null; schedule: unknown | null; reservation: unknown | null; optShop: unknown | null }

const TAB1: RawRef = { raw: 'api:goodsEvtTab_1.detail' }
const TAB2: RawRef = { raw: 'api:goodsEvtTab_2.detail' }
const TAB3: RawRef = { raw: 'api:goodsEvtTab_3.detail' }
const TAB7: RawRef = { raw: 'api:goodsEvtTab_7.detail' }
const at = (r: RawRef, p: string): RawRef => ({ ...r, path: p })
const nz = (s: unknown): string => (typeof s === 'string' ? s.trim() : '')

const notReadYet = <T>(src: RawRef): Got<T> => why<T>('RAW_HAS_VALUE_PARSED_EMPTY', 'skeleton:not_implemented', src)
const notStored = <T>(src: RawRef): Got<T> => why<T>('RAW_NOT_STORED', undefined, src)

/** 식사 칸: 원문이 '-'·빈 값이면 그 끼니는 제공 없음 — 값 없음(NOT_IN_RAW)으로 둔다 */
function mealGot(v: string | null | undefined, src: RawRef): Got<string> {
  const t = nz(v)
  return t && t !== '-' ? val(t, src) : why('NOT_IN_RAW', undefined, src)
}

export function parseKyowontourContent(tabs: KyowonRawTabs): Parse2Content {
  const core = tabs.core != null ? parseKyowontourCoreTabDetail(tabs.core) : null
  const sched = tabs.schedule != null ? parseKyowontourScheduleTabDetail(tabs.schedule) : null
  const resv = tabs.reservation != null ? parseKyowontourReservationTabDetail(tabs.reservation) : null
  const optShop = tabs.optShop != null ? parseKyowontourOptShopTabDetail(tabs.optShop) : null

  /* 일차: 식사 = scheduleMeal, 호텔 = type '호텔' 행 */
  const days: Parse2ContentDay[] = []
  if (sched) {
    const dayNos = [...new Set([...sched.rows.map((r) => r.day), ...sched.meals.map((m) => m.day)])].sort((a, b) => a - b)
    for (const day of dayNos) {
      const meal = sched.meals.find((m) => m.day === day)
      const hotelRows = sched.rows.filter((r) => r.day === day && r.type === '호텔').map((r) => nz(r.nameKo)).filter(Boolean)
      days.push({
        day,
        breakfast: mealGot(meal?.breakfast, at(TAB2, `scheduleMeal[day=${day}].breakfast`)),
        lunch: mealGot(meal?.lunch, at(TAB2, `scheduleMeal[day=${day}].lunch`)),
        dinner: mealGot(meal?.dinner, at(TAB2, `scheduleMeal[day=${day}].dinner`)),
        hotelName: hotelRows.length > 0 ? val(hotelRows.join(' / '), at(TAB2, `schedule[day=${day},type=호텔].nameKo`)) : why('NOT_IN_RAW', undefined, at(TAB2, `schedule[day=${day}]`)),
        hotelGrade: notReadYet(TAB2),
        hotelAddress: notReadYet(TAB2),
      })
    }
  }

  const listGot = (items: string[] | undefined, src: RawRef): Got<string[]> => (!core ? notStored(src) : items && items.length > 0 ? val(items, src) : why('NOT_IN_RAW', undefined, src))

  const optionalRows: Parse2OptionalTour[] = (optShop?.optionalTours ?? []).map((o) => ({
    name: o.name,
    adult: o.priceAdult > 0 ? val(o.priceAdult, at(TAB7, 'etcTour.priceAdult')) : why('NOT_IN_RAW', undefined, at(TAB7, 'etcTour.priceAdult')),
    child: o.priceChild > 0 ? val(o.priceChild, at(TAB7, 'etcTour.priceChild')) : why('NOT_IN_RAW', undefined, at(TAB7, 'etcTour.priceChild')),
    currency: nz(o.currency) ? val(nz(o.currency), at(TAB7, 'etcTour.currency')) : why('NOT_IN_RAW', undefined, at(TAB7, 'etcTour.currency')),
  }))

  const shopItems = optShop?.shoppingItems ?? []
  const surchargeRaw = core?.singleRoomSurchargeRaw ?? null
  const surchargeAmt = core?.singleRoomSurchargeAmount ?? null

  return {
    days,
    included: listGot(core?.includedItems, at(TAB1, 'evtType[포함/불포함].etc3')),
    excluded: listGot(core?.excludedItems, at(TAB1, 'evtType[포함/불포함].etc4')),
    singleRoom: {
      surcharge: !core
        ? notStored(TAB1)
        : surchargeRaw && surchargeAmt != null
          ? val({ amount: surchargeAmt, currency: 'KRW', raw: surchargeRaw }, at(TAB1, 'etc4[싱글룸 사용료]'))
          : surchargeRaw
            ? why('PER_DEPARTURE_VARIES', `원문 금액 해석 불가: ${surchargeRaw.slice(0, 60)}`, at(TAB1, 'etc4[싱글룸 사용료]'))
            : why('NOT_IN_RAW', undefined, at(TAB1, 'etc4')),
      inExcluded: !!surchargeRaw,
      includedWrongLines: 0,
    },
    optionalTours: {
      count: optShop ? (optShop.tabDetailPresent ? val(optionalRows.length, at(TAB7, 'etcTour.length')) : why('NOT_IN_RAW', undefined, TAB7)) : notStored(TAB7),
      rows: optionalRows,
    },
    shopping: {
      count: optShop ? (optShop.shoppingVisitCount != null ? val(optShop.shoppingVisitCount, at(TAB7, 'evtType[쇼핑]')) : why('NOT_IN_RAW', undefined, TAB7)) : notStored(TAB7),
      items: optShop ? (shopItems.length > 0 ? val(shopItems.map((s) => s.itemName), at(TAB7, 'shopping_list.itemName')) : why('NOT_IN_RAW', undefined, TAB7)) : notStored(TAB7),
      places: optShop ? (shopItems.length > 0 ? val(shopItems.map((s) => s.shopLocation).filter(Boolean), at(TAB7, 'shopping_list.shopLocation')) : why('NOT_IN_RAW', undefined, TAB7)) : notStored(TAB7),
    },
    notices: {
      mustKnow: core ? (core.mustKnowNotes.length > 0 ? val(core.mustKnowNotes.length, at(TAB1, 'evtType[예약안내사항]')) : why('NOT_IN_RAW', undefined, TAB1)) : notStored(TAB1),
      highlight: core ? (core.corePoints.length > 0 ? val(core.corePoints.map((p) => p.title).join(' / '), at(TAB1, 'point[].nameKo')) : why('NOT_IN_RAW', undefined, TAB1)) : notStored(TAB1),
      meeting: sched ? (sched.meetingText ? val(sched.meetingText, at(TAB2, 'meeting')) : why('NOT_IN_RAW', undefined, at(TAB2, 'meeting'))) : notStored(TAB2),
      optionalNotice: notReadYet(TAB7),
      shoppingNotice: notReadYet(TAB7),
      hotelSummary: notReadYet(TAB2),
      minimumDeparture: notReadYet({ raw: 'html:goodsEventDetail' }),
      guideLeader: notReadYet(TAB1),
      reservationNotice: resv ? (resv.beforeTourInfo ? val(resv.beforeTourInfo, at(TAB3, 'reservation.beforeTourInfo')) : why('NOT_IN_RAW', undefined, at(TAB3, 'reservation.beforeTourInfo'))) : notStored(TAB3),
      childAgeBasis: notReadYet(TAB1),
    },
  }
}
