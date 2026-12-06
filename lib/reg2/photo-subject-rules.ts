/**
 * reg2 사진 내용 규칙 — 출처 메타(원본 페이지 주소·파일 이름·제목·alt·tags)로 '그날 장소의 현장 사진'이 아닌 것을 거른다.
 * 사장님 2026-12-06 16:00 "아니 새설계하라고"(봉실장 전달): 임시 PR(#226) 표본에서 나온 의심 4유형을 새 기준(judgePhoto)에서 막는다.
 *  1) 인물·초상: 'OOO 기념관' 칸에 그 인물 이름만 있는 사진(예: Michael Joseph Savage Memorial 칸에 Michael-joseph-savage.jpg)
 *  2) 역사·군사·옛 사진: 탄약 야적장·군 기지·1960년대 기록 사진(예: Cam Ranh Bay 칸에 Open storage area for ammunition)
 *  3) 다른 장소: 출처 글자에 '이름 + 종류'로 다른 곳이 적혀 있고(예: 波浪谷玻璃桥, batu caves) 그날 명소·현지어·포함 이름이 없는 사진.
 *     이름 없는 일반 설명(view of a temple)은 메타로 장소를 알 수 없어 막지 않는다(12/06 379 대조 눈 확인 — 실제 그 장소인 사진 다수).
 *  +) 몸·물건이 주제(페디큐어 발, 은식기) — 12/06 379 대조 눈 확인
 *  4) 다른 대상: 동상·기념물 칸에 그림·종교화 장면(예: Blessing Jesus Statue 칸에 dinner jesus emmaus eucharist)
 * 상품·사진 ID 로 막지 않는다. 낱말 규칙이며, 그 낱말이 그날 명소 이름 안에 있으면(예: War Remnants Museum 의 war) 막지 않는다.
 * 사유는 기존 10종 안: 1·2·4 → PHOTO_QUALITY(person_photo·irrelevant_subject·not_photo), 3 → PHOTO_WRONG_PLACE(other_place_landmark).
 * REGRESSION-FREEZE[reg2-photo-standard-1206]: 인물·역사/군사·다른 장소·그림 사진 차단(ID 하드코딩 없음) — manifest
 */

export type SubjectRuleHit = { legacy: 'person_photo' | 'irrelevant_subject' | 'not_photo' | 'other_place_landmark'; detail: string }

/** 비교용 접기: 소문자, 기호 → 공백, 한자·한글은 그대로 */
export function foldEvidence(raw: string | null | undefined): string {
  let s = String(raw ?? '')
  try {
    s = decodeURIComponent(s)
  } catch {
    /* 이미 풀린 글자 */
  }
  return ` ${s.toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, ' ').trim()} `
}

function words(folded: string): string[] {
  return folded.trim().split(/\s+/).filter(Boolean)
}

function hasWord(folded: string, w: string): boolean {
  if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(w)) return folded.includes(w)
  if (folded.includes(` ${w} `)) return true
  // 단수·복수 차이(times ↔ time, bridges ↔ bridge)
  const stem = w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : `${w}s`
  return folded.includes(` ${stem} `)
}

/** 사람 몸 일부가 주제인 사진(괌·코나 칸의 발·페디큐어 사진, 12/06 379 대조 눈 확인) */
const BODY_RE = /\b(pedicure|manicure|toenails?|toes|barefoot|bare feet)\b/
/** 장소가 아니라 물건이 주제인 사진(일차 칸의 은식기 사진, 12/06 379 대조 눈 확인) */
const OBJECT_RE = /\b(cutlery|silverware|tableware|flatware|knives|forks|spoons|teaspoons)\b/
const PORTRAIT_RE = /\b(portrait|portraits|headshot|head shot|bust of|official photo|passport photo|selfie|mugshot)\b/
/** 사람 이름 뒤에 붙어 '그 사람의 장소'를 뜻하는 종류 낱말 */
const PERSON_PLACE_TYPES = ['memorial', 'monument', 'statue', 'tomb', 'mausoleum', 'grave', 'birthplace', 'residence']
/** 출처 주소·파일 이름의 잡음 낱말(근거 낱말 수를 셀 때 뺀다) */
const NOISE_WORDS = new Set(['https', 'http', 'www', 'com', 'org', 'commons', 'wikimedia', 'wikipedia', 'wiki', 'file', 'jpg', 'jpeg', 'png', 'webp', 'pixabay', 'pexels', 'photos', 'photo', 'openverse', 'upload', 'ja', 'en', 'ko'])
const MILITARY_RE =
  /\b(ammunition|ammo|munitions?|ordnance|military|army|navy|naval|air ?base|soldiers?|troops?|marines?|infantry|weapons?|artillery|howitzer|tanks?|bombs?|bombing|battle|battalion|regiment|warship|wwi|wwii|world war|vietnam war|korean war|combat|barracks|airfield)\b/
