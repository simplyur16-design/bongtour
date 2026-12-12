/**
 * parse2 모두투어 내용 칸 — 저장분(DB 컬럼·Product.schedule 일차·rawMeta.structuredSignals)만 읽는다. 공급사·DB 요청 없음.
 * 칸 목록과 기존 저장 위치(file:line)는 docs/parse2-modetour-field-list-1207.md.
 * 하나투어·노랑풍선 내용 파서와 같은 출력 규격(lib/parse2/common/content.ts)이다.
 * 모두투어 고유: 호텔 칸에 '예정 호텔(출발 전 확정)' 안내가 들어오고(일정 API scheduleHotel 문자열 1칸), 1인실 금액은 '55만원' 같은 만원 단위 문구도 읽는다
 * (옛 코드 lib/modetour-register-api-detail.ts:211 은 '55,000원'·4자리 이상 숫자만 읽는다).
 */
import { readOptionalTourPriceFromRow } from '@/lib/parse2/common/option-price-text'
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

export type ModetourContentDayRow = {
  day: number
  hotel?: string | null
  accommodation?: string | null
  b?: string | null
  l?: string | null
  d?: string | null
  mealSum?: string | null
  meals?: string | null
  /** 원문 listHotelPlace.address (후보 호텔 순서, ' / ' 로 이음) — 원문 입력기(raw.ts)만 채운다 */
  hotelAddress?: string | null
  /** 원문 listHotelPlace.rating('★★★★', 후보 호텔 순서) — 원문 입력기(raw.ts)만 채운다 */
  hotelRating?: string[] | null
}

export type ModetourContentRow = {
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
  idays2?: ModetourContentDayRow[] | null
  ss?: Record<string, unknown> | null
}

const nz = (s: unknown): string => (typeof s === 'string' ? s.trim() : '')
const lines = (s: unknown): string[] =>
  nz(s)
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean)

function mealSlot(text: string | null | undefined, dayHasMealCards: boolean, S: RawRef, label: string): Got<string> {
  const t = nz(text)
  if (!t) return why('NOT_IN_RAW', dayHasMealCards ? `${label} 칸이 일정 원문 식사 줄이 비어 있음(lib/register-facts/modetour-register-fact-mappers.ts:200-201)` : '이 일차에 식사 칸 없음', S)
  if (BARE_MEAL_LABEL_RE.test(t)) return why('RAW_NOT_STORED', `저장값이 '${t}' 이름뿐 — 일정 원문 식사 줄 내용이 저장되지 않음(lib/register-facts/modetour-register-fact-mappers.ts:200-201)`, S)
  return val(t, S)
}

/** 숙소 칸에 들어온 문구가 호텔명인지: 미정 안내문·숙박 없음은 호텔명이 아니다 */
const HOTEL_UNDECIDED_RE = /^예정\s*호텔|^\s*미정|출발\s*\d+\s*일?\s*전\s*(?:문자|확정|안내)|^※/u
const HOTEL_NONE_RE = /^(?:숙박\s*없음|숙박\s*안\s*함|기내|귀국|-)/u

/** 호텔 등급: 'N성'·'N star' 또는 호텔명·원문 rating 의 ★ 개수(후보 호텔마다, 같으면 하나로). 없으면 null */
export function modetourHotelGrade(name: string, rating: string[] | null): string | null {
  const one = (t: string): string | null => {
    const m = t.match(/(\d(?:\.\d)?)\s*성급?|(\d(?:\.\d)?)\s*star/i)
    if (m) return `${m[1] ?? m[2]}성`
    const stars = t.match(/★+/u)
    return stars ? `${stars[0].length}성` : null
  }
  const parts = name.split(/\s+\/\s+/u)
  const out: string[] = []
  parts.forEach((p, i) => {
    const g = one(p) ?? (rating && rating[i] ? one(rating[i]!) : null)
    if (g && !out.includes(g)) out.push(g)
  })
  return out.length ? out.join(' / ') : null
}

/** 아동·유아 나이 기준 문구('유아(만2세 미만)', '만 12세 미만 아동') — 포함·불포함·예약 안내 줄에서 읽는다 */
const CHILD_AGE_RE = /(?:유아|아동|소아)\s*\(?\s*만\s*\d+\s*세\s*(?:미만|이하|~\s*만?\s*\d+\s*세\s*(?:미만|이하)?)\s*\)?|만\s*\d+\s*세\s*(?:미만|이하)\s*(?:의\s*)?(?:유아|아동|소아)/u
export function modetourChildAgeBasis(sources: Array<{ text: string; S: RawRef }>): Got<string> | null {
  for (const src of sources) {
    for (const ln of lines(src.text)) {
      const m = CHILD_AGE_RE.exec(ln)
      if (m) return val(m[0].replace(/\s+/g, ' ').trim(), src.S)
    }
  }
  return null
}

