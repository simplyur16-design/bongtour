/**
 * 사진 자동 채움 — 후보 채택 관문(순수 함수, 네트워크·DB 없음).
 * 모두 통과해야 채택:
 *  (a) 사진 제목·설명·alt·태그에 그날 명소 이름(또는 별칭)이 있어야 한다. 도시 이름만 맞으면 탈락.
 *  (b) 사람이 주인공인 사진(portrait·woman·man·person·selfie·model 등 태그·제목) 탈락. 풍경 속 작은 사람·간판은 허용.
 *  (c) 상품 간 썸네일·일차 사진은 같아도 된다(R03-12 11/21·봉실장 12:18, R03-03). 한 상품 안 일차끼리 겹침은 exclude 로 막는다. 공급사 주소는 탈락.
 *  (d) 가로 1200px 이상·가로형, 저장본은 대표 200,000B(카드)·일차 400,000B 미만(기존 상수 재사용).
 * 기존 관문(photoMatchGate)의 인물·차량·사물·실내·타국 명소 판정을 그대로 더해 쓴다(완화 없음).
 * REGRESSION-FREEZE[photo-autofill-gate]: 명소 이름 일치·인물 탈락·공개 중복 탈락·크기 기준 — manifest
 */
import { photoMatchGate, type MatchGateReason } from '@/lib/register-photo-match-gate'
import { photoCandidateText } from '@/lib/register-photo-subject-filter'
import { IMAGE_MIN_WIDTH } from '@/lib/product-image-source-policy'
import { DAY_PHOTO_DETAIL_MAX_BYTES } from '@/lib/register-day-photo-policy'
import { foldPhotoText, sightMatchInText, type SightProfile } from '@/lib/photo-autofill-sight'
import { isSupplierPhotoUrl } from '@/lib/thumbnail-pick'
import { candidateSaysMonochrome } from '@/lib/photo-monochrome-text-1122'
import { sourcePageEvidenceText } from '@/lib/photo-pool-evidence-1122'
import { isBlockedAutoFillOrigin } from '@/lib/photo-autofill-blocked-origin'

export const AUTOFILL_MAX_CANDIDATES_PER_SLOT = 5
export const AUTOFILL_MIN_WIDTH = IMAGE_MIN_WIDTH
export const AUTOFILL_COVER_MAX_BYTES = 200_000
export const AUTOFILL_DAY_MAX_BYTES = DAY_PHOTO_DETAIL_MAX_BYTES

export type AutofillSlotKind = 'day' | 'cover'

export type AutofillCandidate = {
  /** 출처 사진 id (Pexels 숫자 id / Pixabay id 등) */
  id: string
  source: string
  url: string
  width: number
  height: number
  photographer?: string | null
  originalLink?: string | null
  altText?: string | null
  title?: string | null
  description?: string | null
  tags?: readonly string[] | null
  pageUrl?: string | null
  /** 사진 풀에 이미 있는 저장본 용량. 있으면 다시 받지 않고 이 값으로 용량 관문을 본다. */
  storedBytes?: number | null
  /** 생성 이미지 원본. 관문을 통과한 뒤에만 풀에 올린다. */
  generatedBuffer?: Buffer
  /** 사진 풀 행의 원 출처(Pexels·CC0 등, Unsplash 는 차단). 채택 시 이 이름으로 기록한다. */
  poolOriginSource?: string | null
  /**
   * Wikimedia Commons 마지막 단계 후보(사장님 2026-12-06 12:32·13:41 '그래도 없을 때만 위키메디아').
   * Commons API 라이선스 메타(LicenseShortName)로 CC0·퍼블릭도메인만 통과한 후보에만 붙는다(lib/photo-autofill-cc0). 표기 의무 없음.
   */
  wikimediaPdLastResort?: boolean
}

