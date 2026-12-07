/**
 * parse2 한진관광 — 일정에서 일차별 장소(장소명·도시·나라)를 뽑는다. 사진 키워드는 이 값에서만 나온다(사장님 00:57 「일정에서 뽑아오는것」).
 * 원문 순서: ① schedule.tripList 의 방문지 줄(trdstnClsfCd=TRDSTN_CLSF_002 의 trdstnNm, 그 줄의 cityKorNm) ② 방문지가 없는 날은 일차 본문(descList)에서 명소 사전(lib/schedule-poi-regex-ssot.ts)으로 찾기
 * ③ 도시만 있는 날(lodgList·tripList 도시)은 장소명 빈칸+도시. 나라는 tripList.nationKorNm → 장소 사전(lib/overseas-location-tree.data.ts 도시 별칭) → 행사상세 displayCountries(대한민국 제외 1곳일 때).
 * 제목·상품명·생성 문장에서는 뽑지 않는다. 판정: exact(이름·도시·나라 모두 근거 있음) · blank(이 날은 장소가 원문에 없음, 이동·귀국일 등) · ambiguous(근거가 둘 이상으로 갈리거나 나라를 못 고름).
 */
import { OVERSEAS_LOCATION_TREE_DATA } from '@/lib/overseas-location-tree.data'
import { findAllScheduleSpotMatchesInText } from '@/lib/schedule-poi-regex-ssot'
import { findDictCityInName, isKoreaOrigin, placeCountryLabel, placeCountryOf } from '@/lib/parse2/common/places'
import { PLACE_DICT_COUNTRIES } from '@/lib/parse2/common/place-dict'

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim() : null)
const arr = (x: unknown): Obj[] => (Array.isArray(x) ? x.filter(isObj) : [])

const foldKey = (s: string) => s.toLowerCase().replace(/[\s·.,()-]/g, '')

const COUNTRY_LABELS = new Set(Object.values(PLACE_DICT_COUNTRIES))
let cityToCountries: Map<string, Set<string>> | null = null
/**
 * 장소 사전: 도시(별칭 포함) → 나라 라벨 후보들.
 * 새 사전(lib/parse2/common/place-dict.ts 마스터 City·Country + 보충)을 먼저 보고, 거기 없을 때만 옛 트리(OVERSEAS_LOCATION_TREE_DATA)를 본다.
 * (2026-12-07 content5: 한진만 옛 트리를 읽어 자그레브·스플리트·자다르·두브로브니크가 '사전에 없는 도시'로 남았다)
 * 옛 트리는 도시 노드 라벨·별칭만 쓴다(나라 별칭은 도시가 아니라서 제외).
 */
export function countriesOfCity(city: string): string[] {
  const key = placeCountryOf(city)
  if (key) return [placeCountryLabel(key)]
  if (!cityToCountries) {
    const m = new Map<string, Set<string>>()
    const add = (k: string, c: string) => {
      const f = foldKey(k)
      if (!f) return
      const s = m.get(f) ?? new Set<string>()
      s.add(c)
      m.set(f, s)
    }
    for (const g of OVERSEAS_LOCATION_TREE_DATA)
      for (const c of g.countries) {
        const countryTokens = new Set([c.countryLabel, ...(c.aliases ?? [])].map(foldKey))
        // 옛 트리의 countryLabel 이 나라가 아니라 묶음 이름('미국 동부'·'중앙아시아'·'북유럽 · 발트'·'아프리카 · 모리셔스'·'간토(관동)')이면 나라로 내보내지 않는다
        if (!COUNTRY_LABELS.has(c.countryLabel)) continue
        for (const leaf of c.children) {
          for (const k of [leaf.nodeLabel, ...(leaf.aliases ?? [])]) if (!countryTokens.has(foldKey(k))) add(k, c.countryLabel)
        }
      }
    cityToCountries = m
  }
  return [...(cityToCountries.get(foldKey(city)) ?? [])]
}

export type HanjinPlaceVerdict = 'exact' | 'blank' | 'ambiguous'
export type HanjinPlaceRow = {
  day: number
  name: string | null
  city: string | null
  country: string | null
  nameBasis: 'tripList' | 'body' | 'none'
  countryBasis: 'tripList.nationKorNm' | 'dict' | 'dict+displayCountries' | 'displayCountries(single)' | 'korea-origin' | 'none'
  verdict: HanjinPlaceVerdict
  why?: string
}

const SPOT_CLSF = 'TRDSTN_CLSF_002'
/** 방문지 줄에 들어온 안내문(장소가 아님): 예 '영국 ETA 발급 안내' */
const NOT_A_PLACE_RE = /발급\s*안내|유의\s*사항|안내문|준비물|입국\s*신고|비자/u

function productCountries(eventDetail: unknown): string[] {
  const d = isObj(eventDetail) && isObj(eventDetail.detail) ? eventDetail.detail : null
  return arr(d?.displayCountries)
    .map((x) => str(x.rgnKrnm))
    .filter((x): x is string => !!x && x !== '대한민국')
}

