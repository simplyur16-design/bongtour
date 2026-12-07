/**
 * 일차별 이미지 키워드 — 일정 원문에서 뽑은 장소(장소명·도시·나라)에서만 만든다.
 * 상품명·제목·생성 문장·LLM 문구·공급사 사진에서는 만들지 않는다(사장님 12/7 기준).
 *
 * 옛 하나투어 키워드 규칙(lib/hanatour-schedule-image-keyword.ts, 삭제됨)에서 장소 기반인 것만 옮겼다:
 *  R1 방문지 후보 = 공항·국내 거점·안내 카드가 아닌 장소 (옛 DOMESTIC_HUB/FOREIGN_AIRPORT, isHanatourForeignAirportImageKeyword)
 *  R2 1순위 = 그날 후보 중 여행 전체에서 아직 안 쓴 첫 장소, 전부 썼으면 첫 장소(귀국일 soft-dup, 옛 reconcileHanatourTripUniqueImageKeywords)
 *  R3 2순위 = 중간일에만, 1순위와 겹치지 않고 아직 안 쓴 다음 장소 (옛 dual-slot, kw2)
 *  R4 출발·귀국일은 2순위 없음 (옛 resolveHanatourKeywordSlotKind 'departure'/'return')
 *  R5 방문지가 없는 출발·귀국일은 인접일의 안 쓴 방문지를 먼저 빌린다 (옛 pickHanatourAdjacentUnusedKeyword, freeze schedule-image-keyword-adjacent-poi)
 *  R6 그래도 없으면 그날 도시 자체(이동일, 옛 resolveHanatourMovementDayKeyword) — 그날 마지막 도시부터, 이미 쓴 도시면 앞 도시. 라운지·호텔뿐인 날도 원문 도시를 쓴다
 *
 * REGRESSION-FREEZE[hanatour-schedule-image-keyword-landmark]: 식당·카페·스파·쇼핑 이름은 후보에서 제외(isNonLandmark) — manifest
 * REGRESSION-FREEZE[schedule-image-keyword-adjacent-poi]: 출발·귀국 — 공항(isAirportOrHubPlace) 금지, 인접일 안 쓴 방문지 — manifest
 * REGRESSION-FREEZE[hanatour-register-schedule-image-keyword-apply]: 일차 슬롯(출발·중간·귀국) 배정 assignDayKeywords — manifest
 * REGRESSION-FREEZE[register-schedule-mongolia-image-keyword]: 방문지 없이 이동만 있는 출발·귀국일 — manifest
 * REGRESSION-FREEZE[hanatour-register-kk-live-gate]: 여행 전체에서 안 쓴 장소 우선(isUsed), 전부 썼으면 첫 장소 — manifest
 * REGRESSION-FREEZE[gemini-client-client-bundle]: 이 파일은 gemini-client·fs 를 import 하지 않는다 — manifest
 */

export type KwPlace = { name: string; city?: string | null; countryLabel?: string | null; /** 이름이 도시 사전의 도시(청도·하노이 등)이면 방문지가 아니라 도시 */ isCity?: boolean; /** 같은 날 정리 전 일정 구간('아일랜드' ← '아일랜드 투어') — 지명 사전 매핑에만 쓴다 */ rawSegment?: string | null }
export type KwDayInput = { day: number; places: KwPlace[] }
export type KwDayOutput = { day: number; imageKeyword: string | null; imageKeyword2: string | null; source1?: KwPlace; source2?: KwPlace }

const HUB_KO = /^(?:인천|김포|부산|대구|청주|김해|서울|제주)(?:\s*국제?\s*공항|\s*공항)?(?:\s*출발|\s*도착)?$/u
const AIRPORT_KO = /공항$|신치토세|나리타|간사이|하네다|후쿠오카\s*공항|Airport$/iu
const HUB_EN = /^(?:Incheon|Gimpo|Busan|Daegu|Cheongju|Gimhae|Seoul|Jeju|ICN|GMP|PUS|TAE|CJJ|CJU)$/i

const norm = (s: string) => s.replace(/\([^)]*\)/g, '').replace(/[\s·,\-]+/g, '').toLowerCase()

export const isAirportOrHubPlace = (name: string): boolean => {
  const n = name.trim()
  return HUB_KO.test(n) || AIRPORT_KO.test(n) || HUB_EN.test(n)
}

/** 장소 → 키워드 글자. toText 로 영문 변환기(일정 지명 사전)를 끼울 수 있고, 없으면 '장소명 도시 나라'. */
export function placeKeywordText(p: KwPlace, toText?: (name: string, city?: string | null) => string): string {
  const mapped = toText ? (toText(p.name, p.city ?? null).trim() || (p.rawSegment && p.rawSegment !== p.name ? toText(p.rawSegment, p.city ?? null).trim() : '')) : ''
  if (mapped) return mapped
  const city = p.city && norm(p.city) !== norm(p.name) ? p.city : null
  return [p.name, city, p.countryLabel].filter(Boolean).join(' ')
}

const overlap = (a: string, b: string) => {
  const x = norm(a)
  const y = norm(b)
  return !!x && !!y && (x === y || (x.length >= 3 && y.includes(x)) || (y.length >= 3 && x.includes(y)))
}

const HOTEL_RE = /호텔|리조트|Hotel|Resort|\bInn\b|Hyatt|Marriott|Hilton|Sheraton|Westin|Novotel|롯지|Lodge|민박|펜션/iu
/** 장소가 아니라 체험·이동수단 이름 — 방문지가 따로 있으면 뒤로 미룬다 */
const ACTIVITY_RE = /투어$|마사지|버스|열차|케이블카|트램|스트리트카|설상차|다이빙|스노클|호핑|라면\s*스테이션|커피$|크루즈$/u