export type AutofillRejectReason =
  | 'low_res'
  | 'portrait_orientation'
  | 'no_description'
  | 'missing_attribution'
  | 'no_sight_match'
  | 'city_only_match'
  | 'person_subject'
  | 'irrelevant_subject'
  | 'other_place'
  | 'public_duplicate'
  | 'supplier_unlicensed'
  | 'monochrome_text'
  | 'text_or_map'
  | 'blocked_auto_source'

const PERSON_PORTRAIT_RE =
  /\b(portrait|portraits|selfie|selfies|headshot|headshots|model|models|posing|poses|posed|fashion|bride|groom|wedding)\b/
const PERSON_TAG_RE = /\b(portrait|portraits|selfie|selfies|headshot|model|models|woman|women|man|men|girl|girls|boy|boys|person|persons|human|face|lady|guy)\b/
const PERSON_LEAD_RE =
  /^(a |an |the |two |three |young |old |elderly |smiling |happy |asian |beautiful |stylish |pretty |handsome |senior |little )*(man|men|woman|women|girl|girls|boy|boys|guy|lady|person|couple|child|children|kid|kids|baby|tourist|tourists|traveler|traveller|family|friends|people)\b/
const SCENE_AFTER_PERSON_RE =
  /\b(bridge|temple|pagoda|shrine|church|cathedral|mosque|palace|castle|fort|tower|ruins|monument|plaza|square|street|alley|market|harbor|harbour|pier|park|garden|cave|canyon|gorge|cliff|mountain|hill|valley|glacier|beach|bay|coast|island|lake|river|canal|waterfall|falls|forest|landscape|skyline|view|panorama)\b/
// 한 사람이 주어인 문장(a woman standing on …): 배경이 명소여도 주인공이 사람이면 탈락. 무리(people·tourists)는 풍경 속 작은 사람으로 보고 허용.
const PERSON_ACTION_RE =
  /\b(man|woman|person|girl|boy|couple|lady|guy|hiker|traveler|traveller|tourist|photographer|backpacker|child|kid)\s+(?:is |was )?(standing|sitting|walking|looking|posing|enjoying|wearing|holding|admiring|taking|overlooking|watching|exploring|gazing|stands|sits|walks|relaxing|resting|hiking|smiling|dancing|running|riding|capturing|dressed)\b/
const IRRELEVANT_RE =
  /\b(office|offices|meeting|meetings|conference|boardroom|business|desk|workspace|coworking|laptop|computer|logo|logos|watermark|banner|poster|illustration|illustrations|vector|icon|icons|screenshot|infographic|mockup|template|presentation|whiteboard|classroom)\b/

export function photoSubjectIsPerson(parts: { title: string; tags: string }): boolean {
  const title = foldPhotoText(parts.title)
  const tags = foldPhotoText(parts.tags)
  if (PERSON_PORTRAIT_RE.test(title) || PERSON_PORTRAIT_RE.test(tags)) return true
  if (tags && PERSON_TAG_RE.test(tags)) return true
  const head = title.split(' ').slice(0, 6).join(' ')
  if (PERSON_ACTION_RE.test(title)) return true
  if (PERSON_LEAD_RE.test(head) && !SCENE_AFTER_PERSON_RE.test(title)) return true
  return false
}

export function photoSubjectIsIrrelevant(text: string): boolean {
  return IRRELEVANT_RE.test(foldPhotoText(text))
}

// REGRESSION-FREEZE[photo-replace-wrong-1128]: 지도·간판·노선도·시간표·안내판 등 글·도면 위주 사진은 명소 사진이 아니다(fit-mt-0008 4일차 Kokusai-dori sign) — manifest
const TEXT_OR_MAP_RE =
  /\b(sign|signage|signboard|signpost|map|route map|bus route|bus stop|timetable|diagram|chart|floor plan|floorplan|menu|brochure|leaflet|flyer|pamphlet|ticket|notice|noticeboard|placard|plaque|document|receipt|wayfinding|information board|guide board|direction board|directory board)\b/
// 복수형(cafe signs·shop signs)은 거리 풍경 속 간판이라 거르지 않는다 — 단수(간판·지도가 주인공)만

