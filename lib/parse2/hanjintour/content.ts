/**
 * parse2 한진관광 — 상품 내용 칸(포함·불포함·선택관광·쇼핑·독실·가이드경비·호텔·식사·일정 본문·유의사항) 추출.
 * 입력은 저장된 원문(행사상세 JSON · 일정 JSON · 필수정보 JSON · 일정상세 JSON)뿐이다. 값 추정·LLM 보정 없음.
 * 칸마다 값(Got.value) 또는 사유(reason). 원문에 목록이 있는데 모양을 본 적 없어 못 읽으면 RAW_HAS_VALUE_PARSED_EMPTY(fail)로 둔다.
 *
 * 원문 필드 ↔ 칸 (녹화·run1 원문 KW41B17 확인, 파일:probe2/run1/screen-raw-KW41B17.json):
 *  event-detail.detail: inclMtrCntn 포함 · ninclMtrCntn 불포함 · addExpnCntn 추가요금 안내(독실·선택관광 문구)
 *    sglrmUseFare 독실(1인실) 사용료 숫자(원) — 포함/불포함 목록과 별개인 '추가요금' 칸 · gdFare/gdChldFare/gdInfntFare 가이드 경비(원문 글자, 통화 포함)
 *    gdsCorePntHtlCntn 호텔 등급 글자(상품 단위) · gdsCorePntMlCntn 식사 요약 · hasOptr 선택관광 유무 · addGudCntn/gdsCorePntNoteCntn 유의사항
 *  schedule: eventScheduleDayList(식사 코드·글자) · lodgList(호텔 한글/영문명·도시) · descList(일정 본문) · tripList(방문지)
 *            optionalList/optionalSubList(선택관광) · shoppingList(쇼핑)
 *  need-item-and-caution: pspVisaCntn · splyCntn · noteCntn
 */
