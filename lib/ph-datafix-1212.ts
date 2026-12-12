/**
 * 필리핀 상품 저장값 고치기(사장님 2026-12-12 07:55 「제안대로 서버 작업으로 쓰고(남은 잘못된 문구 포함) 장소 사전도 고쳐서 PR 하나로 올려」).
 * 07:53 보고 표 — 저장 원문으로 확인된 값만. 원문으로 확인 안 되는 칸(pkg-hn-0317·0370 공항, pkg-hn-0298 4일차 도시, pkg-lt-0102 1일차)은 비워 둔다.
 *  - 쓰는 칸: Product.departureAirportLabel(2개), Product.schedule JSON 안 일차 칸(title·routeText·description·cities·imageKeyword), ItineraryDay.city(pkg-lt-0102 1~4일차).
 *    제목(Product.title)·가격·스키마·상태 변경 0, DELETE 0, 원문(supplierOriginal·rawMeta) 변경 0(rawBlock·heroImageBundle 은 아래 12-12 08:55 공지 글자만).
 *  - 쓰기 전 확인: 칸마다 지금 값이 정해 둔 옛 값과 똑같아야 한다. 하나라도 다르면 아무것도 쓰지 않는다.
 *  - 쓰기 전 대상 행 전체(Product 전 칸·ItineraryDay 전 칸)를 NCloud 비공개 백업(`ph-datafix-1212/<run시각>/backup/...`). 백업 실패면 쓰지 않는다.
 *  - 한 트랜잭션 안에서 쓰고, 쓴 행 수가 계획(Product 12·ItineraryDay 쓰기 10)과 다르면 전부 되돌린다. 쓴 뒤 다시 읽어 새 값을 확인한다.
 *  - 공급사 요청 0(이 모듈에는 네트워크 호출이 없다 — deps 로 DB·NCloud 만).
 *  - 요청 행 `ph-datafix-1212:request` 가 있을 때만 한 번 돈다(배포만으로는 안 돈다).
 * 12-12 08:36 사장님 「클락 1일차는 새 문장으로 가」「원문 칸 공지 문장도 지워」 + 6일차 키워드(cmx6ohrka1ynkrparrsb2kecs 남미 상품):
 *  - 6일차 imageKeyword 가 정확히 빈 글자일 때만 「Salar de Uyuni salt flats mirror Bolivia」(저장 원문 6일차 「콜차니 마을 - 소금사막」·공급사 원문 「우유니 소금사막」). 9일차는 원문이 없어 쓰지 않는다(02:00 수집 뒤 확인).
 *  - pkg-lt-0102 1일차 ItineraryDay.summaryTextRaw 에서 보호자 입국·전자담배 공지 문장만 뺀다(다른 글자 그대로).
 * 12-12 08:55 사장님 「rawBlock과 사진 묶음의 공지 글자도 지워」:
 *  - pkg-lt-0102 1~4일차 ItineraryDay.rawBlock, 3일차 heroImageBundle 에서 공지 글자만 뺀다. 지금 값의 길이·sha256 이 2026-12-12 SELECT 값과 같을 때만,
 *    정해 둔 글자 조각이 정확히 1번씩 있을 때만 쓴다(문자열 그대로 잘라 내므로 JSON 모양·다른 글자는 그대로).
 * REGRESSION-FREEZE[ph-datafix-1212]: manifest
 */
import { createHash } from 'node:crypto'
import { airportOfKoreanText } from '@/lib/parse2/common/departure-raw'

export type DayField = 'title' | 'routeText' | 'description' | 'cities' | 'imageKeyword'
/** from: 지금 저장값(정확히 같아야 씀). cities 의 from 은 null 이면 '없음 또는 빈 배열' */
export type DayOp = { day: number; field: DayField; from: string | string[] | null; to: string | string[]; evidence: string }
export type AirportOp = { id: string; slug: string; from: null; to: 'incheon'; evidence: string }
export type ScheduleTarget = { id: string; slug: string; ops: DayOp[] }
export type ItineraryTextField = 'rawBlock' | 'heroImageBundle'
/** 지금 값(길이·sha256 이 정확히 같아야 씀)에서 cut 의 [찾을 글자, 바꿀 글자] 를 1번씩만 바꾼다 */
export type ItineraryTextOp = {
  productId: string
  day: number
  field: ItineraryTextField
  fromLength: number
  fromSha256: string
  cut: ReadonlyArray<readonly [string, string]>
  evidence: string
}
export type ItinerarySummaryOp = { productId: string; day: number; from: string; to: string; evidence: string }
export type ItineraryCityOp = { productId: string; day: number; from: string; to: string | null; evidence: string }

