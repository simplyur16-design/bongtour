/**
 * parse2 하나투어 내용 칸 — 저장분(DB 컬럼·ItineraryDay·rawMeta.structuredSignals)만 읽는다. 공급사·DB 요청 없음.
 * 칸 목록과 기존 저장 위치(file:line)는 docs/parse2-hanatour-field-list-1207.md.
 */
import { readOptionalTourPriceFromRow } from '@/lib/parse2/common/option-price-text'
import { readHanatourOptionPriceFromText } from '@/lib/hanatour-option-price-text'
import {
  BARE_MEAL_LABEL_RE,
  isSingleRoomSurchargeLine,
  type Parse2Content,
  type Parse2ContentDay,
  type Parse2OptionalTour,
  type Parse2SingleRoom,
} from '../common/content'
import { type Got, type RawRef, val, why } from '../common/spec'

export type HanatourContentDayRow = {
  day: number
  hotel?: string | null
  accommodation?: string | null
  b?: string | null
  l?: string | null
  d?: string | null
  mealSum?: string | null
  meals?: string | null
}

export type HanatourContentRow = {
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
  hotelsumtext?: string | null
  hlraw?: string | null
  mindepcnt?: number | null
  mindeptext?: string | null
  guidetype?: string | null
  leadertype?: string | null
  resvnotice?: string | null
  idays2?: HanatourContentDayRow[] | null
  deps2?: Array<{ meetInfo?: string | null; meetPoint?: string | null; meetNotice?: string | null }> | null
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
  if (!t) return why('NOT_IN_RAW', dayHasMealCards ? `${label} 카드 없음(원문 식사 카드에 이 끼니 없음)` : '이 일차에 식사 카드 없음', S)
  if (BARE_MEAL_LABEL_RE.test(t))
    return why(
      'RAW_NOT_STORED',
      `저장값이 '${t}' 이름뿐 — 원문 mealTypeNm(포함·불포함)·mealCont 가 저장되지 않음(lib/hanatour-register-api-detail.ts hanatourItnrMealLine)`,
      S,
    )
  return val(t, S)
}

const HOTEL_NONE_RE = /^(숙박\s*없음|숙박\s*안\s*함|기내|귀국|-)/

function daysToContent(row: HanatourContentRow): Parse2ContentDay[] {
  const plans = (row.ss?.dayHotelPlans as Array<{ dayIndex?: number; hotels?: string[]; raw?: string }> | undefined) ?? []
  return (row.idays2 ?? [])
    .slice()
    .sort((a, b) => a.day - b.day)
    .map((d) => {
      const S: RawRef = { raw: 'db:ItineraryDay', path: `day${d.day}` }
      const hasCards = !!(nz(d.mealSum) || nz(d.meals) || nz(d.b) || nz(d.l) || nz(d.d))
      const plan = plans.find((p) => p.dayIndex === d.day)
      const name = nz(d.hotel) || nz(d.accommodation) || nz(plan?.hotels?.[0]) || nz(plan?.raw)
      let hotelName: Got<string>
      if (!name) hotelName = why('NOT_IN_RAW', '숙소 칸·일차별 예정호텔 모두 비어 있음', S)
      else hotelName = val(name, S)
      const none = !!name && HOTEL_NONE_RE.test(name)
      const grade = name.match(/(\d(?:\.\d)?)\s*성급?|(\d(?:\.\d)?)\s*star/i)
      return {
        day: d.day,
        breakfast: mealSlot(d.b, hasCards, S, '조식'),
        lunch: mealSlot(d.l, hasCards, S, '중식'),
        dinner: mealSlot(d.d, hasCards, S, '석식'),
        hotelName,
        hotelGrade: !name
          ? why('NOT_IN_RAW', '호텔 없음', S)
          : none
            ? why('NOT_IN_RAW', `숙박 없음 표기(${name})`, S)
            : grade
              ? val(`${grade[1] ?? grade[2]}성`, S)
              : why('RAW_NOT_STORED', '원문 htlInfoList.htlGradCd 가 저장되지 않음(lib/hanatour-register-api-detail.ts:938-943 은 htlKoNm 만 읽음)', S),
        hotelAddress: !name
          ? why('NOT_IN_RAW', '호텔 없음', S)
          : none
            ? why('NOT_IN_RAW', `숙박 없음 표기(${name})`, S)
            : why('RAW_NOT_STORED', '원문 htlInfoList.enAdrs·locaDesc 가 저장되지 않음(lib/hanatour-register-api-detail.ts:938-943 은 htlKoNm 만 읽음)', S),
      }
    })
}