function pickCountry(city: string | null, nation: string | null, pc: string[]): { country: string | null; basis: HanjinPlaceRow['countryBasis']; ambiguous?: string } {
  if (nation) return { country: nation, basis: 'tripList.nationKorNm' }
  // 국내 출발지(인천·김포 등)는 한국. 행사 나라(해외)를 붙이지 않는다(2026-12-07 KW41285 1일차 '인천 | 스위스')
  if (city && isKoreaOrigin(city)) return { country: placeCountryLabel('korea'), basis: 'korea-origin' }
  const cand = city ? countriesOfCity(city) : []
  if (cand.length === 1) {
    if (pc.length === 0) return { country: cand[0]!, basis: 'dict' }
    if (pc.includes(cand[0]!)) return { country: cand[0]!, basis: 'dict+displayCountries' }
    return { country: null, basis: 'none', ambiguous: `사전 나라 ${cand[0]} 가 행사상세 나라(${pc.join('/')})에 없음` }
  }
  if (cand.length > 1) {
    const inPc = cand.filter((c) => pc.includes(c))
    if (inPc.length === 1) return { country: inPc[0]!, basis: 'dict+displayCountries' }
    return { country: null, basis: 'none', ambiguous: `사전 나라 후보 ${cand.join('/')}` }
  }
  if (pc.length === 1) return { country: pc[0]!, basis: 'displayCountries(single)' }
  return { country: null, basis: 'none', ambiguous: city ? `사전에 없는 도시 ${city}, 행사상세 나라 ${pc.join('/') || '없음'}` : '도시 없음' }
}

/** 저장 원문(일정 JSON + 행사상세 JSON)에서 일차별 장소 줄을 만든다. 일차마다 최소 1줄(장소가 없으면 blank 줄) */
export function extractHanjintourPlaces(schedule: unknown, eventDetail: unknown): HanjinPlaceRow[] {
  if (!isObj(schedule)) return []
  const pc = productCountries(eventDetail)
  const days = arr(schedule.eventScheduleDayList)
  const trip = arr(schedule.tripList)
  const lodg = arr(schedule.lodgList)
  const desc = arr(schedule.descList)
  const rows: HanjinPlaceRow[] = []
  for (const d of days) {
    const sn = d.schdlDtlSn
    const dayNo = Number(d.schdlDyo)
    if (!(dayNo > 0)) continue
    const mine = trip.filter((x) => x.schdlDtlSn === sn).sort((a, b) => Number(a.srtSeq ?? 0) - Number(b.srtSeq ?? 0))
    const spots = mine.filter((x) => str(x.trdstnClsfCd) === SPOT_CLSF && str(x.trdstnNm))
    const dayCities = [...new Set([...mine.map((x) => str(x.cityKorNm)), ...lodg.filter((x) => x.schdlDtlSn === sn).map((x) => str(x.cityNm))].filter((x): x is string => !!x))]
    const push = (name: string | null, cityIn: string | null, nation: string | null, nameBasis: HanjinPlaceRow['nameBasis']) => {
      // 도시 칸이 비었으면 일차 원문(장소명)에 사전 도시명이 있을 때 그 값으로 정한다(예: 장소명 '스플리트' → 도시 스플리트). 사전에 없으면 만들지 않는다.
      const city = cityIn ?? (name && !NOT_A_PLACE_RE.test(name) ? findDictCityInName(name) : null)
      const c = pickCountry(city, nation, pc)
      const ambiguous = name && NOT_A_PLACE_RE.test(name) ? '장소가 아닌 안내 줄' : name && !city ? '도시 없음' : c.ambiguous
      rows.push({
        day: dayNo,
        name,
        city,
        country: c.country,
        nameBasis,
        countryBasis: c.basis,
        verdict: !name ? 'blank' : !city || !c.country || ambiguous ? 'ambiguous' : 'exact',
        ...(ambiguous ? { why: ambiguous } : {}),
      })
    }
    if (spots.length) {
      const seen = new Set<string>()
      for (const s of spots) {
        const name = str(s.trdstnNm)!
        if (seen.has(name)) continue
        seen.add(name)
        push(name, str(s.cityKorNm) ?? (dayCities.length === 1 ? dayCities[0]! : null), str(s.nationKorNm), 'tripList')
      }
      continue
    }
    // 방문지 줄이 없는 날: 일차 본문에서 명소 사전으로 찾는다(제목·생성문 아님)
    const body = desc.filter((x) => x.schdlDtlSn === sn).map((x) => str(x.amplDescCntn)).filter(Boolean).join('\n')
    const hits = body ? findAllScheduleSpotMatchesInText(body).map((h) => h.text).filter((t): t is string => !!t) : []
    if (hits.length) {
      for (const name of [...new Set(hits)]) push(name, dayCities.length === 1 ? dayCities[0]! : null, null, 'body')
      continue
    }
    if (dayCities.length) {
      for (const c of dayCities) {
        const r = pickCountry(c, null, pc)
        rows.push({ day: dayNo, name: null, city: c, country: r.country, nameBasis: 'none', countryBasis: r.basis, verdict: 'blank', why: '원문에 방문지·본문 명소 없음(도시만)' })
      }
      continue
    }
    rows.push({ day: dayNo, name: null, city: null, country: null, nameBasis: 'none', countryBasis: 'none', verdict: 'blank', why: '원문에 방문지·도시·본문 명소 없음(이동·귀국일)' })
  }
  return rows
}

export function countPlaceVerdicts(rows: readonly HanjinPlaceRow[]): Record<HanjinPlaceVerdict, number> {
  const c: Record<HanjinPlaceVerdict, number> = { exact: 0, blank: 0, ambiguous: 0 }
  for (const r of rows) c[r.verdict] += 1
  return c
}
