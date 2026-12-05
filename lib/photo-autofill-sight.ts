/**
 * 사진 자동 채움 — 그날 실제 방문 명소 추출(순수 함수, 네트워크·DB 없음).
 * - 검색어는 도시 이름이 아니라 그날 일정에 나온 명소(영문 명칭 우선).
 * - 도시 이름만 있는 키워드는 명소가 아니다. 일정에 없는 도시가 들어간 낡은 키워드는 버린다.
 * - 별칭 사전(SIGHT_ALIAS_GROUPS)으로 같은 명소의 다른 표기를 같은 명소로 본다.
 * REGRESSION-FREEZE[photo-autofill-sight]: 명소 추출·도시만 탈락·별칭 일치 — manifest
 */
import { englishFromScheduleKoreanSegmentWithRegex, findAllScheduleSpotMatchesInText, firstMatchingScheduleSpotEn, firstMatchingScheduleCityEn, scheduleSpotRulesMatchingKeyword, SCHEDULE_SPOT_KO_REGEX_RULES, SCHEDULE_CITY_KO_REGEX_RULES } from '@/lib/schedule-poi-regex-ssot'
import { LANDMARK_HOME, PLACE_NAMES } from '@/lib/register-photo-match-gate'
import { isBareCityOrCountryKeyword } from '@/lib/pexels-place-name-keyword'
import { mergeSourcedAliasGroups, sourcedSightAliasGroups, sourcedSightByEnglish } from '@/lib/photo-sight-native-names-1205'

/** 라틴·한글에 더해, 확인된 현지어 고유명 대조용으로 한자·가나·태국 문자도 남긴다(01:46). 베트남어 성조는 NFD 분해 후 라틴만 남는다. */
export function foldPhotoText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9가-힣\u3040-\u30ff\u31f0-\u31ff\u3400-\u9fff\u0e00-\u0e7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 한자·히라가나·가타카나·태국 문자 고유명(2자 이상). */
export const NATIVE_SIGHT_SCRIPT_RE = /[\u3040-\u30ff\u31f0-\u31ff\u3400-\u9fff\u0e00-\u0e7f]{2,}/g

/** 정규식 문자클래스 안의 조각은 버리고, 확인된 리터럴 고유명만 뽑는다. 새 이름을 추측하지 않는다. */
export function nativeScriptLiteralsFromRegexSource(source: string): string[] {
  const noClass = source.replace(/\\\[/g, '\0').replace(/\[[^\]]*\]/g, ' ').replace(/\0/g, '[')
  const decoded = noClass.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
  return [...new Set(decoded.match(NATIVE_SIGHT_SCRIPT_RE) ?? [])]
}

export type VerifiedNativeAliasSource = 'sight_alias_groups' | 'schedule_poi_regex_ssot'
export type VerifiedNativeAlias = { alias: string; source: VerifiedNativeAliasSource }


/** 같은 명소의 다른 이름(영문·현지·한글). 모두 소문자·악센트 제거 형태로 비교한다. */
const SIGHT_ALIAS_GROUPS_BASE: ReadonlyArray<readonly string[]> = [
  ['blue mosque', 'sultan ahmed mosque', 'sultanahmet mosque', 'sultanahmet camii', '블루모스크'],
  ['hagia sophia', 'aya sofya', 'ayasofya', '아야소피아'],
  ['wat saket', 'golden mount', 'golden mountain', 'phu khao thong', '왓사켓'],
  ['wat pho', 'temple of the reclining buddha', 'reclining buddha', '왓포'],
  ['wat arun', 'temple of dawn', '왓아룬'],
  ['grand palace', 'grand palace bangkok', 'royal grand palace', '왕궁'],
  ['matsuyama castle', 'matsuyama jo', '마쓰야마성'],
  ['dragon bridge', 'cau rong', '용다리'],
  ['golden bridge', 'cau vang', 'golden hands bridge', 'hand bridge', 'giant hands bridge', '골든브릿지'],
  ['marble mountains', 'ngu hanh son', '마블마운틴'],
  ['han market', 'cho han'],
  ['charles bridge', 'karluv most', '카를교'],
  ['old town square', 'staromestske namesti', 'prague old town square', '구시가지 광장'],
  ['cesky krumlov', 'krumlov', '체스키크룸로프'],
  ['prague castle', 'hradcany', 'prazsky hrad', '프라하성'],
  ['plitvice lakes', 'plitvice', 'plitvicka jezera', 'plitvice lakes national park', '플리트비체'],
  ['dubrovnik city walls', 'walls of dubrovnik', 'dubrovnik walls', 'dubrovnik old town walls', '두브로브니크 성벽'],
  ['church of st donatus', 'st donatus church', 'saint donatus', 'sveti donat', '성 도나트 성당'],
  ['zagreb cathedral', 'cathedral of the assumption zagreb', 'zagreb cathedral of the assumption'],
  ['jokulsarlon', 'jokulsarlon glacier lagoon', 'glacier lagoon', 'diamond beach'],
  ['reynisfjara', 'reynisfjara black sand beach', 'black sand beach iceland'],
  ['nyhavn', '뉘하운'],
  ['doi suthep', 'wat phra that doi suthep', '도이수텝'],
  ['doi inthanon', 'doi inthanon national park', '도이인타논'],
  ['serengeti', 'serengeti national park'],
  ['masai mara', 'maasai mara'],
  ['victoria falls', '빅토리아폭포'],
  ['jungfraujoch', 'top of europe', '융프라우요흐'],
  ['mount rigi', 'rigi', 'rigi kulm', 'mt rigi', '리기산'],
  ['grossmunster', 'grossmunster zurich', 'grossmunster church'],
  ['tumon bay', 'tumon beach'],
  ['penglai pavilion', 'penglai', '봉래각'],
  ['gamcheon culture village', 'gamcheon village', 'gamcheon', '감천문화마을'],
  ['eiffel tower', 'tour eiffel', '에펠탑'],
  ['mount fuji', 'mt fuji', 'fuji san', 'fujisan', '후지산'],
  ['golden whip stream', 'golden whip', 'jinbianxi', 'jinbian creek', '금편계'],
  ['arakurayama sengen', 'arakurayama sengen park', 'chureito pagoda', 'chureito', '아라쿠라야마'],
  ['otaru music box museum', 'otaru music box', 'otaru orgel', '오타루 오르골', '오르골당'],
  ['marseille old port', 'vieux port', 'old port of marseille', 'vieux port marseille'],
  ['cours mirabeau', 'aix en provence cours mirabeau'],
  ['valensole', 'valensole lavender', 'valensole plateau'],
  ['gordes', 'village of gordes'],
  // R03-23: 현지 공식명 상비산(象鼻山, Xiangbi Shan). 공식 영문 Elephant Trunk Hill(Wikidata Q5359378)은 별칭만 — 검색어는 재영작하지 않음
  ['xiangbi shan', 'xiangbishan', '象鼻山', 'elephant trunk hill', 'elephant trunk', 'elephant hill', '코끼리코 언덕', '코끼리코언덕'],
]

/**
 * 위키데이터 표기 자료(photo-sight-native-names-1205, 항목마다 QID 근거)의 영문·현지어·한글 표기를 별칭에 더한다.
 * 이미 있는 그룹과 영문명이 같으면 그 그룹에 붙이고, 없으면 새 그룹. 현지어 태그로 온 후보도 같은 명소로 판정하기 위함.
 * REGRESSION-FREEZE[photo-query-en-native-1205]: 별칭 확장은 근거(QID) 있는 자료만 — manifest
 */
// 일정 사전 리터럴(schedule-poi-regex-ssot)에 이미 있는 현지어 표기(清水寺 등)는 그쪽 출처로 남긴다 — 새 그룹으로 중복 등록하지 않는다.
const SOURCED_GROUPS_NOT_IN_SCHEDULE_RULES = sourcedSightAliasGroups().filter(
  (g) => !g.some((m) => /[^\x20-\x7e]/.test(m) && !/[가-힣]/.test(m) && SCHEDULE_SPOT_KO_REGEX_RULES.some((r) => r.re.source.includes(m))),
)
export const SIGHT_ALIAS_GROUPS: ReadonlyArray<readonly string[]> = mergeSourcedAliasGroups(SIGHT_ALIAS_GROUPS_BASE, SOURCED_GROUPS_NOT_IN_SCHEDULE_RULES)

const GENERIC_NOUNS = new Set([
  'castle', 'temple', 'mosque', 'bridge', 'mountain', 'mountains', 'mount', 'lake', 'lakes', 'beach', 'park', 'palace', 'cathedral',
  'church', 'tower', 'square', 'market', 'falls', 'waterfall', 'waterfalls', 'national', 'wall', 'walls', 'village', 'bay', 'island',
  'river', 'garden', 'gardens', 'museum', 'street', 'gate', 'harbor', 'harbour', 'port', 'hill', 'hills', 'valley', 'canyon', 'cliff',
  'cliffs', 'glacier', 'lagoon', 'cave', 'pagoda', 'shrine', 'fortress', 'fort', 'station', 'avenue', 'road', 'center', 'centre',
  'pavilion', 'plateau', 'railway', 'cogwheel', 'observatory', 'cruise', 'old', 'town', 'city', 'lagoon', 'basilica', 'monastery',
])
const STOP_TOKENS = new Set([
  'the', 'of', 'and', 'in', 'at', 'on', 'de', 'la', 'le', 'el', 'del', 'di', 'da', 'du', 'des', 'a', 'an', 'to',
  'dawn', 'night', 'sunset', 'sunrise', 'view', 'views', 'scenic', 'landscape', 'skyline', 'aerial', 'panorama', 'day', 'morning', 'evening',
  'tour', 'trip', 'travel', 'photo', 'visit',
])
const WEAK_ADJ = new Set([
  'blue', 'golden', 'grand', 'royal', 'white', 'black', 'red', 'green', 'great', 'little', 'big', 'imperial', 'sacred', 'holy',
  'upper', 'lower', 'central', 'north', 'south', 'east', 'west', 'new', 'marble', 'main', 'first', 'second', 'sweet',
])

