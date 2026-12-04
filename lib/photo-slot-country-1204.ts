/**
 * 사진 슬롯 나라·원본 중복 가드 (14:30 pkg-mt-0586 표본).
 * 힐 CITY_COUNTRY/CITY_ALIASES 는 동남아·유럽 위주라 리마/테오티우아칸을 구분하지 못하고,
 * 일차 제목 앞자리와 다른 나라가 동선에 섞여 있으면(리마 · 테오티와칸) 그 명소를 검색해 버린다.
 * 일정 보류 규칙에는 손을 대지 않는다 — 검색어·후보 고르기에만 쓴다.
 */

export function primaryDayPlaceText(row: { title?: string | null; city?: string | null }): string {
  const title = String(row.title ?? '').trim()
  const first = (title.split(/[·,/]/)[0] ?? '').replace(/엘리베이터|출발|귀국|도착/g, '').trim()
  return first || String(row.city ?? '').trim()
}

type PlaceCountry = { country: string; re: RegExp }

/** 구체적인 나라 단서. 더 긴 지명을 앞에 둔다. */
const PLACE_COUNTRIES: readonly PlaceCountry[] = [
  { country: 'mx', re: /테오티우아칸|테오티와칸|\bteotihuacan\b|치첸이사|\bchichen(?:\s*itza)?\b|칸쿤|\bcancun\b|과달루페|\bguadalupe\b|아틀리스코|\batlixco\b|푸에블라|\bpuebla\b|멕시코시티|\bmexico\s*city\b|\bzocalo\b|소칼로|\bmexico\b|멕시코/i },
  { country: 'pe', re: /마추픽추|마추피추|\bmachu\s*picchu\b|쿠스코|\bcusco\b|\bcuzco\b|우루밤바|\burubamba\b|\blima\b|리마|\bperu\b|페루/i },
  { country: 'bo', re: /우유니|\buyuni\b|라파스|\bla\s*paz\b|\bbolivia\b|볼리비아/i },
  { country: 'ar', re: /이과수|\biguazu\b|\biguacu\b|부에노스아이레스|\bbuenos\s*aires\b|\bargentina\b|아르헨티나/i },
  { country: 'cl', re: /엘\s*칼라파테|\bcalafate\b|산티아고|\bsantiago\b|\bchile\b|칠레/i },
  { country: 'br', re: /리오데자네이로|\brio\s*de\s*janeiro\b|이빠네마|\bipanema\b|\bbrazil\b|브라질/i },
  { country: 'uy', re: /콜로니아|\bcolonia\b|\buruguay\b|우루과이/i },
]

const SPECIFIC_CITIES: ReadonlyArray<{ id: string; re: RegExp }> = [
  { id: 'atlixco', re: /\batlixco\b|아틀리스코/i },
  { id: 'puebla', re: /\bpuebla\b|푸에블라/i },
  { id: 'teotihuacan', re: /\bteotihuacan\b|테오티우아칸|테오티와칸/i },
  { id: 'chichen', re: /\bchichen(?:\s*itza)?\b|치첸이사/i },
  { id: 'cancun', re: /\bcancun\b|칸쿤/i },
  { id: 'mexico-city', re: /멕시코시티|\bmexico\s*city\b|\bzocalo\b|소칼로/i },
  { id: 'lima', re: /\blima\b|리마/i },
  { id: 'cusco', re: /\bcusco\b|\bcuzco\b|쿠스코/i },
  { id: 'machu-picchu', re: /\bmachu\s*picchu\b|마추픽추|마추피추/i },
  { id: 'uyuni', re: /\buyuni\b|우유니/i },
  { id: 'la-paz', re: /\bla\s*paz\b|라파스/i },
  { id: 'iguazu', re: /\biguazu\b|\biguacu\b|이과수/i },
  { id: 'santiago', re: /\bsantiago\b|산티아고/i },
  { id: 'buenos-aires', re: /\bbuenos\s*aires\b|부에노스아이레스/i },
  { id: 'rio', re: /\brio\s*de\s*janeiro\b|리오데자네이/i },
]

export function photoTextCountries(text: string | null | undefined): Set<string> {
  const s = String(text ?? '')
  const out = new Set<string>()
  if (!s.trim()) return out
  for (const row of PLACE_COUNTRIES) {
    if (row.re.test(s)) out.add(row.country)
  }
  return out
}

/** 제목 앞자리(리마)의 나라가 있으면, 후보·명소 글의 다른 나라는 거절한다. 동선에 섞인 나라는 허용 목록이 아니다. */
export function photoCountryConflictsPrimaryDay(primaryPlace: string, otherText: string): boolean {
  const allowed = photoTextCountries(primaryPlace)
  if (allowed.size === 0) return false
  const got = photoTextCountries(otherText)
  if (got.size === 0) return false
  return [...got].some((c) => !allowed.has(c))
}

export function photoMetaCities(text: string | null | undefined): Set<string> {
  const s = String(text ?? '')
  const out = new Set<string>()
  for (const row of SPECIFIC_CITIES) {
    if (row.re.test(s)) out.add(row.id)
  }
  return out
}

/** 후보 글에 그날 제목·동선·검색 명소에 없는 구체 도시가 있으면 거절(아틀리스코 vs 멕시코시티). */
export function photoMetaHasOffDayCity(dayOrSightText: string, meta: string): boolean {
  const allowed = photoMetaCities(dayOrSightText)
  const got = photoMetaCities(meta)
  if (got.size === 0) return false
  return [...got].some((c) => !allowed.has(c))
}

export function normalizePixabaySourceId(id: string | null | undefined): string | null {
  const s = String(id ?? '').trim()
  if (!s) return null
  const m = /(?:pb-)?(\d{5,})/i.exec(s)
  return m ? `pb-${m[1]}` : null
}

export function collectUsedPixabaySourceIds(
  days: ReadonlyArray<{
    sourcePhotoId?: string | null
    imageSourcePageUrl?: string | null
    imageSource?: unknown
  }>,
): Set<string> {
  const out = new Set<string>()
  const take = (raw: unknown) => {
    const n = normalizePixabaySourceId(typeof raw === 'string' ? raw : raw != null ? String(raw) : '')
    if (n) out.add(n)
  }
  for (const d of days) {
    take(d.sourcePhotoId)
    take(d.imageSourcePageUrl)
    const src = d.imageSource && typeof d.imageSource === 'object' ? (d.imageSource as Record<string, unknown>) : {}
    take(src.externalId)
    take(src.sourcePhotoId)
    take(src.originalLink)
  }
  return out
}

export function candidatePhotoMeta(c: {
  title?: string | null
  altText?: string | null
  tags?: readonly string[] | null
  pageUrl?: string | null
  originalLink?: string | null
}): string {
  return [c.title ?? '', c.altText ?? '', ...(c.tags ?? []), c.pageUrl ?? '', c.originalLink ?? ''].join(' ')
}
