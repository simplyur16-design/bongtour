/**
 * 상품 사진 Pixabay 공급자 (사장님 12/03 19:57~19:59).
 * 합격 조건(모두 통과해야 하며 애매하면 버린다 → 사진 비움 = 기본 이미지):
 *  1) 라이선스: Pixabay Content License(상업 이용 가능, 출처 표기 의무 없음). 화면에 출처 표기 안 함.
 *  2) 해상도: 원본 imageWidth>=1280(사장님 12/03 20:14 '1280px OK'). 저장본은 fullHDURL·imageURL 이 있으면 그것, 없으면 largeImageURL(1280).
 *  3) 화질: blur·watermark·낮은 화질 태그 제외, 일러스트·벡터 제외.
 *  4) 사람·초상이 주인공인 사진 제외(태그). 로고·상표·간판은 허용(사장님 19:59).
 *  5) 도시·나라·명소 일치: 상품 목적지가 태그·검색어·사진 페이지 주소와 맞아야 하고, 다른 나라·명소 표지가 있으면 제외.
 *  6) 통과한 것 중 인기순(likes·downloads).
 * Pixabay 쪽 사진 ID·페이지 주소는 내부 기록용(PhotoSourceRecord)만 — 화면 표시 없음.
 */
import { sharedPhotoApiGate, stripSecretParams, type PhotoApiGate } from '@/lib/photo-api-gate'

export type ProductPlace = {
  /** 한글 도시·지역 (예: 오키나와) */
  cityKo?: string | null
  /** 한글 나라 (예: 일본) */
  countryKo?: string | null
  /** 영어 검색어 (예: 'Okinawa Japan') — 없으면 사전에서 만든다 */
  queryEn?: string | null
  /** 영어 명소 (예: 'Churaumi Aquarium') */
  landmarksEn?: string[]
  /**
   * 상품 나라 키(Product.countryKey, 예: 'japan'·'vietnam'). 목적지 사전(DEST_TERMS)에 없는 도시(구마모토·나트랑 등)도
   * 자기 나라 표지('japan'·'vietnam' 태그)를 '다른 나라'로 잘못 버리지 않게 한다(2026-12-05 17:30 회차 Pixabay 671건 중 통과 0 원인).
   * 일치 용어(allowed)에는 넣지 않는다 — 나라 이름만 맞는 사진은 여전히 통과하지 못한다.
   */
  countryKey?: string | null
}