const HISTORIC_RE =
  /\b(historic(al)? photo|archive|archival|vintage|sepia|old photo|old photograph|postcard|lithograph|engraving|circa|negative scan|glass plate|daguerreotype)\b|\b(18[0-9]{2}|19[0-6][0-9])s\b|\b(in|circa|ca|c|year) (18[0-9]{2}|19[0-6][0-9])\b/
/** 명소 이름에 이런 낱말이 있으면 군사·역사 낱말을 막지 않는다(전쟁 박물관·요새·터널 등) */
const MILITARY_SIGHT_RE = /\b(war|military|army|navy|naval|fort|fortress|battle|battlefield|tunnels?|museum|memorial|bunker|dmz|citadel|base|cemetery|arsenal|warship|submarine)\b/
/** 사진이 아니라 그림·삽화인 표시(풍경 사진 태그에 흔한 art·artwork·painting 단독은 넣지 않는다) */
const ARTWORK_RE = /\b(illustration|clipart|clip art|vector|cartoon|watercolou?r|oil on canvas|oil painting|painting by|copy of a painting|digital art|rendering)\b/
/** 종교화 장면 낱말 — 동상·조각 낱말 없이 나오면 그림 장면으로 본다(예수상 칸에 최후의 만찬·엠마오) */
const SCENE_RE = /\b(supper|emmaus|eucharist|nativity|crucifixion|annunciation|last judgment|pieta)\b/
const STATUE_EVIDENCE = ['statue', 'statues', 'sculpture', 'monument', 'figure', 'colossus', '像', '雕像', '동상', '석상', '像の']

/** 장소 종류 낱말(장소를 가려 주지 못함) — 영어와 현지어(한자) 대응 */
const TYPE_WORDS: Record<string, readonly string[]> = {
  bridge: ['桥', '橋', '다리', '대교'],
  glass: ['玻璃'],
  temple: ['寺', '庙', '廟', '사원', '사찰'],
  pagoda: ['塔'],
  tower: ['塔', '타워'],
  statue: ['像', '동상'],
  palace: ['宫', '宮', '궁'],
  lake: ['湖', '호수'],
  mountain: ['山', '산'],
  canyon: ['峡谷', '峽谷', '협곡'],
  valley: ['谷'],
  cave: ['洞', '동굴'],
  waterfall: ['瀑布', '폭포'],
  falls: ['瀑布', '폭포'],
  beach: ['海滩', '해변'],
  island: ['岛', '島', '섬'],
  park: ['公园', '公園', '공원'],
  garden: ['园', '園', '정원'],
  church: ['教堂', '성당', '교회'],
  cathedral: ['大教堂', '성당'],
  castle: ['城', '성'],
  gate: ['门', '門', '문'],
  square: ['广场', '廣場', '광장'],
  market: ['市场', '市場', '시장'],
  museum: ['博物馆', '博物館', '박물관'],
  street: ['街', '거리'],
  river: ['江', '河', '강'],
  bay: ['湾', '灣', '만'],
  skywalk: ['栈道', '棧道'],
  memorial: ['纪念', '紀念', '기념'],
  monument: ['碑', '기념비'],
}
const GENERIC_WORDS = new Set([
  ...Object.keys(TYPE_WORDS),
  'the', 'of', 'and', 'old', 'town', 'city', 'national', 'grand', 'great', 'big', 'little', 'new', 'sky', 'walk', 'view', 'scenic',
  'area', 'tour', 'night', 'day', 'top', 'central', 'centre', 'center', 'royal', 'holy', 'saint', 'st', 'mount', 'mt', 'hill', 'hills',
  'sea', 'harbor', 'harbour', 'port', 'coast', 'road', 'hall', 'house', 'site', 'ruins', 'temples', 'bridges',
])

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff]/
/** 종류를 뜻하는 한자 낱말(寺·玻璃·栈道 등). 이 낱말 앞에 다른 한자가 붙으면 그 장소의 이름 */
const CJK_TYPES = [...new Set(Object.values(TYPE_WORDS).flat().filter((w) => CJK_RE.test(w)))].sort((a, b) => b.length - a.length)
/**
 * 사진 설명에서 장소 이름 앞에 흔히 붙는 꾸밈 낱말(이름이 아님). 12/06 등록대기 379 스냅샷의 출처 글자에서
 * 종류 낱말 바로 앞 낱말을 모두 뽑아 사람이 하나씩 보고 이름이 아닌 것만 넣었다(photo-standard.test 로 고정).
 */