const NOTICE_D1_TITLE = '아버지가 보호자로 입국할 경우 · 전자담배 사용금지 관련 공지'
const NOTICE_CITY = '세부 · 전자담배 사용금지 관련 공지'
/** pkg-lt-0102 1일차 summaryTextRaw — 앞 두 문장이 공지 글자, 셋째 문장은 공지 없음(그대로 둔다) */
const SUMMARY_D1_FROM =
  '인천에서 출발해 아버지가 보호자로 입국할 경우에서 도착합니다. 어머니가 보호자로 입국 할 경우와 전자담배 사용금지 관련 공지를 둘러봅니다. 첫날 리듬을 맞추며 일정을 이어갑니다.'
const SUMMARY_D1_TO = '첫날 리듬을 맞추며 일정을 이어갑니다.'
/** ' · 전자담배 사용금지 관련 공지' */
const NOTICE_SUFFIX = NOTICE_CITY.slice('세부'.length)
/** 1일차 공지 두 문장(뒤 공백 포함) */
const SUMMARY_D1_CUT = SUMMARY_D1_FROM.slice(0, SUMMARY_D1_FROM.length - SUMMARY_D1_TO.length)
const LT0102 = 'cmv3uepe50h4sd11e4jfobdvv'

export const PH_DATAFIX_1212 = {
  requestKey: 'ph-datafix-1212:request',
  runKey: 'ph-datafix-1212:run',
  prefix: 'ph-datafix-1212',
  airport: [
    { id: 'cmth95es8000smvrssw7ardxw', slug: 'fit-hn-0041', from: null, to: 'incheon', evidence: '출발일 행 outboundDepartureAirport 「인천국제공항」, 1일차 「인천에서 출발하여 보홀로」' },
    { id: 'cmx0fyboq000vih4iqminrrsr', slug: 'pkg-hn-0315', from: null, to: 'incheon', evidence: '하나뿐인 출발일 행 「인천국제공항」, 5일차 「인천 귀국」' },
  ] as readonly AirportOp[],
  schedule: [
    {
      id: 'cmv3uepe50h4sd11e4jfobdvv',
      slug: 'pkg-lt-0102',
      ops: [
        { day: 1, field: 'title', from: NOTICE_D1_TITLE, to: '', evidence: '원문 미확인, 비워 둠(원문도 같은 공지 글자뿐)' },
        { day: 1, field: 'routeText', from: '아버지가 보호자로 입국할 경우 - 어머니가 보호자로 입국 할 경우 - 전자담배 사용금지 관련 공지', to: '', evidence: '원문 미확인, 비워 둠' },
        {
          day: 1,
          field: 'description',
          from: '인천에서 출발해 아버지가 보호자로 입국할 경우에서 도착합니다. 어머니가 보호자로 입국 할 경우와 전자담배 사용금지 관련 공지를 둘러봅니다. 첫날 리듬을 맞추며 일정을 이어갑니다.',
          to: '',
          evidence: '원문 미확인, 비워 둠',
        },
        { day: 2, field: 'title', from: NOTICE_CITY, to: '세부', evidence: '공지 글자만 뺌' },
        { day: 2, field: 'routeText', from: '세부 - 재래시장, 과일가게 - 전자담배 사용금지 관련 공지', to: '세부 - 재래시장, 과일가게', evidence: '공지 글자만 뺌' },
        { day: 3, field: 'title', from: NOTICE_CITY, to: '세부', evidence: '공지 글자만 뺌' },
        { day: 3, field: 'routeText', from: '세부 - 아일랜드 호핑 - 전자담배 사용금지 관련 공지', to: '세부 - 아일랜드 호핑', evidence: '공지 글자만 뺌' },
        { day: 4, field: 'title', from: NOTICE_CITY, to: '세부', evidence: '공지 글자만 뺌' },
        { day: 4, field: 'routeText', from: '세부 - 라푸라푸기념비 등 - 전자담배 사용금지 관련 공지', to: '세부 - 라푸라푸기념비 등', evidence: '공지 글자만 뺌' },
      ],
    },
    {
      id: 'cmwhteiz20d4hfbfnaax9uvyp',
      slug: 'hanjin-clark-cmwhteiz',
      ops: [
        { day: 1, field: 'routeText', from: 'Perth Kings Park skyline', to: '클락', evidence: '1일차 원문 「[00:30] 클락 국제공항 도착 … Welcome to Clark … 호텔 체크인」, 호텔 「더 퍼스트 클락 호텔」' },
        { day: 1, field: 'cities', from: null, to: ['클락'], evidence: '1일차 원문 클락 국제공항 도착·클락 호텔' },
        { day: 1, field: 'imageKeyword', from: 'Perth Kings Park', to: 'Clark', evidence: '1일차 원문 「Welcome to Clark」' },
        {
          day: 1,
          field: 'description',
          from: '인천에서 출발하여 퍼스에 도착한 뒤 킹스 파크 스카이라인으로 이동합니다. 이곳에서 아름다운 도시 전경을 감상하며 첫날 일정을 여유롭게 시작하시면 됩니다.',
          to: '인천 국제공항에서 출발해 클락 국제공항에 도착한 뒤 호텔에 체크인합니다.',
          evidence: '1일차 원문 「인천 국제공항 출발 (아시아나항공 OZ707편) … 클락 국제공항 도착 … 호텔 체크인」(퍼스 두 문장은 원문에 없음)',
        },
        { day: 5, field: 'routeText', from: 'Perth Kings Park skyline', to: '클락', evidence: '5일차 원문 「[01:35] 클락 국제공항 출발 … 인천 국제공항 도착」' },
        {
          day: 5,
          field: 'description',
          from: '퍼스 킹스 파크 스카이라인에서 모든 일정을 갈무리하고 귀국길에 오릅니다. 공항으로 이동하여 비행기에 탑승하며 이번 여행의 모든 순서를 마칩니다.',
          to: '공항으로 이동하여 비행기에 탑승하며 이번 여행의 모든 순서를 마칩니다.',
          evidence: '퍼스 문장만 뺌(5일차 원문은 클락 국제공항 출발)',
        },
      ],
    },
    { id: 'cmwh376pa000p3osm1s2zkute', slug: 'pkg-yb-0180', ops: [{ day: 2, field: 'cities', from: null, to: ['보라카이'], evidence: 'ItineraryDay 2일차 도시 「보라카이」, 경로 「보라카이 - 체험 다이빙 - 휴먼드론」' }] },
    { id: 'cmwtgg3z81zr6qx3a3yc7kh3u', slug: 'pkg-yb-0236', ops: [{ day: 2, field: 'cities', from: null, to: ['세부'], evidence: 'ItineraryDay 2일차 도시 「세부」' }] },
    { id: 'cmwtg8hpe1z0eqx3a87vwk4p3', slug: 'pkg-yb-0233', ops: [{ day: 2, field: 'cities', from: null, to: ['세부'], evidence: 'ItineraryDay 2일차 도시 「세부」' }] },
    { id: 'cmwtfo12q1vf7qx3ats3kwrse', slug: 'pkg-yb-0230', ops: [{ day: 2, field: 'cities', from: null, to: ['세부'], evidence: 'ItineraryDay 2일차 도시 「세부」' }] },
    { id: 'cmx3gywrm001pervcovs0r0p9', slug: 'pkg-hn-0358', ops: [{ day: 3, field: 'cities', from: null, to: ['세부'], evidence: 'ItineraryDay 3일차 도시 「세부」' }] },
    { id: 'cmx4wzxoz00dprpar1rsb403h', slug: 'pkg-hn-0375', ops: [{ day: 2, field: 'cities', from: null, to: ['보홀'], evidence: '2일차 경로 「보홀 펀다이빙 - 보홀 다이빙 포인트맵」' }] },
    { id: 'cmx4wxxue006hrparqaz8a5dr', slug: 'pkg-hn-0374', ops: [{ day: 4, field: 'cities', from: null, to: ['세부'], evidence: 'ItineraryDay 4일차 도시 「모알보알 - 세부」(리틀 암스테르담은 시라오 가든 별명)' }] },
    {
      id: 'cmx6ohrka1ynkrparrsb2kecs',
      slug: 'modetour-south-america-SWZQ18KE77',
      ops: [
        {
          day: 6,
          field: 'imageKeyword',
          from: '',
          to: 'Salar de Uyuni salt flats mirror Bolivia',
          evidence: '6일차 동선 「콜차니 마을 - 소금사막 - STARS WATCHING TOUR」, 공급사 원문 「우유니 관광 … 우유니 소금사막」(9일차는 원문 items 가 비어 쓰지 않음)',
        },
      ],
    },
  ] as readonly ScheduleTarget[],
  itineraryCity: [
    { productId: 'cmv3uepe50h4sd11e4jfobdvv', day: 1, from: NOTICE_D1_TITLE, to: null, evidence: '원문 미확인, 비워 둠' },
    { productId: 'cmv3uepe50h4sd11e4jfobdvv', day: 2, from: NOTICE_CITY, to: '세부', evidence: '공지 글자만 뺌' },
    { productId: 'cmv3uepe50h4sd11e4jfobdvv', day: 3, from: NOTICE_CITY, to: '세부', evidence: '공지 글자만 뺌' },
    { productId: 'cmv3uepe50h4sd11e4jfobdvv', day: 4, from: NOTICE_CITY, to: '세부', evidence: '공지 글자만 뺌' },
  ] as readonly ItineraryCityOp[],
  itinerarySummary: [
    { productId: 'cmv3uepe50h4sd11e4jfobdvv', day: 1, from: SUMMARY_D1_FROM, to: SUMMARY_D1_TO, evidence: '공지 글자가 든 앞 두 문장만 뺌, 셋째 문장은 그대로(rawBlock 원문은 손대지 않음)' },
  ] as readonly ItinerarySummaryOp[],
  itineraryText: [
    {
      productId: LT0102,
      day: 1,
      field: 'rawBlock',
      fromLength: 194,
      fromSha256: '60dab3e6cb5fceea296217c8ae8e4ea3b46c93ad72fd26381ba2db57492b3998',
      cut: [
        [`"title":"${NOTICE_D1_TITLE}"`, '"title":""'],
        [SUMMARY_D1_CUT, ''],
      ],
      evidence: '제목 공지 글자 전부·설명 앞 공지 두 문장만 뺌(imageKeyword·셋째 문장 그대로)',
    },
    { productId: LT0102, day: 2, field: 'rawBlock', fromLength: 130, fromSha256: '23328d34417a6313d15736c980fa97c970218a6e645cec8d7f3a72d776e5ac47', cut: [[NOTICE_SUFFIX, '']], evidence: '제목 「세부 · 전자담배 사용금지 관련 공지」→「세부」' },
    { productId: LT0102, day: 3, field: 'rawBlock', fromLength: 139, fromSha256: 'b12a8d4e46d66329a77572ee58c60a700766e8da9ce3b548dc54a18babbc7431', cut: [[NOTICE_SUFFIX, '']], evidence: '제목 「세부 · 전자담배 사용금지 관련 공지」→「세부」' },
    { productId: LT0102, day: 4, field: 'rawBlock', fromLength: 132, fromSha256: 'c3af7eccd1ba4faf727be628d07393ca7a5ec601f1c69af10b85b9ef72d4fc8f', cut: [[NOTICE_SUFFIX, '']], evidence: '제목 「세부 · 전자담배 사용금지 관련 공지」→「세부」' },
    {
      productId: LT0102,
      day: 3,
      field: 'heroImageBundle',
      fromLength: 1598,
      fromSha256: '7b77cbf072da9dc40b27b31943b752afeb9c5036645d7b87932d06444fa31449',
      cut: [[NOTICE_SUFFIX, '']],
      evidence: 'backupPlaceName 「세부 · 전자담배 사용금지 관련 공지」→「세부」(공지 글자는 이 한 곳뿐, 다른 칸 그대로)',
    },
  ] as readonly ItineraryTextOp[],
  /** 계획 행 수 — Product(공항 2 + 일정 10) · ItineraryDay 쓰기 10(도시 4 + 1일차 설명 1 + rawBlock 4 + 3일차 사진 묶음 1, 행은 1~4일차 4줄) */
  plannedProductRows: 12,
  plannedItineraryRows: 10,
} as const