function singleRoom(row: HanatourContentRow, inc: string[], exc: string[]): Parse2SingleRoom {
  const ss = row.ss ?? {}
  const raw = nz(ss.singleRoomSurchargeRaw)
  const amount = typeof ss.singleRoomSurchargeAmount === 'number' ? (ss.singleRoomSurchargeAmount as number) : null
  const cur = nz(ss.singleRoomSurchargeCurrency)
  const S: RawRef = { raw: 'db:rawMeta.structuredSignals.singleRoomSurchargeRaw' }
  const excLine = exc.find(isSingleRoomSurchargeLine) ?? null
  const wrong = inc.filter(isSingleRoomSurchargeLine).length
  let surcharge: Parse2SingleRoom['surcharge']
  if (raw && amount != null) {
    // 원문 줄의 숫자와 저장 금액 대조
    const digits = [...raw.matchAll(/(\d[\d,]*)/g)].map((m) => Number(m[1]!.replace(/,/g, '')))
    const curOk = cur === 'KRW' ? !/(USD|EUR|\$|달러|CAD|AUD)/i.test(raw) : true
    if (!digits.includes(amount) || !curOk)
      surcharge = why('RAW_HAS_VALUE_PARSED_EMPTY', `저장 금액 ${amount}${cur} ≠ 원문 줄 '${raw}'`, S)
    else surcharge = val({ amount, currency: cur || 'KRW', raw }, S)
  } else if (raw) {
    surcharge = why('AMBIGUOUS_IN_RAW', `금액 없이 안내만: '${raw}'`, S)
  } else if (excLine) {
    const m = excLine.match(/([\d][\d,]*)\s*원/)
    const SX: RawRef = { raw: 'db:Product.excludedText' }
    surcharge = m ? val({ amount: Number(m[1]!.replace(/,/g, '')), currency: 'KRW', raw: excLine }, SX) : why('AMBIGUOUS_IN_RAW', `불포함 줄만 있음: '${excLine}'`, SX)
  } else surcharge = why('NOT_IN_RAW', '원문에 1인실 안내 없음', S)
  return { surcharge, inExcluded: !!excLine, includedWrongLines: wrong }
}

type OptRow = {
  name?: string
  currency?: string | null
  priceAdult?: number | null
  priceChild?: number | null
  description?: string | null
  /** 일부 저장 행(121행, 12/12 DB)은 노랑·모두와 같은 모양(adultPrice·childPrice·priceText·raw·descriptionText)으로 들어 있다 */
  adultPrice?: number | null
  childPrice?: number | null
  priceText?: string | null
  raw?: string | null
  descriptionText?: string | null
}

