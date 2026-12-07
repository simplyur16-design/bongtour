/**
 * parse2 교원이지 — 일차마다 '그날 머무는 도시·나라' (1207 칸표 빠짐 수정).
 * 일정 행(goodsEvtTab_2 schedule[])에서만 읽는다(공급사·DB 요청 없음). 도시는 장소 사전(lib/parse2/common/place-dict.ts)의 도시만 쓰고
 * 사전에 나라로 올라 있는 이름(포르투갈·스페인 …)은 도시 칸에 쓰지 않는다.
 * 우선순위(위에서부터, 먼저 나온 것):
 *  1) 그날 숙박 호텔 행(type=호텔)의 도시 — 호텔 이름·주소 안의 사전 도시 (마지막 호텔 행)
 *  2) '~로 이동' 행의 도착 도시 — 그날 마지막 이동 행. 도착이 공항·역·터미널·항구면 거점 이동이라 도시로 보지 않는다
 *  3) 그날 방문·관광 행(『도시』 표기 포함)에 나온 사전 도시 중 마지막 (공항 행 제외)
 *  없으면 NOT_IN_RAW(귀국일·기내박 등 — 옛 방식처럼 전날 도시를 이어받지 않는다)
 * 옛 방식(lib/parse2/common/places.ts findDictCityInName 을 행 이름 전체에 적용해 마지막 도시)은
 * 이동 행의 출발·경유 도시와 '포르투갈 제 2의 도시 『포르투』' 같은 나라명이 섞여 어긋났다(ESP513 2일차·4일차).
 */
import type { Parse2Stay } from '../common/free-day'
import { PLACE_DICT_COUNTRIES } from '../common/place-dict'
import { findDictCityInName, isKoreaOrigin, placeCountryLabel, placeCountryOf } from '../common/places'
import { val, why, type RawRef } from '../common/spec'

export type KyowonStayRow = { day: number; step: number; type: string; nameKo: string; address?: string | null }

const TAB2: RawRef = { raw: 'api:goodsEvtTab_2.detail' }
const nospace = (s: string) => s.replace(/\([^)]*\)/g, '').replace(/[\s·,]+/g, '').toLowerCase()
const COUNTRY_NAMES = [...new Set(Object.values(PLACE_DICT_COUNTRIES))].map((c) => c.trim()).filter((c) => c.length >= 2).sort((a, b) => b.length - a.length)
const COUNTRY_SET = new Set(COUNTRY_NAMES.map(nospace))
const COUNTRY_RE = new RegExp(COUNTRY_NAMES.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gu')
/** 도착 거점(도시가 아님) */
const HUB_RE = /공항|터미널|역\b|역으로|항구|선착장|크루즈\s*터미널/u
const ENTITY = (s: string) => s.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')

/**
 * 이름·문장 안의 사전 도시(나라명 제외, 한국 출발지 제외). 없으면 null.
 * 기본은 findDictCityInName(3자 이상 사전 도시가 이름 안에 있을 때). tokens=true 면 2글자 도시(다낭·하롱 …)를 위해 띄어쓰기 단위로도 정확히 맞는 것을 찾는다.
 */
export function dictCityOf(text: string, tokens = false): string | null {
  const t = ENTITY(String(text ?? '')).replace(COUNTRY_RE, ' ')
  const ok = (c: string | null): string | null => (c && !isKoreaOrigin(c) && !COUNTRY_SET.has(nospace(c)) ? c : null)
  const hit = ok(findDictCityInName(t))
  if (hit || !tokens) return hit
  for (const tok of t.split(/[\s『』「」\[\]()·,/+&_>-]+/u)) {
    if (tok.length < 2 || !placeCountryOf(tok)) continue
    const c = ok(findDictCityInName(tok))
    if (c) return c
  }
  return null
}

const brackets = (t: string): string[] => [...t.matchAll(/[『「]([^』」]+)[』」]/gu)].map((m) => m[1]!.trim())

/** '~로 이동' 행의 도착 도시 — 거점(공항 등)이면 null */
export function moveArrivalCity(nameKo: string): string | null {
  const t = String(nameKo ?? '')
  if (!/이동/u.test(t)) return null
  const br = brackets(t)
  if (br.length > 0) {
    const lastEnd = Math.max(t.lastIndexOf('』'), t.lastIndexOf('」'))
    const tail = t.slice(lastEnd + 1).split('이동')[0] ?? ''
    if (HUB_RE.test(tail)) return null
    return dictCityOf(br[br.length - 1]!, true)
  }
  const pre = ENTITY(t.split('이동')[0] ?? '')
  const parts = pre.split(/에서|→|->|>|\s-\s/u)
  const seg = parts[parts.length - 1] ?? ''
  if (HUB_RE.test(seg)) return null
  return dictCityOf(seg, true)
}

export function deriveKyowontourDayStay(dayRows: KyowonStayRow[], day: number): Parse2Stay {
  const rows = [...dayRows].sort((a, b) => a.step - b.step)
  const mk = (city: string, basis: string): Parse2Stay => {
    const c = placeCountryOf(city)
    return {
      city: val(city, { ...TAB2, path: `schedule[day=${day}].${basis}` }),
      country: c ? val(placeCountryLabel(c), { raw: 'dict:place-dict', path: city }) : why('NOT_IN_RAW', `장소 사전에 '${city}' 의 나라가 없음`, { raw: 'dict:place-dict', path: city }),
    }
  }
  // 1) 숙박 호텔 행
  for (const r of [...rows].reverse()) {
    if (r.type !== '호텔') continue
    const c = dictCityOf(r.nameKo) ?? dictCityOf(r.address ?? '')
    if (c) return mk(c, 'type=호텔')
  }
  // 2) '~로 이동' 도착 도시(그날 마지막)
  for (const r of [...rows].reverse()) {
    const c = moveArrivalCity(r.nameKo)
    if (c) return mk(c, '이동 도착')
  }
  // 3) 방문·관광 행의 도시(마지막)
  for (const r of [...rows].reverse()) {
    if (r.type === '호텔' || r.type === '선택관광' || HUB_RE.test(r.nameKo)) continue
    const br = brackets(r.nameKo)
    const c = (br.length > 0 ? dictCityOf(br[br.length - 1]!, true) : null) ?? dictCityOf(r.nameKo, true)
    if (c) return mk(c, `type=${r.type}`)
  }
  const none = why('NOT_IN_RAW', '그날 일정 행에 숙박 호텔 도시·이동 도착 도시·방문 도시 없음(귀국일·기내박 등)', { ...TAB2, path: `schedule[day=${day}]` })
  return { city: none, country: none }
}
