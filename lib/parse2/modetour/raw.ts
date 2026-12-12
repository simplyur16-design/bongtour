/**
 * parse2 모두투어 — 1회성 원문 수집 러너(lib/parse2/recollect/run-1207-modetour-content.ts)가 저장한 원문 묶음(사진 제거본)을
 * 새 파서 입력(parse.ts ModetourStoredRow · content.ts ModetourContentRow)으로 옮긴다. 공급사·DB 요청 없음, 추정 없음.
 *
 * 옛 저장 경로와 다른 점(원문에 있는데 옛 저장분에 없던 칸):
 * - 일차 방문지의 도시: 원문 관광 카드 cityName 을 장소 줄 city 로 넘긴다(옛 저장 lib/upsert-itinerary-days-modetour.ts:68 은 도시를 비움).
 * - 그날 숙박 도시: 원문 listHotelPlace 의 cityName(예정 호텔 후보들의 도시)이 하나로 모이면 그 도시.
 * - 일차 호텔: 원문 listHotelPlace 의 호텔 이름(후보)을 읽는다(옛 저장은 scheduleHotel 안내문만, lib/register-facts/modetour-register-fact-mappers.ts:206-207).
 * - 1인실 추가요금: 원문 detail.addFareSingleRoom(원). 옛 코드 lib/modetour-register-api-detail.ts:198 은
 *   singleRoomCharge·singleRoomAmount·roomChargeAmount 만 읽어(원문에 없는 키) 금액을 비웠다.
 * - 식사: 원문 listMealPlace(SSCML1·2·3) itiSummaryDes 칸 그대로(빈 칸은 빈 채로).
 * 포함·불포함·선택관광·쇼핑·유의사항·항공은 옛 추출 함수(같은 원문 칸 규칙) 그대로 쓴다.
 */
import { formatModetourHighlightPointsFromKeyPointInfo } from '@/lib/extract-highlight-modetour'
import {
  extractModetourIncludedExcludedFromDetailInfo,
  extractModetourMustKnowFromKeyPointInfo,
  extractModetourOptionalToursFromApiList,
  extractModetourShoppingStopsFromApiList,
  modetourHtmlNoteToPlainText,
  type ModetourOptionalTourApiRow,
  type ModetourShoppingApiRow,
} from '@/lib/modetour-register-api-detail'
import { buildModetourFlightStructuredFromRoutes, type ModetourFlightRouteItem } from '@/lib/register-facts/modetour-register-fact-mappers'
import { isKoreaOrigin } from '@/lib/parse2/common/places'
import type { StoredScheduleDay, StoredItineraryDay, StoredFlightStructured } from '@/lib/parse2/common/stored'
import type { ModetourStoredRow } from './parse'
import type { ModetourContentRow } from './content'

type Rec = Record<string, unknown>
/** 저장 일정 형식 + 원문 호텔 주소·등급(내용 파서 입력용, 저장 칸 아님) */
export type ModetourRawScheduleDay = StoredScheduleDay & { hotelAddress?: string | null; hotelRating?: string[] | null }
export type ModetourRawAction = {
  itiSeq?: number | null
  itiServiceCode?: string | null
  itiServiceName?: string | null
  itiPlaceName?: string | null
  itiSummaryDes?: string | null
  serviceWITHSummary?: string | null
  serviceExplaination?: string | null
  cityName?: string | null
  countryName?: string | null
  address?: string | null
  rating?: string | null
}
export type ModetourRawDay = {
  first?: number | null
  placeHeader?: string[] | string | null
  scheduleHotel?: string | null
  ortherActions?: ModetourRawAction[] | null
  listMealPlace?: ModetourRawAction[] | null
  listHotelPlace?: ModetourRawAction[] | null
}
export type ModetourRawBundle = {
  originUrl?: string | null
  detail?: Rec | null
  schedule?: { result?: { scheduleItemList?: ModetourRawDay[] | null } | null } | null
  packageInfo?: Rec | null
  keyPoint?: Rec | null
  optionalTours?: ModetourOptionalTourApiRow[] | null
  shopping?: ModetourShoppingApiRow[] | null
  flightRoutes?: ModetourFlightRouteItem[] | null
}

