/**
 * parse2 교원이지 내용 칸 — 뼈대(1207). 원문 4종(탭 1·2·3·7 의 detail)만 읽는다(공급사·DB 요청 없음, 공급사 사진 주소는 읽지도 저장하지도 않음).
 * 칸 목록·옛 코드 file:line: docs/parse2-kyowontour-field-list-1207.md. 읽는 규칙은 새로 만들지 않고 기존 파서 함수를 그대로 쓴다.
 *   탭 1(goodsEvtTab_1) 핵심·포함/불포함·1인실   → parseKyowontourCoreTabDetail        (lib/kyowontour-tour-event-tab-data.ts:474)
 *   탭 2(goodsEvtTab_2) 일정·식사·호텔·미팅     → parseKyowontourScheduleTabDetail    (같은 파일:341)
 *   탭 3(goodsEvtTab_3) 예약 안내               → parseKyowontourReservationTabDetail (같은 파일:538)
 *   탭 7(goodsEvtTab_7) 선택관광·쇼핑           → parseKyowontourOptShopTabDetail     (같은 파일:552)
 * 1207 칸표 빠짐 수정(교원 r7 4상품): 아래 칸을 채웠다. 규칙은 새로 만들지 않고 기존 함수의 로직을 그대로 쓴다(원본 file:line 은 각 칸 옆 주석·PR 본문 매핑).
 *   최소 출발 인원·현재 예약 인원·남은 좌석 → 상세 HTML(예약현황)   parseKyowontourRemainingSeatsFromDetailHtml (lib/kyowontour-register-api-detail.ts:103)
 *   호텔 요약                               → 일정 호텔 행 이름      kyowontour-register-schedule-collect.ts:48-53 buildHotelText 와 같은 호출 registerScheduleHotelTextFromFactHotels (lib/register-schedule-hotel-inflight.ts:32)
 *   호텔 등급·주소                          → 일정 호텔 행 star·address·설명(기존 코드가 읽지 않던 원문 칸 — 새로 읽음, 값은 원문 그대로)
 *   선택관광 안내문                          → 탭 1 불포함(etc4) 항목 '선택관광 비용' 의 비고(core :474 excludedItems 의 remark), 없으면 선택관광 설명 끝 '※ 선택관광은 …' 문장
 *   쇼핑 안내문                              → 탭 7 쇼핑 행의 환불·취소 안내(optShop :552 shoppingItems[].refundable)
 *   아동·유아 나이 기준                        → 상세 HTML 가격표 '성인(만 12세 이상)·아동(만 12세 미만)·유아(24개월 미만)'
 *   일차 도시·자유일                          → day-stay.ts · lib/parse2/common/free-day.ts detectFreeDay
 * 인솔자(guideLeader)는 4상품 원문에 화면 라벨만 있고 값이 없어 읽는 곳이 아직 없다(RAW_HAS_VALUE_PARSED_EMPTY 유지 — 값이 있는 상품이 나올 때 읽기 추가).
 */
import type { Parse2Content, Parse2ContentDay, Parse2OptionalTour } from '../common/content'
import { detectFreeDay } from '../common/free-day'
import { type Got, type RawRef, val, why } from '../common/spec'
import { registerScheduleHotelTextFromFactHotels } from '@/lib/register-schedule-hotel-inflight'
import { parseKyowontourRemainingSeatsFromDetailHtml } from '@/lib/kyowontour-register-api-detail'
import { deriveKyowontourDayStay } from './day-stay'
import {
  parseKyowontourCoreTabDetail,
  parseKyowontourOptShopTabDetail,
  parseKyowontourReservationTabDetail,
  parseKyowontourScheduleTabDetail,
} from '@/lib/kyowontour-tour-event-tab-data'

/** detailHtml: 상세 페이지 HTML(예약현황·가격표를 읽는다 — 저장 원문에는 사진 주소가 지워진 채 들어 있다). 없으면 그 칸은 RAW_NOT_STORED */
/** 교원 탭1 point[] → 한 줄에 하나 '제목 — 본문'(본문이 제목과 같거나 없으면 제목만). 원문 글자 그대로 — fix-all-1212 key-points-kyowon-body-1212 */
export function kyowonKeyPointsText(points: ReadonlyArray<{ title: string; body: string }>): string {
  return points
    .map((p) => {
      const t = p.title.replace(/\s+/gu, ' ').trim()
      const b = (p.body ?? '').replace(/\s+/gu, ' ').trim()
      return b && b !== t ? t + ' — ' + b : t
    })
    .filter(Boolean)
    .join('\n')
}