function optionalTours(row: HanatourContentRow): Parse2Content['optionalTours'] {
  const S: RawRef = { raw: 'db:Product.optionalToursStructured' }
  let rows: OptRow[] = []
  try {
    rows = row.optstruct ? (JSON.parse(row.optstruct) as OptRow[]) : []
  } catch {
    rows = []
  }
  const ssHas = row.ss?.hasOptionalTour
  if (rows.length === 0) {
    const reason = why<number>('NOT_IN_RAW', ssHas === false || row.hasopt === false ? '선택관광 없음(hasOptionalTour=false)' : '선택관광 행 없음', S)
    return { count: reason, rows: [] }
  }
  const out: Parse2OptionalTour[] = rows.map((r, i) => {
    const R: RawRef = { ...S, path: `row${i}` }
    const name = nz(r.name)
    const pa = r.priceAdult ?? r.adultPrice
    const pc = r.priceChild ?? r.childPrice
    const sa = typeof pa === 'number' && pa > 0 ? pa : null
    const sc = typeof pc === 'number' && pc > 0 ? pc : null
    const cur = nz(r.currency)
    const desc = nz(r.description) || nz(r.descriptionText) || nz(r.raw)
    const text = readHanatourOptionPriceFromText(desc)
    if (sa != null) {
      const dMis = text && (text.adultPrice !== sa || (cur && text.currency !== cur))
      return {
        name,
        adult: val(sa, R),
        child: sc != null ? val(sc, R) : why('NOT_IN_RAW', '아동 금액 0·없음', R),
        currency: cur ? val(cur, R) : why('RAW_NOT_STORED', '금액은 있는데 통화 칸이 비어 있음', R),
        // 저장 금액(API 칸)은 원문 값이라 그대로 둔다. 설명 글 금액이 다르면 표시만(설명에 여러 금액 가능)
        ...(dMis ? { storedMismatch: `저장 ${sa}${cur} 와 설명 글 '${text!.matched}' 가 다름(설명에 여러 금액 가능)` } : {}),
      }
    }
    if (text) {
      const D: RawRef = { ...R, path: `row${i}.description` }
      return {
        name,
        adult: val(text.adultPrice, D),
        child: val(text.childPrice, D),
        currency: val(text.currency, D),
        storedMismatch: `저장 금액 0·통화 없음 ← 설명 글 '${text.matched}'(수집 코드 lib/hanatour-register-api-detail.ts:574-576 은 adtAmt·currCd 만 읽던 것을 설명 글도 읽도록 수정)`,
      }
    }
    // 설명 글이 '성인 USD50' 모양이 아니어도 요금 칸·'요금·비용·1인' 표시 뒤에 금액이 통화와 함께 적혀 있으면 그 글자 그대로 읽는다(팁 금액 제외)
    const tp = readOptionalTourPriceFromRow([r.priceText], [r.description, r.descriptionText, r.raw])
    if (tp) {
      const RT: RawRef = { ...R, path: `row${i}.${tp.from === 'price' ? 'priceText' : 'description'}` }
      return {
        name,
        adult: val(tp.amount, RT),
        child: why('NOT_IN_RAW', '원문 요금 문구에 아동 금액 없음', RT),
        currency: tp.currency ? val(tp.currency, RT) : why('AMBIGUOUS_IN_RAW', `요금 문구 '${tp.text}' 로는 통화를 정할 수 없음(달러 기호만 적힘)`, RT),
        priceText: tp.text,
      }
    }
    const included = /스페셜\s*포함|포함\s*일정|추가\s*요금이?\s*없/.test(desc)
    const d = included ? '스페셜포함 등 일정 포함 — 추가요금 없음' : '금액 원문 없음(API 금액 0, 설명 글에 통화 명시 없음)'
    return {
      name,
      adult: why('NOT_IN_RAW', d, R),
      child: why('NOT_IN_RAW', d, R),
      currency: cur ? val(cur, R) : why('NOT_IN_RAW', d, R),
    }
  })
  const claimed = typeof row.ss?.optionalTourCount === 'number' ? (row.ss.optionalTourCount as number) : null
  const count: Got<number> =
    claimed != null && claimed !== out.length
      ? why('AMBIGUOUS_IN_RAW', `저장 optionalTourCount ${claimed} ≠ 저장 행 ${out.length}(같은 이름 행은 중복 제거: lib/hanatour-register-api-detail.ts:576-577)`, S)
      : val(out.length, S)
  return { count, rows: out }
}

function shopping(row: HanatourContentRow): Parse2Content['shopping'] {
  const ss = row.ss ?? {}
  const st = ss.shoppingStructured as { rows?: Array<{ shoppingItem?: string; shoppingPlace?: string }> } | undefined
  const S: RawRef = { raw: 'db:rawMeta.structuredSignals.shoppingStructured' }
  const visit =
    typeof ss.shoppingVisitCount === 'number'
      ? (ss.shoppingVisitCount as number)
      : typeof row.shopvisit === 'number'
        ? row.shopvisit
        : typeof row.shopcount === 'number'
          ? row.shopcount
          : null
  const count: Got<number> = visit != null ? val(visit, { raw: 'db:Product.shoppingVisitCountTotal' }) : why('NOT_IN_RAW', '쇼핑 횟수 칸 없음', S)
  const rows = st?.rows ?? []
  let stops: Array<{ shoppingItem?: string; shoppingPlace?: string }> = rows
  if (stops.length === 0 && ss.shoppingStops) {
    try {
      const p = typeof ss.shoppingStops === 'string' ? JSON.parse(ss.shoppingStops as string) : ss.shoppingStops
      if (Array.isArray(p)) stops = p as typeof stops
    } catch {
      /* 무시 */
    }
  }
  const items = [...new Set(stops.map((r) => nz(r.shoppingItem)).filter(Boolean))]
  const places = [...new Set(stops.map((r) => nz(r.shoppingPlace)).filter(Boolean))]
  if (visit === 0 || (visit == null && ss.hasShopping === false))
    return { count, items: why('NOT_IN_RAW', '쇼핑 0회', S), places: why('NOT_IN_RAW', '쇼핑 0회', S) }
  if (items.length === 0 && places.length === 0)
    return {
      count,
      items: why('RAW_NOT_STORED', `쇼핑 ${visit ?? '?'}회인데 품목·장소 행 없음${nz(ss.shoppingNoticeRaw) ? '(안내문 shpnInfoCont 는 저장됨: shoppingNoticeRaw)' : '(안내문도 저장 안 됨)'} — 원문 shpnInfoList·shpnInfoCont 행이 저장되지 않음(lib/hanatour-register-api-detail.ts:644-656 은 shpnInfoList 행만 읽고, 필드명 shpnPlcNm·shpnItemNm 은 실제 원문으로 확인된 적 없음)`, S),
      places: why('RAW_NOT_STORED', '품목과 같음', S),
    }
  return {
    count,
    items: items.length ? val(items, S) : why('NOT_IN_RAW', '행에 품목 없음', S),
    places: places.length ? val(places, S) : why('NOT_IN_RAW', '행에 장소 없음', S),
  }
}