const NON_LANDMARK_KO_RE = /식당|카페|레스토랑|맛집|디저트|라멘|스파\b|쇼핑몰|면세점|라운지|마트$/u

export type KwOpts = {
  /** 일정 지명 사전(영문) — 없으면 '장소명 도시 나라' */
  toText?: (name: string, city?: string | null) => string
  /** 일정 지명 사전에 있는 명소인가 — 있으면 우선 */
  isKnown?: (name: string, city?: string | null) => boolean
  /** 일정 요약에 끼는 안내·숙박·이동 문구(방문지 아님) */
  isNoise?: (name: string) => boolean
  /** 식당·카페·스파·쇼핑 등 랜드마크가 아닌 이름 (옛 freeze hanatour-schedule-image-keyword-landmark) */
  isNonLandmark?: (text: string) => boolean
}

export function assignDayKeywords(days: KwDayInput[], opts: KwOpts = {}): KwDayOutput[] {
  const toText = opts.toText
  const rank = (p: KwPlace) => (ACTIVITY_RE.test(p.name) ? 0 : opts.isKnown?.(p.name, p.city ?? null) || (p.rawSegment && opts.isKnown?.(p.rawSegment, p.city ?? null)) ? 2 : 1)
  const sorted = [...days].sort((a, b) => a.day - b.day)
  const maxDay = sorted.length ? sorted[sorted.length - 1]!.day : 0
  const slotOf = (day: number): 'departure' | 'middle' | 'return' =>
    sorted.length === 1 ? 'middle' : day === sorted[0]!.day ? 'departure' : day === maxDay ? 'return' : 'middle'
  const used: string[] = []
  const isUsed = (p: KwPlace) => used.some((u) => overlap(u, p.name))
  const visits = new Map<number, KwPlace[]>()
  const cityOnly = new Map<number, KwPlace[]>()
  for (const d of sorted) {
    const seen: string[] = []
    const v: KwPlace[] = []
    const c: KwPlace[] = []
    for (const p of d.places) {
      const name = String(p.name ?? '').trim()
      if (!name || isAirportOrHubPlace(name) || HOTEL_RE.test(name) || opts.isNoise?.(name) || NON_LANDMARK_KO_RE.test(name) || opts.isNonLandmark?.(name) || opts.isNonLandmark?.(placeKeywordText(p, toText)) || seen.some((s) => overlap(s, name))) continue
      seen.push(name)
      const isCity = p.isCity === true || (p.city != null && norm(p.city) === norm(name))
      ;(isCity ? c : v).push({ ...p, name })
    }
    // 장소가 전부 후보에서 빠졌어도(라운지·호텔·식당만 있는 날) 원문에 적힌 그날 도시가 있으면 도시를 R6 후보로 쓴다
    if (!v.length && !c.length) {
      const cityName = d.places.map((p) => String(p.city ?? '').trim()).find((x) => x && !isAirportOrHubPlace(x) && !opts.isNoise?.(x))
      const src = d.places.find((p) => String(p.city ?? '').trim() === cityName)
      if (cityName && src) c.push({ ...src, name: cityName, isCity: true })
    }
    visits.set(d.day, v.map((p, i) => ({ p, i })).sort((a, b) => rank(b.p) - rank(a.p) || a.i - b.i).map((x) => x.p))
    cityOnly.set(d.day, c)
  }
  const out = new Map<number, KwDayOutput>()
  const empty = (day: number): KwDayOutput => ({ day, imageKeyword: null, imageKeyword2: null })
  // 방문지가 있는 날 먼저(출발·귀국일의 인접일 차용은 그 뒤에)
  for (const d of sorted) {
    const v = visits.get(d.day)!
    if (!v.length) continue
    const first = v.find((p) => !isUsed(p)) ?? v[0]!
    used.push(first.name)
    let second: KwPlace | undefined
    if (slotOf(d.day) === 'middle') {
      second = v.find((p) => p !== first && !overlap(p.name, first.name) && !isUsed(p))
      if (second) used.push(second.name)
    }
    out.set(d.day, {
      day: d.day,
      imageKeyword: placeKeywordText(first, toText),
      imageKeyword2: second ? placeKeywordText(second, toText) : null,
      source1: first,
      ...(second ? { source2: second } : {}),
    })
  }
  for (const d of sorted) {
    if (out.has(d.day)) continue
    const slot = slotOf(d.day)
    let pick: KwPlace | undefined
    if (slot !== 'middle') {
      const others = sorted.filter((x) => x.day !== d.day && visits.get(x.day)!.length)
      const order = slot === 'departure' ? others : [...others].reverse()
      for (const o of order) {
        pick = visits.get(o.day)!.find((p) => !isUsed(p))
        if (pick) break
      }
    }
    if (!pick) {
      // 이동일: 그날 마지막 도시(그날 머무는 곳)부터, 이미 쓴 도시면 앞 도시
      const cs = [...cityOnly.get(d.day)!].reverse()
      pick = cs.find((p) => !isUsed(p)) ?? cs[0]
    }
    if (pick) {
      used.push(pick.name)
      out.set(d.day, { day: d.day, imageKeyword: placeKeywordText(pick, toText), imageKeyword2: null, source1: pick })
    } else out.set(d.day, empty(d.day))
  }
  return sorted.map((d) => out.get(d.day)!)
}