const DESCRIPTIVE = new Set([
  'a', 'an', 'and', 'the', 'with', 'from', 'into', 'over', 'near', 'for', 'its', 'this', 'that', 'inside', 'outside', 'under', 'above', 'along', 'across', 'behind', 'between', 'beside', 'front', 'aerial',
  'stunning', 'beautiful', 'scenic', 'serene', 'traditional', 'ancient', 'winding', 'majestic', 'famous', 'historic', 'old', 'modern', 'tranquil', 'peaceful', 'colorful', 'colourful', 'lush', 'misty', 'foggy', 'snowy', 'sunny', 'rocky', 'sandy', 'tropical', 'wooden', 'stone', 'small', 'large', 'tall', 'high', 'huge', 'tiny', 'empty', 'busy', 'crowded', 'quiet', 'iconic', 'popular', 'local', 'urban', 'rural', 'natural', 'wild', 'green', 'blue', 'red', 'white', 'black', 'yellow', 'pink', 'orange', 'purple', 'turquoise', 'emerald', 'clear', 'calm', 'dramatic', 'picturesque', 'charming', 'lovely', 'amazing', 'breathtaking', 'magnificent', 'impressive', 'vibrant', 'illuminated', 'lit', 'night', 'evening', 'morning', 'sunset', 'sunrise', 'dusk', 'dawn', 'autumn', 'fall', 'spring', 'summer', 'winter', 'snow', 'frost', 'fog', 'mist', 'cloud', 'clouds', 'sky',
  'chinese', 'japanese', 'korean', 'vietnamese', 'thai', 'asian', 'european', 'american', 'african', 'italian', 'french', 'spanish', 'german', 'swiss', 'austrian', 'english', 'british', 'greek', 'turkish', 'indian', 'balinese', 'malaysian', 'filipino', 'taiwanese', 'buddhist', 'hindu', 'christian', 'catholic', 'gothic', 'baroque', 'medieval', 'colonial', 'oriental',
  'ridge', 'display', 'fireworks', 'theme', 'hand', 'hands', 'time', 'clock', 'cityscape', 'rope', 'alpine', 'sculpture', 'bustling', 'lot', 'railway', 'shopping', 'pavement', 'ships', 'exterior', 'flowerbed', 'wavy', 'north', 'south', 'east', 'west', 'brick', 'cottage', 'mine', 'shorebreak', 'shrubs', 'leaves', 'idyllic', 'archaeological', 'pillar', 'overlooking', 'housing', 'public', 'limestone', 'speedboat', 'roost',
  'people', 'person', 'man', 'woman', 'tourists', 'tourist', 'crowd', 'boat', 'boats', 'ocean', 'water', 'trees', 'tree', 'forest', 'rocks', 'rock', 'cliff', 'cliffs', 'sand', 'grass', 'flowers', 'flower', 'landscape', 'nature', 'scenery', 'panorama', 'panoramic', 'architecture', 'building', 'buildings', 'skyline', 'houses', 'village', 'roof', 'pond', 'stream', 'waterfalls', 'peaks', 'peak', 'summit', 'valley', 'canyon', 'lakes', 'rivers', 'mountains', 'covered', 'surrounded', 'view', 'views', 'scene', 'photo', 'image', 'picture', 'shot', 'walking', 'standing', 'sitting', 'riding', 'reflection', 'reflections', 'lights', 'light', 'travel', 'trip', 'vacation', 'holiday', 'famous', 'tourism', 'background', 'way', 'path', 'trail', 'steps', 'stairs',
])
/** 이름과 종류 사이에 끼는 낱말(banff NATIONAL park, ha long BAY 의 앞 등) — 건너뛰고 그 앞 낱말을 이름으로 본다 */
const NAME_INNER = new Set(['national', 'grand', 'great', 'old', 'new', 'royal', 'holy', 'saint', 'st', 'mount', 'mt', 'little', 'big', 'imperial', 'sacred', 'upper', 'lower', 'inner', 'outer', 'of', 'the', 'fort', 'fortress'])
/** 나라 이름은 특정 장소를 가리지 않으므로 '이름'으로 보지 않는다(italy mountain, beach in vietnam) */
const COUNTRY_WORDS = new Set([
  'korea', 'japan', 'china', 'taiwan', 'vietnam', 'thailand', 'laos', 'cambodia', 'malaysia', 'singapore', 'indonesia', 'philippines', 'india', 'nepal', 'mongolia', 'macau', 'macao', 'australia', 'zealand', 'canada', 'usa', 'america', 'mexico', 'brazil', 'peru', 'argentina', 'chile',
  'italy', 'france', 'spain', 'portugal', 'germany', 'austria', 'switzerland', 'czech', 'czechia', 'hungary', 'poland', 'croatia', 'slovenia', 'slovakia', 'greece', 'turkey', 'egypt', 'morocco', 'england', 'scotland', 'ireland', 'britain', 'netherlands', 'belgium', 'denmark', 'norway', 'sweden', 'finland', 'iceland', 'russia', 'kazakhstan', 'uzbekistan', 'georgia', 'dubai', 'uae',
])
/** 나라 영어 이름 ↔ 한글 이름(대표 사진 나라 비교용) */
const COUNTRY_KO: Record<string, readonly string[]> = {
  korea: ['한국'], japan: ['일본'], china: ['중국'], taiwan: ['대만'], vietnam: ['베트남'], thailand: ['태국'], laos: ['라오스'], cambodia: ['캄보디아'], malaysia: ['말레이시아'], singapore: ['싱가포르', '싱가폴'],
  indonesia: ['인도네시아', '발리'], philippines: ['필리핀'], india: ['인도'], nepal: ['네팔'], mongolia: ['몽골'], macau: ['마카오'], macao: ['마카오'], australia: ['호주'], zealand: ['뉴질랜드'], canada: ['캐나다'],
  usa: ['미국'], america: ['미국'], mexico: ['멕시코'], brazil: ['브라질'], peru: ['페루'], argentina: ['아르헨티나'], chile: ['칠레'], italy: ['이탈리아'], france: ['프랑스'], spain: ['스페인'], portugal: ['포르투갈'],
  germany: ['독일'], austria: ['오스트리아'], switzerland: ['스위스'], czech: ['체코'], czechia: ['체코'], hungary: ['헝가리'], poland: ['폴란드'], croatia: ['크로아티아'], slovenia: ['슬로베니아'], slovakia: ['슬로바키아'],
  greece: ['그리스'], turkey: ['튀르키예', '터키'], egypt: ['이집트'], morocco: ['모로코'], england: ['영국'], scotland: ['영국', '스코틀랜드'], ireland: ['아일랜드'], britain: ['영국'], netherlands: ['네덜란드'], belgium: ['벨기에'],
  denmark: ['덴마크'], norway: ['노르웨이'], sweden: ['스웨덴'], finland: ['핀란드'], iceland: ['아이슬란드'], russia: ['러시아'], kazakhstan: ['카자흐스탄'], uzbekistan: ['우즈베키스탄'], georgia: ['조지아'], dubai: ['두바이'], uae: ['두바이', '아랍에미리트'],
}
const REGION_KO: Record<string, readonly string[]> = {
  동유럽: ['czech', 'czechia', 'austria', 'hungary', 'slovakia', 'poland', 'croatia', 'slovenia', 'germany'],
  서유럽: ['france', 'switzerland', 'italy', 'germany', 'england', 'britain', 'netherlands', 'belgium', 'austria'],
  북유럽: ['norway', 'sweden', 'finland', 'denmark', 'iceland'],
  남유럽: ['italy', 'spain', 'portugal', 'greece', 'france'],
  발칸: ['croatia', 'slovenia', 'bosnia', 'montenegro', 'serbia', 'albania'],
}
function productCountryWords(country: string | null | undefined, productText: string): Set<string> {
  const own = new Set<string>()
  const c = String(country ?? '').trim().toLowerCase()
  if (c) own.add(c)
  for (const [en, kos] of Object.entries(COUNTRY_KO)) if (kos.some((k) => productText.includes(k))) own.add(en)
  // 여러 나라 묶음 상품(동유럽 3국 등) — 묶음에 드는 나라는 모두 상품 나라로 본다(12/06 눈 확인: 동유럽 상품 대표의 멜크 수도원)
  for (const [ko, ens] of Object.entries(REGION_KO)) if (productText.includes(ko)) for (const e of ens) own.add(e)
  // australia 를 austria 로 잘못 적은 출처가 있다(12/06 눈 확인: 'opera house sydney austria' 가 실제 시드니 오페라하우스)
  if (own.has('australia')) own.add('austria')
  // 같은 나라의 다른 표기
  if (own.has('czech') || own.has('czechia')) { own.add('czech'); own.add('czechia') }
  if (own.has('usa') || own.has('america')) { own.add('usa'); own.add('america') }
  if (own.has('england') || own.has('britain') || own.has('scotland')) { own.add('england'); own.add('britain'); own.add('scotland') }
  if (own.has('macau') || own.has('macao')) { own.add('macau'); own.add('macao') }
  return own
}
/** 출처 글자에서 '이름 + 종류' 의 이름 낱말(영어는 종류 낱말 바로 앞의 꾸밈 아닌 낱말, 한자는 종류 글자 앞에 붙은 글자) */
export function namedPlaceTokens(folded: string): string[] {
  const ws = words(folded)
  const out = new Set<string>()
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]
    if (CJK_RE.test(w)) {
      // 南普陀寺 · 波浪谷玻璃桥 → 종류 글자 말고 다른 한자가 2자 이상 붙어 있으면 이름
      if (!CJK_TYPES.some((t) => w.includes(t))) continue
      let rest = w
      for (const t of CJK_TYPES) rest = rest.split(t).join('')
      if ([...rest].filter((c) => CJK_RE.test(c)).length >= 2) out.add(w)
      continue
    }
    if (!Object.keys(TYPE_WORDS).some((t) => w === t || w === `${t}s` || (t.endsWith('s') && w === t.slice(0, -1)))) continue
    for (let k = i - 1; k >= 0 && k >= i - 3; k--) {
      const p = ws[k]
      if (NAME_INNER.has(p) || Object.keys(TYPE_WORDS).some((t) => p === t || p === `${t}s`)) continue
      if (p.length < 3 || /^\d+$/.test(p) || DESCRIPTIVE.has(p) || GENERIC_WORDS.has(p) || NOISE_WORDS.has(p) || COUNTRY_WORDS.has(p) || CJK_RE.test(p)) break
      out.add(p)
      break
    }
  }
  return [...out]
}