/**
 * 고유명 뒤에 붙는 설명 낱말(사진 설명에 잘 안 나온다). 고유명 낱말 대조·축약 검색어에서 뺀다.
 * REGRESSION-FREEZE[photo-sight-core-1127]: 고유명 낱말 대조는 설명 낱말을 필수로 두지 않는다 — manifest
 */
const DESCRIPTOR_TOKENS = new Set([
  'columns', 'column', 'pillars', 'ruins', 'interior', 'exterior', 'facade', 'entrance', 'courtyard', 'hall', 'halls', 'statue', 'statues',
  'zipline', 'jungle', 'hopping', 'snorkeling', 'snorkel', 'diving', 'kayak', 'kayaking', 'rafting', 'trekking', 'hiking', 'trail', 'boat',
  'cable', 'car', 'ropeway', 'gondola', 'train', 'tram', 'floating', 'sea', 'ocean', 'coast', 'coastline', 'shore', 'reef', 'coral', 'forest',
  'heaven', 'crater', 'caldera', 'volcano', 'peak', 'summit', 'turquoise', 'water', 'waters', 'hot', 'spring', 'springs', 'show', 'performance',
  'lights', 'lantern', 'lanterns', 'flowers', 'flower', 'blossom', 'blossoms', 'autumn', 'winter', 'summer', 'spring', 'snow', 'fog', 'mist',
  'rice', 'terraces', 'terrace', 'tea', 'plantation', 'farm', 'vineyard', 'vineyards', 'ancient', 'historic', 'heritage', 'traditional',
  'onsen', 'viewpoint', 'observation', 'deck', 'walk', 'walking', 'stroll', 'district', 'quarter', 'alley', 'alleys', 'buildings', 'building',
])
const CORE_MIN_SINGLE = 5

const CITY_EXTRA = [
  'switzerland', 'swiss', 'italy', 'france', 'spain', 'croatia', 'czech', 'czechia', 'austria', 'hungary', 'poland', 'germany', 'turkey',
  'turkiye', 'greece', 'egypt', 'japan', 'china', 'vietnam', 'thailand', 'laos', 'cambodia', 'malaysia', 'indonesia', 'philippines',
  'mongolia', 'kazakhstan', 'uzbekistan', 'kenya', 'tanzania', 'zimbabwe', 'zambia', 'botswana', 'iceland', 'denmark', 'provence',
  'tuscany', 'europe', 'africa', 'asia', 'america', 'usa', 'canada', 'mexico', 'peru', 'brazil', 'australia', 'korea', 'taiwan',
  'india', 'nepal', 'qingdao', 'copenhagen', 'reykjavik', 'lyon', 'marseille', 'zagreb', 'zadar', 'dubrovnik',
  'ulaanbaatar', 'almaty', 'tashkent', 'astana', 'nairobi', 'johannesburg',
  // REGRESSION-FREEZE[place-dict-1128]: 08:30 로그·10칸 테스트에서 명소로 잘못 통과한 도시·지역 이름(Xian·Lima·Delhi 등) — 도시만은 명소가 아니다 — manifest
  'xian', 'lima', 'delhi', 'christchurch', 'auckland', 'rotorua', 'kaohsiung', 'oslo', 'weihai', 'bakersfield', 'california',
  'addis', 'ababa', 'ethiopia', 'paulo', 'washington', 'hawaii', 'oahu', 'dhabi', 'varanasi', 'agra', 'salzburg', 'porto',
  'phuket', 'saga',
  // REGRESSION-FREEZE[photo-query-en-native-1205]: 달랏(Da Lat) 도시명이 검색어에 남던 것(Linh Phuoc Pagoda Da Lat) — manifest
  'dalat',
]
const CITY_TOKENS: Set<string> = (() => {
  const out = new Set<string>()
  for (const names of Object.values(PLACE_NAMES)) {
    for (const n of names) {
      if (/[가-힣]/.test(n)) continue
      for (const t of foldPhotoText(n).split(' ')) if (t.length >= 3) out.add(t)
    }
  }
  for (const t of CITY_EXTRA) out.add(t)
  return out
})()

export function isCityToken(t: string): boolean {
  return CITY_TOKENS.has(t)
}

export type SightKind = 'sight' | 'generic' | 'city' | 'empty'

export type SightProfile = {
  name: string
  kind: SightKind
  /** 별칭 사전 + 전체 구절 — 이 중 하나가 후보 글에 구절로 있으면 일치 */
  phraseTerms: string[]
  /** 이름의 핵심 낱말 모두가 후보 글에 있으면 일치(순서 무관) */
  requiredTokens: string[]
  /** kind=generic 일 때 후보 글에 같이 있어야 하는 도시 낱말 */
  needsCityAnchor: boolean
  /** 고유명 낱말(일반 명사·설명 낱말·도시 제외). 모두 있으면 일치 — 한 낱말이면 5자 이상만 */
  coreTokens?: string[]
}

/** 이름에서 고유명 낱말만(일반 명사·흔한 형용사·설명 낱말·도시·불용어 제외), 앞에서 2개까지 */
export function sightCoreTokens(nameRaw: string): string[] {
  const head = sightCoreQuery(nameRaw) || String(nameRaw ?? '')
  const toks = foldPhotoText(head)
    .split(' ')
    .filter((t) => t && !STOP_TOKENS.has(t) && !GENERIC_NOUNS.has(t) && !WEAK_ADJ.has(t) && !DESCRIPTOR_TOKENS.has(t) && !isCityToken(t))
    .filter((t) => !/^\d+$/.test(t) && !/[가-힣]/.test(t))
  const core = toks.slice(0, 2)
  if (core.length === 1 && core[0]!.length < CORE_MIN_SINGLE) return []
  if (core.length === 2 && core.every((t) => t.length < 3)) return []
  return core
}

/**
 * 고유명 축약 검색어: 설명 낱말·도시를 떼고 고유명 + 바로 뒤 일반 명사 1개(Karnak Temple Luxor Columns → Karnak Temple).
 * 원래 이름과 같으면 ''.
 * REGRESSION-FREEZE[photo-sight-core-1127]: 긴 키워드는 고유명 축약 검색어를 더한다 — manifest
 */
export function sightCoreQuery(nameRaw: string): string {
  const words = String(nameRaw ?? '').trim().split(/\s+/).filter(Boolean)
  const out: string[] = []
  let strong = 0
  for (const w of words) {
    const f = foldPhotoText(w)
    if (!f) continue
    if (STOP_TOKENS.has(f) && out.length === 0) continue
    if (DESCRIPTOR_TOKENS.has(f) || (isCityToken(f) && out.length > 0)) break
    if (isCityToken(f)) continue
    const isNoun = GENERIC_NOUNS.has(f)
    if (isNoun && out.length > 0) {
      out.push(w)
      break
    }
    if (!isNoun && !WEAK_ADJ.has(f) && !STOP_TOKENS.has(f)) strong++
    out.push(w)
    if (out.length >= 3) break
  }
  if (strong === 0) return ''
  const q = out.join(' ').trim()
  return foldPhotoText(q) === foldPhotoText(nameRaw) ? '' : q
}

function aliasRawGroupOf(folded: string): readonly string[] | null {
  for (const g of SIGHT_ALIAS_GROUPS) {
    const members = g.map(foldPhotoText)
    if (members.includes(folded)) return g
  }
  for (const g of SIGHT_ALIAS_GROUPS) {
    const members = g.map(foldPhotoText)
    if (members.some((m) => m.length >= 5 && ` ${folded} `.includes(` ${m} `))) return g
  }
  return null
}

function aliasGroupOf(folded: string): readonly string[] | null {
  const raw = aliasRawGroupOf(folded)
  return raw ? raw.map(foldPhotoText) : null
}

/**
 * 확인된 자료에만 있는 현지어 고유명(한자·가나·태국 문자). 추측한 번역은 넣지 않는다.
 * 출처: SIGHT_ALIAS_GROUPS, schedule-poi-regex-ssot 리터럴. 도시명만인 표기는 제외.
 */
function compactKo(value: string): string {
  return String(value ?? '').normalize('NFC').replace(/\s+/g, '')
}

function isKnownCityLabel(label: string): boolean {
  const t = label.trim()
  if (!t || /[.*+?()[\]{}]/.test(t)) return false
  NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
  if (NATIVE_SIGHT_SCRIPT_RE.test(t)) return false
  NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
  if (isCityToken(foldPhotoText(t))) return true
  if (firstMatchingScheduleCityEn(t)) return true
  const compact = compactKo(t)
  return Object.values(PLACE_NAMES).some((names) => names.some((n) => compactKo(n) === compact || (foldPhotoText(n) && foldPhotoText(n) === foldPhotoText(t))))
}

