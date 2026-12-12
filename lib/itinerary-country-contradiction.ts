/**
 * 저장 나라·목적지·cityKey 가 일정 원문 도시와 분명히 어긋나는지 — fix-all-1212(봉실장 전달: 코카서스 상품 목적지 '프랑스', 프랑스 상품 cityKey es·나라 스페인).
 * 공통 경로: 일차 제목(없으면 routeText)의 도시를 해외 위치 트리(matchProductToOverseasNode)로 나라 키로 바꿔 일차별로 센다.
 * 분명히 어긋남(둘 다 만족해야 고친다):
 *  - 일정에서 나라를 읽은 일차가 2개 이상이고, 가장 많은 나라가 2일 이상이며 1등이 하나(동률이면 판단 안 함)
 *  - 일정 1등 나라가 제목이 가리키는 나라(제목 대표 나라)와 같다
 *  - 저장 값의 나라가 일정에 0일, 또는 (읽은 일차의 1/4 이하이고 1등의 1/3 이하). 제목 대표 나라와 같은 저장 값은 어긋남 아님
 * 고칠 값: countryKey·country 가 어긋나면 일정 1등 나라로, destination·primaryDestination 이 어긋나면 (맞는) 나라 이름으로,
 *         cityKey 의 나라가 새 나라와 다르면 그 나라의 나라 단위 cityKey(없으면 null). 제목은 건드리지 않는다.
 * REGRESSION-FREEZE[itinerary-country-contradiction-1212]: manifest
 */

export type DayCountryResolver = (text: string) => { countryKey: string; countryLabel: string; leafKey?: string; leafLabel?: string; niagaraBorderOnly?: boolean } | null

export type ItinCountryInput = {
  title?: string | null
  schedule?: string | null
  countryKey?: string | null
  country?: string | null
  destination?: string | null
  primaryDestination?: string | null
  cityKey?: string | null
}

export type ItinCountryCtx = {
  resolve: DayCountryResolver
  /** cityKey → 그 City 의 한글 이름(트리로 다시 읽어 나라를 얻는다) */
  cityCountry?: (cityKey: string) => string | null
  /** countryKey → 나라 단위 cityKey(예: france→fr) */
  countryCityKey?: (countryKey: string) => string | null
  /** 저장 countryKey → 한글 나라 이름(트리로 다시 읽어 같은 체계로 비교) */
  countryDisplay?: (countryKey: string) => string | null
  /** 저장해도 되는 countryKey 인가(트리 묶음 키 china-major 등은 쓰지 않는다) */
  isStorableCountryKey?: (countryKey: string) => boolean
}

export type ItinCountryFinding = {
  days: Record<string, number>
  resolvedDays: number
  top: string
  topLabel: string
  wrong: Array<'countryKey' | 'destination' | 'cityKey'>
  before: { countryKey: string | null; country: string | null; destination: string | null; primaryDestination: string | null; cityKey: string | null }
  data: Record<string, string | null>
}

/** 일정 원문 일차 글(제목·routeText·설명 앞 160자)을 한 덩어리로 — 전체 검사의 캐나다 근거 확인용 */
export function itineraryAllText(schedule: string | null | undefined): string {
  return scheduleDayTexts(schedule).map((t) => t.join(' ')).join('\n')
}

function scheduleDayTexts(schedule: string | null | undefined): string[][] {
  try {
    const a = JSON.parse(String(schedule ?? '[]')) as unknown
    if (!Array.isArray(a)) return []
    return a.map((d) => {
      const o = (d ?? {}) as Record<string, unknown>
      const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
      return [s(o.title), s(o.routeText), s(o.description).slice(0, 160)].filter(Boolean)
    })
  } catch {
    return []
  }
}

/** 트리 나라 키 → 비교용 묶음(일본 권역·미국 주·중동·코카서스 3국은 한 나라로 본다) */
export function countryFamily(k: string | null | undefined): string {
  const x = String(k ?? '').trim().toLowerCase()
  if (!x) return ''
  if (x === 'japan' || x.startsWith('jp-')) return 'japan'
  if (x === 'hawaii' || x === 'usa' || x.startsWith('usa-') || x === 'united-states' || x === 'alaska') return 'united-states'
  if (x === 'middle-east' || x === 'united-arab-emirates' || x === 'uae' || x === 'dubai' || x === 'qatar') return 'middle-east'
  if (x === 'caucasus' || x === 'georgia' || x === 'azerbaijan' || x === 'armenia') return 'caucasus'
  if (x === 'new-zealand') return 'newzealand'
  if (x === 'china' || x === 'china-major' || x === 'hk-mo-sz' || x === 'hong-kong' || x === 'hongkong' || x === 'macau' || x === 'shenzhen') return 'china'
  return x
}