export type DatafixProductRow = { id: string; departureAirportLabel: string | null; localDepartureTag: string[]; schedule: string | null; departureAirports: Array<string | null> }
export type DatafixItineraryRow = {
  productId: string
  day: number
  city: string | null
  summaryTextRaw: string | null
  rawBlock?: string | null
  heroImageBundle?: string | null
}

const NOTICE_WORD_RE = /보호자|전자담배|사용금지/

function sha256(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex')
}

function countOf(hay: string, needle: string): number {
  return needle ? hay.split(needle).length - 1 : 0
}

/** rawBlock·heroImageBundle 글자 자르기(순수). 지금 값이 정해 둔 옛 값(길이·sha256)과 다르거나 조각이 1번이 아니면 ok:false */
export function applyTextOp(cur: string | null | undefined, op: ItineraryTextOp): { ok: boolean; why: string; next: string | null } {
  if (typeof cur !== 'string') return { ok: false, why: 'text_missing', next: null }
  if (cur.length !== op.fromLength || sha256(cur) !== op.fromSha256) return { ok: false, why: 'text_changed', next: null }
  let next = cur
  for (const [find, put] of op.cut) {
    if (countOf(next, find) !== 1) return { ok: false, why: 'cut_not_once', next: null }
    next = next.replace(find, () => put)
  }
  if (NOTICE_WORD_RE.test(next)) return { ok: false, why: 'notice_left', next: null }
  try {
    JSON.parse(next)
  } catch {
    return { ok: false, why: 'not_json_after', next: null }
  }
  return { ok: true, why: 'ok', next }
}

