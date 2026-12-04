/**
 * Pixabay 칸 채움 최종 가드 (사장님 18:20 → 봉실장 18:45).
 * 틀린 사진보다 빈칸: 나라·도시가 칸과 다르거나 사람 사진이면 쓰지 않는다.
 * 후보 고르기(pickPixabayForSlotQuery)·재사용(PhotoPool) 경로 모두 이 판정을 지난다. DB는 건드리지 않는다.
 * 키·요청 URL은 로그에 넣지 않는다.
 */
import { candidatePhotoMeta, normalizePixabaySourceId, photoTextCountries } from '@/lib/photo-slot-country-1204'

export const PIXABAY_SLOT_GUARD_SKIP_KIND = 'pixabay-slot-guard-skip'

export type PixabaySlotGuardReason =
  | 'blocked_original'
  | 'query_country_mismatch'
  | 'country_mismatch'
  | 'off_day_city'
  | 'city_unknown'
  | 'person_photo'

/**
 * 18:20 사장님 결정으로 비운 6칸의 원본. 해당 상품에는 다시 쓰지 않는다(상품id → sourcePhotoId).
 * 출처: /workspace/bongtour/2026-12-04/pending-heal/photo-query/clear-mismatch-backup-1204.json
 */
export const PIXABAY_BLOCKED_ORIGINALS_1204: Readonly<Record<string, readonly string[]>> = {
  cmwtf84xa1tmpqx3afchjgbq3: ['pb-7346597'], // 괌 5일 2일차 — 스페인 사진
  cmwtfh43o1ucuqx3aqi3n761e: ['pb-3936731'], // 세부 5일 2일차 — 말레이시아 향신료
  cmwtfo12q1vf7qx3ats3kwrse: ['pb-3936731'], // 세부 5일 3일차 — 말레이시아 향신료
  cmwuvi7eo2ha4qx3ae4h9dccs: ['pb-3816733'], // 상해 1일차 — 인물
  cmwuvkdpo2hhjqx3azekjs1hx: ['pb-3816733'], // 상해 1일차 — 인물
  cmwz06rmi0007k3snxe53lawd: ['pb-328114'], // 스페인/포르투갈 9일차 — 마드리드 사진
}

type CountryRow = { country: string; re: RegExp }