export function itineraryDayCountries(schedule: string | null | undefined, resolve: DayCountryResolver): { days: Record<string, number>; labels: Record<string, string>; resolvedDays: number; borderDays?: number } {
  const days: Record<string, number> = {}
  const labels: Record<string, string> = {}
  let resolvedDays = 0
  // REGRESSION-FREEZE[niagara-border-1212]: 나이아가라 폭포는 미국·캐나다에 걸친다. '나이아가라'만 있고 캐나다 고유 근거가 없는 일차(niagaraBorderOnly)는,
  // 같은 상품에 다른 나라 일차가 있고 캐나다를 직접 가리킨 일차가 하나도 없으면 나라를 정하는 근거로 세지 않는다(뉴욕·워싱턴 + 나이아가라 상품이 캐나다로 잡히는 것 방지).
  let borderDays = 0
  let borderFam = ''
  for (const texts of scheduleDayTexts(schedule)) {
    let m: ReturnType<DayCountryResolver> = null
    for (const t of texts) {
      m = resolve(t)
      if (m?.countryKey) break
    }
    if (!m?.countryKey) continue
    const f = countryFamily(m.countryKey)
    if (m.niagaraBorderOnly) {
      borderDays++
      borderFam = f
      if (!labels[f]) labels[f] = m.countryLabel
      continue
    }
    resolvedDays++
    days[f] = (days[f] ?? 0) + 1
    if (!labels[f]) labels[f] = m.countryLabel
  }
  if (borderDays) {
    const otherCountries = Object.keys(days).some((k) => k !== borderFam)
    if (otherCountries && !days[borderFam]) return { days, labels, resolvedDays, borderDays }
    days[borderFam] = (days[borderFam] ?? 0) + borderDays
    resolvedDays += borderDays
  }
  return { days, labels, resolvedDays }
}

/**
 * 저장 나라가 캐나다인데, 캐나다를 직접 가리킨 일차는 하나도 없고(나이아가라뿐) 다른 나라 일차가 있는 상품 — 전체 검사 항목(niagara-border-1212).
 * 나이아가라 폭포는 미국·캐나다에 걸쳐 '나이아가라'만으로는 나라를 정할 수 없다.
 */
export function niagaraBorderCountryMismatch(p: ItinCountryInput, ctx: ItinCountryCtx): { days: Record<string, number>; borderDays: number } | null {
  if (countryFamily(p.countryKey) !== 'canada') return null
  const { days, borderDays } = itineraryDayCountries(p.schedule, ctx.resolve)
  if (!borderDays || days['canada'] || !Object.keys(days).length) return null
  return { days, borderDays }
}