function daysToContent(row: ModetourContentRow): Parse2ContentDay[] {
  return (row.idays2 ?? [])
    .slice()
    .sort((a, b) => a.day - b.day)
    .map((d) => {
      const S: RawRef = { raw: 'db:ItineraryDay', path: `day${d.day}` }
      const hasCards = !!(nz(d.mealSum) || nz(d.meals) || nz(d.b) || nz(d.l) || nz(d.d))
      const name = nz(d.hotel).replace(/\s*\(출발\s*전\s*확정\)\s*$/u, '') || nz(d.accommodation)
      const undecided = !!name && HOTEL_UNDECIDED_RE.test(name)
      const none = !!name && HOTEL_NONE_RE.test(name)
      const grade = modetourHotelGrade(name, d.hotelRating ?? null)
      const addr = nz(d.hotelAddress)
      const noName = (why0: string) => why<string>('NOT_IN_RAW', why0, S)
      return {
        day: d.day,
        breakfast: mealSlot(d.b, hasCards, S, '조식'),
        lunch: mealSlot(d.l, hasCards, S, '중식'),
        dinner: mealSlot(d.d, hasCards, S, '석식'),
        hotelName: !name
          ? noName('일정 원문 scheduleHotel 이 비어 있음(lib/register-facts/modetour-register-fact-mappers.ts:206-207)')
          : undecided
            ? noName(`호텔 미확정 안내문만 있음('${name.slice(0, 40)}…') — 옛 코드는 scheduleHotel 안내문을 호텔 칸에 저장(lib/register-facts/modetour-register-fact-mappers.ts:206-207)`)
            : val(name, S),
        hotelGrade: !name || undecided
          ? noName('호텔명 없음')
          : none
            ? noName(`숙박 없음 표기(${name})`)
            : grade
              ? val(grade, S)
              : why('NOT_IN_RAW', '호텔명·원문 rating 에 성급(N성·★) 표기 없음(일정 원문 scheduleHotel 은 문자열 1칸, lib/register-facts/modetour-register-fact-mappers.ts:206)', S),
        hotelAddress: !name || undecided || none
          ? noName('호텔 없음')
          : addr
            ? val(addr, { raw: 'raw:schedule.listHotelPlace.address', path: `day${d.day}` })
            : why('NOT_IN_RAW', '일정 원문 scheduleHotel 에 주소 칸 없음(lib/register-facts/modetour-register-fact-mappers.ts:206)', S),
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

function singleRoom(row: ModetourContentRow, inc: string[], exc: string[]): Parse2SingleRoom {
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

function optionalTours(row: ModetourContentRow): Parse2Content['optionalTours'] {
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
    if (sa != null) {
      // 통화: 요금 문구에 적힌 통화가 우선(옛 코드는 API 통화 칸을 lib/modetour-register-api-detail.ts:313 normalizeModetourApiCurrency 로 저장 — 문구와 다르면 표시)
      const cur = textCur ?? stored
      const mismatch = textCur && stored && textCur !== stored
      return {
        name,
        adult: val(sa, R),
        child: sc != null ? val(sc, R) : why('NOT_IN_RAW', '원문 요금 문구에 아동 금액 없음', R),
        currency: cur
          ? val(cur, textCur ? { ...R, path: `row${i}.priceText` } : R)
          : why('AMBIGUOUS_IN_RAW', `통화 문구 없음(API 통화 칸이 비면 :313 이 기본 통화로 채움)`, R),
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
      }
    }
    const d = '금액 원문 없음(요금 문구에 금액 없음)'
    return { name, adult: why('NOT_IN_RAW', d, R), child: why('NOT_IN_RAW', d, R), currency: stored ? val(stored, R) : why('NOT_IN_RAW', d, R) }
  })
  const claimed = typeof row.ss?.optionalTourCount === 'number' ? (row.ss.optionalTourCount as number) : null
  const count: Got<number> =
    claimed != null && claimed !== out.length
      ? why('AMBIGUOUS_IN_RAW', `저장 optionalTourCount ${claimed} ≠ 저장 행 ${out.length}(같은 이름 행은 중복 제거: lib/modetour-register-api-detail.ts:322-358)`, S)
      : val(out.length, S)
  return { count, rows: out }
}

function shopping(row: ModetourContentRow): Parse2Content['shopping'] {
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
      items: why('RAW_NOT_STORED', `쇼핑 ${visit ?? '?'}회인데 품목·장소 행 없음 — 원문 GetShoppingList 에서 읽는 곳(lib/modetour-register-api-detail.ts:243-264·392-437)이 저장하지 못함`, S),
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
  nz(v) ? val(nz(v), S) : why('RAW_NOT_STORED', `원문 ${key} 는 옛 수집 코드가 읽는 수집 코드(lib/modetour-register-api-detail.ts:438-480 의 호출 6종 결과 사용처)가 저장하지 않아 저장 칸도 비어 있음`, S)

export function parseModetourContentFromStored(row: ModetourContentRow): Parse2Content {
  const ss = row.ss ?? {}
  const inc = lines(row.inc)
  const exc = lines(row.exc)
  const SI: RawRef = { raw: 'db:Product.includedText' }
  const SE: RawRef = { raw: 'db:Product.excludedText' }
  const mk = (a: string[], S: RawRef, what: string): Got<string[]> => (a.length ? val(a, S) : why('NOT_IN_RAW', `${what} 없음`, S))
  const mustKnow = Array.isArray(ss.mustKnowItems) ? (ss.mustKnowItems as unknown[]).length : 0
  const meetings = nz(ss.meetingInfoRaw) || nz(ss.meetingPlaceRaw) || nz(ss.meetingNoticeRaw) || nz(ss.meetingFallbackText) || ''
  return {
    days: daysToContent(row),
    included: mk(inc, SI, '포함사항'),
    excluded: mk(exc, SE, '불포함사항'),
    singleRoom: singleRoom(row, inc, exc),
    optionalTours: optionalTours(row),
    shopping: shopping(row),
    notices: {
      mustKnow: mustKnow ? val(mustKnow, { raw: 'db:rawMeta.structuredSignals.mustKnowItems' }) : why('NOT_IN_RAW', '꼭 확인 항목 없음'),
      highlight: textGot(row.hlraw, { raw: 'db:Product.highlightPointsRaw' }, '핵심 포인트 없음'),
      meeting: meetings
        ? val(meetings, { raw: 'db:rawMeta.structuredSignals.meetingInfoRaw' })
        : why('RAW_NOT_STORED', '저장 meeting*Raw 4칸 모두 비어 있음 — 원문 일정 응답에 미팅 칸이 있는지는 상세 원문 수집 뒤 판정(lib/meeting-operator-ssot.ts 정책으로 운영사 미팅은 비움)', { raw: 'db:rawMeta.structuredSignals.meetingInfoRaw' }),
      optionalNotice: textGot(ss.optionalTourDisplayNoticeFinal, { raw: 'db:rawMeta.structuredSignals.optionalTourDisplayNoticeFinal' }, '선택관광 안내 없음'),
      shoppingNotice: textGot(ss.shoppingNoticeRaw, { raw: 'db:rawMeta.structuredSignals.shoppingNoticeRaw' }, '쇼핑 안내 없음'),
      hotelSummary: textGot(row.hotelsumraw, { raw: 'db:Product.hotelSummaryRaw' }, '호텔 요약 없음'),
      minimumDeparture: notInTyped(
        row.mindeptext || (typeof row.mindepcnt === 'number' ? `최소 ${row.mindepcnt}명` : '') || nz(ss.minimumDepartureText) || (typeof ss.minimumDepartureCount === 'number' ? `최소 ${ss.minimumDepartureCount}명` : ''),
        { raw: 'db:Product.minimumDepartureText' },
        'notice·schedule 의 최소 출발 인원',
      ),
      guideLeader: notInTyped(nz(row.guidetype) || nz(row.leadertype), { raw: 'db:Product.guideTypeRaw' }, '인솔자·가이드 안내'),
      reservationNotice: notInTyped(row.resvnotice, { raw: 'db:Product.reservationNoticeRaw' }, 'notice.essenInfo·miscInfo 예약 안내'),
      childAgeBasis:
        modetourChildAgeBasis([
          { text: row.inc ?? '', S: SI },
          { text: row.exc ?? '', S: SE },
          { text: row.resvnotice ?? '', S: { raw: 'db:Product.reservationNoticeRaw' } },
        ]) ?? notInTyped('', { raw: 'db:Product' }, '아동·유아 나이 기준'),
    },
  }
}