/** 도시 정규식·도시만 있는 선택 그룹에 나온 한자·가나 표기. 관광지 별칭에서 제외한다. */
let cityNativeMemo: Set<string> | null = null
function verifiedCityNativeScripts(): Set<string> {
  if (cityNativeMemo) return cityNativeMemo
  const out = new Set<string>()
  const harvestCityGroups = (source: string) => {
    const noClass = source.replace(/\\\[/g, '\0').replace(/\[[^\]]*\]/g, ' ').replace(/\0/g, '[')
    const decoded = noClass.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    const groupRe = /\(\?:([^)]+)\)|\(([^)?*][^)]*)\)/g
    let m: RegExpExecArray | null
    while ((m = groupRe.exec(decoded))) {
      const alts = (m[1] ?? m[2] ?? '').split('|').map((s) => s.replace(/\\/g, '').trim()).filter(Boolean)
      if (alts.length < 2) continue
      const cityish = alts.filter((a) => isKnownCityLabel(a))
      const natives = alts.filter((a) => {
        NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
        return NATIVE_SIGHT_SCRIPT_RE.test(a)
      })
      NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
      if (cityish.length >= 2 && cityish.length + natives.length === alts.length) {
        for (const n of natives) out.add(n)
      }
    }
  }
  for (const rule of SCHEDULE_CITY_KO_REGEX_RULES) {
    for (const n of nativeScriptLiteralsFromRegexSource(rule.re.source)) out.add(n)
    harvestCityGroups(rule.re.source)
  }
  for (const rule of SCHEDULE_SPOT_KO_REGEX_RULES) harvestCityGroups(rule.re.source)
  cityNativeMemo = out
  return out
}

function isDistinctiveSightFold(folded: string): boolean {
  const toks = folded.split(' ').filter(Boolean)
  if (toks.length === 0) return false
  if (toks.some((w) => /[\u3040-\u30ff\u31f0-\u31ff\u3400-\u9fff\u0e00-\u0e7f]/.test(w))) return true
  if (toks.length === 1) {
    const w = toks[0]!
    return w.length >= 4 && !GENERIC_NOUNS.has(w) && !STOP_TOKENS.has(w) && !isCityToken(w)
  }
  // West Lake·Nagoya Castle 같은 두 낱말 공식명은 유지. castle 단독 같은 일반 명사만 탈락.
  return !toks.every((w) => GENERIC_NOUNS.has(w) || STOP_TOKENS.has(w))
}

/**
 * firstMatchingScheduleSpotEn 과 같지만, 여러 규칙에 동시에 맞으면 가장 구체적인 규칙을 고른다.
 * 1) 영문 공식명이 입력과 같은 규칙, 2) 가장 긴 글자에 맞은 규칙, 3) 사전 순서.
 * 'Lushun Port Dalian' 이 '다롄' 도시 규칙(en=Xinghai Square)에 먼저 걸려 星海广场 가 뤼순 별칭으로 섞이던 문제.
 */
function firstSpecificScheduleSpotEn(sight: string): string | null {
  const h = String(sight ?? '').trim()
  if (!h) return null
  const hFold = foldPhotoText(h)
  // 입력이 도시 규칙의 영문 도시 표기 그대로면(예: 'Lushun Dalian') 특정 명소 규칙을 끌어오지 않는다.
  const cityEn = firstMatchingScheduleCityEn(h)
  if (cityEn && hFold && foldPhotoText(cityEn) === hFold && !SCHEDULE_SPOT_KO_REGEX_RULES.some((r) => foldPhotoText(r.en) === hFold)) return null
  let best: { en: string; len: number } | null = null
  for (const { re, en } of SCHEDULE_SPOT_KO_REGEX_RULES) {
    re.lastIndex = 0
    const m = re.exec(h)
    re.lastIndex = 0
    if (!m) continue
    if (hFold && foldPhotoText(en) === hFold) return en
    const len = String(m[0] ?? '').length
    if (!best || len > best.len) best = { en, len }
  }
  return best ? best.en : null
}

function aliasLookupFolds(sight: string): string[] {
  const keys: string[] = []
  const add = (k: string) => {
    if (k && !keys.includes(k) && isDistinctiveSightFold(k)) keys.push(k)
  }
  add(foldPhotoText(sight))
  const official = officialSearchName(sight)
  if (official) {
    add(foldPhotoText(official))
    add(foldPhotoText(stripCityWordsFromQuery(official) || official))
  }
  const en = firstSpecificScheduleSpotEn(sight)
  if (en) {
    add(foldPhotoText(en))
    add(foldPhotoText(stripCityWordsFromQuery(en) || en))
  }
  const ko = compactKo(sight)
  if (/[가-힣]/.test(ko)) {
    for (const g of SIGHT_ALIAS_GROUPS) {
      if (g.some((a) => compactKo(a) === ko)) {
        for (const m of g) add(foldPhotoText(m))
      }
    }
  }
  return keys
}

/**
 * 확인된 자료에만 있는 현지어 고유명(한자·가나·태국 문자). 추측한 번역은 넣지 않는다.
 * 출처: SIGHT_ALIAS_GROUPS, schedule-poi-regex-ssot 리터럴. 도시명만인 표기는 제외.
 */
/** 부분 문자열 일치에 쓰면 다른 장소와 섞이는 짧은 현지어·도시명. 확인된 별칭 목록에서도 뺀다(문과장 06:50). 台南·高雄·張家界 는 도시명(도시 대체 규칙의 표기)이라 같은 기준으로 함께 뺀다. */
const AMBIGUOUS_NATIVE_ALIASES: ReadonlySet<string> = new Set(['竹林', '六合', '富士', '石寨', '黄石', '城隍', '监狱', '丽江', '台南', '高雄', '張家界'])

export function verifiedNativeSightAliases(sight: string): VerifiedNativeAlias[] {
  const lookup = aliasLookupFolds(sight)
  const compact = compactKo(sight)
  if (lookup.length === 0 && !/[가-힣]/.test(compact) && !NATIVE_SIGHT_SCRIPT_RE.test(sight)) return []
  NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
  const cityNative = verifiedCityNativeScripts()
  const out: VerifiedNativeAlias[] = []
  const seen = new Set<string>()
  const add = (alias: string, source: VerifiedNativeAliasSource) => {
    const a = String(alias ?? '').trim()
    NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
    if (!a || !NATIVE_SIGHT_SCRIPT_RE.test(a)) return
    NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
    if (cityNative.has(a)) return
    // 두 글자짜리 흔한 낱말·도시명은 부분 문자열로 다른 장소·상품에 맞는다(竹林=쓰촨 대나무숲, 富士=후지필름, 六合=난징 구, 丽江=도시). 검색·일치 모두에서 뺀다.
    if (AMBIGUOUS_NATIVE_ALIASES.has(a)) return
    const key = foldPhotoText(a) || compactKo(a)
    if (!key || seen.has(key)) return
    if (isCityToken(key) || key.split(' ').every((tok) => !tok || isCityToken(tok))) return
    const cityEn = firstMatchingScheduleCityEn(a)
    if (cityEn && (foldPhotoText(cityEn) === key || foldPhotoText(a) === foldPhotoText(cityEn))) return
    if (isBareCityOrCountryKeyword(a) || isBareCityOrCountryKeyword(key)) return
    seen.add(key)
    out.push({ alias: a, source })
  }
  const considerGroups = new Set<readonly string[]>()
  for (const folded of lookup) {
    const rawGroup = aliasRawGroupOf(folded)
    if (rawGroup) considerGroups.add(rawGroup)
  }
  if (/[가-힣]/.test(compact)) {
    for (const g of SIGHT_ALIAS_GROUPS) {
      if (g.some((a) => compactKo(a) === compact)) considerGroups.add(g)
    }
  }
  NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
  if (NATIVE_SIGHT_SCRIPT_RE.test(sight)) {
    NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
    for (const g of SIGHT_ALIAS_GROUPS) {
      if (g.some((a) => foldPhotoText(a) === foldPhotoText(sight) || a === sight)) considerGroups.add(g)
    }
  }
  NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
  for (const g of considerGroups) for (const a of g) add(a, 'sight_alias_groups')
  for (const rule of SCHEDULE_SPOT_KO_REGEX_RULES) {
    const natives = nativeScriptLiteralsFromRegexSource(rule.re.source)
    if (natives.length === 0) continue
    const enFold = foldPhotoText(rule.en)
    const enCore = foldPhotoText(stripCityWordsFromQuery(rule.en) || rule.en)
    const nativeFolds = natives.map(foldPhotoText)
    const coreOk = Boolean(enCore && isDistinctiveSightFold(enCore))
    if (lookup.includes(enFold) || (coreOk && lookup.includes(enCore)) || nativeFolds.some((n) => n && isDistinctiveSightFold(n) && lookup.includes(n)) || natives.includes(sight) || natives.some((n) => compact && compactKo(n) === compact)) {
      for (const a of natives) add(a, 'schedule_poi_regex_ssot')
    }
  }
  return out
}


