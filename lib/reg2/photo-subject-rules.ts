/**
 * reg2 사진 내용 규칙 — 출처 메타(원본 페이지 주소·파일 이름·제목·alt·tags)로 '그날 장소의 현장 사진'이 아닌 것을 거른다.
 * 사장님 2026-12-06 16:00 "아니 새설계하라고"(봉실장 전달): 임시 PR(#226) 표본에서 나온 의심 4유형을 새 기준(judgePhoto)에서 막는다.
 *  1) 인물·초상: 'OOO 기념관' 칸에 그 인물 이름만 있는 사진(예: Michael Joseph Savage Memorial 칸에 Michael-joseph-savage.jpg)
 *  2) 역사·군사·옛 사진: 탄약 야적장·군 기지·1960년대 기록 사진(예: Cam Ranh Bay 칸에 Open storage area for ammunition)
 *  3) 다른 장소 같은 종류: 종류 낱말(유리다리)만 맞고 장소를 가리는 낱말(장가계)은 없는 사진(예: 波浪谷玻璃桥)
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
const STATUE_TYPES = ['statue', 'sculpture', 'monument', 'figure', 'colossus']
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

/** 명소 이름에서 종류 낱말 */
function sightTypes(sightFolded: string): string[] {
  return Object.keys(TYPE_WORDS).filter((t) => hasWord(sightFolded, t))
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
}): SubjectRuleHit | null {
  const ev = foldEvidence(input.evidence)
  if (words(ev).length === 0) return null
  const sightsF = input.sights.map((s) => foldEvidence(s)).filter((s) => words(s).length > 0)
  const allSights = sightsF.join(' ')
  const evShort = ev.trim().slice(0, 80)

  // 1) 인물·초상
  if (PORTRAIT_RE.test(ev) && !PORTRAIT_RE.test(allSights)) return { legacy: 'person_photo', detail: `portrait: ${evShort}` }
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
  for (const s of sightsF) {
    if (!STATUE_TYPES.some((t) => hasWord(s, t))) continue
    if (words(ev).filter((w) => w.length >= 3).length < 2) continue
    if (!STATUE_EVIDENCE.some((w) => hasWord(ev, w) || ev.includes(w))) {
      // 동상 이름 낱말이 하나도 없으면 아래 '다른 장소'가 판정한다. 이름 낱말은 있는데 동상이 아니면 다른 대상.
      if (distinctTokens(s).some((w) => hasWord(ev, w))) return { legacy: 'other_place_landmark', detail: `other object (not the statue): ${evShort}` }
    }
  }
  // 3) 종류 낱말만 맞고 장소를 가리는 낱말이 없음(다른 협곡의 유리다리 등)
  const locals = (input.localNames ?? []).map((n) => String(n).trim()).filter((n) => n.length >= 2)
  if (locals.some((n) => ev.includes(foldEvidence(n).trim()))) return null
  let typeOnly = false
  for (const s of sightsF) {
    const distinct = distinctTokens(s)
    if (distinct.length === 0) continue
    if (distinct.some((w) => hasWord(ev, w))) return null
    if (sightTypes(s).some((t) => evidenceHasType(ev, t))) typeOnly = true
  }
  if (typeOnly) return { legacy: 'other_place_landmark', detail: `same kind, other place: ${evShort} vs ${input.sights.slice(0, 2).join(' / ').slice(0, 60)}` }
  return null
}