/** 상품·칸·사진 글에서 나라를 읽는 단서(나라명·대표 도시). 라틴아메리카는 photo-slot-country-1204 와 합친다. */
const COUNTRY_ROWS: readonly CountryRow[] = [
  { country: 'kr', re: /한국|대한민국|서울|부산|제주|인천|\bkorea\b|\bseoul\b|\bbusan\b|\bjeju\b|\bincheon\b/i },
  { country: 'jp', re: /일본|도쿄|오사카|후쿠오카|교토|홋카이도|삿포로|오키나와|나고야|\bjapan\b|\btokyo\b|\bosaka\b|\bkyoto\b|\bfukuoka\b|\bhokkaido\b|\bsapporo\b|\bokinawa\b|\bnagoya\b/i },
  { country: 'cn', re: /중국|상해|상하이|베이징|북경|칭다오|청도|장가계|청두|성도|서안|계림|항저우|\bchina\b|\bshanghai\b|\bbeijing\b|\bqingdao\b|\bzhangjiajie\b|\bchengdu\b|\bguilin\b|\bhangzhou\b/i },
  { country: 'hk', re: /홍콩|마카오|\bhong\s*kong\b|\bhongkong\b|\bmacau\b|\bmacao\b/i },
  { country: 'tw', re: /대만|타이완|타이베이|\btaiwan\b|\btaipei\b/i },
  { country: 'vn', re: /베트남|다낭|하노이|나트랑|푸꾸옥|호치민|달랏|\bvietnam\b|\bda\s*nang\b|\bdanang\b|\bhanoi\b|\bnha\s*trang\b|\bphu\s*quoc\b|\bho\s*chi\s*minh\b|\bdalat\b/i },
  { country: 'th', re: /태국|방콕|파타야|푸켓|치앙마이|\bthailand\b|\bbangkok\b|\bpattaya\b|\bphuket\b|\bchiang\s*mai\b/i },
  { country: 'ph', re: /필리핀|세부(?!사항|일정|내역|설명|내용|규정|정보|검토)|보홀|보라카이|마닐라|클락|팔라완|모알보알|\bphilippines\b|\bcebu\b|\bbohol\b|\bboracay\b|\bmanila\b|\bpalawan\b|\bmoalboal\b/i },
  { country: 'my', re: /말레이시아|코타키나발루|쿠알라룸푸르|페낭|랑카위|말라카|\bmalaysia\b|\bkota\s*kinabalu\b|\bkuala\s*lumpur\b|\bpenang\b|\blangkawi\b|\bmalacca\b/i },
  { country: 'sg', re: /싱가포르|\bsingapore\b/i },
  { country: 'id', re: /인도네시아|발리|자카르타|롬복|\bindonesia\b|\bbali\b|\bjakarta\b|\blombok\b/i },
  { country: 'kh', re: /캄보디아|앙코르|씨엠립|시엠립|\bcambodia\b|\bangkor\b|\bsiem\s*reap\b/i },
  { country: 'gu', re: /괌|투몬|\bguam\b|\btumon\b/i },
  { country: 'mp', re: /사이판|티니안|\bsaipan\b|\btinian\b/i },
  { country: 'au', re: /호주|시드니|멜버른|케언즈|골드코스트|\baustralia\b|\bsydney\b|\bmelbourne\b|\bcairns\b|\bgold\s*coast\b/i },
  { country: 'nz', re: /뉴질랜드|\bnew\s*zealand\b/i },
  { country: 'us', re: /미국|하와이|호놀룰루|라스베이거스|뉴욕|로스앤젤레스|\busa\b|\bhawaii\b|\bhonolulu\b|\blas\s*vegas\b|\bnew\s*york\b|\blos\s*angeles\b/i },
  { country: 'es', re: /스페인|바르셀로나|마드리드|세비야|그라나다|톨레도|발렌시아|말라가|몬세라트|\bspain\b|\bespana\b|\bespaña\b|\bbarcelona\b|\bmadrid\b|\bseville\b|\bsevilla\b|\bgranada\b|\btoledo\b|\bvalencia\b|\bandalusia\b|\bcadiz\b|\bmalaga\b|\bmontserrat\b|\bmallorca\b|\bibiza\b/i },
  { country: 'pt', re: /포르투갈|리스본|포르투|오비두스|신트라|\bportugal\b|\blisbon\b|\blisboa\b|\bporto\b|\bobidos\b|\bsintra\b/i },
  { country: 'it', re: /이탈리아|로마|밀라노|베네치아|피렌체|나폴리|아말피|포지타노|소렌토|시칠리아|팔레르모|바티칸|콜로세움|\bitaly\b|\brome\b|\bmilan\b|\bvenice\b|\bflorence\b|\bnaples\b|\btuscany\b|\bamalfi\b|\bpositano\b|\bsorrento\b|\bsicily\b|\bpalermo\b|\bvatican\b|\bcolosseum\b/i },
  { country: 'fr', re: /프랑스|(?<![사])파리(?!바게)|\bfrance\b|\bparis\b/i },
  { country: 'de', re: /독일|베를린|뮌헨|프랑크푸르트|\bgermany\b|\bberlin\b|\bmunich\b|\bfrankfurt\b/i },
  { country: 'gb', re: /영국|런던|글래스고|에든버러|스코틀랜드|\bengland\b|\blondon\b|\bunited\s*kingdom\b|\bglasgow\b|\bedinburgh\b|\bscotland\b/i },
  { country: 'ca', re: /캐나다|밴쿠버|토론토|몬트리올|퀘벡|\bcanada\b|\bvancouver\b|\btoronto\b|\bmontreal\b|\bquebec\b/i },
  { country: 'ch', re: /스위스|취리히|인터라켄|\bswitzerland\b|\bzurich\b|\binterlaken\b/i },
  { country: 'at', re: /오스트리아|비엔나|잘츠부르크|\baustria\b|\bvienna\b|\bsalzburg\b/i },
  { country: 'cz', re: /체코|프라하|\bczech\b|\bprague\b/i },
  { country: 'hu', re: /헝가리|부다페스트|\bhungary\b|\bbudapest\b/i },
  { country: 'gr', re: /그리스|아테네|산토리니|\bgreece\b|\bathens\b|\bsantorini\b/i },
  { country: 'tr', re: /터키|튀르키예|이스탄불|카파도키아|\bturkiye\b|\bistanbul\b|\bcappadocia\b/i },
  { country: 'eg', re: /이집트|카이로|\begypt\b|\bcairo\b/i },
  { country: 'ae', re: /두바이|아부다비|\bdubai\b|\babu\s*dhabi\b/i },
  { country: 'mn', re: /몽골|울란바토르|\bmongolia\b|\bulaanbaatar\b/i },
  { country: 'mv', re: /몰디브|\bmaldives\b/i },
  { country: 'ke', re: /케냐|나이로비|마사이마라|마사이 마라|\bkenya\b|\bnairobi\b|\bmaa?sai\s*mara\b/i },
  { country: 'tz', re: /탄자니아|세렁게티|세렝게티|키리만자로|킬리만자로|잔지바르|\btanzania\b|\bserengeti\b|\bkilimanjaro\b|\bzanzibar\b/i },
  { country: 'np', re: /네팔|카트만두|\bnepal\b|\bkathmandu\b/i },
  { country: 'in', re: /\bindia\b/i },
]

