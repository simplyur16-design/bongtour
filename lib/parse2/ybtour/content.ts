/**
 * parse2 노랑풍선 내용 칸 — 저장분(DB 컬럼·ItineraryDay·rawMeta.structuredSignals)만 읽는다. 공급사·DB 요청 없음.
 * 칸 목록과 기존 저장 위치(file:line)는 docs/parse2-ybtour-field-list-1207.md.
 * 하나투어 내용 파서(lib/parse2/hanatour/content.ts)와 같은 출력 규격(lib/parse2/common/content.ts)이다.
 * 노랑풍선 고유: 선택관광 행은 tourName·adultPrice·priceText(통화 문구 포함), 호텔은 '미정' 안내문이 칸에 들어가며,
 * 1인실 금액은 '55만원' 같은 만원 단위 문구도 읽는다(옛 코드 lib/ybtour-register-api-detail.ts:332 은 '55,000원'·4자리 이상 숫자만 읽었다).
 */
import { readOptionalTourPriceFromPriceField, readOptionalTourPriceFromRow } from '@/lib/parse2/common/option-price-text'
import {
  BARE_MEAL_LABEL_RE,
  isSingleRoomSurchargeLine,
  type Parse2Content,
  type Parse2ContentDay,
  type Parse2OptionalTour,
  type Parse2SingleRoom,
} from '../common/content'
import { HOTEL_UNDECIDED_NOTICE_RE } from '../common/stored'
import { type Got, type RawRef, val, why } from '../common/spec'
import { ybtourRawDays, ybtourRawMeeting, ybtourRawNotices, type YbtourRawBundle } from './content-raw'

export type YbtourContentDayRow = {
  day: number
  hotel?: string | null
  accommodation?: string | null
  b?: string | null
  l?: string | null
  d?: string | null
  mealSum?: string | null
  meals?: string | null
}

export type YbtourContentRow = {
  code: string
  inc?: string | null
  exc?: string | null
  hasopt?: boolean | null
  optstruct?: string | null
  optsum?: string | null
  shopcount?: number | null
  shopvisit?: number | null
  shopitems?: string | null
  hotelsumraw?: string | null
  hlraw?: string | null
  mindepcnt?: number | null
  mindeptext?: string | null
  guidetype?: string | null
  leadertype?: string | null
  resvnotice?: string | null
  idays2?: YbtourContentDayRow[] | null
  ss?: Record<string, unknown> | null
  /** 1207 수집 러너가 저장한 상세 원문(사진 제거본) — 있으면 일차 식사·호텔과 미팅·최소 인원·인솔자·예약 안내·아동 기준은 원문에서 읽는다 */
  raw?: YbtourRawBundle | null
}

const nz = (s: unknown): string => (typeof s === 'string' ? s.trim() : '')
const lines = (s: unknown): string[] =>
  nz(s)
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean)

function mealSlot(text: string | null | undefined, dayHasMealCards: boolean, S: RawRef, label: string): Got<string> {
  const t = nz(text)
  if (!t) return why('NOT_IN_RAW', dayHasMealCards ? `${label} 칸이 원문 일차 식사(foodB/foodL/foodD)에 비어 있음` : '이 일차에 식사 칸 없음', S)
  if (BARE_MEAL_LABEL_RE.test(t)) return why('RAW_NOT_STORED', `저장값이 '${t}' 이름뿐 — 원문 foodB/L/D 내용이 저장되지 않음(lib/ybtour-register-api-detail.ts:230-233)`, S)
  return val(t, S)
}

/** 숙소 칸에 들어온 문구가 호텔명인지: 미정 안내문·숙박 없음은 호텔명이 아니다 */
const HOTEL_UNDECIDED_RE = HOTEL_UNDECIDED_NOTICE_RE
const HOTEL_NONE_RE = /^(?:숙박\s*없음|숙박\s*안\s*함|기내|귀국|-)/u