import { readOptionalTourPriceFromPriceField } from '@/lib/parse2/common/option-price-text'
import { airportFrom, durationText, parseHanjintourDateTime } from '@/lib/flight-parser-hanjintour'
import { countriesOfCity, extractHanjintourPlaces, type HanjinPlaceRow } from '@/lib/parse2/hanjintour/places'
import { detectFreeDay, type Parse2FreeDay, type Parse2Stay } from '@/lib/parse2/common/free-day'
import { hasValue, val, why, type Got, type RawRef } from '@/lib/parse2/common/spec'

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim() : null)
const lines = (x: unknown): string[] =>
  (typeof x === 'string' ? x : '')
    .replace(/\r/g, '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)

export type HanjinContentRaw = {
  eventDetail?: unknown | null
  schedule?: unknown | null
  needItem?: unknown | null
  scheduleDetail?: unknown | null
}

export type HanjinMealCell = Got<string>
export type HanjinDayContent = {
  day: number
  body: Got<string>
  spots: Got<string[]>
  hotels: Got<{ nameKr: string | null; nameEn: string | null; city: string | null; gradeCode: string | null; address: Got<string> }[]>
  breakfast: HanjinMealCell
  lunch: HanjinMealCell
  dinner: HanjinMealCell
  /** 자유일정 표시(추천일정 작성은 파서 일이 아님) */
  free?: Parse2FreeDay
  /** 그날 머무는 도시·나라 */
  stay?: Parse2Stay
}

/** 항공 한 구간 — 옛 flightStructured 구간 칸(편명·항공사·출도착 공항 이름·코드·날짜·시각·소요) 전부. 공항 칸(depAirport/arrAirport)은 코드 */
export type HanjinLeg = {
  airline: string | null
  flightNo: string | null
  depAirport: string | null
  arrAirport: string | null
  depTime: string | null
  arrTime: string | null
  depAirportName: string | null
  arrAirportName: string | null
  /** 원문 날짜 칸이 있는 쪽만: 가는 편은 출발일(deptDt), 오는 편은 도착일(rthcDt) — 옛 구조와 같음 */
  depDate: string | null
  arrDate: string | null
  durationText: string | null
}

export type HanjinContent = {
  /** 공급사명 — 이 파서가 읽는 공급사(원문 gdsNo 로 확인) */
  supplierName: Got<string>
  /** 상품 유형 — 노출 분류 경로(catePath)의 상품 종류 마디(예: 패키지여행) */
  productType: Got<string>
  /** 지역 — 분류 경로의 지역 마디들 + 행사상세 나라 목록 */
  region: Got<{ path: string[]; countries: string[] }>
  /** 박·일수 — trPrdNody(일) · trPrdLodgNody(숙박 박수) */
  period: Got<{ days: number; nights: number }>
  /** 상품 설명 원문(소개 3줄·핵심 포인트) — 일정 요약·설명은 이것을 원문 사실로 다시 쓰고, 원문은 검증용으로만 둔다 */
  descriptionRaw: Got<string[]>
  /** 최소 출발 인원 (event-detail minNope) */
  minPax: Got<number>
  /** 항공: 가는 편·오는 편 (event-detail dpfc 계열·rthc 계열) */
  flight: Got<{ out: HanjinLeg; in: HanjinLeg }>
  included: Got<string[]>
  excluded: Got<string[]>
  /** addExpnCntn 줄 — 독실·선택관광 문구 포함 */
  extraChargeNotes: Got<string[]>
  /** sglrmUseFare 원 단위 숫자. 추가요금 칸(포함·불포함 목록 아님) */
  singleRoom: Got<{ amount: number; currency: 'KRW'; placement: 'extra_charge' }>
  /** 포함/불포함 목록에 독실 줄이 섞였는지 — 섞였으면 true(0 오배치 검사) */
  singleRoomMisplaced: { inIncluded: boolean; inExcluded: boolean }
  guideFee: Got<{ adult: string | null; child: string | null; infant: string | null }>
  optionalTours: Got<{ name: string; price: number | null; currency: string | null; priceText?: string }[]>
  /** 상품 핵심 포인트(event-detail.gdsCorePntKyftCntn) — 줄 그대로. 소개 글(descriptionRaw)과 따로 */
  keyPoints: Got<string[]>
  shopping: Got<{ count: number; items: string[]; places: string[] }>
  hotelGrade: Got<string>
  mealSummary: Got<string>
  days: HanjinDayContent[]
  /** 일차별 장소(장소명·도시·나라) — tripList·본문·장소 사전. 사진 키워드는 이 값에서만 나온다 */
  places: HanjinPlaceRow[]
  notices: {
    additionalGuide: Got<string[]>
    coreNote: Got<string[]>
    needItem: Got<{ visa: string | null; supply: string | null; note: string | null }>
  }
}

const R = (raw: string, path: string): RawRef => ({ raw, path })
const SINGLE_ROOM_RE = /독실|1인\s*실|싱글\s*(?:룸|차지|서차지)/u

function detailOf(x: unknown): Obj | null {
  if (!isObj(x)) return null
  return isObj(x.detail) ? x.detail : null
}

function listField(d: Obj | null, key: string, path: string): Got<string[]> {
  if (!d) return why('RAW_NOT_STORED', 'event-detail 원문 없음')
  const l = lines(d[key])
  return l.length ? val(l, R('event-detail', path)) : why('NOT_IN_RAW', `${key} 빈 값`, R('event-detail', path))
}

/**
 * 식사 칸 = 화면이 보여 주는 글자(bf/lnc/dnrMlCntn) 그대로. 글자가 비면 화면도 빈칸이라 코드(ML_TP_*)를 뜻으로 바꾸지 않는다(추정 금지).
 * 코드만 있고 글자가 빈 칸은 NOT_IN_RAW(detail 에 코드 기록) — 화면 대조에서 '빈칸=빈칸'으로 같다.
 */
export function hanjinMealText(code: unknown, text: unknown): HanjinMealCell {
  const t = str(text)
  if (t) return val(t, R('schedule', 'eventScheduleDayList[].*MlCntn'))
  const c = str(code)
  return why('NOT_IN_RAW', c ? `글자 빈칸(화면도 빈칸), 코드 ${c}` : '코드·글자 없음')
}

function daysFrom(schedule: unknown): HanjinDayContent[] {
  if (!isObj(schedule)) return []
  const dayList = Array.isArray(schedule.eventScheduleDayList) ? (schedule.eventScheduleDayList as Obj[]) : []
  const arr = (k: string): Obj[] => (Array.isArray(schedule[k]) ? (schedule[k] as Obj[]) : [])
  const desc = arr('descList')
  const trip = arr('tripList')
  const lodg = arr('lodgList')
  return dayList
    .map((d): HanjinDayContent => {
      const sn = d.schdlDtlSn
      const dayNo = Number(d.schdlDyo)
      const body = desc
        .filter((x) => x.schdlDtlSn === sn)
        .sort((a, b) => Number(a.srtSeq ?? 0) - Number(b.srtSeq ?? 0))
        .map((x) => str(x.amplDescCntn))
        .filter((x): x is string => !!x)
      const spots = trip
        .filter((x) => x.schdlDtlSn === sn && str(x.trdstnNm))
        .sort((a, b) => Number(a.srtSeq ?? 0) - Number(b.srtSeq ?? 0))
        .map((x) => str(x.trdstnNm)!)
      const hotels = lodg
        .filter((x) => x.schdlDtlSn === sn)
        .map((x) => ({
          nameKr: str(x.htlKrnm) ?? str(x.crusKrnm),
          nameEn: str(x.htlEngnm) ?? str(x.crusEngnm),
          city: str(x.cityNm),
          gradeCode: str(x.htlGrdCd),
          address: why<string>('NOT_IN_RAW', '한진 일정 원문에 호텔 주소 필드 없음(lodgList 키: htlKrnm·htlEngnm·cityNm·ltd·lngt·htlDesc·hmpgDesc)'),
        }))
      return {
        day: dayNo,
        body: body.length ? val(body.join('\n'), R('schedule', 'descList[].amplDescCntn')) : why('NOT_IN_RAW', 'descList 빈 값'),
        spots: spots.length ? val(spots, R('schedule', 'tripList[].trdstnNm')) : why('NOT_IN_RAW', 'tripList 방문지 없음'),
        hotels: hotels.some((h) => h.nameKr || h.nameEn)
          ? val(hotels, R('schedule', 'lodgList[]'))
          : why('NOT_IN_RAW', 'lodgList 호텔 없음'),
        breakfast: hanjinMealText(d.bfMlTpCd, d.bfMlCntn),
        lunch: hanjinMealText(d.lncMlTpCd, d.lncMlCntn),
        dinner: hanjinMealText(d.dnrMlTpCd, d.dnrMlCntn),
      }
    })
    .sort((a, b) => a.day - b.day)
}

function optionalFrom(schedule: unknown, hasOptr: boolean | null): HanjinContent['optionalTours'] {
  if (!isObj(schedule)) return why('RAW_NOT_STORED', hasOptr ? 'hasOptr=true 인데 일정 원문(optionalList) 없음' : '일정 원문 없음')
  const a = schedule.optionalList
  const b = schedule.optionalSubList
  const n = (Array.isArray(a) ? a.length : 0) + (Array.isArray(b) ? b.length : 0)
  if (n === 0) {
    if (hasOptr) return why('RAW_HAS_VALUE_PARSED_EMPTY', 'hasOptr=true 인데 optionalList·optionalSubList 비어 있음')
    return val([], R('schedule', 'optionalList=null · optionalSubList=null · event-detail.hasOptr=false'))
  }
  // 저장 원문 모양(12/12 NCloud 확인): optionalList = 관광 머리(optrNm·optrDesc), optionalSubList = 항목(optrArtclNm·adltCst·optrFare '50 USD(미국 달러)').
  // 금액은 요금 글(optrFare)에 통화와 함께 적힌 그대로만 읽는다(환산·추정 없음). 통화 코드(curcd)만으로는 정하지 않는다. 요금 글은 priceText 로 그대로 둔다.
  const subs = (Array.isArray(b) ? b : []).filter(isObj)
  const heads = (Array.isArray(a) ? a : []).filter(isObj)
  const rows: { name: string; price: number | null; currency: string | null; priceText?: string }[] = []
  const used = new Set<string>()
  for (const it of subs) {
    const name = str(it.optrArtclNm) ?? str(it.optrNm)
    if (!name) continue
    const fare = str(it.optrFare)
    const p = readOptionalTourPriceFromPriceField(fare)
    rows.push({ name: name.trim(), price: p ? p.amount : null, currency: p ? p.currency : null, ...(fare ? { priceText: fare } : {}) })
    const k = str(it.cntsStsngOptnNo)
    if (k) used.add(k)
  }
  for (const it of heads) {
    const k = str(it.cntsStsngOptnNo)
    if (k && used.has(k)) continue
    const name = str(it.optrNm)
    if (name) rows.push({ name: name.trim(), price: null, currency: null })
  }
  if (!rows.length) return why('RAW_HAS_VALUE_PARSED_EMPTY', 'optionalList/optionalSubList ' + n + '건 — 이름 칸(optrNm·optrArtclNm) 없음')
  return val(rows, R('schedule', 'optionalSubList[].optrArtclNm|optrFare · optionalList[].optrNm'))
}

function shoppingFrom(schedule: unknown, scheduleDetail: unknown): HanjinContent['shopping'] {
  if (!isObj(schedule)) return why('RAW_NOT_STORED', '일정 원문 없음')
  const a = schedule.shoppingList
  const b = isObj(scheduleDetail) ? scheduleDetail.scheduleShoppingList : null
  const n = (Array.isArray(a) ? a.length : 0) + (Array.isArray(b) ? b.length : 0)
  if (n === 0) return val({ count: 0, items: [], places: [] }, R('schedule', 'shoppingList=null · schedule-detail.scheduleShoppingList=null'))
  return why('RAW_HAS_VALUE_PARSED_EMPTY', `shoppingList/scheduleShoppingList ${n}건 — 항목 모양 미확인(원문 샘플 필요)`)
}

/** 일차마다 자유일정 표시와 그날 머무는 도시·나라(숙박 호텔 도시 우선, 없으면 그날 마지막 장소의 도시). 추천일정 작성은 하지 않는다 */
function withFreeAndStay(days: HanjinDayContent[], rows: HanjinPlaceRow[]): HanjinDayContent[] {
  // 상품 전체 행의 나라(국내 출발지 제외)가 하나뿐이면 사전에 없는 숙박 도시는 그 나라(단일 나라 상품). 둘 이상이면 비운다.
  const productCountries = [...new Set(rows.filter((r) => r.countryBasis !== 'korea-origin').map((r) => r.country).filter((c): c is string => !!c))]
  return days.map((d) => {
    const mine = rows.filter((r) => r.day === d.day && r.city)
    const lastRow = mine[mine.length - 1]
    const hotelCity = hasValue(d.hotels) ? d.hotels.value.map((h) => h.city).filter((c): c is string => !!c).pop() ?? null : null
    const city = hotelCity ?? lastRow?.city ?? null
    // 숙박 도시가 그날 방문지 도시와 다르면 방문지 나라를 붙이지 않고 사전에서 그 도시의 나라를 본다(예: 자그레브 관광 뒤 보히니 숙박 → 슬로베니아). 사전이 한 나라로 정하지 못하면 비운다.
    const sameCity = mine.filter((r) => r.city === city && r.country).pop()?.country ?? null
    const dictOfCity = city ? countriesOfCity(city) : []
    const country = hotelCity
      ? sameCity ?? (dictOfCity.length === 1 ? dictOfCity[0]! : dictOfCity.length === 0 && productCountries.length === 1 ? productCountries[0]! : null)
      : (sameCity ?? mine.filter((r) => r.country).pop()?.country ?? null)
    const src = R('schedule', 'lodgList[].cityNm|tripList[].cityKorNm|nationKorNm')
    return {
      ...d,
      free: detectFreeDay({ title: null, route: hasValue(d.spots) ? d.spots.value.join(' - ') : '', body: hasValue(d.body) ? d.body.value : '', spots: hasValue(d.spots) ? d.spots.value : [] }),
      stay: {
        city: city ? val(city, src) : why<string>('NOT_IN_RAW', '그날 숙박 호텔·방문지에 도시 없음', src),
        country: country ? val(country, src) : why<string>('NOT_IN_RAW', '그날 도시의 나라를 원문·장소 사전에서 못 찾음', src),
      },
    }
  })
}

export function extractHanjintourContent(raw: HanjinContentRaw): HanjinContent {
  const d = detailOf(raw.eventDetail)
  const included = listField(d, 'inclMtrCntn', 'detail.inclMtrCntn')
  const excluded = listField(d, 'ninclMtrCntn', 'detail.ninclMtrCntn')
  const extra = listField(d, 'addExpnCntn', 'detail.addExpnCntn')
  const fare = d && typeof d.sglrmUseFare === 'number' ? d.sglrmUseFare : null
  const singleRoom: HanjinContent['singleRoom'] = !d
    ? why('RAW_NOT_STORED', 'event-detail 원문 없음')
    : fare != null && fare > 0
      ? val({ amount: fare, currency: 'KRW' as const, placement: 'extra_charge' as const }, R('event-detail', 'detail.sglrmUseFare'))
      : why('NOT_IN_RAW', 'sglrmUseFare 없음·0(독실료 문의형 문구는 extraChargeNotes)')
  const misplaced = (g: Got<string[]>) => hasValue(g) && g.value.some((l) => SINGLE_ROOM_RE.test(l))
  const guide: HanjinContent['guideFee'] = !d
    ? why('RAW_NOT_STORED', 'event-detail 원문 없음')
    : str(d.gdFare) || str(d.gdChldFare) || str(d.gdInfntFare)
      ? val({ adult: str(d.gdFare), child: str(d.gdChldFare), infant: str(d.gdInfntFare) }, R('event-detail', 'detail.gdFare|gdChldFare|gdInfntFare'))
      : why('NOT_IN_RAW', 'gdFare 계열 없음')
  const grade = d && str(d.gdsCorePntHtlCntn) ? val(str(d.gdsCorePntHtlCntn)!, R('event-detail', 'detail.gdsCorePntHtlCntn')) : d ? why<string>('NOT_IN_RAW', 'gdsCorePntHtlCntn 없음') : why<string>('RAW_NOT_STORED', 'event-detail 원문 없음')
  const mealSum = d && str(d.gdsCorePntMlCntn) ? val(str(d.gdsCorePntMlCntn)!, R('event-detail', 'detail.gdsCorePntMlCntn')) : d ? why<string>('NOT_IN_RAW', 'gdsCorePntMlCntn 없음') : why<string>('RAW_NOT_STORED', 'event-detail 원문 없음')
  const ni = isObj(raw.needItem) ? raw.needItem : null
  const need: HanjinContent['notices']['needItem'] = ni
    ? str(ni.pspVisaCntn) || str(ni.splyCntn) || str(ni.noteCntn)
      ? val({ visa: str(ni.pspVisaCntn), supply: str(ni.splyCntn), note: str(ni.noteCntn) }, R('need-item-and-caution', 'pspVisaCntn|splyCntn|noteCntn'))
      : why('NOT_IN_RAW', 'need-item 필드 모두 비어 있음')
    : why('RAW_NOT_STORED', 'need-item-and-caution 원문 없음')
  const E = (g: string) => R('event-detail', `detail.${g}`)
  const hm = (h: unknown, m: unknown) => (str(h) && str(m) ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` : null)
  const leg = (p: 'dpfc' | 'rthc'): HanjinLeg => ({
    airline: d ? str(d[`${p}ArlnNm`]) : null,
    flightNo: d ? str(d[`${p}FltschNm`]) : null,
    depAirport: d ? str(d[`${p}DprtArptCd`]) : null,
    arrAirport: d ? str(d[`${p}DestArptCd`]) : null,
    depTime: d ? hm(d[`${p}DprtTofHr`], d[`${p}DprtTofMi`]) : null,
    arrTime: d ? hm(d[`${p}DestArvlHr`], d[`${p}DestArvlMi`]) : null,
    depAirportName: d ? airportFrom(d[`${p}DprtArptCd`], d[`${p}DprtArptCtyNm`]).name : null,
    arrAirportName: d ? airportFrom(d[`${p}DestArptCd`], d[`${p}DestArptCtyNm`]).name : null,
    depDate: d && p === 'dpfc' ? parseHanjintourDateTime(d.deptDt).date : null,
    arrDate: d && p === 'rthc' ? parseHanjintourDateTime(d.rthcDt).date : null,
    durationText: d ? durationText(d[`${p}FlygRqurTm`], d[`${p}FlygRqurMi`]) : null,
  })
  const NODATA = <T,>(): Got<T> => why<T>('RAW_NOT_STORED', 'event-detail 원문 없음')
  const cate = d && str(d.catePath) ? str(d.catePath)!.split('>').map((x) => x.trim()).filter(Boolean) : []
  const countries = d && Array.isArray(d.displayCountries) ? (d.displayCountries as unknown[]).filter(isObj).map((x) => str(x.rgnKrnm)).filter((x): x is string => !!x && x !== '대한민국') : []
  const descLines = d ? [d.gdsItrd1Val, d.gdsItrd2Val, d.gdsItrd3Val].map(str).filter((x): x is string => !!x).flatMap((x) => x.split('\n').map((l) => l.trim()).filter(Boolean)) : []
  const keyLines = d && str(d.gdsCorePntKyftCntn) ? str(d.gdsCorePntKyftCntn)!.split('\n').map((l) => l.trim()).filter(Boolean) : []
  const placeRows = extractHanjintourPlaces(raw.schedule, raw.eventDetail)
  const out1 = leg('dpfc')
  const in1 = leg('rthc')
  return {
    supplierName: d && str(d.gdsNo) ? val('한진관광', R('event-detail', 'detail.gdsNo(한진관광 상품번호)')) : d ? why<string>('NOT_IN_RAW', 'gdsNo 없음') : NODATA<string>(),
    productType: !d ? NODATA<string>() : cate.length >= 2 ? val(cate[1]!, E('catePath')) : why<string>('NOT_IN_RAW', 'catePath 없음'),
    region: !d ? NODATA<{ path: string[]; countries: string[] }>() : cate.length >= 3 || countries.length ? val({ path: cate.slice(2), countries }, E('catePath|displayCountries')) : why('NOT_IN_RAW', 'catePath·displayCountries 없음'),
    period: !d ? NODATA<{ days: number; nights: number }>() : typeof d.trPrdNody === 'number' && typeof d.trPrdLodgNody === 'number' ? val({ days: d.trPrdNody, nights: d.trPrdLodgNody }, E('trPrdNody|trPrdLodgNody')) : why('NOT_IN_RAW', 'trPrdNody·trPrdLodgNody 없음'),
    descriptionRaw: !d ? NODATA<string[]>() : descLines.length ? val(descLines, E('gdsItrd1Val|gdsItrd2Val|gdsItrd3Val')) : why<string[]>('NOT_IN_RAW', '소개 칸 모두 비어 있음'),
    keyPoints: !d ? NODATA<string[]>() : keyLines.length ? val(keyLines, E('gdsCorePntKyftCntn')) : why<string[]>('NOT_IN_RAW', '핵심 포인트 칸(gdsCorePntKyftCntn) 비어 있음'),
    minPax: !d ? NODATA<number>() : typeof d.minNope === 'number' && d.minNope > 0 ? val(d.minNope, E('minNope')) : why<number>('NOT_IN_RAW', 'minNope 없음·0'),
    flight: !d ? NODATA<{ out: HanjinLeg; in: HanjinLeg }>() : out1.flightNo || in1.flightNo || out1.airline ? val({ out: out1, in: in1 }, E('dpfc*|rthc*')) : why('NOT_IN_RAW', 'dpfc*/rthc* 항공 칸 비어 있음'),
    included,
    excluded,
    extraChargeNotes: extra,
    singleRoom,
    singleRoomMisplaced: { inIncluded: misplaced(included), inExcluded: misplaced(excluded) },
    guideFee: guide,
    optionalTours: optionalFrom(raw.schedule, d ? d.hasOptr === true : null),
    shopping: shoppingFrom(raw.schedule, raw.scheduleDetail),
    hotelGrade: grade,
    mealSummary: mealSum,
    days: withFreeAndStay(daysFrom(raw.schedule), placeRows),
    places: placeRows,
    notices: {
      additionalGuide: listField(d, 'addGudCntn', 'detail.addGudCntn'),
      coreNote: listField(d, 'gdsCorePntNoteCntn', 'detail.gdsCorePntNoteCntn'),
      needItem: need,
    },
  }
}