/** 다시 읽기: 잘라 낸 뒤 길이·공지 글자 없음·JSON(순수) */
function textOpApplied(cur: string | null | undefined, op: ItineraryTextOp): boolean {
  if (typeof cur !== 'string') return false
  const want = op.fromLength - op.cut.reduce((n, [f, p]) => n + f.length - p.length, 0)
  if (cur.length !== want || NOTICE_WORD_RE.test(cur)) return false
  try {
    JSON.parse(cur)
    return true
  } catch {
    return false
  }
}

export type DatafixCheck = { key: string; ok: boolean; why: string }

function sameValue(field: DayField, cur: unknown, from: DayOp['from']): boolean {
  if (field === 'cities' && from === null) return cur == null || (Array.isArray(cur) && cur.length === 0)
  if (Array.isArray(from)) return Array.isArray(cur) && cur.length === from.length && cur.every((x, i) => x === from[i])
  return cur === from
}

/** 저장 일정 JSON 에 칸 바꾸기를 적용(순수). 옛 값이 하나라도 다르면 ok:false, 문자열은 그대로. */
export function applyDayOps(schedule: string | null, ops: readonly DayOp[]): { ok: boolean; why: string; next: string | null } {
  let arr: unknown
  try {
    arr = JSON.parse(String(schedule ?? ''))
  } catch {
    return { ok: false, why: 'schedule_not_json', next: null }
  }
  if (!Array.isArray(arr)) return { ok: false, why: 'schedule_not_array', next: null }
  const rows = arr.map((r) => (r && typeof r === 'object' ? { ...(r as Record<string, unknown>) } : r))
  for (const op of ops) {
    const hits = rows.filter((r) => r && typeof r === 'object' && Number((r as Record<string, unknown>).day) === op.day) as Record<string, unknown>[]
    if (hits.length !== 1) return { ok: false, why: `day_${op.day}_rows:${hits.length}`, next: null }
    const r = hits[0]!
    if (!sameValue(op.field, r[op.field], op.from)) return { ok: false, why: `changed:day${op.day}.${op.field}`, next: null }
    r[op.field] = Array.isArray(op.to) ? [...op.to] : op.to
  }
  return { ok: true, why: 'ok', next: JSON.stringify(rows) }
}