/**
 * 글·지도 위주 사진인가. 그날 명소 이름에 같은 낱말이 있으면(Hollywood Sign 등) 명소 자체라 제외.
 */
export function photoSubjectIsTextOrMap(text: string, sightNames: readonly string[] = []): boolean {
  const folded = foldPhotoText(text)
  const m = folded.match(TEXT_OR_MAP_RE)
  if (!m) return false
  const word = m[1]!
  return !sightNames.some((n) => ` ${foldPhotoText(n)} `.includes(` ${word} `))
}

const OUR_STORAGE_RE = /ncloudstorage\.com|objectstorage|\/photo-pool\//i

export function candidateText(c: AutofillCandidate): string {
  return sourceMetaText(c)
}

/** 출처 메타(제목·설명·alt·태그·원본 페이지 slug)만. 우리 저장소 파일명·검색어 라벨은 증거로 쓰지 않는다. */
export function sourceMetaText(c: AutofillCandidate): string {
  const link = String(c.pageUrl || c.originalLink || '').trim()
  const linkEvidence = !link || OUR_STORAGE_RE.test(link) ? '' : sourcePageEvidenceText(link)
  const desc = String(c.description ?? '').trim()
  const descOk = /content license|pixabay content/i.test(desc) ? '' : desc
  return photoCandidateText([c.altText, c.title, descOk, (c.tags ?? []).join(' '), linkEvidence])
}