export function sightProfile(nameRaw: string): SightProfile {
  const name = String(nameRaw ?? '').trim()
  const folded = foldPhotoText(name)
  const empty: SightProfile = { name, kind: 'empty', phraseTerms: [], requiredTokens: [], needsCityAnchor: false }
  if (!folded || /^day \d+$/.test(folded)) return empty
  const tokens = folded.split(' ').filter((t) => !STOP_TOKENS.has(t))
  const alias = aliasGroupOf(folded)
  if (tokens.length === 0) return empty
  const nonCity = tokens.filter((t) => !isCityToken(t))
  const strong = nonCity.filter((t) => !GENERIC_NOUNS.has(t) && !WEAK_ADJ.has(t))
  if (!alias && nonCity.length === 0) return { ...empty, kind: 'city' }
  if (!alias && strong.length === 0 && nonCity.every((t) => GENERIC_NOUNS.has(t)) && nonCity.length <= 2 && !nonCity.some((t) => !GENERIC_NOUNS.has(t))) {
    // 'old town square' 처럼 일반 명사만 → 도시 낱말이 같이 있어야 일치
    return { name, kind: 'generic', phraseTerms: [folded], requiredTokens: nonCity, needsCityAnchor: true }
  }
  const head = strong.slice(0, 2)
  const nouns = nonCity.filter((t) => GENERIC_NOUNS.has(t) && !['old', 'town', 'city', 'national', 'mount'].includes(t))
  let required: string[]
  if (head.length >= 2) required = head
  else if (head.length === 1) required = head[0]!.length >= 6 && nouns.length === 0 ? head : [...head, ...nouns.slice(0, 1)]
  else required = nonCity.filter((t) => !['old', 'town', 'city', 'national'].includes(t)).slice(0, 2)
  const nativeFolds = verifiedNativeSightAliases(name).map((x) => foldPhotoText(x.alias)).filter(Boolean)
  if (alias) return { name, kind: 'sight', phraseTerms: [...new Set([folded, ...alias, ...nativeFolds])].filter(Boolean), requiredTokens: required.length >= 2 || (required.length === 1 && required[0]!.length >= 4) ? required : [], needsCityAnchor: false, coreTokens: sightCoreTokens(name) }
  if (required.length === 0 || (required.length === 1 && required[0]!.length < 4)) return empty
  const phrases = new Set<string>([folded, ...(alias ?? []), ...nativeFolds])
  const weakOnly = strong.length === 0
  return {
    name,
    kind: weakOnly && !alias ? 'generic' : 'sight',
    phraseTerms: [...phrases],
    requiredTokens: required,
    needsCityAnchor: weakOnly && !alias,
    ...(weakOnly ? {} : { coreTokens: sightCoreTokens(name) }),
  }
}

/** 본문 낱말 1~3개를 이어 붙인 글자 모음(공백·하이픈 차이 비교용). text 는 앞뒤 공백이 있는 folded 문자열. */
function compactTokenWindows(text: string): Set<string> {
  const toks = text.split(' ').filter(Boolean)
  const out = new Set<string>()
  for (let i = 0; i < toks.length; i++) {
    let acc = ''
    for (let n = 0; n < 3 && i + n < toks.length; n++) {
      acc += toks[i + n]
      if (n > 0) out.add(acc)
    }
  }
  return out
}

export function sightMatchInText(profile: SightProfile, textRaw: string, anchorTermsRaw: readonly string[] = []): string | null {
  if (profile.kind === 'empty' || profile.kind === 'city') return null
  const text = ` ${foldPhotoText(textRaw)} `
  if (!text.trim()) return null
  const anchorOk = () => {
    if (!profile.needsCityAnchor) return true
    return anchorTermsRaw.map(foldPhotoText).filter(Boolean).some((a) => text.includes(` ${a} `))
  }
  const anchored = () => anchorTermsRaw.map(foldPhotoText).filter(Boolean).some((a) => text.includes(` ${a} `))
  const compactText = text.replace(/ /g, '')
  for (const p of profile.phraseTerms) {
    if (!p) continue
    NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
    const nativeHit = NATIVE_SIGHT_SCRIPT_RE.test(p) && compactText.includes(p.replace(/ /g, ''))
    NATIVE_SIGHT_SCRIPT_RE.lastIndex = 0
    if (!nativeHit && !text.includes(` ${p} `)) continue
    // 일반 명사·흔한 형용사로만 이루어진 이름(blue mosque, old town square)은 같은 이름 다른 도시가 많아 도시 낱말이 같이 있어야 한다
    const distinctive = p.split(' ').some((w) => w && !STOP_TOKENS.has(w) && !GENERIC_NOUNS.has(w) && !WEAK_ADJ.has(w) && !isCityToken(w)) || nativeHit
    if (anchorOk() && (distinctive || anchored())) return p
  }
  // REGRESSION-FREEZE[sight-compact-spelling-1128]: 띄어쓰기·하이픈 차이(Nong Nooch / nongnooch)로 맞는 사진을 틀림 판정하지 않는다.
  // 본문에서 이웃한 낱말 1~3개를 붙인 글자(공백·하이픈 제거)가 이름 낱말과 정확히 같을 때만 같은 낱말로 본다. 다른 기준은 그대로 — manifest
  const windows = compactTokenWindows(text)
  const textTokens = new Set(text.split(' ').filter(Boolean))
  const present = (t: string) => text.includes(` ${t} `) || windows.has(t)
  // 이름 낱말을 순서대로 보며, 본문에 그 낱말이 있거나 이웃한 이름 낱말 2~3개를 붙인 글자가 본문 낱말과 같으면 덮은 것으로 센다
  const coverAll = (names: readonly string[]): boolean => {
    let i = 0
    while (i < names.length) {
      if (present(names[i]!)) {
        i++
        continue
      }
      let merged = false
      for (let n = 2; n <= 3 && i + n <= names.length; n++) {
        if (textTokens.has(names.slice(i, i + n).join(''))) {
          i += n
          merged = true
          break
        }
      }
      if (!merged) return false
    }
    return names.length > 0
  }
  const toks = profile.requiredTokens
  // 낱말만 맞는 일치(구절 아님)는 두 낱말 이하면 도시 낱말이 같이 있어야 한다(aurora village 같은 흔한 이름).
  // 명소 이름에 들어 있는 도시(오타루 오르골, 가와구치코)는 상품 대표 도시(하코다테·시즈오카)와 달라도 앵커가 된다.
  const namedCity = foldPhotoText(profile.name)
    .split(' ')
    .filter((t) => isCityToken(t))
    .some((t) => text.includes(` ${t} `))
  if (toks.length > 0 && coverAll(toks) && anchorOk() && (toks.length >= 3 || anchored() || namedCity)) return toks.join('+')
  // REGRESSION-FREEZE[photo-sight-core-1127]: 고유명 낱말(설명·일반어 제외)이 모두 있으면 일치 — 한 낱말은 5자 이상, 6자 미만은 도시 앵커 필요 — manifest
  // 다른 장소·인물·흑백·용량·중복은 이 뒤 관문이 그대로 본다.
  const core = profile.kind === 'sight' ? (profile.coreTokens ?? []) : []
  if (core.length > 0 && coverAll(core) && (core.length >= 2 || core[0]!.length >= CORE_MIN_SINGLE)) {
    if (core.length >= 2 || core[0]!.length >= 6 || anchored() || namedCity) return `core:${core.join('+')}`
  }
  return null
}

export function isCityOnlySight(name: string): boolean {
  return sightProfile(name).kind === 'city'
}

export type DaySightInput = {
  title?: string | null
  routeText?: string | null
  description?: string | null
  imageKeyword?: string | null
  imageKeyword2?: string | null
  /** 그날 공급사 원문 일정 조각(supplierOriginal.items) — 고유명 판정에 함께 본다 */
  supplierText?: string | null
  /** 다른 일차의 일정 글(제목·경로·설명·원문) — 다른 일차 명소 키워드를 거르는 데만 쓴다 */
  otherDaysText?: string | null
}

type ScheduleRowLike = { day?: unknown; title?: unknown; routeText?: unknown; description?: unknown; supplierOriginal?: unknown } | null | undefined

const ISLAND_PREFIX_TOKENS = new Set(['koh', 'ko', 'pulau', 'nusa', 'isla', 'ilha'])
/** 그날 명소 판정용 겹침: 같은 구절이거나, 일반어·묘사어·섬 접두어(koh)를 뺀 낱말이 겹칠 때만 */
const TRAVEL_ONLY_SENTENCE_RE =
  /[^.!?\n·]*(?:에서\s*출발(?:해|하여|후)?\s*(?:[^.!?\n·]{0,30}?(?:으로|로|에)\s*)?(?:귀국|도착)|(?:으로|로)\s*귀국)[^.!?\n·]*[.!?]?/gu
/** 이동만 말하는 문장(출발·귀국·도착)은 그날 방문 근거에서 뺀다 */
export function stripTravelOnlySentences(text: string): string {
  return String(text ?? '')
    .replace(TRAVEL_ONLY_SENTENCE_RE, ' ')
    .replace(/[가-힣A-Za-z]+(?:\s*[-–]\s*[가-힣A-Za-z]+)*\s*고속도로/gu, ' ')
}