/** 다시 읽은 일정에 새 값이 들어갔는지(순수) */
export function dayOpsApplied(schedule: string | null, ops: readonly DayOp[]): boolean {
  return applyDayOps(schedule, ops.map((o) => ({ ...o, from: o.to, to: o.to }))).ok
}

/** 쓰기 전 확인(순수) — 전부 ok 여야 쓴다 */
export function checkDatafix(products: readonly DatafixProductRow[], days: readonly DatafixItineraryRow[]): { ok: boolean; checks: DatafixCheck[] } {
  const k = PH_DATAFIX_1212
  const byId = new Map(products.map((r) => [r.id, r]))
  const checks: DatafixCheck[] = []
  for (const a of k.airport) {
    const r = byId.get(a.id)
    const key = `airport:${a.slug}`
    if (!r) checks.push({ key, ok: false, why: 'not_found' })
    else if (r.departureAirportLabel !== null) checks.push({ key, ok: false, why: `label_changed:${r.departureAirportLabel}` })
    else if ((r.localDepartureTag ?? []).length) checks.push({ key, ok: false, why: `tag_present:${r.localDepartureTag.join('+')}` })
    else {
      // 저장 출발일 행의 가는편 출발 공항이 인천인 것이 있고, 다른 공항은 없어야 한다(원문 근거)
      const set = new Set(r.departureAirports.map((x) => (x ? airportOfKoreanText(x) : null)).filter(Boolean))
      if (set.size !== 1 || !set.has('incheon')) checks.push({ key, ok: false, why: `departure_rows_airport:${[...set].join('+') || 'none'}` })
      else checks.push({ key, ok: true, why: 'ok' })
    }
  }
  for (const t of k.schedule) {
    const r = byId.get(t.id)
    const key = `schedule:${t.slug}`
    if (!r) {
      checks.push({ key, ok: false, why: 'not_found' })
      continue
    }
    const a = applyDayOps(r.schedule, t.ops)
    checks.push({ key, ok: a.ok, why: a.why })
  }
  for (const c of k.itineraryCity) {
    const hits = days.filter((d) => d.productId === c.productId && d.day === c.day)
    const key = `itineraryDay:${c.productId}:${c.day}`
    if (hits.length !== 1) checks.push({ key, ok: false, why: `rows:${hits.length}` })
    else if (hits[0]!.city !== c.from) checks.push({ key, ok: false, why: 'city_changed' })
    else checks.push({ key, ok: true, why: 'ok' })
  }
  for (const c of k.itinerarySummary) {
    const hits = days.filter((d) => d.productId === c.productId && d.day === c.day)
    const key = `itinerarySummary:${c.productId}:${c.day}`
    if (hits.length !== 1) checks.push({ key, ok: false, why: `rows:${hits.length}` })
    else if (hits[0]!.summaryTextRaw !== c.from) checks.push({ key, ok: false, why: 'summary_changed' })
    else checks.push({ key, ok: true, why: 'ok' })
  }
  for (const c of k.itineraryText) {
    const hits = days.filter((d) => d.productId === c.productId && d.day === c.day)
    const key = `itineraryText:${c.productId}:${c.day}:${c.field}`
    if (hits.length !== 1) checks.push({ key, ok: false, why: `rows:${hits.length}` })
    else {
      const a = applyTextOp(hits[0]![c.field], c)
      checks.push({ key, ok: a.ok, why: a.why })
    }
  }
  const want = k.airport.length + k.schedule.length + k.itineraryCity.length + k.itinerarySummary.length + k.itineraryText.length
  return { ok: checks.length === want && checks.every((c) => c.ok), checks }
}

