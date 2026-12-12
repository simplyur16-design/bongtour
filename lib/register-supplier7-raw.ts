/**
 * 7곳 채우기용 저장 원문 변환기 — NCloud 비공개 원문(JSON) 하나 → 공통 RawContent. 네트워크 호출 없음(이미 읽은 JSON 만 받는다).
 * 변환기가 있는 공급사: 한진(화면 원문)·모두투어(b2c-api 묶음)·노랑풍선(상세 원문: 일차 호텔·식사만). 나머지는 변환기가 없다 → 표에 NO_ADAPTER 로 건수만 남긴다.
 * 값은 원문에서 읽은 것만(추정·LLM 없음). REGRESSION-FREEZE[register-supplier7-fill-1208]: manifest
 */
import type { RawContent, RawDay, RawItem, Supplier7 } from '@/lib/register-supplier7-fill'
import { extractHanjintourContent } from '@/lib/parse2/hanjintour/content'
import { hanjintourContentRawFromScreen } from '@/lib/parse2/hanjintour/screen-content-compare'
import { planHanjinContentFill } from '@/lib/parse2/hanjintour/content-fill-plan'
import { hanjintourScheduleRow } from '@/lib/hanjintour-itinerary'
import { modetourRawDays, modetourRawToContentRow, type ModetourRawBundle } from '@/lib/parse2/modetour/raw'
import { ybtourRawDays, type YbtourRawBundle } from '@/lib/parse2/ybtour/content-raw'
import { hasValue } from '@/lib/parse2/common/spec'
import { lottetourNcloudContent } from '@/lib/parse2/lottetour/ncloud-content'
import { parseKyowontourContent } from '@/lib/parse2/kyowontour/content'

export const SUPPLIER7_ADAPTERS: ReadonlySet<Supplier7> = new Set<Supplier7>(['hanjintour', 'modetour', 'ybtour', 'lottetour', 'kyowontour'])

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function hanjin(json: unknown): RawContent | null {
  if (!isObj(json) || !Array.isArray(json.network)) return null
  const content = extractHanjintourContent(hanjintourContentRawFromScreen(json as never))
  const patch = planHanjinContentFill({}, content).patch
  const days: RawDay[] = content.days.map((d) => {
    const meals = {
      breakfast: hasValue(d.breakfast) ? d.breakfast.value : null,
      lunch: hasValue(d.lunch) ? d.lunch.value : null,
      dinner: hasValue(d.dinner) ? d.dinner.value : null,
    }
    const row = hanjintourScheduleRow({
      day: d.day,
      description: hasValue(d.body) ? d.body.value : '',
      spots: hasValue(d.spots) ? d.spots.value : [],
      hotels: hasValue(d.hotels) ? d.hotels.value.map((h) => h.nameKr ?? '').filter(Boolean) : [],
      meals,
    }) as { supplierOriginal?: { items?: RawItem[] } | null; hotelText?: string; breakfastText?: string; lunchText?: string; dinnerText?: string }
    return { day: d.day, items: row.supplierOriginal?.items ?? [], hotelText: row.hotelText, breakfastText: row.breakfastText, lunchText: row.lunchText, dinnerText: row.dinnerText }
  })
  return {
    source: 'hanjintour',
    product: {
      ...(typeof patch.duration === 'string' ? { duration: patch.duration } : {}),
      ...(typeof patch.includedText === 'string' ? { includedText: patch.includedText } : {}),
      ...(typeof patch.excludedText === 'string' ? { excludedText: patch.excludedText } : {}),
      ...(typeof patch.hotelSummaryRaw === 'string' ? { hotelSummaryRaw: patch.hotelSummaryRaw } : {}),
      ...(typeof patch.shoppingCount === 'number' ? { shoppingCount: patch.shoppingCount } : {}),
      ...(typeof patch.shoppingItems === 'string' ? { shoppingItems: patch.shoppingItems } : {}),
      ...(hasValue(content.flight) && content.flight.value.out.airline ? { airline: content.flight.value.out.airline } : {}),
      // fix-all-1212: 박·일(event-detail trPrdLodgNody·trPrdNody 글자 그대로)
      ...(hasValue(content.period) ? { tripNights: content.period.value.nights, tripDays: content.period.value.days } : {}),
      // fix-all-1212: 선택관광(optionalSubList 요금 글 그대로)·핵심 포인트(gdsCorePntKyftCntn 줄 그대로)
      ...(hasValue(content.optionalTours) && content.optionalTours.value.length
        ? { optionalToursStructured: JSON.stringify(content.optionalTours.value.map((o) => ({ name: o.name, adultPrice: o.price, currency: o.currency, ...(o.priceText ? { priceText: o.priceText } : {}) }))) }
        : {}),
      ...(hasValue(content.keyPoints) && content.keyPoints.value.length ? { highlightPointsRaw: content.keyPoints.value.join('\n') } : {}),
      // departure-airport-fill-1211: 가는편 출발공항(원문 dpfcDprtArptCd·도시명) — 출발공항 채우기의 원문 칸
      ...(hasValue(content.flight) && content.flight.value.out.depAirport
        ? { outboundDepartureAirport: [content.flight.value.out.depAirportName, `(${content.flight.value.out.depAirport})`].filter(Boolean).join(' ') }
        : {}),
    },
    days,
  }
}