export type KyowonRawTabs = { core: unknown | null; schedule: unknown | null; reservation: unknown | null; optShop: unknown | null; detailHtml?: string | null }

const TAB1: RawRef = { raw: 'api:goodsEvtTab_1.detail' }
const TAB2: RawRef = { raw: 'api:goodsEvtTab_2.detail' }
const TAB3: RawRef = { raw: 'api:goodsEvtTab_3.detail' }
const TAB7: RawRef = { raw: 'api:goodsEvtTab_7.detail' }
const HTML: RawRef = { raw: 'html:goodsEventDetail' }
const at = (r: RawRef, p: string): RawRef => ({ ...r, path: p })
const nz = (s: unknown): string => (typeof s === 'string' ? s.trim() : '')

const notReadYet = <T>(src: RawRef): Got<T> => why<T>('RAW_HAS_VALUE_PARSED_EMPTY', 'skeleton:not_implemented', src)
const notStored = <T>(src: RawRef): Got<T> => why<T>('RAW_NOT_STORED', undefined, src)

/** 식사 칸: 원문이 '-'·빈 값이면 그 끼니는 제공 없음 — 값 없음(NOT_IN_RAW)으로 둔다 */
function mealGot(v: string | null | undefined, src: RawRef): Got<string> {
  const t = nz(v)
  return t && t !== '-' ? val(t, src) : why('NOT_IN_RAW', undefined, src)
}

const NAMED: Record<string, string> = { amp: '&', nbsp: ' ', quot: '"', lt: '<', gt: '>', agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', egrave: 'è', eacute: 'é', ecirc: 'ê', igrave: 'ì', iacute: 'í', ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ugrave: 'ù', uacute: 'ú', yacute: 'ý', ccedil: 'ç', ntilde: 'ñ', Agrave: 'À', Eacute: 'É', Ocirc: 'Ô' }
const decodeEntities = (t: string): string =>
  t.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&([A-Za-z]+);/g, (m, n) => NAMED[n] ?? m)
const htmlText = (h: string): string => decodeEntities(h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()

/** 일정 탭 호텔 행의 원문 칸(star·address·설명) — 기존 파서(parseKyowontourScheduleRow :307)는 이름만 읽어 이 칸들을 버렸다 */
type RawHotelRow = { day: number; step: number; name: string; star: number | null; address: string; text: string }
function readHotelRawRows(detail: unknown): RawHotelRow[] {
  const d = detail != null && typeof detail === 'object' ? (detail as Record<string, unknown>) : null
  const list = d?.schedule
  if (!Array.isArray(list)) return []
  const out: RawHotelRow[] = []
  for (const r of list) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    if (String(o.type ?? '').trim() !== '호텔') continue
    const day = Number(o.day)
    const name = nz(o.nameKo ?? o.name)
    if (!Number.isInteger(day) || !name) continue
    const star = Number(o.star)
    out.push({
      day,
      step: Math.max(0, Math.floor(Number(o.step ?? 0))),
      name,
      star: Number.isInteger(star) && star >= 1 && star <= 5 ? star : null,
      address: decodeEntities(nz(o.address)).replace(/\s+/g, ' ').trim(),
      text: [o.nameKo, o.descriptionShort, o.description, o.contentRemark].map(nz).join(' '),
    })
  }
  return out.sort((a, b) => (a.day !== b.day ? a.day - b.day : a.step - b.step))
}
const gradeOf = (h: RawHotelRow): string | null => (h.star != null ? `${h.star}성` : /([1-5])\s*성급?/.exec(h.text)?.[1] ? `${/([1-5])\s*성급?/.exec(h.text)![1]}성` : null)
const uniq = (xs: string[]): string[] => [...new Set(xs)]

/** 상세 HTML 가격표 '성인(만 12세 이상) … 아동(만 12세 미만) … 유아(24개월 미만)' — 나이 기준 글자만(금액은 가격 단계 소관) */
function childAgeBasisGot(html: string | null | undefined): Got<string> {
  if (html == null) return notStored(HTML)
  const t = htmlText(html)
  const parts: string[] = []
  for (const [label, re] of [['성인', /성인\s*\(([^)]{2,20})\)/], ['아동', /아동\s*\(([^)]{2,20})\)/], ['유아', /유아\s*\(([^)]{2,20})\)/]] as const) {
    const m = re.exec(t)
    if (m) parts.push(`${label} ${m[1]!.trim()}`)
  }
  return parts.length > 0 ? val(parts.join(' / '), at(HTML, '가격표 성인·아동·유아 나이')) : why('NOT_IN_RAW', undefined, at(HTML, '가격표 성인·아동·유아 나이'))
}