export function itineraryCountryContradiction(p: ItinCountryInput, ctx: ItinCountryCtx): ItinCountryFinding | null {
  const { days, labels, resolvedDays } = itineraryDayCountries(p.schedule, ctx.resolve)
  if (resolvedDays < 2) return null
  const sorted = Object.entries(days).sort((a, b) => b[1] - a[1])
  const [top, topN] = sorted[0]!
  if (topN < 2 || (sorted[1] && sorted[1][1] === topN)) return null
  // 제목에 처음 나온 나라(여러 나라 상품의 대표 나라)는 일정 일수가 적어도 어긋남으로 보지 않는다
  const titleMain = p.title ? countryFamily(ctx.resolve(p.title)?.countryKey) : ''
  // 고칠 나라는 일정 1등이면서 제목이 가리키는 나라와 같아야 '분명'하다(일정·제목 두 원문이 같은 나라를 말할 때만)
  if (titleMain !== top) return null
  const hangul = (v: string | null | undefined) => (v && /[가-힣]/.test(v) ? v : null)
  const label = (fam: string) => hangul(ctx.countryDisplay?.(fam)) ?? labels[fam] ?? fam
  // 제목 앞부분(40자)에 이름이 적힌 나라는 상품이 내세운 나라 — 어긋남으로 보지 않는다(스페인/포르투갈·중국+대만 등)
  const head = String(p.title ?? '').slice(0, 40)
  const namedInTitleHead = (fam: string) => {
    const names = [ctx.countryDisplay?.(fam), labels[fam]].filter((v): v is string => !!v && /[가-힣]/.test(v))
    return names.some((n) => n.split(/\s*[·/]\s*/).some((w) => w.length >= 2 && head.includes(w)))
  }
  const clearlyWrong = (fam: string): boolean => {
    if (!fam || fam === top || fam === titleMain || namedInTitleHead(fam)) return false
    const n = days[fam] ?? 0
    return n === 0 || (n * 4 <= resolvedDays && topN >= 3 * n)
  }
  const before = { countryKey: p.countryKey ?? null, country: p.country ?? null, destination: p.destination ?? null, primaryDestination: p.primaryDestination ?? null, cityKey: p.cityKey ?? null }
  const wrong: ItinCountryFinding['wrong'] = []
  const data: Record<string, string | null> = {}
  const storedDisp = p.countryKey ? ctx.countryDisplay?.(p.countryKey) ?? p.country ?? null : p.country ?? null
  const storedFam = storedDisp ? countryFamily(ctx.resolve(storedDisp)?.countryKey) : ''
  let finalFam = storedFam || top
  let finalLabel: string | null = storedFam ? hangul(storedDisp) ?? label(storedFam) : label(top)
  if (storedFam && clearlyWrong(storedFam) && (ctx.isStorableCountryKey ? ctx.isStorableCountryKey(top) : true)) {
    wrong.push('countryKey')
    finalFam = top
    finalLabel = label(top)
    data.countryKey = top
    data.country = label(top)
  }
  const single = (v: string | null | undefined) => !!v && !/[\/,·+&]|\s및\s/.test(v)
  const destFam = single(p.destination) ? countryFamily(ctx.resolve(p.destination!)?.countryKey) : ''
  const pdFam = single(p.primaryDestination) ? countryFamily(ctx.resolve(p.primaryDestination!)?.countryKey) : ''
  // 목적지·cityKey: 그 나라가 일정에 0일이거나, 위에서 고친 저장 나라와 같은 나라일 때만
  const fieldWrong = (fam: string) => !!fam && fam !== finalFam && fam !== titleMain && !namedInTitleHead(fam) && ((days[fam] ?? 0) === 0 || (wrong.includes('countryKey') && fam === storedFam))
  if (finalLabel && (fieldWrong(destFam) || fieldWrong(pdFam))) {
    wrong.push('destination')
    if (destFam && destFam !== finalFam) data.destination = finalLabel
    if (pdFam && pdFam !== finalFam) data.primaryDestination = finalLabel
  }
  if (p.cityKey && ctx.cityCountry) {
    const cl = ctx.cityCountry(p.cityKey)
    const cc = cl ? countryFamily(ctx.resolve(cl)?.countryKey) : ''
    if (fieldWrong(cc)) {
      wrong.push('cityKey')
      data.cityKey = ctx.countryCityKey?.(data.countryKey ?? p.countryKey ?? finalFam) ?? null
      if (data.cityKey === p.cityKey) delete data.cityKey
    }
  }
  if (!wrong.length) return null
  return { days, resolvedDays, top, topLabel: labels[top]!, wrong, before, data }
}

export type CityRow = { cityKey: string; countryKey: string; koreanLabel: string }

/** 운영·점검 공통 ctx — 해외 위치 트리(matchProductToOverseasNode)·한글 나라 이름(resolveProductCountryToKoreanDisplay)·City 표 */
export function liveItinCountryCtx(
  match: (p: { title: string }) => { scope?: string; countryKey?: string; countryLabel?: string; leafKey?: string; leafLabel?: string; niagaraBorderOnly?: boolean } | null,
  display: (k: string) => string | null,
  cities: readonly CityRow[] = [],
): ItinCountryCtx {
  const cache = new Map<string, ReturnType<DayCountryResolver>>()
  const byKey = new Map(cities.map((c) => [c.cityKey, c]))
  return {
    resolve(t) {
      const k = t.trim()
      if (!k) return null
      if (cache.has(k)) return cache.get(k)!
      const m = match({ title: k })
      const v = m && m.scope !== 'group' && m.countryKey ? { countryKey: m.countryKey, countryLabel: m.countryLabel ?? m.countryKey, ...(m.leafKey ? { leafKey: m.leafKey, leafLabel: m.leafLabel ?? m.leafKey } : {}), ...(m.niagaraBorderOnly ? { niagaraBorderOnly: true } : {}) } : null
      cache.set(k, v)
      return v
    },
    cityCountry: cities.length ? (k) => byKey.get(k)?.koreanLabel ?? null : undefined,
    countryCityKey: cities.length ? (ck) => cities.find((c) => c.countryKey === ck && (c.cityKey.length === 2 || c.cityKey === ck))?.cityKey ?? null : undefined,
    // 저장 값 united-states(미국 상품에 실제로 저장된 키)는 트리 키(usa)가 아니라 한글 이름을 못 얻어 고칠 나라로 쓰지 못했다 — 미국 묶음은 '미국'으로 읽는다(niagara-border-1212)
    countryDisplay: (k) => display(k) ?? (countryFamily(k) === 'united-states' ? display('usa') : null),
    isStorableCountryKey: (k) => /[가-힣]/.test((display(k) ?? (countryFamily(k) === 'united-states' ? display('usa') : null)) ?? ''),
  }
}