const nz = (s: unknown): string => (typeof s === 'string' ? s.replace(/\r/g, '').trim() : '')
const plain = (s: unknown): string => nz(modetourHtmlNoteToPlainText(nz(s)) ?? '')
/** 원문 관광 카드 이름이 식사 줄('중식 : 스비치코바')이면 방문지가 아니다 — 이 줄의 cityName 은 그날 도시와 다를 수 있다 */
const MEAL_NAME_RE = /^(?:조식|중식|석식|식사)\s*[:：]/u
const MOVE_LINE_RE = /(?:으로|로)\s*이동/u
/** 장소명 뒤 관람 방식 꼬리표('모차르트 생가 [외관]', '국회의사당 [조망]') — 장소명·사진 키워드에서 뗀다(원문 줄 text 에는 남김) */
export const MODETOUR_VIEW_NOTE_RE = /\s*\[(?:외관|내부|조망|차창|내부\s*관람|외관\s*관람|입장|하차|관람|차창\s*관광)\]\s*/gu
export const modetourCleanPlaceName = (name: string): string => name.replace(MODETOUR_VIEW_NOTE_RE, ' ').replace(/\s+/g, ' ').trim() || name.trim()

function actionLine(a: ModetourRawAction): string {
  return nz(a.serviceWITHSummary) || nz(a.serviceExplaination) || nz(a.itiSummaryDes)
}