function modetour(json: unknown, code: string): RawContent | null {
  if (!isObj(json) || !isObj(json.schedule) || !Array.isArray((json.schedule as { result?: { scheduleItemList?: unknown } }).result?.scheduleItemList)) return null
  const raw = json as unknown as ModetourRawBundle
  const row = modetourRawToContentRow(raw, code)
  const { sch } = modetourRawDays(raw)
  return {
    source: 'modetour',
    product: {
      ...(str(row.inc) ? { includedText: str(row.inc)! } : {}),
      ...(str(row.exc) ? { excludedText: str(row.exc)! } : {}),
      ...(str(row.hotelsumraw) ? { hotelSummaryRaw: str(row.hotelsumraw)! } : {}),
      ...(typeof row.shopcount === 'number' ? { shoppingCount: row.shopcount } : {}),
      // fix-all-1212: 핵심 포인트(raw.ts hlraw = keyPoint 원문 그대로)
      ...(str(row.hlraw) ? { highlightPointsRaw: str(row.hlraw)! } : {}),
    },
    days: sch.map((d) => ({
      day: d.day,
      items: (d.supplierOriginal?.items ?? []).map((i) => ({ label: i.label ?? null, name: i.name ?? null, text: i.text ?? null, ...(i.city ? { city: i.city } : {}) })),
      hotelText: str(d.hotelText),
      breakfastText: str(d.breakfastText),
      lunchText: str(d.lunchText),
      dinnerText: str(d.dinnerText),
    })),
  }
}

/**
 * 노랑풍선 원문 항공 칸(schedule.scheduleDetailTm[]: evStartDt 출발일·evArriveDt 귀국 도착일·outDayDiff 가는편 도착 +일·inDayDiff 오는편 도착 +일)
 * → 박 = (오는편 출발일) − (가는편 도착일), 일 = 귀국 도착일 − 출발일 + 1. 글자 그대로의 날짜만(짐작 없음). fix-all-1212 사장님 12/12 13:15
 */
export function ybtourRawPeriod(json: unknown): { nights: number; days: number } | null {
  if (!isObj(json) || !isObj(json.schedule)) return null
  const tm = (json.schedule as { scheduleDetailTm?: unknown }).scheduleDetailTm
  if (!Array.isArray(tm)) return null
  const dnum = (v: unknown) => {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(v ?? ''))
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 : null
  }
  for (const r of tm) {
    if (!isObj(r)) continue
    const st = dnum(r.evStartDt), ar = dnum(r.evArriveDt)
    const od = Number(r.outDayDiff), id = Number(r.inDayDiff)
    if (st == null || ar == null || !Number.isInteger(od) || !Number.isInteger(id) || od < 0 || id < 0) continue
    const days = ar - st + 1
    const nights = (ar - id) - (st + od)
    if (days >= 2 && days <= 40 && nights >= 0 && nights <= days - 1 && nights >= days - 3) return { nights, days }
  }
  return null
}