export function ownDayOverlap(a: SightProfile, b: SightProfile): boolean {
  if (a.phraseTerms.some((p) => b.phraseTerms.includes(p))) return true
  const strong = (t: string) => !GENERIC_NOUNS.has(t) && !DESCRIPTOR_TOKENS.has(t) && !ISLAND_PREFIX_TOKENS.has(t)
  const bs = new Set(b.requiredTokens.filter(strong))
  return a.requiredTokens.filter(strong).some((t) => bs.has(t))
}

/** 원문에서 맞은 글자가 도시 이름뿐인지(홍콩·호이안) — 도시 대표 명소 규칙은 '그날 명소' 근거가 아니다 */
/** 사전 규칙이 명소로 바꾸지만 일정 글에서는 도시·지역 이름으로만 쓰이는 낱말(장가계→국립삼림공원, 시즈오카→후지산) */
const EXTRA_KOREAN_CITY_WORDS = ['장가계', '시즈오카', '상해', '상하이', '하노이', '다낭', '파타야', '방콕', '싱가포르', '칭다오', '고베', '교토', '나라', '오사카', '후쿠오카',
  // REGRESSION-FREEZE[place-dict-1128]: 도시 이름만 맞은 사전 규칙(잘츠부르크→호엔잘츠부르크 요새)은 그날 명소 근거가 아니다 — manifest
  '서안', '시안', '항주', '항저우', '잘츠부르크', '리마', '델리', '뉴델리', '크라이스트처치', '오클랜드', '로토루아', '가오슝', '오슬로', '포르투',
  '상파울루', '아디스아바바', '베이커스필드', '하와이', '오아후', '아부다비', '바라나시', '아그라', '푸켓', '샌프란시스코', '나고야', '도하', '보홀']
/** 사전에서 명소처럼 다루지만 키워드로는 도시 이름뿐인 영문(Kobe·Nara) — 도시만 키워드로 버린다 */
const EXTRA_CITY_ONLY_KEYWORDS_EN = new Set(['kobe', 'kyoto', 'nara', 'osaka', 'fukuoka', 'shanghai', 'zhangjiajie', 'shizuoka', 'da nang', 'danang', 'pattaya', 'bangkok', 'singapore', 'qingdao', 'hanoi', 'nagoya', 'doha', 'bohol'])
export function isBareCityMatchText(t: string | null | undefined): boolean {
  const k = String(t ?? '').replace(/\s+/g, '')
  if (!k) return false
  if (EXTRA_KOREAN_CITY_WORDS.includes(k)) return true
  return Object.values(PLACE_NAMES).some((names) => names.some((n) => n.replace(/\s+/g, '').toLowerCase() === k.toLowerCase()))
}

const KOREAN_CITY_WORDS: string[] = [...new Set([...Object.values(PLACE_NAMES).flat(), ...EXTRA_KOREAN_CITY_WORDS].filter((n) => /^[가-힣]+$/.test(n)))].sort((a, b) => b.length - a.length)
/** '마카오와 홍콩을 둘러봅니다' 처럼 홀로 쓴 도시 이름(조사 포함)은 지운다. '오사카성'처럼 이름 일부는 그대로 */
export function stripStandaloneKoreanCityWords(seg: string): string {
  let out = ` ${seg} `
  for (const c of KOREAN_CITY_WORDS) {
    out = out.replace(new RegExp(`(^|[\\s,.!?·()_\\-])${c}(?:와|과|을|를|은|는|에서|에|의|도|로|으로)?(?=$|[\\s,.!?·()_\\-])`, 'g'), '$1')
  }
  for (const c of EXTRA_CITY_ONLY_KEYWORDS_EN) {
    out = out.replace(new RegExp(`(^|[\\s,.!?·()_\\-])${c}(?=$|[\\s,.!?·()_\\-])`, 'gi'), '$1')
  }
  return out.replace(/\s+/g, ' ').trim()
}

/** 일정 행의 공급사 원문 조각(supplierOriginal.items[].name/text) */
export function scheduleRowSupplierText(row: ScheduleRowLike): string {
  const so = row && typeof row === 'object' ? (row as { supplierOriginal?: unknown }).supplierOriginal : null
  const items = so && typeof so === 'object' ? (so as { items?: unknown }).items : null
  if (!Array.isArray(items)) return ''
  // REGRESSION-FREEZE[photo-keyword-own-day-1127]: 이름 없는 짧은 줄('하롱베이 - 하노이', '다자이후 이동')은 지역 머리글·이동 메모라 방문 근거가 아니다 — manifest
  return items
    .filter((i) => {
      if (!i || typeof i !== 'object') return false
      const name = (i as { name?: unknown }).name
      const text = (i as { text?: unknown }).text
      const header = !(typeof name === 'string' && name.trim()) && typeof text === 'string' && text.trim().length <= 25 && !/[.!?]/.test(text)
      return !header
    })
    .map((i) => (i && typeof i === 'object' ? [(i as { name?: unknown }).name, (i as { text?: unknown }).text] : []))
    .flat()
    .filter((x): x is string => typeof x === 'string')
    .join(' ')
}

/** 이 일차를 뺀 나머지 일차의 일정 글 — 다른 일차 명소 키워드 판정용 */
export function scheduleOtherDaysText(rows: ReadonlyArray<ScheduleRowLike>, day: number): string {
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return rows
    .filter((r) => r && Number((r as { day?: unknown }).day) !== day)
    .map((r) => [str(r!.title), str(r!.routeText), str(r!.description), scheduleRowSupplierText(r)].join(' '))
    .join(' ')
}

export type DaySightResult = {
  sights: string[]
  reason: 'ok' | 'no_sight' | 'city_only' | 'keyword_conflict'
  /** 일정에서 찾은 도시(영문) — 검색어 보강·도시 앵커용 */
  cityTerms: string[]
  /** 그날 일정 원문에만 나온 도시(영문, 상품 목적지 제외) — 검색어에 붙이는 도시 */
  dayCityTerms?: string[]
  /** own = 1순위(그날 원문 명소), city_rep = 2순위(원문에 명소 없음 → 그날 도시 대표 명소 사전) */
  route?: 'own' | 'city_rep'
  rejectedKeywords: Array<{ keyword: string; why: 'city_only' | 'other_city' | 'not_in_route' | 'weak' }>
}

function cityKeysIn(textFolded: string, includeKorean: boolean, rawText = ''): string[] {
  const out: string[] = []
  const padded = ` ${textFolded} `
  // REGRESSION-FREEZE[place-dict-1128] day-city: foldPhotoText(NFD)는 한글을 지운다 — 한글 도시 이름은 원문(NFC)에서 찾는다(서호·항주 → hangzhou) — manifest
  const rawCompact = String(rawText ?? '').normalize('NFC').replace(/\s+/g, '')
  for (const [key, names] of Object.entries(PLACE_NAMES)) {
    const hit = names.some((n) => {
      if (/[가-힣]/.test(n)) return includeKorean && rawCompact.includes(n.replace(/\s+/g, ''))
      return padded.includes(` ${foldPhotoText(n)} `)
    })
    if (hit) out.push(key)
  }
  return out
}

/**
 * 도시 → 대표 명소(2순위, 원문에 명소가 하나도 없을 때만). 도시 이름이 없는 명소 고유 영문명만, 근거 있는 것(유네스코·각 도시 관광청 대표 명소)만.
 * REGRESSION-FREEZE[place-dict-1128] city-rep-dict — manifest
 */
export const CITY_REPRESENTATIVE_SIGHTS: ReadonlyArray<{ names: readonly string[]; sights: readonly string[] }> = [
  { names: ['서안', '시안', 'xian'], sights: ['Giant Wild Goose Pagoda', 'Terracotta Army'] },
  { names: ['항주', '항저우', 'hangzhou'], sights: ['West Lake', 'Leifeng Pagoda'] },
  { names: ['잘츠부르크', 'salzburg'], sights: ['Hohensalzburg Fortress', 'Mirabell Palace'] },
  { names: ['프라하', 'prague'], sights: ['Charles Bridge', 'Old Town Square Astronomical Clock'] },
  { names: ['장가계', 'zhangjiajie'], sights: ['Tianmen Mountain', 'Wulingyuan'] },
  { names: ['다낭', 'da nang'], sights: ['Dragon Bridge', 'Marble Mountains'] },
  { names: ['하노이', 'hanoi'], sights: ['Hoan Kiem Lake', 'One Pillar Pagoda'] },
  { names: ['샌프란시스코', 'san francisco'], sights: ['Golden Gate Bridge', 'Alcatraz Island'] },
  { names: ['파리', 'paris'], sights: ['Eiffel Tower', 'Arc de Triomphe'] },
  { names: ['로마', 'rome'], sights: ['Colosseum', 'Trevi Fountain'] },
  { names: ['북경', '베이징', 'beijing'], sights: ['Forbidden City', 'Temple of Heaven'] },
  { names: ['나고야', 'nagoya'], sights: ['Atsuta Shrine'] },
  { names: ['도하', 'doha'], sights: ['Souq Waqif'] },
  { names: ['계림', '구이린', 'guilin'], sights: ['Xiangbi Shan', 'Reed Flute Cave'] },
]

