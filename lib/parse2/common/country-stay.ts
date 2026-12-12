/**
 * 나라 판정 공용 함수 — 새 상품 등록(register-parse2-geo planParse2Geo)과 기존 상품 교정(fix-all-1212)이 같이 쓴다(복사본 0).
 * - countryMainStayPlan: 나라가 묶음 이름(북유럽·중남미 등)이거나 저장 나라에서 하루도 안 묵으면 일정 원문에서 가장 많이 묵는 나라(규칙 2·3)
 * - hkMacauPlan: 홍콩·마카오·중국 본토는 따로 — 섞인 상품은 가장 많이 묵는 곳(사장님 12/12 18:45)
 * 모르는 날(묵는 도시를 못 읽은 날, 이동·귀국일 제외)이 결과를 뒤집을 수 있으면 decided=false(저장 나라 유지·감사에 근거).
 */
import { dictCityByName, isTransitDay, mainStayDaysFromStored, overnightCityOfDay } from './main-stay-city'
import { PLACE_DICT_COUNTRIES } from './place-dict'

export type CountryStayInput = { countryKey?: string | null; title?: string | null; schedule?: unknown; itineraryDays?: readonly { day?: number | null; city?: string | null }[] | null }

/** 홍콩·마카오·중국 본토 도시만 센다(중국 본토 도시 심천·주해·광저우 등도 묵는 곳으로 — 경유 허브로 빼지 않음) */
export const HK_MO_COUNTRIES: ReadonlySet<string> = new Set(['china', 'hongkong', 'hong-kong', 'macau'])
/** 저장 나라를 실제로 가는가: 제목에 그 나라 이름, 또는 제목·일정 글(마지막 귀국일 제외 — 경유지)에 그 나라 사전 도시 이름 */
function storedCountryVisited(p: CountryStayInput, stored: string): boolean {
  const label = PLACE_DICT_COUNTRIES[stored]
  if (label && String(p.title ?? '').includes(label)) return true
  const texts = [String(p.title ?? ''), ...mainStayDaysFromStored(p.schedule, p.itineraryDays as never).sort((x, y) => (x.day ?? 0) - (y.day ?? 0)).slice(0, -1).map((d) => [d.routeText, d.title, d.city].join(' '))]
  for (const t of texts) for (const w of t.split(/[\s#/,·()\[\]{}\-→>~+&]+/)) { const c = w ? dictCityByName(w) : null; if (c && c.countryKey === stored) return true }
  return false
}
const ALL_TOUR_COUNTRIES: ReadonlySet<string> = new Set(Object.keys(PLACE_DICT_COUNTRIES).filter((k) => k !== 'korea' && k !== 'south-korea'))
/** 나라 판정(규칙 2·3): 일차마다 묵는 도시의 나라를 센다(마지막 날 제외). 묶음 나라 키거나, 저장 나라 0박·다른 나라 2박 이상일 때만 결과를 낸다. 홍콩·마카오·중국은 hkMacauPlan 이 맡는다 */
export function countryMainStayPlan(p: CountryStayInput): { best: string; decided: boolean; cityKey: string; nights: Record<string, number>; evidence: string } | null {
  const stored = String(p.countryKey ?? '').trim()
  if (!stored || HK_MO_COUNTRIES.has(stored)) return null
  const isGroup = !PLACE_DICT_COUNTRIES[stored]
  const days = mainStayDaysFromStored(p.schedule, p.itineraryDays as never).slice()
  days.sort((a, b) => (a.day ?? 0) - (b.day ?? 0))
  const per = days.slice(0, -1).map((d) => overnightCityOfDay(d, ALL_TOUR_COUNTRIES))
  const nights: Record<string, number> = {}
  const cityN: Record<string, Record<string, number>> = {}
  const order: string[] = []
  per.forEach((c) => {
    if (!c || !c.cityKey) return
    nights[c.countryKey] = (nights[c.countryKey] ?? 0) + 1
    ;((cityN[c.countryKey] ??= {})[c.cityKey] = (cityN[c.countryKey]![c.cityKey] ?? 0) + 1)
    if (!order.includes(c.countryKey)) order.push(c.countryKey)
  })
  if (!order.length) return null
  let best = order[0]!
  for (const g of order) if (nights[g]! > nights[best]!) best = g
  if (!isGroup && (nights[stored] || nights[best]! < 2 || storedCountryVisited(p, stored))) return null
  const unknown = per.filter((c, i) => !c?.cityKey && !isTransitDay(days[i]!)).length
  const second = Math.max(0, ...order.filter((g) => g !== best).map((g) => nights[g]!))
  const decided = best === 'hong-kong' || best === 'macau' ? false : unknown === 0 ? nights[best]! >= second : nights[best]! > second + unknown
  const cities = Object.entries(cityN[best]!).sort((a, b) => b[1] - a[1])
  return { best, decided, cityKey: cities[0]![0], nights, evidence: '일차별 묵는 곳 ' + per.map((c) => c?.label ?? '-').join(',') + ' · 박 ' + order.map((g) => (PLACE_DICT_COUNTRIES[g] ?? g) + ' ' + nights[g]).join(', ') + (unknown ? ' · 모르는 날 ' + unknown : '') }
}
export const HK_MO_LABEL: Record<string, string> = { 'hong-kong': '홍콩', macau: '마카오', china: '중국' }
const HK_MO_GROUP = (countryKey: string): string | null => (countryKey === 'hongkong' || countryKey === 'hong-kong' ? 'hong-kong' : countryKey === 'macau' ? 'macau' : countryKey === 'china' ? 'china' : null)
/** 홍콩·마카오·중국 본토 판정: 일차마다 묵는 곳을 셈(마지막 날 제외). 홍콩·마카오가 일정에 없으면 null */
export function hkMacauPlan(p: CountryStayInput): { stored: string | null; best: string; decided: boolean; cityKey: string; nights: Record<string, number>; mixed: boolean; evidence: string } | null {
  const stored = p.countryKey ? HK_MO_GROUP(p.countryKey === 'hong-kong' ? 'hongkong' : p.countryKey) : null
  if (p.countryKey && !stored) return null
  const days = mainStayDaysFromStored(p.schedule, p.itineraryDays as never).slice()
  days.sort((a, b) => (a.day ?? 0) - (b.day ?? 0))
  const per = days.slice(0, -1).map((d) => overnightCityOfDay(d, HK_MO_COUNTRIES))
  const nights: Record<string, number> = {}
  const cityN: Record<string, Record<string, number>> = {}
  const order: string[] = []
  per.forEach((c) => {
    const g = c ? HK_MO_GROUP(c.countryKey) : null
    if (!c || !g || !c.cityKey) return
    nights[g] = (nights[g] ?? 0) + 1
    ;((cityN[g] ??= {})[c.cityKey] = (cityN[g]![c.cityKey] ?? 0) + 1)
    if (!order.includes(g)) order.push(g)
  })
  if (!nights['hong-kong'] && !nights.macau) return null
  let best = order[0]!
  for (const g of order) if (nights[g]! > nights[best]!) best = g
  // 묵는 곳을 모르는 날(-)이 판정을 뒤집을 수 있으면 정하지 않는다(저장 나라 유지, 감사·판단 목록에 남김). 모르는 날이 없을 때 같으면 먼저 간 곳
  const unknown = per.filter((c, i) => !(c && HK_MO_GROUP(c.countryKey)) && !isTransitDay(days[i]!)).length
  const second = Math.max(0, ...order.filter((g) => g !== best).map((g) => nights[g]!))
  const decided = unknown === 0 ? nights[best]! >= second : nights[best]! > second + unknown
  const cities = Object.entries(cityN[best]!).sort((a, b) => b[1] - a[1])
  return { stored, best, decided, cityKey: cities[0]![0], nights, mixed: order.length > 1, evidence: '일차별 묵는 곳 ' + per.map((c) => c?.label ?? '-').join(',') + ' · 박 ' + order.map((g) => HK_MO_LABEL[g] + ' ' + nights[g]).join(', ') + (unknown ? ' · 모르는 날 ' + unknown : '') }
}


export type CountryStayDecision = { kind: 'hkMacauCountry' | 'countryMainStay'; decided: boolean; countryKey: string; countryLabel: string; cityKey: string; evidence: string }
/** 등록·교정 공용: 홍콩·마카오·중국 판정 → 없으면 나라 판정. 저장 나라와 같으면 null */
export function decideCountryStay(p: CountryStayInput): CountryStayDecision | null {
  const hm = hkMacauPlan(p)
  if (hm) return hm.best === hm.stored ? null : { kind: 'hkMacauCountry', decided: hm.decided, countryKey: hm.best, countryLabel: HK_MO_LABEL[hm.best]!, cityKey: hm.cityKey, evidence: hm.evidence }
  const cm = countryMainStayPlan(p)
  if (cm && cm.best !== p.countryKey) return { kind: 'countryMainStay', decided: cm.decided, countryKey: cm.best, countryLabel: PLACE_DICT_COUNTRIES[cm.best] ?? cm.best, cityKey: cm.cityKey, evidence: cm.evidence }
  return null
}