/** 같은 사진을 가리키는 식별 키(출처 id·주소). 공개 사용 색인과 후보 비교에 같이 쓴다. */
export function photoIdentityKeys(p: { url?: string | null; externalId?: string | null; originalLink?: string | null }): string[] {
  const keys: string[] = []
  const id = String(p.externalId ?? '').trim()
  if (id) keys.push(`id:${id}`)
  const link = String(p.originalLink ?? '').trim()
  const slug = /\/photo\/[^/]*?-(\d+)\/?(?:[?#].*)?$/.exec(link)
  if (slug) keys.push(`id:${slug[1]}`)
  const url = String(p.url ?? '').trim()
  const cdn = /\/photos\/(\d+)\//.exec(url)
  if (cdn) keys.push(`id:${cdn[1]}`)
  if (url) {
    try {
      const u = new URL(url)
      u.search = ''
      keys.push(`url:${u.href.toLowerCase()}`)
    } catch {
      keys.push(`url:${url.toLowerCase()}`)
    }
  }
  return [...new Set(keys)]
}

export type PhotoUseRole = 'cover' | 'day'

export class PublicPhotoUsage {
  private readonly byKey = new Map<string, Map<string, Set<PhotoUseRole>>>()

  add(productId: string, role: PhotoUseRole, keys: readonly string[]): void {
    for (const k of keys) {
      let owners = this.byKey.get(k)
      if (!owners) this.byKey.set(k, (owners = new Map()))
      let roles = owners.get(productId)
      if (!roles) owners.set(productId, (roles = new Set()))
      roles.add(role)
    }
  }

  /** 다른 상품이 이미 쓰고 있으면 그 상품과 용도. 같은 상품의 재사용은 충돌이 아니다. */
  conflict(keys: readonly string[], productId: string): { productId: string; role: PhotoUseRole } | null {
    for (const k of keys) {
      const owners = this.byKey.get(k)
      if (!owners) continue
      for (const [pid, roles] of owners) {
        if (pid === productId) continue
        return { productId: pid, role: roles.has('cover') ? 'cover' : 'day' }
      }
    }
    return null
  }

  /** 다른 상품 대표로 쓰인 횟수. 같은 상품은 세지 않는다. */
  coverUseCount(keys: readonly string[], productId: string): number {
    const owners = new Set<string>()
    for (const k of keys) {
      const map = this.byKey.get(k)
      if (!map) continue
      for (const [pid, roles] of map) {
        if (pid === productId || !roles.has('cover')) continue
        owners.add(pid)
      }
    }
    return owners.size
  }

  /** 목록 카드 대표 충돌 조회(표시·로테이션용). 저장 게이트에서는 상품 간 썸네일 중복을 막지 않는다(R03-12·봉실장 12:18). */
  coverConflict(keys: readonly string[], productId: string): { productId: string; role: 'cover' } | null {
    for (const k of keys) {
      const owners = this.byKey.get(k)
      if (!owners) continue
      for (const [pid, roles] of owners) {
        if (pid === productId || !roles.has('cover')) continue
        return { productId: pid, role: 'cover' }
      }
    }
    return null
  }

  get size(): number {
    return this.byKey.size
  }
}

export type PublicUsageRow = {
  productId: string
  bgImageUrl?: string | null
  bgImageExternalId?: string | null
  bgImageSourceUrl?: string | null
  schedule?: string | null
}

type SlotLike = {
  imageUrl?: unknown
  imageUrl2?: unknown
  imageSourcePageUrl?: unknown
  imageSource?: unknown
  imageSource2?: unknown
}

function srcOf(v: unknown): { externalId: string; originalLink: string } {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  return { externalId: String(o.externalId ?? '').trim(), originalLink: String(o.originalLink ?? '').trim() }
}

/** 공개 상품 행들로 사용 색인을 만든다. poolIdByUrl 은 재호스팅 주소 → 원 출처 id(PhotoPool.sourcePhotoId). */
export function buildPublicPhotoUsage(rows: readonly PublicUsageRow[], poolIdByUrl?: ReadonlyMap<string, string>): PublicPhotoUsage {
  const usage = new PublicPhotoUsage()
  const withPool = (url: string, externalId: string) => (externalId || (poolIdByUrl?.get(url) ?? ''))
  for (const r of rows) {
    const cover = String(r.bgImageUrl ?? '').trim()
    if (cover) {
      usage.add(
        r.productId,
        'cover',
        photoIdentityKeys({ url: cover, externalId: withPool(cover, String(r.bgImageExternalId ?? '').trim()), originalLink: r.bgImageSourceUrl }),
      )
    }
    let days: unknown
    try {
      days = r.schedule ? JSON.parse(r.schedule) : []
    } catch {
      days = []
    }
    if (!Array.isArray(days)) continue
    for (const d of days as SlotLike[]) {
      const u1 = String(d?.imageUrl ?? '').trim()
      if (u1) {
        const s = srcOf(d.imageSource)
        usage.add(
          r.productId,
          'day',
          photoIdentityKeys({ url: u1, externalId: withPool(u1, s.externalId), originalLink: s.originalLink || String(d.imageSourcePageUrl ?? '') }),
        )
      }
      const u2 = String(d?.imageUrl2 ?? '').trim()
      if (u2) {
        const s = srcOf(d.imageSource2)
        usage.add(r.productId, 'day', photoIdentityKeys({ url: u2, externalId: withPool(u2, s.externalId), originalLink: s.originalLink }))
      }
    }
  }
  return usage
}

/** 같은 이름 다른 곳(예: Yerevan 의 Blue Mosque)을 거르는 보조 목록 [영문, 한글]. 그날 글·목적지에 있으면 허용한다. */
const FOREIGN_CITY_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['yerevan', '예레반'], ['tbilisi', '트빌리시'], ['baku', '바쿠'], ['warsaw', '바르샤바'], ['krakow', '크라쿠프'],
  ['tallinn', '탈린'], ['riga', '리가'], ['vilnius', '빌뉴스'], ['bratislava', '브라티슬라바'], ['ljubljana', '류블랴나'],
  ['zagreb', '자그레브'], ['sarajevo', '사라예보'], ['belgrade', '베오그라드'], ['bucharest', '부쿠레슈티'], ['kyiv', '키이우'],
  ['minsk', '민스크'], ['tehran', '테헤란'], ['isfahan', '이스파한'], ['cairo', '카이로'], ['marrakech', '마라케시'],
  ['tunis', '튀니스'], ['damascus', '다마스쿠스'], ['beirut', '베이루트'], ['amman', '암만'], ['jerusalem', '예루살렘'],
  ['dubai', '두바이'], ['doha', '도하'], ['muscat', '무스카트'], ['kuala lumpur', '쿠알라룸푸르'], ['jakarta', '자카르타'],
  ['manila', '마닐라'], ['hanoi', '하노이'], ['yangon', '양곤'], ['kathmandu', '카트만두'], ['colombo', '콜롬보'],
  ['delhi', '델리'], ['mumbai', '뭄바이'], ['lima', '리마'], ['bogota', '보고타'], ['havana', '아바나'],
]

export function foreignCityInText(foldedText: string, contextRaw: string): string | null {
  const padded = ` ${foldedText} `
  const ctx = ` ${foldPhotoText(contextRaw)} `
  const ctxKo = contextRaw.replace(/\s+/g, '')
  for (const [en, ko] of FOREIGN_CITY_PAIRS) {
    if (padded.includes(` ${en} `) && !ctx.includes(` ${en} `) && !ctxKo.includes(ko)) return en
  }
  return null
}
export type AutofillGateInput = {
  candidate: AutofillCandidate
  sight: SightProfile
  /** 후보 글에 같이 있어야 하는 도시 낱말(일반 명사뿐인 명소용) + 도시만 일치 판정용 */
  cityTerms: readonly string[]
  /** 그날 일정 글 + 목적지 — 다른 도시·나라 판정의 허용 범위 */
  slotText: string
  slotKind: AutofillSlotKind
  productId: string
  usage: PublicPhotoUsage
}

export type AutofillGateResult = { ok: boolean; reasons: AutofillRejectReason[]; matched: string | null }

const GATE_REASON_MAP: Partial<Record<MatchGateReason, AutofillRejectReason>> = {
  person: 'person_subject',
  medical: 'irrelevant_subject',
  vehicle: 'irrelevant_subject',
  promo: 'irrelevant_subject',
  unrelated_object: 'irrelevant_subject',
  interior_not_place: 'irrelevant_subject',
  animal_not_in_itinerary: 'irrelevant_subject',
  other_place_landmark: 'other_place',
  city_mismatch: 'other_place',
  missing_attribution: 'missing_attribution',
  no_description: 'no_description',
}

export function evaluateAutofillCandidate(input: AutofillGateInput): AutofillGateResult {
  const { candidate: c } = input
  const reasons = new Set<AutofillRejectReason>()
  const text = candidateText(c)
  const folded = foldPhotoText(text)

  // 가로를 아직 모르면(0) 여기서 탈락시키지 않는다. 저장 후 측정에서 1200px 미만을 거른다.
  if (c.width > 0 && c.width < AUTOFILL_MIN_WIDTH) reasons.add('low_res')
  if (c.width > 0 && c.height > c.width) reasons.add('portrait_orientation')
  if (!String(c.id ?? '').trim() || !(String(c.photographer ?? '').trim() || String(c.originalLink ?? '').trim())) {
    reasons.add('missing_attribution')
  }
  if (folded.length < 3) reasons.add('no_description')

  const matched = sightMatchInText(input.sight, text, input.cityTerms)
  if (!matched && folded.length >= 3) {
    const cityHit = input.cityTerms.map(foldPhotoText).filter(Boolean).some((t) => ` ${folded} `.includes(` ${t} `))
    reasons.add(cityHit ? 'city_only_match' : 'no_sight_match')
  }

  if (photoSubjectIsPerson({ title: [c.altText, c.title, c.description, c.pageUrl].filter(Boolean).join(' '), tags: (c.tags ?? []).join(' ') })) {
    reasons.add('person_subject')
  }
  if (photoSubjectIsIrrelevant(`${text} ${(c.tags ?? []).join(' ')}`)) reasons.add('irrelevant_subject')
  if (photoSubjectIsTextOrMap(`${text} ${(c.tags ?? []).join(' ')}`, [input.sight.name])) reasons.add('text_or_map')

  if (folded.length >= 3) {
    const g = photoMatchGate(
      {
        altText: folded,
        width: c.width,
        height: c.height,
        photographer: c.photographer,
        originalLink: c.originalLink,
        externalId: c.id,
      },
      {
        placeTerms: [...input.sight.phraseTerms],
        destinationTerms: [],
        slotText: `${input.slotText} ${input.cityTerms.join(' ')} ${input.sight.name}`,
        slot: 'day',
      },
    )
    if (!g.ok && g.reason && g.reason !== 'no_place_match' && g.reason !== 'low_res' && g.reason !== 'portrait_orientation') {
      const mapped = GATE_REASON_MAP[g.reason]
      if (mapped) reasons.add(mapped)
    }
  }

  if (folded.length >= 3 && foreignCityInText(folded, `${input.slotText} ${input.cityTerms.join(' ')} ${input.sight.name}`)) reasons.add('other_place')

  if (isSupplierPhotoUrl(c.url) || isSupplierPhotoUrl(c.originalLink) || isSupplierPhotoUrl(c.pageUrl)) {
    reasons.add('supplier_unlicensed')
  }
  // REGRESSION-FREEZE[photo-monochrome-text-1122]: 주소 slug·문구·풀 파일 이름에 흑백 표시가 있으면 내려받기 전에 탈락(채도 검사는 그대로) — manifest
  if (candidateSaysMonochrome(c)) reasons.add('monochrome_text')

  // REGRESSION-FREEZE[r03-25-26-source-1128]: 새 저장 후보만 — Unsplash·Wikimedia/Wikipedia·CC BY 는 저장하지 않는다. 기존 칸 재판정은 이 사유를 쓰지 않는다 — manifest
  if (
    isBlockedAutoFillOrigin({
      source: c.source,
      url: c.url,
      originalLink: c.originalLink,
      pageUrl: c.pageUrl,
      description: c.description,
      poolOriginSource: c.poolOriginSource,
      wikimediaPdLastResort: c.wikimediaPdLastResort,
    }).blocked
  ) {
    reasons.add('blocked_auto_source')
  }

  // REGRESSION-FREEZE[photo-wrong-path-1128]: 상품 간 썸네일 같은 사진 허용(R03-12·봉실장 12:18). 일차도 다른 상품과 같아도 된다. 한 상품 안 일차 겹침은 exclude — manifest
  void input.usage

  return { ok: reasons.size === 0, reasons: [...reasons], matched }
}

export type StoredPhotoSizeReason = 'not_measured' | 'low_res' | 'over_bytes'

/** 업로드 뒤 저장본 측정값 기준. 대표는 카드 200,000B, 일차는 상세 400,000B 미만. */
export function evaluateStoredPhotoSize(input: {
  kind: AutofillSlotKind
  bytes: number | null | undefined
  width: number | null | undefined
}): StoredPhotoSizeReason[] {
  const out: StoredPhotoSizeReason[] = []
  if (input.bytes == null || input.width == null) return ['not_measured']
  if (input.width < AUTOFILL_MIN_WIDTH) out.push('low_res')
  const max = input.kind === 'cover' ? AUTOFILL_COVER_MAX_BYTES : AUTOFILL_DAY_MAX_BYTES
  if (input.bytes >= max) out.push('over_bytes')
  return out
}

/** 가로형·큰 그림·이름 일치가 구체적인 후보를 먼저. */
export function rankAutofillCandidates<T extends { candidate: AutofillCandidate; matched: string | null }>(items: readonly T[]): T[] {
  return [...items]
    .map((x, i) => ({
      x,
      i,
      s:
        (x.candidate.width >= x.candidate.height ? 4 : 0) +
        Math.min(3, Math.floor(x.candidate.width / 800)) +
        (x.matched && x.matched.includes(' ') ? 1 : 0),
    }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((z) => z.x)
}