function daysToContent(row: YbtourContentRow): Parse2ContentDay[] {
  return (row.idays2 ?? [])
    .slice()
    .sort((a, b) => a.day - b.day)
    .map((d) => {
      const S: RawRef = { raw: 'db:ItineraryDay', path: `day${d.day}` }
      const hasCards = !!(nz(d.mealSum) || nz(d.meals) || nz(d.b) || nz(d.l) || nz(d.d))
      const name = nz(d.hotel) || nz(d.accommodation)
      const undecided = !!name && HOTEL_UNDECIDED_RE.test(name)
      const none = !!name && HOTEL_NONE_RE.test(name)
      const grade = name.match(/(\d(?:\.\d)?)\s*성급?|(\d(?:\.\d)?)\s*star/i)
      const noName = (why0: string) => why<string>('NOT_IN_RAW', why0, S)
      return {
        day: d.day,
        breakfast: mealSlot(d.b, hasCards, S, '조식'),
        lunch: mealSlot(d.l, hasCards, S, '중식'),
        dinner: mealSlot(d.d, hasCards, S, '석식'),
        hotelName: !name
          ? noName('원문 일차 숙소(accommNm·accommNote)가 비어 있음')
          : undecided
            ? noName(`호텔 미확정 안내문만 있음('${name.slice(0, 40)}…') — 옛 코드는 이 안내문을 호텔 칸에 저장(lib/ybtour-register-api-detail.ts:230-233)`)
            : val(name, S),
        hotelGrade: !name || undecided
          ? noName('호텔명 없음')
          : none
            ? noName(`숙박 없음 표기(${name})`)
            : grade
              ? val(`${grade[1] ?? grade[2]}성`, S)
              : why('NOT_IN_RAW', '호텔명에 성급 표기 없음(원문 schedule 일차 행은 accommNm·accommNote 두 칸뿐, lib/ybtour-register-api-detail.ts:43-50)', S),
        hotelAddress: !name || undecided || none ? noName('호텔 없음') : why('NOT_IN_RAW', '원문 schedule 일차 행에 주소 칸 없음(lib/ybtour-register-api-detail.ts:43-50)', S),
      }
    })
}

/** '55만원'·'1,200,000원'·'500,000원' → 원 단위 숫자 (만원 단위 문구 지원) */
export function readKrwAmountFromText(line: string): number | null {
  const man = line.match(/(\d[\d,]*(?:\.\d+)?)\s*만\s*원?/u)
  if (man) {
    const n = Number(man[1]!.replace(/,/g, '')) * 10000
    return Number.isFinite(n) ? Math.round(n) : null
  }
  const won = line.match(/(\d{1,3}(?:,\d{3})+|\d{4,})\s*원/u)
  return won ? Number(won[1]!.replace(/,/g, '')) : null
}

function singleRoom(row: YbtourContentRow, inc: string[], exc: string[]): Parse2SingleRoom {
  const ss = row.ss ?? {}
  const raw = nz(ss.singleRoomSurchargeRaw)
  const amount = typeof ss.singleRoomSurchargeAmount === 'number' ? (ss.singleRoomSurchargeAmount as number) : null
  const cur = nz(ss.singleRoomSurchargeCurrency)
  const S: RawRef = { raw: 'db:rawMeta.structuredSignals.singleRoomSurchargeRaw' }
  const excLine = exc.find(isSingleRoomSurchargeLine) ?? null
  const wrong = inc.filter(isSingleRoomSurchargeLine).length
  let surcharge: Parse2SingleRoom['surcharge']
  if (raw && amount != null) {
    const digits = [...raw.matchAll(/(\d[\d,]*)/g)].map((m) => Number(m[1]!.replace(/,/g, '')))
    if (!digits.includes(amount) && readKrwAmountFromText(raw) !== amount) surcharge = why('RAW_HAS_VALUE_PARSED_EMPTY', `저장 금액 ${amount} ≠ 원문 줄 '${raw}'`, S)
    else surcharge = val({ amount, currency: cur || 'KRW', raw }, S)
  } else if (raw) {
    // 저장 금액이 비어 있어도 원문 줄에서 읽는다('55만원' — 옛 코드 :331 은 '만원' 단위를 못 읽어 금액을 비움)
    const a = readKrwAmountFromText(raw)
    surcharge = a != null ? val({ amount: a, currency: 'KRW', raw }, { ...S, path: '원문 줄에서 읽음(저장 금액 비어 있음)' }) : why('AMBIGUOUS_IN_RAW', `금액 없이 안내만: '${raw}'`, S)
  } else if (excLine) {
    const a = readKrwAmountFromText(excLine)
    const SX: RawRef = { raw: 'db:Product.excludedText' }
    surcharge = a != null ? val({ amount: a, currency: 'KRW', raw: excLine }, SX) : why('AMBIGUOUS_IN_RAW', `불포함 줄만 있음: '${excLine}'`, SX)
  } else surcharge = why('NOT_IN_RAW', '원문에 1인실 안내 없음', S)
  return { surcharge, inExcluded: !!excLine || !!raw, includedWrongLines: wrong }
}