/**
 * 같은 곳을 가리키는 다른 이름(현지어·포함 관계). 나라 키가 맞을 때만 쓴다(같은 이름의 다른 나라 장소 방지, DESIGN §0 '나라 키 필수').
 * PR-2 place-dict 가 들어오면 그쪽 현지어 이름으로 옮긴다. 12/06 379 대조 눈 확인에서 나온 오탐만 넣었다.
 */
const PLACE_ALIASES: ReadonlyArray<{ country: string; names: readonly string[] }> = [
  { country: 'china', names: ['nanputuo', 'nanputuo temple', '南普陀寺', '남보타사', '남보타'] },
  { country: 'china', names: ['zhangjiajie', '张家界', '張家界', '장가계', 'tianmen', 'tianmen mountain', '天门山', '천문산', 'tianzi', '天子山', '천자산', 'yuanjiajie', '袁家界', '원가계', 'avatar hallelujah', 'wulingyuan', '武陵源'] },
  { country: 'canada', names: ['lake louise', 'banff', 'banff national park', '레이크 루이스', '밴프'] },
  { country: 'japan', names: ['harajuku', '原宿', '하라주쿠'] },
  { country: 'japan', names: ['arakurayama', 'arakurayama sengen park', 'chureito', 'chureito pagoda', '新倉山浅間公園', '忠霊塔'] },
  { country: 'malaysia', names: ['tunku abdul rahman', 'sapi', 'sapi island', 'manukan', 'mamutik', 'gaya island'] },
]
export function placeAliasNames(country: string | null | undefined, sights: readonly string[]): string[] {
  const c = String(country ?? '').trim().toLowerCase()
  if (!c) return []
  const hay = ` ${sights.map((x) => foldEvidence(x).trim()).join(' ')} `
  const out: string[] = []
  for (const g of PLACE_ALIASES) {
    if (g.country !== c) continue
    const hit = g.names.some((n) => {
      const f = foldEvidence(n).trim()
      return CJK_RE.test(f) ? hay.includes(f) : hay.includes(` ${f} `)
    })
    if (hit) out.push(...g.names)
  }
  return out
}


