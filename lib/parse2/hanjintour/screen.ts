/**
 * parse2 한진관광 — 화면 원문(lib/hanjintour-screen/types.ts HanjintourScreenRaw) → 공통 규격.
 * 1) 화면이 스스로 받은 공개 JSON(달력·행사·일정·행사상세)이 원문에 있으면 기존 API 원문 해석(parseHanjintourApiToSpec)을 그대로 쓴다.
 * 2) 없으면 화면 글자(달력 칸·카드·일정 탭 글자)만으로 만든다 — 카드 가격·상태·시각은 화면에 적힌 값 그대로(추정 없음).
 * 두 원문이 다 있으면 같은 날짜의 카드 가격과 JSON 성인가를 대조해 domCheck 로 돌려준다(불일치 0 목표).
 */
import { parseHanjintourApiToSpec, dayToSpec, dayCountFrom, hanjintourStatusCode, type HanjintourApiRaw } from '@/lib/parse2/hanjintour/parse'
import { parseHanjintourScheduleFromBody } from '@/lib/hanjintour-screen/legacy/hanjintour-schedule-from-body'
import { hasValue, val, why, type Parse2Departure, type Parse2Product, type RawRef } from '@/lib/parse2/common/spec'
import type { HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'

const P = '/api/v1/dp/display'

/** 카드 글자의 예약 상태(화면 배지 글자). 처음 나오는 상태어 하나. 없으면 null */
export function hanjintourCardStatusRaw(cardText: string): string | null {
  const m = cardText.match(/출발확정|예약가능|대기예약|집중예약|예약마감|마감/u)
  return m ? m[0] : null
}

/** 화면이 받은 JSON → 기존 API 원문 모양 */
export function screenNetworkToApiRaw(raw: HanjintourScreenRaw, title: string): HanjintourApiRaw | null {
  const ok = raw.network.filter((n) => n.status === 200 && n.json != null)
  const cal = [...ok].reverse().find((n) => n.path === `${P}/calendar`)
  if (!cal) return null
  const eventLists: Record<string, unknown> = {}
  for (const n of ok.filter((x) => x.path === `${P}/event`)) {
    let date: string | null = null
    try {
      const b = JSON.parse(n.requestBody ?? '{}') as { date?: unknown }
      date = typeof b.date === 'string' ? b.date : null
    } catch {
      date = null
    }
    if (date) eventLists[`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`] = n.json
  }
  const sch = [...ok].reverse().find((n) => n.path === `${P}/schedule`)
  const eventDetails: Record<string, unknown> = {}
  for (const n of ok.filter((x) => x.path === `${P}/event-detail`)) {
    const evt = new URLSearchParams(n.query ?? '').get('evtNo')
    if (evt) eventDetails[evt] = n.json
  }
  return {
    gdsNo: raw.gdsNo,
    title,
    calendar: cal.json,
    ...(Object.keys(eventLists).length ? { eventLists } : {}),
    ...(sch ? { schedule: sch.json } : {}),
    ...(Object.keys(eventDetails).length ? { eventDetails } : {}),
  }
}

/**
 * 상세 오른쪽 요금 칸(녹화 rec2.mp4 0:20~1:10 화면): '출발 26.12.18 (금) 08:25 / 도착 … / 성인 2,290,000원 / 소아 2,290,000원 / 유아 100,000원'.
 * 라벨 뒤 괄호(예: '성인 (만 12세 이상)', '소아 (만 12세 미만)', '유아 (만 2세 미만)')는 있어도 되고 없어도 된다. 화면 숫자 그대로(추정 없음).
 */
export function parseHanjintourSidebarFares(pageText: string | null): { date: string | null; adult: number | null; child: number | null; infant: number | null } {
  const t = (pageText ?? '').replace(/\r/g, '')
  const fare = (label: string): number | null => {
    const m = t.match(new RegExp(`${label}(?:\\s*\\([^)]{0,20}\\))?\\s*[?ⓘ]?\\s*\\n?\\s*([\\d,]{3,})\\s*원`, 'u'))
    return m ? Number(m[1]!.replace(/,/g, '')) : null
  }
  const d = t.match(/출발\s*\n?\s*(\d{2})\.(\d{2})\.(\d{2})\s*\(/u)
  return { date: d ? `20${d[1]}-${d[2]}-${d[3]}` : null, adult: fare('성인'), child: fare('소아'), infant: fare('유아') }
}

/** 화면 글자의 항공편 '대한항공 KE2117편' 꼴(편명 뒤 '편'). 처음 = 가는편, 다음 = 오는편. 없으면 null */
export function parseHanjintourScreenFlightNos(pageText: string | null): { out: string | null; back: string | null } {
  const seen: string[] = []
  for (const m of (pageText ?? '').matchAll(/\b([A-Z][A-Z0-9]\d{2,4})\s*편/gu)) if (!seen.includes(m[1]!)) seen.push(m[1]!)
  return { out: seen[0] ?? null, back: seen[1] ?? null }
}

export type ScreenDomDeparture = { date: string; adult: number | null; statusRaw: string | null; cardText: string }

export function screenDomDepartures(raw: HanjintourScreenRaw): ScreenDomDeparture[] {
  const out: ScreenDomDeparture[] = []
  for (const m of raw.months)
    for (const c of m.clicks)
      for (const card of c.cards) {
        if (!card.selected_departure_date) continue
        out.push({
          date: card.selected_departure_date,
          adult: card.listed_price,
          statusRaw: hanjintourCardStatusRaw(card.raw_card_text),
          cardText: card.raw_card_text,
        })
      }
  return out
}

export type ScreenDomCheck = { date: string; dom: number | null; json: number | null }[]

export function parseHanjintourScreenRawToSpec(
  raw: HanjintourScreenRaw,
  opts: { title: string; todayIso: string; rawKey?: string },
): { product: Parse2Product; domMismatch: ScreenDomCheck; source: 'screen-json' | 'screen-dom' } {
  const tag = opts.rawKey ? `screen:${opts.rawKey}` : 'screen'
  const dom = screenDomDepartures(raw)
  const api = screenNetworkToApiRaw(raw, opts.title)
  if (api) {
    const product = parseHanjintourApiToSpec(api, opts.todayIso)
    product.raws = product.raws.map((r) => `${tag}|${r}`)
    const domMismatch: ScreenDomCheck = []
    for (const d of dom) {
      const same = product.departures.filter((x) => x.date === d.date)
      if (!same.length) {
        domMismatch.push({ date: d.date, dom: d.adult, json: null })
        continue
      }
      if (!same.some((x) => hasValue(x.adult) && x.adult.value === d.adult)) {
        const j = same.find((x) => hasValue(x.adult))
        domMismatch.push({ date: d.date, dom: d.adult, json: j && hasValue(j.adult) ? j.adult.value : null })
      }
    }
    return { product, domMismatch, source: 'screen-json' }
  }
  const src = (path?: string): RawRef => ({ raw: `${tag}|dom`, ...(path ? { path } : {}) })
  const side = parseHanjintourSidebarFares(raw.pageText)
  const departures: Parse2Departure[] = dom.map((d) => ({
    date: d.date,
    status: d.statusRaw ? val({ code: hanjintourStatusCode(d.statusRaw), raw: d.statusRaw }, src(d.date)) : why('NOT_IN_RAW', '카드 상태 글자 없음', src(d.date)),
    adult: typeof d.adult === 'number' && d.adult > 0 ? val(d.adult, src(d.date)) : why('RAW_HAS_VALUE_PARSED_EMPTY', d.cardText.slice(0, 80), src(d.date)),
    child:
      side.date === d.date && side.child != null
        ? val(side.child, src(`sidebar:${d.date}`))
        : why('NOT_IN_RAW', '달력 카드에는 아동가가 없음(상세 화면 요금표는 선택 출발일만)', src(d.date)),
    infant:
      side.date === d.date && side.infant != null
        ? val(side.infant, src(`sidebar:${d.date}`))
        : why('NOT_IN_RAW', '달력 카드에는 유아가가 없음(상세 화면 요금표는 선택 출발일만)', src(d.date)),
  }))
  // 카드가 없어도 상세 오른쪽 요금 칸(선택 출발일)은 그 날짜 한 줄로 남긴다
  if (side.date && side.adult != null && !departures.some((x) => x.date === side.date)) {
    departures.push({
      date: side.date,
      status: why('NOT_IN_RAW', '요금 칸에는 상태 글자 없음', src(`sidebar:${side.date}`)),
      adult: val(side.adult, src(`sidebar:${side.date}`)),
      child: side.child != null ? val(side.child, src(`sidebar:${side.date}`)) : why('NOT_IN_RAW', '소아 칸 없음', src(`sidebar:${side.date}`)),
      infant: side.infant != null ? val(side.infant, src(`sidebar:${side.date}`)) : why('NOT_IN_RAW', '유아 칸 없음', src(`sidebar:${side.date}`)),
    })
  }
  const sched = raw.scheduleText ? parseHanjintourScheduleFromBody(raw.scheduleText) : []
  const days = sched.map((d) =>
    dayToSpec(
      { day: d.day, title: d.title, description: d.description, cities: null, spots: null, hotels: d.hotelText ? [d.hotelText] : [], meals: { breakfast: d.breakfastText ?? null, lunch: d.lunchText ?? null, dinner: d.dinnerText ?? null } } as never,
      src(`day${d.day}`),
    ),
  )
  const future = departures.filter((d) => d.date >= opts.todayIso && hasValue(d.adult))
  const product: Parse2Product = {
    supplier: 'hanjintour',
    supplierCode: raw.gdsNo,
    raws: [`${tag}|dom`],
    target: val('package', src()),
    departures,
    ...(future.length ? {} : { departuresReason: departures.length ? ('NO_FUTURE_DEPARTURE' as const) : ('NOT_IN_RAW' as const) }),
    dayCount: dayCountFrom(sched.map((d) => ({ day: d.day }) as never), opts.title, null, src('schedule')),
    nightCount: why('NOT_IN_RAW', '화면 글자에서 박 수를 따로 읽지 않음'),
    days,
    ...(days.length ? {} : { daysReason: raw.scheduleText ? ('RAW_HAS_VALUE_PARSED_EMPTY' as const) : ('RAW_NOT_STORED' as const) }),
    flights: {},
    flightsReason: 'RAW_NOT_STORED',
    flightsDetail: '화면 원문에 행사 상세 JSON 없음',
  }
  return { product, domMismatch: [], source: 'screen-dom' }
}