type OptRow = {
  tourName?: string
  name?: string
  currency?: string | null
  adultPrice?: number | null
  childPrice?: number | null
  priceText?: string | null
  raw?: string | null
  descriptionText?: string | null
  durationText?: string | null
}

/** 선택관광 요금 문구의 통화: 'AUD $70'·'USD 50'·'€30'·'1,000엔'·'¥200' — 문구에 적힌 통화만(적히지 않으면 null) */
export function readCurrencyFromPriceText(t: string | null | undefined): string | null {
  const s = nz(t)
  if (!s) return null
  const code = s.match(/\b(USD|AUD|NZD|CAD|EUR|GBP|JPY|CNY|RMB|THB|VND|SGD|HKD|TWD|CHF|PHP|IDR|MYR)\b/i)?.[1]
  if (code) return code.toUpperCase() === 'RMB' ? 'CNY' : code.toUpperCase()
  if (/€|유로/u.test(s)) return 'EUR'
  if (/엔|¥/u.test(s)) return 'JPY'
  if (/위안|元/u.test(s)) return 'CNY'
  if (/달러|\$/u.test(s)) return null // '$' 만 있으면 달러 종류를 정할 수 없다
  return null
}

function optionalTours(row: YbtourContentRow): Parse2Content['optionalTours'] {
  const S: RawRef = { raw: 'db:Product.optionalToursStructured' }
  let rows: OptRow[] = []
  try {
    rows = row.optstruct ? (JSON.parse(row.optstruct) as OptRow[]) : []
  } catch {
    rows = []
  }
  const ssHas = row.ss?.hasOptionalTour
  if (rows.length === 0) return { count: why<number>('NOT_IN_RAW', ssHas === false || row.hasopt === false ? '선택관광 없음(hasOptionalTour=false)' : '선택관광 행 없음', S), rows: [] }
  const out: Parse2OptionalTour[] = rows.map((r, i) => {
    const R: RawRef = { ...S, path: `row${i}` }
    const name = nz(r.tourName) || nz(r.name)
    const sa = typeof r.adultPrice === 'number' && r.adultPrice > 0 ? r.adultPrice : null
    const sc = typeof r.childPrice === 'number' && r.childPrice > 0 ? r.childPrice : null
    const stored = nz(r.currency)
    const textCur = readCurrencyFromPriceText(r.priceText) ?? readCurrencyFromPriceText(r.raw)
    // 요금 칸 금액 여러 개(12/12 노랑 해양스포츠) — 전부 적힌 그대로, priceText 는 요금 칸 원문 전체
    const multi = readOptionalTourPriceFromPriceField(r.priceText)?.amounts
    const multiCells = multi && multi.length > 1 ? { priceAmounts: multi, priceText: nz(r.priceText) } : {}
    if (sa != null) {
      // 통화: 원문 요금 문구에 적힌 통화가 우선. 저장은 '$' 면 무조건 USD(옛 코드 lib/ybtour-register-api-detail.ts:453-458)라 AUD 등이 USD 로 들어간다
      const cur = textCur ?? stored
      const mismatch = textCur && stored && textCur !== stored
      return {
        name,
        adult: val(sa, R),
        child: sc != null ? val(sc, R) : why('NOT_IN_RAW', '원문 요금 문구에 아동 금액 없음', R),
        currency: cur
          ? val(cur, textCur ? { ...R, path: `row${i}.priceText` } : R)
          : why('AMBIGUOUS_IN_RAW', `통화 문구 없음(옛 코드는 USD 로 가정: lib/ybtour-register-api-detail.ts:453·536)`, R),
        ...multiCells,
        ...(mismatch ? { storedMismatch: `저장 통화 ${stored} ≠ 요금 문구 '${nz(r.priceText)}' (옛 코드 :453-458 은 '$' 만 보고 USD 저장)` } : {}),
      }
    }
    // 저장 금액 칸이 비었어도 요금 문구·설명 글에 금액이 통화와 함께 적혀 있으면 그 글자 그대로 읽는다(옛 저장은 '130유로'·'1인요금 60 EUR' 를 금액 칸에 못 넣음)
    const tp = readOptionalTourPriceFromRow([r.priceText], [r.raw, r.descriptionText])
    if (tp) {
      const RT: RawRef = { ...S, path: `row${i}.${tp.from === 'price' ? 'priceText' : 'raw'}` }
      return {
        name,
        adult: val(tp.amount, RT),
        child: why('NOT_IN_RAW', '원문 요금 문구에 아동 금액 없음', RT),
        currency: tp.currency ? val(tp.currency, RT) : why('AMBIGUOUS_IN_RAW', `요금 문구 '${tp.text}' 로는 통화를 정할 수 없음(달러 기호만 적힘)`, RT),
        priceText: tp.text,
        ...multiCells,
      }
    }
    const d = '금액 원문 없음(요금 문구에 금액 없음)'
    return { name, adult: why('NOT_IN_RAW', d, R), child: why('NOT_IN_RAW', d, R), currency: stored ? val(stored, R) : why('NOT_IN_RAW', d, R) }
  })
  const claimed = typeof row.ss?.optionalTourCount === 'number' ? (row.ss.optionalTourCount as number) : null
  const count: Got<number> =
    claimed != null && claimed !== out.length
      ? why('AMBIGUOUS_IN_RAW', `저장 optionalTourCount ${claimed} ≠ 저장 행 ${out.length}(같은 이름 행은 중복 제거: lib/ybtour-register-api-detail.ts:473)`, S)
      : val(out.length, S)
  return { count, rows: out }
}