/** 일차 원문 → 저장 일정 형식(supplierOriginal.items 는 원문 순서, 라벨=원문 서비스 이름) */
export function modetourRawDays(raw: ModetourRawBundle): {
  sch: ModetourRawScheduleDay[]
  idays: StoredItineraryDay[]
  hotelCities: Record<number, string[]>
  /** 일차별 원문 숙박 후보(listHotelPlace)의 도시·나라 — parse.ts 그날 머무는 도시 보조 */
  stayHotels: Record<number, Array<{ city: string | null; country: string | null }>>
} {
  const list = raw.schedule?.result?.scheduleItemList ?? []
  const stayHotels: Record<number, Array<{ city: string | null; country: string | null }>> = {}
  const sch: ModetourRawScheduleDay[] = []
  const idays: StoredItineraryDay[] = []
  const hotelCities: Record<number, string[]> = {}
  for (const d of list) {
    const day = Number(d.first ?? 0)
    if (!Number.isFinite(day) || day <= 0) continue
    const header = (Array.isArray(d.placeHeader) ? d.placeHeader : d.placeHeader ? [d.placeHeader] : []).map((x) => nz(x)).filter(Boolean)
    const items: NonNullable<NonNullable<StoredScheduleDay['supplierOriginal']>['items']> = []
    const lines: string[] = []
    for (const a of d.ortherActions ?? []) {
      const code = nz(a.itiServiceCode).toUpperCase()
      const name = nz(a.itiPlaceName)
      const line = actionLine(a)
      const label = nz(a.itiServiceName) || null
      // 안내 카드(유의·안내사항)·선택관광·쇼핑 카드는 방문지가 아니다(옛 규칙 lib/register-facts/modetour-register-fact-mappers.ts:233-238)
      // 셀럽 카드(SSCSEL)는 이 원문에서 식사 메뉴 메모('현지식-토반야끼'), 현지 미팅정보(SSCLIF)는 미팅 안내 — 방문지 아님
      if (code === 'SSCINF' || code === 'SSCSTK' || code === 'SSCSHP' || code === 'SSCSEL' || (code === 'SSCLIF' && name)) continue
      // 방문지 카드: 관광(콘텐츠)·관광(외부관람)·추천명소 소개(자유일 추천 명소 — 옛 규칙도 장소로 담음, mappers.ts:248-252)
      if ((code === 'SSCSPT' || code === 'SSCSPO' || code === 'SSCRDT') && name && !MEAL_NAME_RE.test(name)) {
        const city = nz(a.cityName)
        const clean = modetourCleanPlaceName(name)
        const note = clean !== name ? (name.match(/\[[^\]]+\]/gu) ?? []).join(' ') : ''
        items.push({ name: clean, text: [note, nz(a.itiSummaryDes)].filter(Boolean).join(' ') || null, label, ...(city && !isKoreaOrigin(city) ? { city } : {}) })
        lines.push(name)
        continue
      }
      // 이름 없는 줄(기타단문·관광 설명 줄)·자유일정 안내: 방문지가 아닌 원문 줄 — 이동 줄 판정·자유일 판정에 쓴다
      const t = name && code === 'SSCFRS' ? name : line
      if (!t) continue
      if (MEAL_NAME_RE.test(t)) continue
      items.push({ name: null, text: t.replace(/^▶\s*/u, '').trim(), label: MOVE_LINE_RE.test(t) ? '이동' : label })
      lines.push(t)
    }
    const meal = (c: string): string | null => {
      const m = (d.listMealPlace ?? []).find((x) => nz(x.itiServiceCode).toUpperCase() === c)
      return m ? nz(m.itiSummaryDes) || null : null
    }
    const hotels = [...new Set((d.listHotelPlace ?? []).map((h) => nz(h.itiPlaceName)).filter(Boolean))]
    // 후보 호텔별 원문 주소·등급(이름 중복은 처음 것 하나) — 호텔 이름 순서와 맞춘다
    const hotelRows = hotels.map((n) => (d.listHotelPlace ?? []).find((h) => nz(h.itiPlaceName) === n)!)
    const hotelAddress = [...new Set(hotelRows.map((h) => nz(h.address)).filter(Boolean))].join(' / ') || null
    const hotelRating = hotelRows.map((h) => nz(h.rating))
    const hc = [...new Set((d.listHotelPlace ?? []).map((h) => nz(h.cityName)).filter(Boolean))]
    if (hc.length) hotelCities[day] = hc
    const hs = (d.listHotelPlace ?? []).map((h) => ({ city: nz(h.cityName) || null, country: nz(h.countryName) || null })).filter((h) => h.city || h.country)
    if (hs.length) stayHotels[day] = hs
    const notice = nz(d.scheduleHotel)
    const hotelText = hotels.length ? `${hotels.join(' / ')}${/예정\s*호텔/u.test(notice) ? ' (출발 전 확정)' : ''}` : /기내\s*박/u.test(notice) ? '기내박' : notice || null
    sch.push({
      day,
      title: header.join(' - ') || null,
      // 일차 본문은 이 단계에서 원문 줄을 그대로 둔다(우리 글로 다시 쓰는 일정 설명은 다음 단계)
      description: lines.join('\n') || null,
      routeText: header.join(' - ') || null,
      hotelText,
      breakfastText: meal('SSCML1'),
      lunchText: meal('SSCML2'),
      dinnerText: meal('SSCML3'),
      hotelAddress,
      hotelRating,
      supplierOriginal: { items, hotelText: notice || null, breakfastText: meal('SSCML1'), lunchText: meal('SSCML2'), dinnerText: meal('SSCML3') },
    })
    idays.push({ day, summary: lines.join(' / ') || null, city: null, hotel: hotelText })
  }
  return { sch: sch.sort((a, b) => a.day - b.day), idays: idays.sort((a, b) => a.day - b.day), hotelCities, stayHotels }
}

export function modetourRawToStoredRow(raw: ModetourRawBundle, base: { code: string; countryKey?: string | null; travelScope?: string | null }): ModetourStoredRow {
  const det = raw.detail ?? {}
  const { sch, idays, stayHotels } = modetourRawDays(raw)
  const fs = buildModetourFlightStructuredFromRoutes(raw.flightRoutes ?? []) as unknown as StoredFlightStructured
  return {
    code: base.code,
    title: nz(det.productName),
    duration: nz(det.travelPeriod) || null,
    airline: nz(det.transportName) || null,
    countryKey: base.countryKey ?? null,
    travelScope: base.travelScope ?? null,
    originUrl: raw.originUrl ?? null,
    sch,
    idays,
    deps: [],
    ss: { airlineName: nz(det.transportName) || null, flightStructured: fs ?? null },
    stayHotels,
  }
}