function ybtour(json: unknown): RawContent | null {
  if (!isObj(json) || !isObj(json.schedule) || !Array.isArray((json.schedule as { scheduleDetail?: unknown }).scheduleDetail)) return null
  const days = ybtourRawDays(json as unknown as YbtourRawBundle)
  const period = ybtourRawPeriod(json)
  return {
    source: 'ybtour',
    product: period ? { tripNights: period.nights, tripDays: period.days } : {},
    days: days.map((d) => ({
      day: d.day,
      hotelText: hasValue(d.hotelName) ? d.hotelName.value : undefined,
      breakfastText: hasValue(d.breakfast) ? d.breakfast.value : undefined,
      lunchText: hasValue(d.lunch) ? d.lunch.value : undefined,
      dinnerText: hasValue(d.dinner) ? d.dinner.value : undefined,
    })),
  }
}

/**
 * 롯데관광 원문(coreInfoHtml 「여행상품 핵심정보」 표) 여행기간 칸 'N박M일' 글자 그대로 — fix-all-1212 사장님 12/12 13:15.
 * 이 어댑터는 박·일만 낸다(일차·다른 칸 0).
 */
export function lottetourRawPeriod(json: unknown): { nights: number; days: number } | null {
  if (!isObj(json)) return null
  for (const k of ['coreInfoHtml', 'basicAjaxHtml'] as const) {
    const h = typeof json[k] === 'string' ? (json[k] as string) : ''
    const m = /<th>\s*여행기간\s*<\/th>\s*<td>\s*(\d{1,2})\s*박\s*(\d{1,2})\s*일/u.exec(h)
    if (m) {
      const nights = Number(m[1]), days = Number(m[2])
      if (days >= 2 && days <= 40 && nights >= 0 && nights < days) return { nights, days }
    }
  }
  return null
}

function lottetour(json: unknown): RawContent | null {
  if (!isObj(json) || typeof json.evtCd !== 'string') return null
  const p = lottetourRawPeriod(json)
  // lottetour-ncloud-content-1212: 핵심 POINT(basicAjaxHtml)·선택관광(spotListAjaxHtml) — 원문 글자 그대로
  const c = lottetourNcloudContent(json)
  const opts = c.optionalTours.filter((o) => o.adultPrice != null)
  return {
    source: 'lottetour',
    product: {
      ...(p ? { tripNights: p.nights, tripDays: p.days } : {}),
      ...(c.keyPoints ? { highlightPointsRaw: c.keyPoints } : {}),
      ...(opts.length ? { optionalToursStructured: JSON.stringify(c.optionalTours.map((o) => ({ name: o.name, adultPrice: o.adultPrice, currency: o.currency, ...(o.priceText ? { priceText: o.priceText } : {}) }))) } : {}),
    },
    days: [],
  }
}

/** 교원 저장 원문(NCloud kyowontour/<code>/*.json: tourCode·hidden·tabs{core,…}) → 핵심 포인트(탭1 point[] 제목+본문). key-points-kyowon-body-1212 */
function kyowontour(json: unknown): RawContent | null {
  if (!isObj(json) || !isObj(json.tabs)) return null
  const t = json.tabs as Record<string, unknown>
  if (t.core == null) return null
  const c = parseKyowontourContent({ core: t.core ?? null, schedule: t.schedule ?? null, reservation: t.reservation ?? null, optShop: t.optShop ?? null, detailHtml: typeof json.detailHtml === 'string' ? json.detailHtml : null })
  const hl = c.notices.highlight
  return { source: 'kyowontour', product: hasValue(hl) && hl.value.trim() ? { highlightPointsRaw: hl.value } : {}, days: [] }
}

/** 원문이 기대 모양이 아니면 null (호출부가 BAD_RAW_SHAPE 로 센다) */
export function normalizeSupplier7Raw(supplier: Supplier7, code: string, json: unknown): RawContent | null {
  try {
    if (supplier === 'hanjintour') return hanjin(json)
    if (supplier === 'modetour') return modetour(json, code)
    if (supplier === 'ybtour') return ybtour(json)
    if (supplier === 'lottetour') return lottetour(json)
    if (supplier === 'kyowontour') return kyowontour(json)
  } catch {
    return null
  }
  return null
}