function citySightsFromRepresentativeDict(raw: string): string[] {
  const nfc = String(raw ?? '').normalize('NFC')
  const compact = nfc.replace(/\s+/g, '')
  const folded = ` ${foldPhotoText(nfc)} `
  const out: string[] = []
  for (const e of CITY_REPRESENTATIVE_SIGHTS) {
    const hit = e.names.some((n) =>
      /[가-힣]/.test(n) ? new RegExp(`(?<![가-힣])${n}(?![가-힣]{2,})`).test(compact.length ? nfc : '') : folded.includes(` ${foldPhotoText(n)} `),
    )
    if (hit) out.push(...e.sights)
  }
  return out
}

/** LANDMARK_HOME 밖 — 이름에 도시가 없는 지역 명소(레드우드 → 로토루아) */
const EXTRA_LANDMARK_HOME: ReadonlyArray<[RegExp, readonly string[]]> = [[/\bwhakarewarewa\b/, ['로토루아', 'rotorua', '뉴질랜드', 'new zealand']]]

/**
 * 소속 도시가 정해진 명소(에펠탑→파리, 금문교→샌프란시스코)는 상품 일정 어디에도 그 도시가 없으면 버린다(마카오 파리지앵 에펠탑·미서부 레드우드).
 * 이름에 다른 도시가 이미 들어 있으면(Oslo Opera House) 보지 않는다.
 * REGRESSION-FREEZE[place-dict-1128]: 명소 소속 도시 확인 — manifest
 */
export function landmarkHomeInProduct(en: string, productRaw: string): boolean {
  const f = ` ${foldPhotoText(en)} `
  // 상호·호텔 이름 속 도시(파리지앵 마카오, 베네시안)는 그 도시 방문이 아니다
  const raw = String(productRaw ?? '').normalize('NFC').replace(/파리지[앵엥]|parisian|베네시안|venetian/gi, ' ')
  const rawCompact = raw.replace(/\s+/g, '')
  const rawFolded = ` ${foldPhotoText(raw)} `
  const has = (names: readonly string[]) =>
    names.some((n) => (/[가-힣]/.test(n) ? rawCompact.includes(n.replace(/\s+/g, '')) : rawFolded.includes(` ${foldPhotoText(n)} `)))
  for (const [re, key] of LANDMARK_HOME) {
    if (!re.test(f)) continue
    const names = PLACE_NAMES[key] ?? [key]
    const homeTokens = new Set(names.filter((n) => !/[가-힣]/.test(n)).flatMap((n) => foldPhotoText(n).split(' ')))
    if (f.trim().split(' ').some((t) => isCityToken(t) && !homeTokens.has(t))) continue
    if (!has(names)) return false
  }
  for (const [re, names] of EXTRA_LANDMARK_HOME) if (re.test(f) && !has(names)) return false
  return true
}

export function sightsOverlap(a: SightProfile, b: SightProfile): boolean {
  if (a.phraseTerms.some((p) => b.phraseTerms.includes(p))) return true
  const bs = new Set(b.requiredTokens)
  return a.requiredTokens.some((t) => bs.has(t) && !GENERIC_NOUNS.has(t))
}

/**
 * 그날 방문 명소 목록(대표 먼저). 일정(동선·제목·설명)에 나온 명소가 근거이고,
 * 일정에 없는 다른 도시가 들어간 낡은 키워드·도시만 있는 키워드는 버린다.
 */
export function deriveDaySights(day: DaySightInput, destinationText = ''): DaySightResult {
  const routeBlob = [day.routeText, day.title, day.description, day.supplierText].map((x) => String(x ?? '')).join(' ')
  // REGRESSION-FREEZE[photo-keyword-own-day-1127]: 'X에서 출발해 귀국/도착' 같은 이동 문장은 방문 근거가 아니다(시즈오카 출발 → 후지산 아님) — manifest
  const ownBlob = stripTravelOnlySentences(routeBlob)
  const otherBlob = String(day.otherDaysText ?? '')
  const slotFolded = foldPhotoText(`${routeBlob} ${destinationText}`)
  const allowedCities = new Set(cityKeysIn(slotFolded, true, `${routeBlob} ${destinationText}`))
  const dayCities = cityKeysIn(foldPhotoText(routeBlob), true, routeBlob)
  const rejected: DaySightResult['rejectedKeywords'] = []

  // 도시 이름(장가계·시즈오카)만 지운 글 — 키워드 '그날 명소' 확인용
  const ownBlobNoCity = stripStandaloneKoreanCityWords(ownBlob)
  const spots: string[] = []
  const seen = new Set<string>()
  // REGRESSION-FREEZE[photo-keyword-own-day-1127]: 도시 이름만 맞은 명소(장가계→국립삼림공원)는 그날 고유 명소 뒤 — manifest
  const ownHits = findAllScheduleSpotMatchesInText(ownBlob)
  // REGRESSION-FREEZE[place-dict-1128] keyword-own-day-only: 그날 원문에 고유 명소가 있으면 도시 이름만 맞은 대표 명소(잘츠부르크→호엔잘츠부르크 요새)는 쓰지 않는다 — manifest
  const ownNamedHits = ownHits.filter((h) => !isBareCityMatchText(h.text))
  // 2순위(그날 원문에 명소가 하나도 없을 때만): 도시 이름만 맞은 사전 규칙의 대표 명소
  const bareCityHitEns = ownHits.filter((h) => isBareCityMatchText(h.text)).map((h) => h.en)
  for (const hit of ownNamedHits) {
    const k = foldPhotoText(hit.en)
    if (!k || seen.has(k)) continue
    seen.add(k)
    spots.push(hit.en)
  }
  const spotProfiles = spots.map(sightProfile).filter((p) => p.kind === 'sight' || p.kind === 'generic')
  // REGRESSION-FREEZE[photo-keyword-own-day-1127]: 도시 이름만 맞은 규칙(홍콩→Victoria Harbour)은 키워드 '그날 명소' 판정에서 뺀다 — manifest
  const ownNamedSpotProfiles = findAllScheduleSpotMatchesInText(ownBlob)
    .filter((h) => !isBareCityMatchText(h.text))
    .map((h) => sightProfile(h.en))
    .filter((p) => p.kind === 'sight' || p.kind === 'generic')
  const segProfiles = (text: string) =>
    text
      .split(/[·•,，、\/|>→\-–—()\[\]{}~+&\n]+/)
      .map((x) => x.trim())
      .filter((x) => x && /[가-힣]/.test(x) && !isBareCityMatchText(x))
      .slice(0, 80)
      .map((seg) => stripStandaloneKoreanCityWords(seg))
      .filter((seg) => /[가-힣]/.test(seg))
      .map((seg) => {
        try {
          const en = englishFromScheduleKoreanSegmentWithRegex(seg)
          // REGRESSION-FREEZE[place-dict-1128]: 사전 정규식 밖 낱말 번역(보타닉 가든→Singapore)은 그날·상품 도시와 다른 도시 이름이면 버린다 — manifest
          if (en && !firstMatchingScheduleSpotEn(seg) && cityKeysIn(foldPhotoText(en), false).some((c) => !allowedCities.has(c))) return ''
          return en
        } catch {
          return ''
        }
      })
      .filter(Boolean)
      .map(sightProfile)
      .filter((p) => p.kind === 'sight' || p.kind === 'generic')
  const ownSegProfiles = segProfiles(ownBlob)
  let otherSegCache: SightProfile[] | null = null
  const otherSegProfiles = () => (otherSegCache ??= otherBlob ? segProfiles(otherBlob).filter((p) => !ownSegProfiles.some((q) => sightsOverlap(p, q))) : [])
  const otherSpotProfiles = otherBlob
    ? findAllScheduleSpotMatchesInText(otherBlob)
        .map((h) => sightProfile(h.en))
        .filter((p) => (p.kind === 'sight' || p.kind === 'generic') && !spotProfiles.some((q) => sightsOverlap(p, q)))
    : []

  const keywordSights: string[] = []
  const lateKeywordSights: string[] = []
  for (const raw of [day.imageKeyword, day.imageKeyword2]) {
    const kw = String(raw ?? '').trim()
    if (!kw || /^day[_ ]?\d+$/i.test(kw)) continue
    const prof = sightProfile(kw)
    if (prof.kind === 'city' || prof.kind === 'empty' || EXTRA_CITY_ONLY_KEYWORDS_EN.has(foldPhotoText(kw).trim())) {
      rejected.push({ keyword: kw, why: prof.kind === 'empty' ? 'weak' : 'city_only' })
      continue
    }
    const kwCities = cityKeysIn(foldPhotoText(kw), false)
    if (kwCities.some((c) => !allowedCities.has(c))) {
      rejected.push({ keyword: kw, why: 'other_city' })
      continue
    }
    // REGRESSION-FREEZE[photo-keyword-own-day-1127]: 키워드는 그날 원문 일정의 고유명만(PHOTO-RULES 키워드).
    // 그날 글(사전·한→영 조각·원문)로 확인되면 맨 앞. 그날 글에 없는 게 확인되면(다른 일차 글에 있음, 또는 사전 규칙의 한글 이름이 그날 글에 없음 —
    // 도시 대표 명소 팩) 버린다. 확인도 반박도 안 되는 고유명(사전 밖)은 그날 명소 뒤에 둔다 — manifest
    // 같은 고유명 규칙만(도시 이름만 겹치는 넓은 규칙 제외): 영문 이름의 핵심 낱말이 키워드 핵심 낱말과 겹칠 때
    const kwCore = new Set(sightCoreTokens(kw))
    const kwRules = scheduleSpotRulesMatchingKeyword(kw)
      .filter((r) => sightCoreTokens(r.en).some((t) => kwCore.has(t)))
      .map((r) => r.re)
    const onOwnDay =
      ownNamedSpotProfiles.some((p) => ownDayOverlap(prof, p)) ||
      ownSegProfiles.some((p) => ownDayOverlap(prof, p)) ||
      kwRules.some((re) => {
        const m = ownBlobNoCity.match(re)
        return Boolean(m && !isBareCityMatchText(m[0]))
      }) ||
      Boolean(sightMatchInText(prof, ownBlobNoCity))
    if (!onOwnDay) {
      const onOtherDay =
        otherSpotProfiles.some((p) => sightsOverlap(prof, p)) ||
        otherSegProfiles().some((p) => sightsOverlap(prof, p)) ||
        Boolean(otherBlob && (sightMatchInText(prof, otherBlob) || kwRules.some((re) => re.test(otherBlob))))
      const koreanNameMissing = kwRules.some((re) => /[가-힣]/.test(re.source))
      // REGRESSION-FREEZE[place-dict-1128] keyword-own-day-only: 그날 원문으로 확인 안 된 키워드는 쓰지 않는다(사장님 08:40 테스트 — 요새·Saga·옥룡설산 오매핑) — manifest
      void onOtherDay
      void koreanNameMissing
      rejected.push({ keyword: kw, why: 'not_in_route' })
      continue
    }
    // REGRESSION-FREEZE[photo-day-keyword-fill]: 그날 imageKeyword 명소는 대표만 채우고 일차를 비우지 않는다. 다른 도시 키워드만 버린다 — manifest
    keywordSights.push(kw)
  }

  const ordered: string[] = []
  const orderedSeen = new Set<string>()
  // REGRESSION-FREEZE[photo-keyword-own-day-1127]: 그날 원문 조각의 한→영 명소(사전 정규식 밖, 예 세나도 광장)도 확인 안 된 키워드보다 앞 — manifest
  // REGRESSION-FREEZE[place-dict-1128] route-own-first: 1순위 = 그날 원문에 나열된 명소(나열 순서), 원문으로 확인된 키워드는 그 뒤 — manifest
  for (const s of [...spots, ...ownSegProfiles.map((p) => p.name), ...keywordSights, ...lateKeywordSights]) {
    const p = sightProfile(s)
    if (p.kind !== 'sight' && p.kind !== 'generic') continue
    const key = p.phraseTerms[0] ?? foldPhotoText(s)
    if (orderedSeen.has(key) || ordered.some((o) => sightsOverlap(sightProfile(o), p))) continue
    orderedSeen.add(key)
    ordered.push(s)
  }
  const productRaw = `${routeBlob} ${otherBlob} ${destinationText}`
  for (let i = ordered.length - 1; i >= 0; i--) if (!landmarkHomeInProduct(ordered[i]!, productRaw)) ordered.splice(i, 1)
  const cityTerms = [...allowedCities].flatMap((k) => (PLACE_NAMES[k] ?? []).filter((n) => !/[가-힣]/.test(n))).slice(0, 12)
  const dayCityTerms = dayCities.map((k) => (PLACE_NAMES[k] ?? []).find((n) => !/[가-힣]/.test(n)) ?? '').filter(Boolean)
  if (ordered.length > 0) return { sights: ordered, reason: 'ok', route: 'own', cityTerms, dayCityTerms, rejectedKeywords: rejected }
  // REGRESSION-FREEZE[photo-title-landmark-1127]: 키워드가 비었거나 도시만이면 그날 일정 제목의 첫 명소(한→영)로 검색만 한다(DB 키워드는 쓰지 않음) — manifest
  const fromTitleRaw = titleFirstLandmarkSight(day.title, allowedCities)
  const fromTitle = fromTitleRaw && landmarkHomeInProduct(fromTitleRaw, productRaw) ? fromTitleRaw : null
  if (fromTitle) return { sights: [fromTitle], reason: 'ok', route: 'own', cityTerms, dayCityTerms, rejectedKeywords: rejected }
  // REGRESSION-FREEZE[place-dict-1128] route-city-rep: 2순위 — 원문에 명소가 하나도 없을 때만 그날 도시의 대표 명소(사전). 도시 이름 자체로는 검색하지 않는다 — manifest
  const rep: string[] = []
  for (const s of [...citySightsFromRepresentativeDict(`${ownBlob} ${destinationText}`), ...bareCityHitEns]) {
    const p = sightProfile(s)
    if (p.kind !== 'sight' && p.kind !== 'generic') continue
    if (rep.some((o) => sightsOverlap(sightProfile(o), p))) continue
    if (!landmarkHomeInProduct(s, productRaw)) continue
    if (sightSearchQueries(s).length === 0) continue
    rep.push(s)
  }
  if (rep.length > 0) return { sights: rep, reason: 'ok', route: 'city_rep', cityTerms, dayCityTerms, rejectedKeywords: rejected }
  const reason: DaySightResult['reason'] = rejected.some((r) => r.why === 'other_city' || r.why === 'not_in_route')
    ? 'keyword_conflict'
    : rejected.some((r) => r.why === 'city_only')
      ? 'city_only'
      : 'no_sight'
  return { sights: [], reason, cityTerms, dayCityTerms, rejectedKeywords: rejected }
}