export type DatafixWrite =
  | { kind: 'airport'; id: string; to: 'incheon' }
  | { kind: 'schedule'; id: string; fromSchedule: string; toSchedule: string }
  | { kind: 'itineraryCity'; productId: string; day: number; from: string; to: string | null }
  | { kind: 'itinerarySummary'; productId: string; day: number; from: string; to: string }
  | { kind: 'itineraryText'; productId: string; day: number; field: ItineraryTextField; from: string; to: string }

/** 확인이 끝난 행으로 쓸 목록(순수) */
/** days 를 안 주면 rawBlock·사진 묶음 쓰기는 목록에 넣지 않는다(그 경우 행 수가 계획과 달라 트랜잭션이 되돌려진다) */
export function planDatafixWrites(products: readonly DatafixProductRow[], days?: readonly DatafixItineraryRow[]): DatafixWrite[] {
  const k = PH_DATAFIX_1212
  const byId = new Map(products.map((r) => [r.id, r]))
  const out: DatafixWrite[] = k.airport.map((a) => ({ kind: 'airport', id: a.id, to: a.to }))
  for (const t of k.schedule) {
    const r = byId.get(t.id)!
    out.push({ kind: 'schedule', id: t.id, fromSchedule: r.schedule!, toSchedule: applyDayOps(r.schedule, t.ops).next! })
  }
  for (const c of k.itineraryCity) out.push({ kind: 'itineraryCity', productId: c.productId, day: c.day, from: c.from, to: c.to })
  for (const c of k.itinerarySummary) out.push({ kind: 'itinerarySummary', productId: c.productId, day: c.day, from: c.from, to: c.to })
  for (const c of days ? k.itineraryText : []) {
    const d = days!.find((x) => x.productId === c.productId && x.day === c.day)
    const cur = d?.[c.field]
    const a = applyTextOp(cur, c)
    if (!a.ok || typeof cur !== 'string') throw new Error(`ph_datafix_1212_text_plan:${c.day}:${c.field}:${a.why}`)
    out.push({ kind: 'itineraryText', productId: c.productId, day: c.day, field: c.field, from: cur, to: a.next! })
  }
  return out
}