/** Product.countryKey → COUNTRY_MARKERS 키. 모르면 null(블랙리스트 판정은 기존대로). */
export function productCountryMarkerKey(countryKey: string | null | undefined): string | null {
  const k = String(countryKey ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-')
  if (!k) return null
  const alias: Record<string, string> = {
    'united-states': 'usa', us: 'usa', america: 'usa', 'united-kingdom': 'uk', britain: 'uk', 'great-britain': 'uk',
    'czech-republic': 'czech', czechia: 'czech', 'south-korea': 'korea', guam: 'usa',
  }
  const key = alias[k] ?? k
  return Object.prototype.hasOwnProperty.call(COUNTRY_MARKERS, key) ? key : null
}

export type PixabayRawHit = {
  id?: number
  pageURL?: string
  type?: string
  tags?: string
  imageWidth?: number
  imageHeight?: number
  largeImageURL?: string
  fullHDURL?: string
  imageURL?: string
  likes?: number
  downloads?: number
  views?: number
  user?: string
}

export type PhotoSourceRecord = {
  provider: 'pixabay'
  providerPhotoId: string
  pageUrl: string
  user: string | null
  tags: string[]
  license: 'Pixabay Content License'
  matchedTerm: string
}

export type AcceptedPhoto = {
  downloadUrl: string
  width: number
  height: number
  popularity: number
  record: PhotoSourceRecord
}

export type RejectReason =
  | 'not_photo' | 'low_resolution' | 'no_hd_url' | 'quality_tag' | 'person_main' | 'wrong_place' | 'no_place_match' | 'no_id'

export const MIN_STORED_WIDTH = 1280 // 사장님 12/03 20:14: 1280px OK (largeImageURL)

/** 사람·초상이 주인공일 가능성이 높은 태그 */
export const PERSON_TAGS = new Set([
  'people', 'person', 'woman', 'women', 'man', 'men', 'girl', 'boy', 'child', 'children', 'kid', 'kids', 'baby', 'portrait',
  'model', 'face', 'couple', 'family', 'selfie', 'bride', 'groom', 'wedding', 'tourist', 'tourists', 'crowd', 'lady', 'guy',
])
/** 화질·가공 문제 태그 */
export const QUALITY_TAGS = new Set(['blur', 'blurry', 'blurred', 'bokeh', 'watermark', 'lowres', 'pixelated', 'noise', 'grainy', 'abstract', 'collage', 'illustration', 'vector', 'painting', 'drawing', 'render', '3d'])

type Dest = { terms: string[]; country: string }
/** 한글 목적지 → 일치로 인정할 영어 용어 (도시·섬·대표 명소) */
export const DEST_TERMS: Record<string, Dest> = {
  오키나와: { country: 'japan', terms: ['okinawa', 'naha', 'churaumi', 'shuri', 'ishigaki', 'miyako', 'kerama'] },
  오사카: { country: 'japan', terms: ['osaka', 'dotonbori', 'namba'] },
  도쿄: { country: 'japan', terms: ['tokyo', 'shibuya', 'shinjuku', 'asakusa'] },
  교토: { country: 'japan', terms: ['kyoto', 'kinkaku', 'fushimi', 'arashiyama'] },
  후쿠오카: { country: 'japan', terms: ['fukuoka', 'hakata'] },
  홋카이도: { country: 'japan', terms: ['hokkaido', 'sapporo', 'otaru', 'furano'] },
  다낭: { country: 'vietnam', terms: ['danang', 'da nang', 'hoi an', 'ba na', 'marble mountains'] },
  방콕: { country: 'thailand', terms: ['bangkok', 'wat arun', 'chao phraya'] },
  발리: { country: 'indonesia', terms: ['bali', 'ubud', 'uluwatu', 'tanah lot'] },
  세부: { country: 'philippines', terms: ['cebu', 'mactan', 'oslob'] },
  파리: { country: 'france', terms: ['paris', 'eiffel', 'louvre'] },
  로마: { country: 'italy', terms: ['rome', 'roma', 'colosseum', 'vatican'] },
  프라하: { country: 'czech', terms: ['prague', 'praha', 'charles bridge'] },
  싱가포르: { country: 'singapore', terms: ['singapore', 'marina bay'] },
  타이베이: { country: 'taiwan', terms: ['taipei', 'jiufen', 'taiwan'] },
  하노이: { country: 'vietnam', terms: ['hanoi', 'ha long', 'halong'] },
  카이로: { country: 'egypt', terms: ['cairo', 'giza', 'pyramid', 'sphinx'] },
}
const COUNTRY_TERMS: Record<string, { country: string; terms: string[] }> = {
  일본: { country: 'japan', terms: ['japan', 'japanese'] }, 베트남: { country: 'vietnam', terms: ['vietnam'] }, 태국: { country: 'thailand', terms: ['thailand'] },
  인도네시아: { country: 'indonesia', terms: ['indonesia'] }, 필리핀: { country: 'philippines', terms: ['philippines'] }, 프랑스: { country: 'france', terms: ['france'] },
  이탈리아: { country: 'italy', terms: ['italy'] }, 체코: { country: 'czech', terms: ['czech'] }, 싱가포르: { country: 'singapore', terms: ['singapore'] },
  대만: { country: 'taiwan', terms: ['taiwan'] }, 이집트: { country: 'egypt', terms: ['egypt'] },
}

/** 다른 나라·명소 표지 — 상품 나라가 아니면 이 용어가 보일 때 제외 (예: 일본 상품에 피라미드·이집트) */
export const COUNTRY_MARKERS: Record<string, string[]> = {
  egypt: ['pyramid', 'pyramids', 'giza', 'cairo', 'sphinx', 'egypt', 'luxor', 'nile'],
  italy: ['colosseum', 'rome', 'vatican', 'venice', 'florence', 'milan', 'italy', 'pisa'],
  france: ['eiffel', 'paris', 'louvre', 'france', 'versailles'],
  usa: ['manhattan', 'new york', 'las vegas', 'grand canyon', 'los angeles', 'san francisco', 'hawaii', 'usa'],
  uk: ['london', 'big ben', 'england', 'scotland'],
  spain: ['barcelona', 'madrid', 'sagrada', 'spain'],
  turkey: ['cappadocia', 'istanbul', 'turkey'],
  greece: ['santorini', 'athens', 'acropolis', 'parthenon', 'greece'],
  germany: ['neuschwanstein', 'berlin', 'munich', 'germany'],
  india: ['taj mahal', 'india'],
  australia: ['sydney', 'opera house', 'australia'],
  japan: ['tokyo', 'osaka', 'kyoto', 'okinawa', 'japan', 'fuji', 'hokkaido'],
  china: ['great wall', 'beijing', 'shanghai', 'china'],
  thailand: ['bangkok', 'phuket', 'thailand'],
  vietnam: ['danang', 'da nang', 'hanoi', 'halong', 'vietnam'],
  indonesia: ['bali', 'jakarta', 'indonesia'],
  philippines: ['cebu', 'boracay', 'manila', 'philippines'],
  singapore: ['singapore'],
  taiwan: ['taipei', 'taiwan'],
  czech: ['prague', 'czech'],
  korea: ['seoul', 'busan', 'jeju', 'korea'],
  // 문과장 12/03 22:00: 다낭 칸에 라오스 빠뚜사이·홍콩 칸에 빅토리아 폭포가 매칭된 사례 → 나라 표지 추가
  laos: ['patuxai', 'vientiane', 'luang prabang', 'laos', 'that luang'],
  cambodia: ['angkor', 'siem reap', 'tonle sap', 'cambodia'],
  zambia: ['victoria falls', 'zambia', 'zimbabwe'],
}

function words(s: string): string {
  return ' ' + s.toLowerCase().replace(/[^a-z0-9가-힣]+/g, ' ').trim() + ' '
}
function has(hay: string, term: string): boolean {
  return hay.includes(' ' + term.toLowerCase().replace(/[^a-z0-9가-힣]+/g, ' ').trim() + ' ')
}

/** 명소 이름의 일반 낱말(이것만 맞으면 같은 곳이라 볼 수 없음) */
const LANDMARK_GENERIC_WORDS = new Set([
  'the', 'and', 'of', 'de', 'la', 'le', 'du', 'da', 'beach', 'beaches', 'falls', 'fall', 'waterfall', 'mountain', 'mountains', 'mount', 'hill', 'hills',
  'temple', 'shrine', 'church', 'cathedral', 'mosque', 'palace', 'castle', 'tower', 'park', 'garden', 'gardens', 'island', 'islands', 'bay', 'river',
  'lake', 'museum', 'market', 'street', 'old', 'town', 'city', 'national', 'square', 'bridge', 'gate', 'village', 'cave', 'caves', 'hot', 'spring', 'springs',
  'onsen', 'night', 'view', 'sea', 'coast', 'port', 'harbor', 'harbour', 'center', 'centre', 'hall', 'memorial', 'monument', 'statue', 'resort', 'area',
])

/** 명소 이름 낱말이 태그·주소 낱말에 모두 있고 고유 낱말이 하나 이상인지 */
export function landmarkWordsInHay(hay: string, landmark: string): boolean {
  const ws = words(landmark).trim().split(/\s+/).filter((w) => w.length >= 2)
  if (ws.length < 2) return false
  if (!ws.some((w) => !LANDMARK_GENERIC_WORDS.has(w) && w.length >= 3)) return false
  return ws.filter((w) => !(w.length < 3 && LANDMARK_GENERIC_WORDS.has(w))).every((w) => has(hay, w))
}

export function placeTerms(place: ProductPlace): { allowed: string[]; country: string | null } {
  const allowed: string[] = []
  let country: string | null = null
  const d = place.cityKo ? DEST_TERMS[place.cityKo.trim()] : undefined
  if (d) { allowed.push(...d.terms); country = d.country }
  const c = place.countryKo ? COUNTRY_TERMS[place.countryKo.trim()] : undefined
  if (c) { allowed.push(...c.terms); country = country ?? c.country }
  country = country ?? productCountryMarkerKey(place.countryKey)
  for (const l of place.landmarksEn ?? []) if (l.trim().length >= 4) allowed.push(l.trim().toLowerCase())
  return { allowed: [...new Set(allowed)], country }
}

/** 검색어 — 도시·나라 영어명 (사전에 없으면 queryEn) */
export function buildPixabayQuery(place: ProductPlace): string | null {
  if (place.queryEn?.trim()) return place.queryEn.trim().slice(0, 100)
  const d = place.cityKo ? DEST_TERMS[place.cityKo.trim()] : undefined
  if (!d) return null
  return `${d.terms[0]} ${d.country}`.slice(0, 100)
}

export function evaluatePixabayHit(hit: PixabayRawHit, place: ProductPlace, minWidth = MIN_STORED_WIDTH): { ok: true; photo: AcceptedPhoto } | { ok: false; reason: RejectReason } {
  if (hit.id == null) return { ok: false, reason: 'no_id' }
  if (String(hit.type ?? '').toLowerCase() !== 'photo') return { ok: false, reason: 'not_photo' }
  const w0 = Math.floor(Number(hit.imageWidth) || 0)
  const h0 = Math.floor(Number(hit.imageHeight) || 0)
  // 2026-12-11 ③: 해상도는 사장님 사진 기준 다섯 가지 밖 — 거르지 않는다(검색 min_width 는 검색 조건으로 그대로)
  void minWidth
  // 저장본 주소: fullHDURL(1920) > imageURL(원본) > largeImageURL(1280)
  const dl = String(hit.fullHDURL || hit.imageURL || hit.largeImageURL || '').trim()
  if (!/^https:\/\//i.test(dl)) return { ok: false, reason: 'no_hd_url' }
  const tags = String(hit.tags ?? '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean)
  const tagWords = tags.flatMap((t) => t.split(/\s+/))
  if (tagWords.some((t) => QUALITY_TAGS.has(t))) return { ok: false, reason: 'quality_tag' }
  if (tagWords.some((t) => PERSON_TAGS.has(t))) return { ok: false, reason: 'person_main' }
  let slug = ''
  try { slug = decodeURIComponent(new URL(String(hit.pageURL ?? '')).pathname.split('/').filter(Boolean).pop() ?? '').replace(/-\d+$/, '').replace(/-/g, ' ') } catch { slug = '' }
  const hay = words(tags.join(' ') + ' ' + slug)
  const { allowed, country } = placeTerms(place)
  if (allowed.length === 0) return { ok: false, reason: 'no_place_match' }
  // 명소 이름은 태그가 쉼표로 쪼개져 붙어 있지 않다('nha trang, vietnam, beach'). 명소 이름의 낱말이 모두 있고 그중 고유 낱말이 하나 이상이면 일치로 본다(12/05 17:30 'Nha Trang Beach' 15건 전부 탈락 교정).
  const matched = allowed.find((t) => has(hay, t)) ?? (place.landmarksEn ?? []).map((l) => l.trim().toLowerCase()).find((l) => landmarkWordsInHay(hay, l))
  // 블랙리스트: 상품 나라가 아닌 나라·명소 표지가 보이면 제외
  for (const [c, ms] of Object.entries(COUNTRY_MARKERS)) {
    if (c === country) continue
    if (ms.some((m) => has(hay, m))) return { ok: false, reason: 'wrong_place' }
  }
  if (!matched) return { ok: false, reason: 'no_place_match' }
  const scale = w0 >= 1920 ? Math.min(1, 1920 / w0) : 1
  return {
    ok: true,
    photo: {
      downloadUrl: dl,
      width: Math.round(w0 * (hit.fullHDURL ? scale : 1)),
      height: Math.round(h0 * (hit.fullHDURL ? scale : 1)),
      popularity: (Number(hit.likes) || 0) * 5 + (Number(hit.downloads) || 0),
      record: {
        provider: 'pixabay',
        providerPhotoId: String(hit.id),
        pageUrl: String(hit.pageURL ?? `https://pixabay.com/photos/id-${hit.id}/`),
        user: hit.user ? String(hit.user) : null,
        tags,
        license: 'Pixabay Content License',
        matchedTerm: matched,
      },
    },
  }
}

/** 합격한 것만 인기순. 하나도 없으면 [] → 사진 비움(기본 이미지). 느슨한 대체 없음. */
export function pickPixabayPhotos(hits: PixabayRawHit[], place: ProductPlace, limit = 1): AcceptedPhoto[] {
  const ok: AcceptedPhoto[] = []
  for (const h of hits) {
    const r = evaluatePixabayHit(h, place)
    if (r.ok) ok.push(r.photo)
  }
  return ok.sort((a, b) => b.popularity - a.popularity).slice(0, limit)
}

/* ---------- 검색(유일한 호출 지점, 호출 전 캐시·간격·429 존중) ---------- */

export const PIXABAY_MIN_INTERVAL_MS = 1500 // 분당 최대 40번 — 공식 한도 100/60초보다 낮게
export const PIXABAY_CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 공식: 24시간 캐시 필수

export interface PixabaySearchCache {
  get(key: string, nowMs: number): Promise<PixabayRawHit[] | null>
  set(key: string, hits: PixabayRawHit[], nowMs: number): Promise<void>
}
/** 기본: 메모리. 운영 영구 캐시는 prisma/migrations-postgres-manual/DRAFT_pixabay_search_cache.sql (미실행) 테이블로 교체 */
export class MemoryPixabayCache implements PixabaySearchCache {
  private m = new Map<string, { at: number; hits: PixabayRawHit[] }>()
  async get(k: string, now: number) { const e = this.m.get(k); return e && now - e.at < PIXABAY_CACHE_TTL_MS ? e.hits : null }
  async set(k: string, hits: PixabayRawHit[], now: number) { this.m.set(k, { at: now, hits }) }
}

const state = globalThis as unknown as { __btPbProd?: { nextAt: number; stoppedUntil: number } }
function st() { return (state.__btPbProd ??= { nextAt: 0, stoppedUntil: 0 }) }

export async function searchPixabayRaw(
  query: string,
  deps: { key?: string | null; cache?: PixabaySearchCache; fetchImpl?: typeof fetch; now?: () => number; sleep?: (ms: number) => Promise<void>; gate?: PhotoApiGate } = {},
): Promise<PixabayRawHit[]> {
  const key = (deps.key ?? process.env.PIXABAY_API_KEY ?? '').trim()
  if (!key) return []
  const q = query.trim().slice(0, 100)
  if (!q) return []
  const now = deps.now ?? Date.now
  const cache = deps.cache ?? defaultCache()
  const ck = `photo|places|horizontal|popular|1280|${q.toLowerCase()}`
  const hit = await cache.get(ck, now())
  if (hit) return hit
  const s = st()
  if (now() < s.stoppedUntil) return []
  const gate = deps.gate ?? sharedPhotoApiGate()
  if (gate.blockedReason('pixabay')) return []
  const wait = Math.max(0, s.nextAt - now())
  s.nextAt = Math.max(now(), s.nextAt) + PIXABAY_MIN_INTERVAL_MS
  if (wait > 0) await (deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(wait)
  const u = new URL('https://pixabay.com/api/')
  u.searchParams.set('key', key)
  u.searchParams.set('q', q)
  u.searchParams.set('image_type', 'photo')
  u.searchParams.set('category', 'places')
  u.searchParams.set('orientation', 'horizontal')
  u.searchParams.set('safesearch', 'true')
  u.searchParams.set('order', 'popular')
  u.searchParams.set('min_width', String(MIN_STORED_WIDTH))
  u.searchParams.set('per_page', '30')
  try {
    // REGRESSION-FREEZE[photo-api-gate-1211]: 실제 요청은 공통 관문만(worker 만·동시 1·5초·상한·14일 보관·재시도 0) — manifest
    const res = await gate.fetchJson('pixabay', { url: u.toString(), cacheKey: stripSecretParams(u.toString()), label: q, transport: deps.fetchImpl })
    if (!res.ok && res.reason !== 'http') {
      console.log(JSON.stringify({ kind: 'pixabay-product-call', gate: res.reason }))
      return []
    }
    const remaining = Number(res.headers?.get?.('x-ratelimit-remaining') ?? NaN)
    const reset = Number(res.headers?.get?.('x-ratelimit-reset') ?? NaN)
    if (res.status === 429) {
      const ra = Number(res.headers?.get?.('retry-after') ?? NaN)
      const sec = Number.isFinite(ra) && ra > 0 ? ra : Number.isFinite(reset) && reset > 0 ? reset : 60
      s.stoppedUntil = Math.max(s.stoppedUntil, now() + sec * 1000)
      console.log(JSON.stringify({ kind: 'pixabay-product-call', status: 429, waitSec: sec }))
      return []
    }
    if (Number.isFinite(remaining) && remaining <= 0) s.stoppedUntil = Math.max(s.stoppedUntil, now() + (Number.isFinite(reset) && reset > 0 ? reset : 60) * 1000)
    if (!res.ok) { console.log(JSON.stringify({ kind: 'pixabay-product-call', status: res.status })); return [] }
    const hits = (res.body as { hits?: PixabayRawHit[] }).hits ?? []
    console.log(JSON.stringify({ kind: 'pixabay-product-call', status: 200, hits: hits.length, remaining: Number.isFinite(remaining) ? remaining : null }))
    await cache.set(ck, hits, now())
    return hits
  } catch (e) {
    console.log(JSON.stringify({ kind: 'pixabay-product-call', error: e instanceof Error ? e.name : 'Error' }))
    return []
  }
}
let _c: PixabaySearchCache | null = null
function defaultCache(): PixabaySearchCache { return (_c ??= new MemoryPixabayCache()) }

/** 상품 목적지 → 합격한 Pixabay 사진(최대 limit). 없으면 [] = 기본 이미지. 다운로드·저장은 호출 측(사진 풀 업로드)이 한다 — 핫링크 금지. */
export async function findPixabayPhotosForProduct(place: ProductPlace, limit = 1, deps: Parameters<typeof searchPixabayRaw>[1] = {}): Promise<AcceptedPhoto[]> {
  const q = buildPixabayQuery(place)
  if (!q) return []
  return pickPixabayPhotos(await searchPixabayRaw(q, deps), place, limit)
}

/** 자동 채움 후보(AutofillCandidate 모양)에 같은 장소·사람·품질 규칙을 적용한다. 통과한 것만 남긴다(애매하면 제외 → 기본 이미지). */
export function filterPixabayCandidatesByPlace<C extends { url: string; tags?: readonly string[] | null; pageUrl?: string | null; originalLink?: string | null }>(
  cands: readonly C[],
  place: ProductPlace,
): C[] {
  return cands.filter((c, i) => {
    const r = evaluatePixabayHit(
      { id: i + 1, type: 'photo', tags: (c.tags ?? []).join(','), pageURL: c.pageUrl ?? c.originalLink ?? '', imageWidth: MIN_STORED_WIDTH, imageHeight: MIN_STORED_WIDTH, largeImageURL: c.url },
      place,
    )
    return r.ok
  })
}