function shopping(row: YbtourContentRow): Parse2Content['shopping'] {
  const ss = row.ss ?? {}
  const S: RawRef = { raw: 'db:rawMeta.structuredSignals.shoppingStops' }
  const visit =
    typeof ss.shoppingVisitCount === 'number' ? (ss.shoppingVisitCount as number) : typeof row.shopvisit === 'number' ? row.shopvisit : typeof row.shopcount === 'number' ? row.shopcount : null
  const count: Got<number> = visit != null ? val(visit, { raw: 'db:Product.shoppingVisitCountTotal' }) : why('NOT_IN_RAW', '쇼핑 횟수 칸 없음', S)
  let stops: Array<{ shoppingItem?: string; shoppingPlace?: string; itemType?: string; placeName?: string }> = []
  const st = ss.shoppingStructured as { rows?: typeof stops } | null | undefined
  if (st?.rows?.length) stops = st.rows
  else if (ss.shoppingStops) {
    try {
      const p = typeof ss.shoppingStops === 'string' ? JSON.parse(ss.shoppingStops as string) : ss.shoppingStops
      if (Array.isArray(p)) stops = p as typeof stops
    } catch {
      /* 무시 */
    }
  }
  const items = [...new Set(stops.map((r) => nz(r.shoppingItem) || nz(r.itemType)).filter(Boolean))]
  const places = [...new Set(stops.map((r) => nz(r.shoppingPlace) || nz(r.placeName)).filter(Boolean))]
  const itemsFromCol = nz(row.shopitems)
  if (visit === 0 || (visit == null && ss.hasShopping === false)) return { count, items: why('NOT_IN_RAW', '쇼핑 0회', S), places: why('NOT_IN_RAW', '쇼핑 0회', S) }
  const allItems = items.length ? items : itemsFromCol ? [itemsFromCol] : []
  if (allItems.length === 0 && places.length === 0)
    return {
      count,
      items: why('RAW_NOT_STORED', `쇼핑 ${visit ?? '?'}회인데 품목·장소 행 없음 — 원문 notice.shopInfo 표/optional-tour-detail.shopList 에서 읽도록 한 곳(lib/ybtour-register-api-detail.ts:496-521·553-590)이 저장하지 못함`, S),
      places: why('RAW_NOT_STORED', '품목과 같음', S),
    }
  return {
    count,
    items: allItems.length ? val(allItems, S) : why('NOT_IN_RAW', '행에 품목 없음', S),
    places: places.length ? val(places, S) : why('NOT_IN_RAW', '행에 장소 없음', S),
  }
}