export function parseKyowontourContent(tabs: KyowonRawTabs): Parse2Content {
  const core = tabs.core != null ? parseKyowontourCoreTabDetail(tabs.core) : null
  const sched = tabs.schedule != null ? parseKyowontourScheduleTabDetail(tabs.schedule) : null
  const resv = tabs.reservation != null ? parseKyowontourReservationTabDetail(tabs.reservation) : null
  const optShop = tabs.optShop != null ? parseKyowontourOptShopTabDetail(tabs.optShop) : null

  const html = typeof tabs.detailHtml === 'string' && tabs.detailHtml.length > 0 ? tabs.detailHtml : null
  const hotelRaw = tabs.schedule != null ? readHotelRawRows(tabs.schedule) : []

  /* 일차: 식사 = scheduleMeal, 호텔 = type '호텔' 행(이름·등급·주소), 자유일·머무는 도시 */
  const days: Parse2ContentDay[] = []
  if (sched) {
    const dayNos = [...new Set([...sched.rows.map((r) => r.day), ...sched.meals.map((m) => m.day)])].sort((a, b) => a - b)
    for (const day of dayNos) {
      const meal = sched.meals.find((m) => m.day === day)
      const dayRows = sched.rows.filter((r) => r.day === day)
      const hotelRows = dayRows.filter((r) => r.type === '호텔').map((r) => nz(r.nameKo)).filter(Boolean)
      const hRaw = hotelRaw.filter((h) => h.day === day)
      const noHotel = (detail: string): Got<string> => why('NOT_IN_RAW', detail, at(TAB2, `schedule[day=${day}]`))
      const grades = uniq(hRaw.map(gradeOf).filter((g): g is string => !!g))
      const addrs = uniq(hRaw.map((h) => h.address).filter(Boolean))
      // 자유일: 일정 행 이름(제목·경로·본문 대용)과 관광지 이름에서 detectFreeDay (lib/parse2/common/free-day.ts:detectFreeDay)
      const body = dayRows.map((r) => nz(r.nameKo)).join('\n')
      days.push({
        day,
        breakfast: mealGot(meal?.breakfast, at(TAB2, `scheduleMeal[day=${day}].breakfast`)),
        lunch: mealGot(meal?.lunch, at(TAB2, `scheduleMeal[day=${day}].lunch`)),
        dinner: mealGot(meal?.dinner, at(TAB2, `scheduleMeal[day=${day}].dinner`)),
        hotelName: hotelRows.length > 0 ? val(hotelRows.join(' / '), at(TAB2, `schedule[day=${day},type=호텔].nameKo`)) : why('NOT_IN_RAW', undefined, at(TAB2, `schedule[day=${day}]`)),
        hotelGrade: hRaw.length === 0 ? noHotel('그날 호텔 행 없음') : grades.length > 0 ? val(grades.join(' / '), at(TAB2, `schedule[day=${day},type=호텔].star`)) : noHotel('호텔 행에 star·성급 표기 없음'),
        hotelAddress: hRaw.length === 0 ? noHotel('그날 호텔 행 없음') : addrs.length > 0 ? val(addrs.join(' / '), at(TAB2, `schedule[day=${day},type=호텔].address`)) : noHotel('호텔 행에 address 칸 없음'),
        freeDay: detectFreeDay({ route: body, body, spots: dayRows.filter((r) => r.type === '관광지').map((r) => nz(r.nameKo)) }),
        stay: deriveKyowontourDayStay(dayRows.map((r) => ({ day: r.day, step: r.step, type: r.type, nameKo: r.nameKo, address: hRaw.find((h) => h.step === r.step && r.type === '호텔')?.address ?? null })), day),
      })
    }
  }

  // ── 상세 HTML 예약현황: 최소 출발 인원·현재 예약 인원·남은 좌석 (lib/kyowontour-register-api-detail.ts:103 parseKyowontourRemainingSeatsFromDetailHtml 호출) ──
  const seats = html ? parseKyowontourRemainingSeatsFromDetailHtml(html) : null
  const minDepGot: Got<string> = !seats ? notStored(HTML) : seats.minimumDepartureCount != null ? val(`최소 ${seats.minimumDepartureCount}명`, at(HTML, '예약현황 최소 출발인원')) : why('NOT_IN_RAW', undefined, at(HTML, '예약현황 최소 출발인원'))
  const bookedGot: Got<number> = !seats ? notStored(HTML) : seats.currentBookedCount != null ? val(seats.currentBookedCount, at(HTML, '예약현황 예약 N명')) : why('NOT_IN_RAW', undefined, at(HTML, '예약현황 예약 N명'))
  const seatsGot: Got<number> = !seats ? notStored(HTML) : seats.remainingSeatsCount != null ? val(seats.remainingSeatsCount, at(HTML, '예약현황 남은 좌석')) : why('NOT_IN_RAW', '남은 좌석 문구 없음(마감 상품)', at(HTML, '예약현황 남은 좌석'))

  // ── 호텔 요약: 호텔 행 이름을 일차 순서대로 모아 기존과 같은 함수로 합친다(kyowontour-register-schedule-collect.ts:48-53 buildHotelText 와 같은 호출) ──
  const hotelNamesAll = sched ? sched.rows.filter((r) => r.type === '호텔').map((r) => r.nameKo.replace(/^[\s▶■◎●]+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean) : []
  const hotelSummaryText = registerScheduleHotelTextFromFactHotels(hotelNamesAll)
  const hotelSummaryGot: Got<string> = !sched ? notStored(TAB2) : hotelSummaryText ? val(hotelSummaryText, at(TAB2, 'schedule[type=호텔].nameKo')) : why('NOT_IN_RAW', '일정에 호텔 행 없음', TAB2)

  // ── 선택관광 안내문: 탭 1 불포함 항목 '선택관광 비용' 의 비고(core.excludedItems 는 "태그 비고" 로 합쳐 있음) → 없으면 선택관광 설명 끝 '※ 선택관광은 …' 문장 ──
  const optItem = [...(core?.excludedItems ?? []), ...(core?.includedItems ?? [])].find((x) => /^선택관광\s*비용/.test(x))
  const optRemark = optItem ? optItem.replace(/^선택관광\s*비용\s*/, '').trim() : ''
  const optTail = (optShop?.optionalTours ?? []).map((o) => /※\s*선택관광[^\n\r]*/.exec(o.description ?? '')?.[0]?.trim()).find(Boolean)
  const optionalNoticeGot: Got<string> = !core && !optShop ? notStored(TAB1) : optRemark ? val(optRemark, at(TAB1, 'evtType[포함/불포함].etc4[선택관광 비용].remark')) : optTail ? val(optTail, at(TAB7, 'etcTour[].description')) : why('NOT_IN_RAW', '선택관광 안내 비고 없음', TAB1)

  // ── 쇼핑 안내문: 쇼핑 행의 환불·취소 안내(같은 글은 한 번만) ──
  const refunds = uniq((optShop?.shoppingItems ?? []).map((x) => nz(x.refundable)).filter(Boolean))
  const shoppingNoticeGot: Got<string> = !optShop ? notStored(TAB7) : refunds.length > 0 ? val(refunds.join(' / '), at(TAB7, 'shopping_list[].cancel')) : why('NOT_IN_RAW', '쇼핑 행 없음 또는 환불 안내 없음', TAB7)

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
      highlight: core ? (core.corePoints.length > 0 ? val(kyowonKeyPointsText(core.corePoints), at(TAB1, 'point[].nameKo+descriptionShort')) : why('NOT_IN_RAW', undefined, TAB1)) : notStored(TAB1),
      meeting: sched ? (sched.meetingText ? val(sched.meetingText, at(TAB2, 'meeting')) : why('NOT_IN_RAW', undefined, at(TAB2, 'meeting'))) : notStored(TAB2),
      optionalNotice: optionalNoticeGot,
      shoppingNotice: shoppingNoticeGot,
      hotelSummary: hotelSummaryGot,
      minimumDeparture: minDepGot,
      guideLeader: notReadYet(TAB1),
      reservationNotice: resv ? (resv.beforeTourInfo ? val(resv.beforeTourInfo, at(TAB3, 'reservation.beforeTourInfo')) : why('NOT_IN_RAW', undefined, at(TAB3, 'reservation.beforeTourInfo'))) : notStored(TAB3),
      childAgeBasis: childAgeBasisGot(html),
      currentBooked: bookedGot,
      remainingSeats: seatsGot,
    },
  }
}
