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
}

export type HanjinContent = {
  included: Got<string[]>
  excluded: Got<string[]>
  /** addExpnCntn 줄 — 독실·선택관광 문구 포함 */
  extraChargeNotes: Got<string[]>
  /** sglrmUseFare 원 단위 숫자. 추가요금 칸(포함·불포함 목록 아님) */
  singleRoom: Got<{ amount: number; currency: 'KRW'; placement: 'extra_charge' }>
  /** 포함/불포함 목록에 독실 줄이 섞였는지 — 섞였으면 true(0 오배치 검사) */
  singleRoomMisplaced: { inIncluded: boolean; inExcluded: boolean }
  guideFee: Got<{ adult: string | null; child: string | null; infant: string | null }>
  optionalTours: Got<{ name: string; price: number | null; currency: string | null }[]>
  shopping: Got<{ count: number; items: string[]; places: string[] }>
  hotelGrade: Got<string>
  mealSummary: Got<string>
  days: HanjinDayContent[]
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
  // 원문에서 목록이 채워진 모양을 본 적이 없다 — 항목 필드명을 추측하지 않는다.
  return why('RAW_HAS_VALUE_PARSED_EMPTY', `optionalList/optionalSubList ${n}건 — 항목 모양 미확인(원문 샘플 필요)`)
}

function shoppingFrom(schedule: unknown, scheduleDetail: unknown): HanjinContent['shopping'] {
  if (!isObj(schedule)) return why('RAW_NOT_STORED', '일정 원문 없음')
  const a = schedule.shoppingList
  const b = isObj(scheduleDetail) ? scheduleDetail.scheduleShoppingList : null
  const n = (Array.isArray(a) ? a.length : 0) + (Array.isArray(b) ? b.length : 0)
  if (n === 0) return val({ count: 0, items: [], places: [] }, R('schedule', 'shoppingList=null · schedule-detail.scheduleShoppingList=null'))
  return why('RAW_HAS_VALUE_PARSED_EMPTY', `shoppingList/scheduleShoppingList ${n}건 — 항목 모양 미확인(원문 샘플 필요)`)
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
  return {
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
    days: daysFrom(raw.schedule),
    notices: {
      additionalGuide: listField(d, 'addGudCntn', 'detail.addGudCntn'),
      coreNote: listField(d, 'gdsCorePntNoteCntn', 'detail.gdsCorePntNoteCntn'),
      needItem: need,
    },
  }
}