export function renderCountryItineraryMd(rows: ReadonlyArray<{ code: string; src: string; status?: string; evidence?: string }>): string {
  const l = ['## 나라·목적지·cityKey 일정 어긋남 교정(쓰기 전 → 쓴 뒤)', '', '| 공급사 | 코드 | 상태 | 쓰기 전 → 쓴 뒤 · 일정 나라 일수 |', '|---|---|---|---|']
  for (const r of rows) l.push('| ' + r.src + ' | ' + r.code + ' | ' + (r.status ?? '') + ' | ' + String(r.evidence ?? '').replace(/\|/g, '/') + ' |')
  return l.join('\n')
}

export type EmptyCountryFill = { countries: Record<string, number>; from: 'itinerary' | 'destination'; data: Record<string, string> } | { countries: Record<string, number>; from: 'itinerary' | 'destination' | 'none'; data: null; why: 'multi_country' | 'not_resolved' }

/**
 * 저장 나라(country·countryKey) 빈 상품 → 원문 도시(일차 제목·routeText·설명, 없으면 저장 목적지 글자)에서 공통 사전으로 나라가 정확히 하나일 때만 채운다.
 * 트리 나라 칸이 여러 나라 묶음(예: '말레이시아 · 브루나이')이면 도시(leaf) 이름이 한 나라일 때만 그 나라. 빈 칸만 채운다(있는 값 덮어쓰기 0).
 */
export function fillEmptyCountry(p: ItinCountryInput, ctx: ItinCountryCtx): EmptyCountryFill | null {
  const emptyCountry = !String(p.country ?? '').trim()
  const emptyKey = !String(p.countryKey ?? '').trim()
  if (!emptyCountry && !emptyKey) return null
  const hangul = (v: string | null | undefined) => (v && /[가-힣]/.test(v) ? v : null)
  const exact = (m: NonNullable<ReturnType<DayCountryResolver>>): { key: string; label: string } | null => {
    const fam = countryFamily(m.countryKey)
    // 일본 권역·미국 주는 한 나라(일본·미국). 그 밖에 트리 나라 칸이 '·' 묶음이면 여러 나라
    const multi = !(fam === 'japan' || fam === 'united-states') && /·/.test(m.countryLabel)
    if (!multi) {
      const label = hangul(ctx.countryDisplay?.(fam)) ?? hangul(ctx.countryDisplay?.(m.countryKey)) ?? m.countryLabel
      return { key: fam, label }
    }
    if (m.leafKey && m.leafLabel && !/·/.test(m.leafLabel)) return { key: m.leafKey, label: m.leafLabel }
    return null
  }
  const count = (texts: string[][]) => {
    const c: Record<string, number> = {}
    const lab: Record<string, string> = {}
    let unresolvedMulti = false
    for (const day of texts) {
      for (const t of day) {
        const m = ctx.resolve(t)
        if (!m) continue
        const e = exact(m)
        if (!e) { unresolvedMulti = true; break }
        c[e.key] = (c[e.key] ?? 0) + 1
        lab[e.key] = e.label
        break
      }
    }
    return { c, lab, unresolvedMulti }
  }
  let from: 'itinerary' | 'destination' = 'itinerary'
  let r = count(scheduleDayTexts(p.schedule))
  if (!Object.keys(r.c).length) {
    from = 'destination'
    r = count([[String(p.destination ?? '').trim(), String(p.primaryDestination ?? '').trim()].filter(Boolean)])
  }
  const keys = Object.keys(r.c)
  if (!keys.length) return { countries: {}, from: r.unresolvedMulti ? from : 'none', data: null, why: r.unresolvedMulti ? 'multi_country' : 'not_resolved' }
  if (keys.length !== 1 || r.unresolvedMulti) return { countries: r.c, from, data: null, why: 'multi_country' }
  const key = keys[0]!
  const label = r.lab[key]!
  const data: Record<string, string> = {}
  if (emptyCountry) data.country = label
  if (emptyKey) data.countryKey = key
  if (!String(p.destination ?? '').trim()) data.destination = label
  if (!String(p.primaryDestination ?? '').trim()) data.primaryDestination = label
  return { countries: r.c, from, data }
}