const notStored = (v: unknown, S: RawRef, rawKey: string): Got<string> =>
  nz(v)
    ? val(nz(v), S)
    : why('RAW_NOT_STORED', `원문 ${rawKey} 는 HanatourProdInfoExtended 타입(lib/hanatour-register-api-detail.ts:145-170)에 없어 읽지 않고 저장 칸도 비어 있음 — 라이브 1상품 HCZ112270419ACZ 원문에 있음 확인`, S)

const textGot = (v: unknown, S: RawRef, none: string): Got<string> => (nz(v) ? val(nz(v), S) : why('NOT_IN_RAW', none, S))

export function parseHanatourContentFromStored(row: HanatourContentRow): Parse2Content {
  const ss = row.ss ?? {}
  const inc = lines(row.inc)
  const exc = lines(row.exc)
  const SI: RawRef = { raw: 'db:Product.includedText' }
  const SE: RawRef = { raw: 'db:Product.excludedText' }
  const mk = (a: string[], S: RawRef, what: string): Got<string[]> => (a.length ? val(a, S) : why('NOT_IN_RAW', `${what} 없음`, S))
  const mustKnow = Array.isArray(ss.mustKnowItems) ? (ss.mustKnowItems as unknown[]).length : 0
  const meetings =
    nz(ss.meetingInfoRaw) || nz(ss.meetingPlaceRaw) || nz(ss.meetingNoticeRaw) || nz(ss.meetingFallbackText) ||
    (row.deps2 ?? []).map((d) => nz(d.meetInfo) || nz(d.meetPoint) || nz(d.meetNotice)).find(Boolean) ||
    ''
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
        : why('RAW_NOT_STORED', '정책으로 저장 안 함 — 원문 itnr.meetInfoBcVo.fstMeetCont 는 읽지만(lib/register-facts/hanatour.ts:125→148) 등록 저장 단계에서 비움(lib/meeting-operator-ssot.ts:1-3,:11-27), 공개 화면은 항공사별 운영 문구(lib/meeting-airline-operational-ssot.ts)로 표시'),
      optionalNotice: textGot(ss.optionalTourDisplayNoticeFinal, { raw: 'db:rawMeta.structuredSignals.optionalTourDisplayNoticeFinal' }, '선택관광 안내 없음'),
      shoppingNotice: textGot(ss.shoppingNoticeRaw, { raw: 'db:rawMeta.structuredSignals.shoppingNoticeRaw' }, '쇼핑 안내 없음'),
      hotelSummary: textGot(row.hotelsumraw, { raw: 'db:Product.hotelSummaryRaw' }, '호텔 요약 없음'),
      minimumDeparture: notStored(
        row.mindeptext || (typeof row.mindepcnt === 'number' ? `최소 ${row.mindepcnt}명` : '') || nz(ss.minimumDepartureText) || (typeof ss.minimumDepartureCount === 'number' ? `최소 ${ss.minimumDepartureCount}명` : ''),
        { raw: 'db:Product.minimumDepartureText' },
        'getPkgProdInfo.minDepNop',
      ),
      guideLeader: notStored(nz(row.guidetype) || nz(row.leadertype), { raw: 'db:Product.guideTypeRaw' }, 'getPkgProdInfo.guidInfo·tcInfo'),
      reservationNotice: notStored(row.resvnotice, { raw: 'db:Product.reservationNoticeRaw' }, 'getPkgProdInfo.noteResInfo·noteTrvlInfo'),
      childAgeBasis: notStored('', { raw: 'db:Product' }, 'getPkgProdInfo.prcGdncBcVo·brthSecnBcVo(아동·유아 기준)'),
    },
  }
}