/** 같은 나라 안에서도 칸 도시와 다른 도시 사진을 거르기 위한 도시 단서(바르셀로나 칸에 마드리드 등). */
const CITY_ROWS: ReadonlyArray<{ id: string; re: RegExp }> = [
  { id: 'barcelona', re: /바르셀로나|\bbarcelona\b/i },
  { id: 'madrid', re: /마드리드|\bmadrid\b/i },
  { id: 'seville', re: /세비야|\bseville\b|\bsevilla\b/i },
  { id: 'granada', re: /그라나다|\bgranada\b/i },
  { id: 'toledo', re: /톨레도|\btoledo\b/i },
  { id: 'valencia', re: /발렌시아|\bvalencia\b/i },
  { id: 'malaga', re: /말라가|\bmalaga\b/i },
  { id: 'montserrat', re: /몬세라트|\bmontserrat\b/i },
  { id: 'porto', re: /포르투(?!갈)|\bporto\b/i },
  { id: 'lisbon', re: /리스본|\blisbon\b|\blisboa\b/i },
  { id: 'sintra', re: /신트라|\bsintra\b/i },
  { id: 'obidos', re: /오비두스|\bobidos\b/i },
  { id: 'paris', re: /(?<![사])파리(?!바게)|\bparis\b|에펠|\beiffel\b|루브르|\blouvre\b|몽마르트르?|\bmontmartre\b|개선문|\barc\s+de\s+triomphe\b/i },
  { id: 'rome', re: /로마|\brome\b|콜로세움|\bcolosseum\b|바티칸|\bvatican\b|트레비\s*분수|\btrevi\b/i },
  { id: 'milan', re: /밀라노|\bmilan\b/i },
  { id: 'venice', re: /베네치아|\bvenice\b/i },
  { id: 'florence', re: /피렌체|\bflorence\b/i },
  { id: 'naples', re: /나폴리|\bnaples\b/i },
  { id: 'amalfi', re: /아말피|\bamalfi\b/i },
  { id: 'positano', re: /포지타노|\bpositano\b/i },
  { id: 'sorrento', re: /소렌토|\bsorrento\b/i },
  { id: 'london', re: /런던|\blondon\b|타워\s*브릿지|\btower\s+bridge\b|빅벤|\bbig\s+ben\b|버킹엄|\bbuckingham\b|피카딜리|\bpiccadilly\b|노팅힐|\bnotting\s+hill\b|트라팔가|\btrafalgars?\b|대영\s*박물관|\bbritish\s+museum\b|버로우\s*마켓|\bborough\s+market\b|밀레니엄\s*교|\bmillennium\s+bridge\b|세인트\s*폴\s*대성당|\bst\.?\s*paul'?s(?!\s+de\s+vence)\b/i },
  { id: 'glasgow', re: /글래스고|\bglasgow\b/i },
  { id: 'edinburgh', re: /에든버러|\bedinburgh\b/i },
  { id: 'montreal', re: /몬트리올|\bmontreal\b/i },
  { id: 'sicily', re: /시칠리아|팔레르모|\bsicily\b|\bpalermo\b/i },
  { id: 'nice', re: /(?<![가-힣])니스(?![가-힣])|\bnice\s+(?:france|promenade|beach|old\s*town|cote|côte)\b|\bpromenade\s+des\s+anglais\b/i },
  { id: 'marseille', re: /마르세유|\bmarseille\b/i },
  { id: 'cassis', re: /카시스|\bcassis\b/i },
  { id: 'antibes', re: /앙티브|\bantibes\b/i },
  { id: 'aix', re: /엑상프로방스|\baix[-\s]en[-\s]provence\b/i },
  { id: 'arles', re: /아를|\barles\b/i },
  { id: 'avignon', re: /아비뇽|\bavignon\b/i },
  { id: 'orange-fr', re: /오랑주(?!리)|\borange\s+(?:ancient|roman|theat(?:re|er)|arch)/i },
  { id: 'saint-paul-de-vence', re: /생폴드방스|생\s*폴\s*드\s*방스|\bsaint[-\s]?paul[-\s]?de[-\s]?vence\b/i },
  { id: 'prague', re: /프라하|\bprague\b/i },
  { id: 'vienna', re: /비엔나|\bvienna\b/i },
  { id: 'budapest', re: /부다페스트|\bbudapest\b/i },
  { id: 'cebu', re: /세부(?!사항|일정|내역|설명|내용|규정|정보|검토)|\bcebu\b/i },
  { id: 'bohol', re: /보홀|\bbohol\b/i },
  { id: 'manila', re: /마닐라|\bmanila\b/i },
  { id: 'kota-kinabalu', re: /코타키나발루|\bkota\s*kinabalu\b/i },
  { id: 'kuala-lumpur', re: /쿠알라룸푸르|\bkuala\s*lumpur\b/i },
  { id: 'shanghai', re: /상해|상하이|\bshanghai\b/i },
  { id: 'beijing', re: /베이징|북경|\bbeijing\b/i },
  { id: 'hangzhou', re: /항저우|\bhangzhou\b/i },
  { id: 'tokyo', re: /도쿄|\btokyo\b/i },
  { id: 'osaka', re: /오사카|\bosaka\b/i },
  { id: 'kyoto', re: /교토|\bkyoto\b/i },
  { id: 'bangkok', re: /방콕|\bbangkok\b/i },
  { id: 'danang', re: /다낭|\bda\s*nang\b|\bdanang\b/i },
  { id: 'hanoi', re: /하노이|\bhanoi\b/i },
]

/** 사람이 주제인 사진(태그·제목·설명·주소 글에 낱말이 있으면 거절). */
const PERSON_RE =
  /\b(?:person|people|woman|women|man|men|girl|girls|boy|boys|portrait|portraits|female|male|maiden|lady|ladies|child|children|kid|kids|baby|couple|bride|groom|selfie)\b/i

function rowCountries(text: string): Set<string> {
  const out = new Set<string>(photoTextCountries(text))
  for (const r of COUNTRY_ROWS) if (r.re.test(text)) out.add(r.country)
  return out
}

function rowCities(text: string): Set<string> {
  const out = new Set<string>()
  for (const r of CITY_ROWS) if (r.re.test(text)) out.add(r.id)
  return out
}

/** Pixabay 페이지 주소 끝의 slug(beauty-maiden-female-night-3816733)를 낱말로 풀어 태그처럼 본다. */
function slugWords(link: string | null | undefined): string {
  const s = String(link ?? '')
  const m = /\/photos\/([^/?#]+)/i.exec(s)
  return m ? (m[1] ?? '').replace(/-\d+$/, '').replace(/-/g, ' ') : ''
}

/** 동선 글을 나눠, 알려진 도시가 처음 나오는 조각의 도시들을 돌려준다. */
export function firstRouteCities(routeText: string | null | undefined): Set<string> {
  const segs = String(routeText ?? '')
    .split(/\s+[-–—>→]+\s+|[→]|\s*[·,/]\s*/)
    .map((x) => x.trim())
    .filter(Boolean)
  for (const seg of segs) {
    const c = rowCities(seg)
    if (c.size > 0) return c
  }
  return new Set<string>()
}

/**
 * REGRESSION-FREEZE[reuse-city-guard-ext-1205]
 * 칸 도시: ①일차 제목 전체(여러 도시 일차)와 제목 앞자리 ②일차 city ③동선에서 처음 나오는 도시.
 * 검색 명소·검색어는 근거로 쓰지 않는다(04:30 아말피 동선의 로마, 런던→에펠).
 * 동선에만 있는 다른 도시(아말피 동선의 로마, 런던 일차 동선의 글래스고)는 제목에 도시가 있으면 허용하지 않는다.
 */
export function resolveSlotCities(input: {
  primaryPlace?: string | null
  dayTitle?: string | null
  dayCity?: string | null
  dayRouteText?: string | null
}): Set<string> {
  const fromTitle = rowCities([input.primaryPlace ?? '', input.dayTitle ?? ''].join(' '))
  if (fromTitle.size > 0) return fromTitle
  const fromCity = rowCities(String(input.dayCity ?? ''))
  if (fromCity.size > 0) return fromCity
  return firstRouteCities(input.dayRouteText)
}

export type PixabayGuardCandidate = {
  id: string
  title?: string | null
  altText?: string | null
  description?: string | null
  tags?: readonly string[] | null
  pageUrl?: string | null
  originalLink?: string | null
}

export type PixabaySlotGuardInput = {
  productId: string
  /** 상품 제목·나라·목적지 글(제목 + country + destination + primaryDestination). */
  productText: string
  /** 그 칸 일차 제목 앞자리(도시). */
  primaryPlace: string
  /** 일차 제목 전체. 앞자리에 도시가 없어도 제목 안의 다른 도시를 칸 도시로 본다. */
  dayTitle?: string | null
  /** 그 칸 일차의 city 열(있으면). */
  dayCity?: string | null
  /** 그 칸 일차 동선 글. 제목·city 에 도시가 없을 때만 동선 첫 도시를 쓴다. */
  dayRouteText?: string | null
  /** 이미 사진이 있는 칸을 덮을 때. 칸 도시를 모르면 재사용·덮어쓰기를 거절하고 기존 값을 유지한다. */
  existingImageUrl?: string | null
  /** 이번 검색 명소(영문 또는 한글). */
  sight?: string | null
  /** 이번 검색어. */
  query?: string | null
  candidate: PixabayGuardCandidate
}

export function evaluatePixabaySlotGuard(input: PixabaySlotGuardInput): { ok: true } | { ok: false; reason: PixabaySlotGuardReason } {
  const srcId = normalizePixabaySourceId(input.candidate.id)
  const blocked = PIXABAY_BLOCKED_ORIGINALS_1204[input.productId]
  if (srcId && blocked?.includes(srcId)) return { ok: false, reason: 'blocked_original' }

  const allowedCountries = new Set<string>([...rowCountries(input.productText), ...rowCountries(input.primaryPlace)])
  const slotQueryText = [input.query ?? '', input.sight ?? ''].join(' ')
  const meta = [candidatePhotoMeta(input.candidate), input.candidate.description ?? '', slugWords(input.candidate.originalLink), slugWords(input.candidate.pageUrl)].join(' ')

  if (allowedCountries.size > 0) {
    const q = rowCountries(slotQueryText)
    if (q.size > 0 && ![...q].some((c) => allowedCountries.has(c))) return { ok: false, reason: 'query_country_mismatch' }
    const got = rowCountries(meta)
    if (got.size > 0 && ![...got].some((c) => allowedCountries.has(c))) return { ok: false, reason: 'country_mismatch' }
  }

  // REGRESSION-FREEZE[reuse-city-guard-ext-1205]: 칸 도시는 제목 전체·city·동선 첫 도시. 검색어는 허용 도시가 아니다.
  const allowedCities = resolveSlotCities({
    primaryPlace: input.primaryPlace,
    dayTitle: input.dayTitle,
    dayCity: input.dayCity,
    dayRouteText: input.dayRouteText,
  })
  if (allowedCities.size > 0) {
    const gotCities = rowCities(meta)
    if ([...gotCities].some((c) => !allowedCities.has(c))) return { ok: false, reason: 'off_day_city' }
  } else if (String(input.existingImageUrl ?? '').trim()) {
    // 도시를 모르면 이미 있는 사진을 재사용·검색으로 덮지 않는다(이동일·인천 출발일에 니스 사진 등).
    return { ok: false, reason: 'city_unknown' }
  }

  const personText = [input.candidate.title ?? '', input.candidate.altText ?? '', input.candidate.description ?? '', ...(input.candidate.tags ?? []), slugWords(input.candidate.originalLink), slugWords(input.candidate.pageUrl)].join(' ')
  if (PERSON_RE.test(personText)) return { ok: false, reason: 'person_photo' }

  return { ok: true }
}

/** 후보 목록에서 가드를 통과한 것만 남기고, 거른 이유를 센다. */
export function filterPixabayCandidatesByGuard<T extends PixabayGuardCandidate>(
  rows: readonly T[],
  ctx: Omit<PixabaySlotGuardInput, 'candidate'>,
): { kept: T[]; rejected: Partial<Record<PixabaySlotGuardReason, number>> } {
  const kept: T[] = []
  const rejected: Partial<Record<PixabaySlotGuardReason, number>> = {}
  for (const c of rows) {
    const v = evaluatePixabaySlotGuard({ ...ctx, candidate: c })
    if (v.ok) kept.push(c)
    else rejected[v.reason] = (rejected[v.reason] ?? 0) + 1
  }
  return { kept, rejected }
}

export function pixabaySlotGuardSkipLog(input: {
  productId: string
  day: number
  rejected: Partial<Record<PixabaySlotGuardReason, number>>
  stage: 'search' | 'reuse' | 'download'
}): {
  kind: typeof PIXABAY_SLOT_GUARD_SKIP_KIND
  productId: string
  day: number
  stage: 'search' | 'reuse' | 'download'
  reasons: Partial<Record<PixabaySlotGuardReason, number>>
  source: 'pixabay'
} {
  return { kind: PIXABAY_SLOT_GUARD_SKIP_KIND, productId: input.productId, day: input.day, stage: input.stage, reasons: input.rejected, source: 'pixabay' }
}