/** 명소 이름에서 장소를 가리는 낱말(종류·일반 낱말 제외, 3자 이상) */
function distinctTokens(sightFolded: string): string[] {
  return words(sightFolded).filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w) && !/^\d+$/.test(w))
}

function evidenceHasType(evidence: string, type: string): boolean {
  return hasWord(evidence, type) || hasWord(evidence, `${type}s`) || (TYPE_WORDS[type] ?? []).some((loc) => evidence.includes(loc))
}

/**
 * 출처 메타 하나로 내용 규칙 판정. sights = 그날 정답 명소 이름(영어), localNames = 그 명소의 현지어 이름(있으면 다른 장소 판정에서 근거로 인정).
 * 근거 글자가 없으면(우리 저장소 파일 이름만 있는 가진 사진 등) 판정하지 않는다 — 장소 일치는 기존 규칙이 본다.
 */
export function evaluatePhotoSubjectRules(input: {
  evidence: string | null | undefined
  sights: readonly string[]
  localNames?: readonly string[]
  /** 문장형 근거(제목·alt·원본 주소). 태그 나열은 낱말 순서가 뜻이 없어 '이름 + 종류' 판정에서 뺀다. 없으면 evidence */
  phraseEvidence?: string | null
  /** 상품 나라 키(countryKey). 장소 별칭표는 나라가 맞을 때만 쓴다 */
  country?: string | null
  /**
   * 대표 사진: 다른 장소 판정을 '출처에 상품에 없는 나라 이름이 적힌 경우'로만 한다(대표는 일정 전체를 대표하고
   * 일정은 한글이라 영어 명소 이름 비교가 오탐 — 12/06 눈 확인: 동유럽 3국 상품의 체스키크룸로프, 샤먼의 구랑위).
   * productText = 상품 제목·목적지(한글 나라 이름을 찾는다)
   */
  cover?: { productText: string } | null
}): SubjectRuleHit | null {
  const ev = foldEvidence(input.evidence)
  if (words(ev).length === 0) return null
  const sightsF = input.sights.map((s) => foldEvidence(s)).filter((s) => words(s).length > 0)
  const allSights = sightsF.join(' ')
  const evShort = ev.trim().slice(0, 80)

  // 1) 인물·초상
  if (PORTRAIT_RE.test(ev) && !PORTRAIT_RE.test(allSights)) return { legacy: 'person_photo', detail: `portrait: ${evShort}` }
  const body = ev.match(BODY_RE)
  if (body && !BODY_RE.test(allSights)) return { legacy: 'person_photo', detail: `body/person subject: ${body[0]} — ${evShort}` }
  const obj = ev.match(OBJECT_RE)
  if (obj && !OBJECT_RE.test(allSights)) return { legacy: 'irrelevant_subject', detail: `object, not a place: ${obj[0]} — ${evShort}` }
  for (const s of sightsF) {
    const type = PERSON_PLACE_TYPES.find((t) => hasWord(s, t))
    if (!type) continue
    const idx = words(s).indexOf(type)
    const nameTokens = words(s).slice(0, idx).filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w))
    if (nameTokens.length < 2) continue
    const nameHit = nameTokens.filter((w) => hasWord(ev, w)).length
    const typeHit = PERSON_PLACE_TYPES.some((t) => evidenceHasType(ev, t)) || STATUE_EVIDENCE.some((w) => hasWord(ev, w))
    // 근거 낱말이 사람 이름뿐일 때만(장소·풍경 낱말이 하나라도 있으면 인물 사진으로 보지 않는다)
    const meaningful = words(ev).filter((w) => w.length >= 2 && !NOISE_WORDS.has(w) && !/^\d+$/.test(w))
    const onlyName = meaningful.length > 0 && meaningful.every((w) => nameTokens.includes(w) || w.length < 3)
    if (nameHit >= 2 && !typeHit && onlyName) return { legacy: 'person_photo', detail: `person name only (no ${type}): ${evShort}` }
  }
  // 2) 역사·군사·옛 사진
  const mil = ev.match(MILITARY_RE)
  if (mil && !MILITARY_SIGHT_RE.test(allSights) && !allSights.includes(` ${mil[0]} `)) {
    return { legacy: 'irrelevant_subject', detail: `military/historic: ${mil[0]} — ${evShort}` }
  }
  const hist = ev.match(HISTORIC_RE)
  if (hist && !allSights.includes(` ${hist[0].trim()} `)) return { legacy: 'irrelevant_subject', detail: `old/historic photo: ${hist[0]} — ${evShort}` }
  // 4) 동상·기념물 칸에 그림·종교화
  const art = ev.match(ARTWORK_RE)
  if (art && !ARTWORK_RE.test(allSights)) return { legacy: 'not_photo', detail: `artwork/painting: ${art[0]} — ${evShort}` }
  const scene = ev.match(SCENE_RE)
  if (scene && !SCENE_RE.test(allSights) && !STATUE_EVIDENCE.some((w) => hasWord(ev, w))) {
    return { legacy: 'not_photo', detail: `painting scene: ${scene[0]} — ${evShort}` }
  }
  if (input.cover) {
    const ownCountries = productCountryWords(input.country, input.cover.productText)
    const named = words(foldEvidence(input.phraseEvidence ?? input.evidence)).filter((w) => COUNTRY_WORDS.has(w))
    const foreign = named.filter((w) => !ownCountries.has(w))
    if (foreign.length > 0 && !named.some((w) => ownCountries.has(w))) {
      return { legacy: 'other_place_landmark', detail: `cover from another country: ${foreign[0]} — ${evShort}` }
    }
    return null
  }
  // 3) 다른 장소: 출처 글자에 '이름 + 종류 낱말'(batu caves, 波浪谷玻璃桥)로 다른 곳이 적혀 있고 그날 명소·목적지·현지어 이름은 없음.
  //    '종류 낱말만' 있는 일반 설명(mountain covered in snow, view of a temple)은 메타로 장소를 알 수 없으므로 여기서 막지 않는다
  //    (12/06 379 대조 눈 확인: 일반 설명 사진 중 실제 그 장소인 것 다수 — 석림·천자산·다낭 용다리. 장소 확인은 기존 규칙 몫).
  const locals = [...(input.localNames ?? []), ...placeAliasNames(input.country, [...input.sights])]
    .map((n) => foldEvidence(n).trim())
    .filter((n) => n.length >= 2)
  if (locals.some((n) => ev.includes(` ${n} `) || (/[\u3040-\u30ff\u3400-\u9fff]/.test(n) && ev.includes(n)))) return null
  if (sightsF.some((s) => distinctTokens(s).some((w) => hasWord(ev, w)))) return null
  // 비교할 영어 명소 이름이 없으면(그날 명소 미정·한글 도시명만) 다른 장소라고 말할 근거가 없다
  if (!sightsF.some((s) => distinctTokens(s).some((w) => /^[a-z]/.test(w)))) return null
  // 그날 명소가 도시 단위(Da Lat ... highland city)면 그 도시 안 명소 사진을 '다른 장소'로 볼 수 없다
  if (sightsF.every((s) => hasWord(s, 'city') || hasWord(s, 'downtown'))) return null
  const phrase = foldEvidence(input.phraseEvidence ?? input.evidence)
  const named = namedPlaceTokens(phrase)
  if (named.length === 0) return null
  const known = ` ${[...sightsF, ...locals].join(' ')} `
  if (named.some((n) => (CJK_RE.test(n) ? known.includes(n) : hasWord(known, n)))) return null
  return { legacy: 'other_place_landmark', detail: `other named place: ${named.slice(0, 3).join(', ')} — ${evShort} vs ${input.sights.slice(0, 2).join(' / ').slice(0, 60)}` }
  return null
}