const TITLE_NON_SIGHT_RE = /이동|출발|도착|공항|호텔|숙소|자유\s*시간|자유일정|조식|중식|석식|체크인|체크아웃|귀국|인천|휴식|쇼핑|면세/

/** 일정 제목을 구분자로 나눠 첫 명소 조각을 영문 명소 이름으로(사전에 있는 것만). 도시만·다른 도시는 버린다. */
export function titleFirstLandmarkSight(titleRaw: string | null | undefined, allowedCities: ReadonlySet<string> = new Set()): string | null {
  const title = String(titleRaw ?? '').trim()
  if (!title) return null
  const segs = title.split(/[·•,，、\/|>→\-–—()\[\]{}~+&]+|\s및\s/).map((x) => x.trim()).filter(Boolean)
  for (const seg of segs) {
    if (TITLE_NON_SIGHT_RE.test(seg)) continue
    let en = ''
    try {
      en = englishFromScheduleKoreanSegmentWithRegex(seg)
    } catch {
      en = ''
    }
    if (!en || /[가-힣]/.test(en)) continue
    const prof = sightProfile(en)
    if (prof.kind !== 'sight') continue
    const kwCities = cityKeysIn(foldPhotoText(en), false)
    if (allowedCities.size > 0 && kwCities.some((c) => !allowedCities.has(c))) continue
    return en
  }
  return null
}

/**
 * 대표 사진 검색어. 일정 특색 장소를 대표 도시보다 먼저 쓰고, 도시 이름만 있는 검색어는 뺀다.
 * REGRESSION-FREEZE[photo-cover-day-sight]: 대표가 비었으면 일차 명소로 검색 — manifest
 * REGRESSION-FREEZE[thumbnail-least-used-1121]: 일정 특색 장소 우선 — manifest
 */
export function coverSearchSights(heroKeywords: readonly string[], dayKeywords: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of [...dayKeywords, ...heroKeywords]) {
    const name = String(raw ?? '').trim()
    if (!name) continue
    const profile = sightProfile(name)
    if (profile.kind !== 'sight' && profile.kind !== 'generic') continue
    const key = profile.phraseTerms[0] ?? foldPhotoText(name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(name)
    if (out.length >= 2) break
  }
  return out
}

/** 검색어: 명소 이름 그대로 → 도시를 덧붙인 것(같은 이름 다른 곳 구분). 최대 2개. */
/** 검색어에서 도시 낱말을 모두 뺀다(사장님 08:56 '관광명소이름 넣으라고' — 단독·접두·접미 전부 금지) */
export function stripCityWordsFromQuery(q: string): string {
  const words = String(q ?? '').trim().split(/\s+/).filter(Boolean)
  const folds = words.map((w) => foldPhotoText(w))
  const city = folds.map((f) => !f || f.split(' ').every((t) => isCityToken(t)))
  // 두 낱말로 쓴 도시 이름(Da Lat → dalat)도 도시 낱말이다.
  for (let i = 0; i + 1 < words.length; i++) {
    if (!city[i] && !city[i + 1] && folds[i] && folds[i + 1] && isCityToken(`${folds[i]}${folds[i + 1]}`.replace(/ /g, ''))) {
      city[i] = true
      city[i + 1] = true
    }
  }
  // 끝에 붙은 도시 앞의 한두 글자 낱말(Da Nang 의 Da)도 도시 이름 조각이다.
  for (let i = words.length - 2; i >= 0; i--) {
    if (city[i + 1] && city.slice(i + 1).every(Boolean) && !city[i] && /^[A-Za-z]{1,2}$/.test(words[i]!) && i > 0) city[i] = true
  }
  // REGRESSION-FREEZE[photo-query-en-native-1205]: 앞뒤가 대문자 고유명 낱말인 가운데 대문자 짧은 낱말(3자 이하, 베트남어 음절)은 이름의 일부다(Long Son Pagoda 의 Son; London·Manado 같은 도시는 뺀다) — 'Long Pagoda' 로 자르지 않는다 — manifest
  const cap = (i: number) => /^[A-Z]/.test(words[i] ?? '')
  const interior = (i: number) => i > 0 && i < words.length - 1 && !!folds[i] && folds[i]!.length <= 3 && !city[i - 1] && !city[i + 1] && cap(i - 1) && cap(i) && cap(i + 1)
  return words.filter((_, i) => !city[i] || interior(i)).join(' ')
}