/** 다시 읽기 확인(순수) */
export function verifyDatafixAfter(products: readonly DatafixProductRow[], days: readonly DatafixItineraryRow[]): DatafixCheck[] {
  const k = PH_DATAFIX_1212
  const byId = new Map(products.map((r) => [r.id, r]))
  const out: DatafixCheck[] = []
  for (const a of k.airport) out.push({ key: `airport:${a.slug}`, ok: byId.get(a.id)?.departureAirportLabel === a.to, why: String(byId.get(a.id)?.departureAirportLabel ?? '') })
  for (const t of k.schedule) out.push({ key: `schedule:${t.slug}`, ok: dayOpsApplied(byId.get(t.id)?.schedule ?? null, t.ops), why: '' })
  for (const c of k.itineraryCity) {
    const d = days.find((x) => x.productId === c.productId && x.day === c.day)
    out.push({ key: `itineraryDay:${c.productId}:${c.day}`, ok: !!d && d.city === c.to, why: String(d?.city ?? '') })
  }
  for (const c of k.itinerarySummary) {
    const d = days.find((x) => x.productId === c.productId && x.day === c.day)
    out.push({ key: `itinerarySummary:${c.productId}:${c.day}`, ok: !!d && d.summaryTextRaw === c.to, why: '' })
  }
  for (const c of k.itineraryText) {
    const d = days.find((x) => x.productId === c.productId && x.day === c.day)
    out.push({ key: `itineraryText:${c.productId}:${c.day}:${c.field}`, ok: !!d && textOpApplied(d[c.field], c), why: '' })
  }
  return out
}

export type DatafixDeps = {
  load(): Promise<{ products: DatafixProductRow[]; days: DatafixItineraryRow[] }>
  /** 대상 행 전체(전 칸) 백업 */
  backupAll(): Promise<void>
  /** 한 트랜잭션: 옛 값 조건으로 쓰기, 쓴 행 수가 계획과 다르면 throw 로 전부 되돌림 */
  writeAll(writes: DatafixWrite[]): Promise<{ product: number; itineraryDay: number }>
}

export type DatafixResult =
  | { written: 0; status: 'check_failed' | 'backup_failed' | 'rolled_back'; checks: DatafixCheck[]; error?: string }
  | { written: number; status: 'written'; checks: DatafixCheck[]; counts: { product: number; itineraryDay: number }; after: DatafixCheck[] }

export async function runDatafix(deps: DatafixDeps): Promise<DatafixResult> {
  const k = PH_DATAFIX_1212
  const before = await deps.load()
  const { ok, checks } = checkDatafix(before.products, before.days)
  if (!ok) return { written: 0, status: 'check_failed', checks }
  try {
    await deps.backupAll()
  } catch (e) {
    return { written: 0, status: 'backup_failed', checks, error: e instanceof Error ? e.message : String(e) }
  }
  let counts: { product: number; itineraryDay: number }
  try {
    counts = await deps.writeAll(planDatafixWrites(before.products, before.days))
    if (counts.product !== k.plannedProductRows || counts.itineraryDay !== k.plannedItineraryRows) {
      return { written: 0, status: 'rolled_back', checks, error: `count:${counts.product}+${counts.itineraryDay}` }
    }
  } catch (e) {
    return { written: 0, status: 'rolled_back', checks, error: e instanceof Error ? e.message : String(e) }
  }
  const after = await deps.load()
  return { written: counts.product + counts.itineraryDay, status: 'written', checks, counts, after: verifyDatafixAfter(after.products, after.days) }
}