const textGot = (v: unknown, S: RawRef, none: string): Got<string> => (nz(v) ? val(nz(v), S) : why('NOT_IN_RAW', none, S))
const notInTyped = (v: unknown, S: RawRef, key: string): Got<string> =>
  nz(v) ? val(nz(v), S) : why('RAW_NOT_STORED', `원문 ${key} 는 옛 수집 코드가 읽는 papi 타입(lib/ybtour-register-api-detail.ts:43-99)에 없어 저장 칸도 비어 있음`, S)

export function parseYbtourContentFromStored(row: YbtourContentRow): Parse2Content {
  const ss = row.ss ?? {}
  const rawN = row.raw ? ybtourRawNotices(row.raw) : null
  const inc = lines(row.inc)
  const exc = lines(row.exc)
  const SI: RawRef = { raw: 'db:Product.includedText' }
  const SE: RawRef = { raw: 'db:Product.excludedText' }
  const mk = (a: string[], S: RawRef, what: string): Got<string[]> => (a.length ? val(a, S) : why('NOT_IN_RAW', `${what} 없음`, S))
  const mustKnow = Array.isArray(ss.mustKnowItems) ? (ss.mustKnowItems as unknown[]).length : 0
  const meetings = nz(ss.meetingInfoRaw) || nz(ss.meetingPlaceRaw) || nz(ss.meetingNoticeRaw) || nz(ss.meetingFallbackText) || ''
  return {
    days: row.raw?.schedule?.scheduleDetail?.length ? ybtourRawDays(row.raw) : daysToContent(row),
    included: mk(inc, SI, '포함사항'),
    excluded: mk(exc, SE, '불포함사항'),
    singleRoom: singleRoom(row, inc, exc),
    optionalTours: optionalTours(row),
    shopping: shopping(row),
    notices: {
      mustKnow: mustKnow ? val(mustKnow, { raw: 'db:rawMeta.structuredSignals.mustKnowItems' }) : why('NOT_IN_RAW', '꼭 확인 항목 없음'),
      highlight: textGot(row.hlraw, { raw: 'db:Product.highlightPointsRaw' }, '핵심 포인트 없음'),
      meeting: row.raw ? ybtourRawMeeting(row.raw) : meetings
        ? val(meetings, { raw: 'db:rawMeta.structuredSignals.meetingInfoRaw' })
        : why('RAW_NOT_STORED', '저장 meeting*Raw 4칸 모두 비어 있음 — 원문 일정 TM 의 meetAirPlace·meetAirTm·meetAirNote(lib/ybtour-register-api-detail.ts:68-70)는 옛 코드가 타입만 두고 읽지 않음, 원문 확인은 상세 원문 수집 뒤', { raw: 'db:rawMeta.structuredSignals.meetingInfoRaw' }),
      optionalNotice: textGot(ss.optionalTourDisplayNoticeFinal, { raw: 'db:rawMeta.structuredSignals.optionalTourDisplayNoticeFinal' }, '선택관광 안내 없음'),
      shoppingNotice: textGot(ss.shoppingNoticeRaw, { raw: 'db:rawMeta.structuredSignals.shoppingNoticeRaw' }, '쇼핑 안내 없음'),
      hotelSummary: textGot(row.hotelsumraw, { raw: 'db:Product.hotelSummaryRaw' }, '호텔 요약 없음'),
      minimumDeparture: rawN ? rawN.minimumDeparture : notInTyped(
        row.mindeptext || (typeof row.mindepcnt === 'number' ? `최소 ${row.mindepcnt}명` : '') || nz(ss.minimumDepartureText) || (typeof ss.minimumDepartureCount === 'number' ? `최소 ${ss.minimumDepartureCount}명` : ''),
        { raw: 'db:Product.minimumDepartureText' },
        'notice·schedule 의 최소 출발 인원',
      ),
      guideLeader: rawN ? rawN.guideLeader : notInTyped(nz(row.guidetype) || nz(row.leadertype), { raw: 'db:Product.guideTypeRaw' }, '인솔자·가이드 안내'),
      reservationNotice: rawN ? rawN.reservationNotice : notInTyped(row.resvnotice, { raw: 'db:Product.reservationNoticeRaw' }, 'notice.essenInfo·miscInfo 예약 안내'),
      childAgeBasis: rawN ? rawN.childAgeBasis : notInTyped('', { raw: 'db:Product' }, '아동·유아 나이 기준'),
    },
  }
}