/**
 * 도시 낱말이 명소 공식 고유명의 일부인 이름(봉실장 09:16 — 사장님 08:56 '관광명소이름 넣으라고' 해석). 이 목록에 있는 공식명만 그대로 검색한다.
 * 근거: 각 명소의 공식 영문 명칭(운영 기관·유네스코·관광청 표기). 명소명 뒤에 도시를 덧붙인 사전 표기('West Lake Hangzhou')는 해당 없음.
 * REGRESSION-FREEZE[place-dict-1128] official-city-names — manifest
 */
export const OFFICIAL_NAMES_WITH_CITY_WORD: readonly string[] = [
  'Prague Castle',
  'Sydney Opera House',
  'Sydney Harbour Bridge',
  'Tokyo Tower',
  'Tokyo Skytree',
  'Osaka Castle',
  'Taipei 101',
  'Shanghai Tower',
  'Singapore Flyer',
  'Dubai Frame',
  'Fukuoka Tower',
  'Sapporo TV Tower',
  'Nagoya Castle',
  // 베트남 관광청 공식 표기 'Nha Trang Beach'(vietnam.travel 'Nha Trang' 장소 안내·'A World of Water-Based Wonders', 2026-12-05 20:4x KST 확인). 위키데이터 해변 항목 없음.
  'Nha Trang Beach',
]

function officialNameWithCityWord(sight: string): string | null {
  const f = ` ${foldPhotoText(sight)} `
  for (const n of OFFICIAL_NAMES_WITH_CITY_WORD) if (f.startsWith(` ${foldPhotoText(n)} `)) return n
  return null
}

/**
 * 한국어 재영작 대신 검색에 쓰는 공식 고유명(R03-23).
 * 여기 없는 별칭 그룹은 기존처럼 입력 표기로 검색한다(블루모스크 등 동작 유지).
 */
const OFFICIAL_SEARCH_CANONICAL: ReadonlyArray<{ aliases: readonly string[]; search: string }> = [
  { aliases: ['xiangbi shan', 'xiangbishan', '象鼻山', 'elephant trunk hill', 'elephant trunk', 'elephant hill', '코끼리코 언덕', '코끼리코언덕'], search: 'Xiangbi Shan' },
]

export function officialSearchName(sight: string): string | null {
  const raw = String(sight ?? '').trim()
  if (!raw) return null
  const f = foldPhotoText(raw)
  const compactKo = raw.normalize('NFC').replace(/\s+/g, '')
  for (const e of OFFICIAL_SEARCH_CANONICAL) {
    if (f && e.aliases.map(foldPhotoText).filter(Boolean).includes(f)) return e.search
    if (/[가-힣]/.test(compactKo) && e.aliases.some((a) => a.normalize('NFC').replace(/\s+/g, '') === compactKo)) return e.search
  }
  // 한글 명칭은 사전(공식 출처)의 고유 영문명·현지명을 쓰고, 재영작하지 않는다(R03-23).
  if (/[가-힣]/.test(raw)) {
    const en = firstMatchingScheduleSpotEn(raw)
    if (en && !isCityOnlySight(en)) {
      const kind = sightProfile(en).kind
      if (kind === 'sight' || kind === 'generic') return officialSearchName(en) ?? en
    }
  }
  return null
}

function withVerifiedNativeQueries(english: string[], sight: string): string[] {
  const native = verifiedNativeSightAliases(sight)
    .map((x) => x.alias)
    .filter((a) => !english.some((e) => foldPhotoText(e) === foldPhotoText(a)))
  return [...english, ...native]
}

/** 이름 끝에 붙어도 장소가 아닌 나라 이름(사진 설명에 잘 안 붙는다) — 설명문 검색어에서 장소명만 남길 때 뺀다. */
const TRAILING_COUNTRY_TOKENS = new Set([
  'switzerland', 'swiss', 'italy', 'france', 'spain', 'portugal', 'croatia', 'czech', 'czechia', 'austria', 'hungary', 'poland', 'germany',
  'netherlands', 'belgium', 'turkey', 'turkiye', 'greece', 'egypt', 'japan', 'china', 'vietnam', 'thailand', 'laos', 'cambodia', 'malaysia',
  'indonesia', 'philippines', 'brunei', 'mongolia', 'kazakhstan', 'uzbekistan', 'kenya', 'tanzania', 'iceland', 'denmark', 'norway',
  'usa', 'canada', 'mexico', 'peru', 'brazil', 'australia', 'korea', 'taiwan', 'india', 'nepal',
])

/**
 * 일정 imageKeyword 가 설명문('Nha Trang beach Vietnam turquoise sea')일 때 장소명('Nha Trang beach')만 남긴다.
 * 끝에 붙은 설명 낱말(turquoise·sea·view 등)·나라 이름·불용어만 떼고, 남은 이름에 장소 종류 낱말이 있고 명소(sight/generic)일 때만 바꾼다. 아니면 원문 그대로.
 * 한글·현지어 표기는 손대지 않는다(13:45 영어·현지어 기준, 한국어 검색 금지는 PR221 그대로).
 * REGRESSION-FREEZE[photo-query-place-first-1205]: 설명 낱말이 검색어·명소 판정 필수 낱말이 되어 맞는 사진을 버리지 않게 장소명 먼저 — manifest
 */
export function placeNameOfSightKeyword(raw: string): string {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!s || /[^\x20-\x7e]/.test(s)) return s
  const words = s.split(' ')
  let end = words.length
  while (end > 1) {
    const f = foldPhotoText(words[end - 1])
    if (!f || DESCRIPTOR_TOKENS.has(f) || STOP_TOKENS.has(f) || TRAILING_COUNTRY_TOKENS.has(f)) end--
    else break
  }
  if (end === words.length) return s
  const cut = words.slice(0, end).join(' ')
  // 남은 이름에 장소 종류 낱말(beach·temple·castle 등)이 있어야 한다 — 'Beppu Hot Spring' 을 도시 'Beppu' 로 줄이지 않는다
  if (!foldPhotoText(cut).split(' ').some((t) => GENERIC_NOUNS.has(t))) return s
  const kind = sightProfile(cut).kind
  return kind === 'sight' || kind === 'generic' ? cut : s
}

export function sightSearchQueries(sight: string): string[] {
  // REGRESSION-FREEZE[place-dict-1128] no-city-in-query: 도시명 단독·명소명에 도시를 덧붙인 검색어 금지(사전 표기 'West Lake Hangzhou' 도 'West Lake' 로). 공식명 허용 목록만 예외 — manifest
  const preferred = officialSearchName(String(sight ?? ''))
  if (preferred) {
    const officialCity = officialNameWithCityWord(preferred)
    if (officialCity) return [officialCity]
    const base = stripCityWordsFromQuery(preferred.replace(/\s+/g, ' '))
    if (!base) return []
    const prof = sightProfile(base)
    if (prof.kind === 'city' || prof.kind === 'empty') return []
    if (prof.kind === 'generic' && base.split(' ').length < 2) return []
    return [base]
  }
  const official = officialNameWithCityWord(String(sight ?? ''))
  if (official) return [official]
  const base = stripCityWordsFromQuery(String(sight ?? '').replace(/\s+/g, ' '))
  if (!base) return []
  // REGRESSION-FREEZE[photo-query-en-native-1205]: 도시를 빼면 한 낱말만 남는 공식명(Otaru Canal → 'Canal')은 Wikidata 영문 공식명 그대로 — manifest
  const sourcedOfficial = sourcedSightByEnglish(String(sight ?? ''))
  if (sourcedOfficial && base.split(' ').length < 2 && stripCityWordsFromQuery(sourcedOfficial.en) !== sourcedOfficial.en) return [sourcedOfficial.en]
  const prof = sightProfile(base)
  // 도시를 뺀 나머지가 일반 낱말 하나(Castle·Peak)뿐이면 명소 이름이 아니다 — 검색하지 않는다
  if (prof.kind === 'city' || prof.kind === 'empty') return []
  if (prof.kind === 'generic' && base.split(' ').length < 2) return []
  const out = [base]
  // REGRESSION-FREEZE[photo-sight-core-1127]: 고유명 축약 검색어(설명 낱말 뺀 것) — manifest
  const core = sightCoreQuery(base)
  if (core && !out.includes(core)) out.push(core)
  // REGRESSION-FREEZE[place-dict-1128] no-city-in-query: 축약 검색어도 도시 낱말 없이 — manifest
  return out.slice(0, 2)
}

/** 영문 공식 검색어 뒤에, 확인된 자료의 현지어 고유명만 덧붙인다(01:46). 추측 번역·도시명 단독은 넣지 않는다. */
export function sightSearchQueriesWithNative(sight: string): string[] {
  return withVerifiedNativeQueries(sightSearchQueries(sight), sight)
}