export function modetourRawToContentRow(raw: ModetourRawBundle, code: string): ModetourContentRow {
  const det = raw.detail ?? {}
  const kp = raw.keyPoint ?? {}
  const { sch } = modetourRawDays(raw)
  const ie = extractModetourIncludedExcludedFromDetailInfo(det)
  const single = Number(det.addFareSingleRoom)
  const singleOk = Number.isFinite(single) && single > 0
  const leader = [nz(det.leaderAccompany) ? `인솔자 동행 ${nz(det.leaderAccompany)}` : '', nz(kp.leaderStatus) ? `인솔자 ${nz(kp.leaderStatus)}` : '', nz(kp.leaderGuildStatus) ? `가이드 ${nz(kp.leaderGuildStatus)}` : '']
    .filter(Boolean)
    .join(' · ')
  const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => nz(x)).filter(Boolean) : [])
  const meeting = [plain(det.meetingPlace2), nz(det.meetingTime) ? `미팅 시각 ${nz(det.meetingTime)}` : ''].filter(Boolean).join('\n')
  const shopTimes = Number(det.shoppingTimes)
  return {
    code,
    inc: ie.includedItems.join('\n'),
    exc: ie.excludedItems.join('\n'),
    hasopt: nz(det.optionalTourOrNot) ? nz(det.optionalTourOrNot) === 'Y' : null,
    optstruct: JSON.stringify(extractModetourOptionalToursFromApiList(raw.optionalTours ?? [])),
    shopcount: Number.isFinite(shopTimes) ? shopTimes : null,
    hotelsumraw: asList(kp.hotels).join('\n') || null,
    // 상품 핵심 포인트: 옛 등록과 같은 keyPoint(specialBenefits·sightseeings·hotels, lib/extract-highlight-modetour.ts:100) — 없을 때만 travelRecommendNote
    hlraw: formatModetourHighlightPointsFromKeyPointInfo(kp as Record<string, unknown>) || plain(det.travelRecommendNote) || null,
    mindepcnt: typeof det.minimumDepartureNumberOfPeople === 'number' ? det.minimumDepartureNumberOfPeople : null,
    guidetype: leader || null,
    resvnotice: plain(det.noticeNote) || null,
    idays2: sch.map((d) => ({
      day: d.day,
      hotel: d.hotelText ?? null,
      b: d.breakfastText ?? null,
      l: d.lunchText ?? null,
      d: d.dinnerText ?? null,
      hotelAddress: d.hotelAddress ?? null,
      hotelRating: d.hotelRating ?? null,
    })),
    ss: {
      ...(singleOk ? { singleRoomSurchargeAmount: single, singleRoomSurchargeCurrency: 'KRW', singleRoomSurchargeRaw: `addFareSingleRoom ${single}원` } : {}),
      mustKnowItems: extractModetourMustKnowFromKeyPointInfo(kp),
      meetingInfoRaw: meeting || null,
      shoppingNoticeRaw: plain(det.shoppingNote) || null,
      shoppingVisitCount: Number.isFinite(shopTimes) ? shopTimes : null,
      shoppingStops: extractModetourShoppingStopsFromApiList(raw.shopping ?? []),
      hasOptionalTour: nz(det.optionalTourOrNot) ? nz(det.optionalTourOrNot) === 'Y' : null,
    },
  }
}

/** 원문 가이드 경비(현지 필수 경비) — 원문 통화 그대로 */
export function modetourRawGuideFee(raw: ModetourRawBundle): { amount: number; currency: string } | null {
  const det = raw.detail ?? {}
  const a = Number(det.localRequiredExpense)
  if (nz(det.localRequiredExpenseOrNot) !== 'Y' || !Number.isFinite(a) || a <= 0) return null
  return { amount: a, currency: nz(det.localRequiredExpenseCall) }
}
