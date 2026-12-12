/**
 * 해외 목록 카드 공통 검사·규칙 (봉실장 12/12 20:29·20:57 전달, 사장님 17:46 「전체적으로」).
 * 1) 카드 아래 작은 글씨는 카드 도시·박일에서만 만든다(상품 제목·옛 목적지 값 안 씀).
 * 2) 카드 도시는 그 카드가 놓인 블록 나라의 도시여야 한다 — 사전에서 나라가 하나로 정해지는 도시는 그 나라 블록에 둔다.
 * 3) 대표사진은 카드 도시와 맞는 사진만 — 그 카드 상품 사진(대표·일차 사진), 없으면 목록의 다른 상품 저장 사진 중에서. 외부 요청 0.
 *    장소 판단: 저장 사진 파일 이름 + 저장된 장소 메타(일차 사진 imageKeyword·imageCityName·imagePlaceName 등). 도시 영문명·별칭은 아래 표.
 *    목록 카드끼리 같은 사진은 쓰지 않는다 — 주소가 같거나, 사진 내용 지문(dHash 64비트)이 거의 같으면 같은 사진(사장님 11/14 대표사진 중복 금지).
 * 저장된 칸만 읽는다(DB 쓰기·공급사 요청 0). 이 파일은 #313(전체 검사)·#314(목록)가 같은 내용으로 쓴다.
 */
import * as PlaceDict from '@/lib/parse2/common/place-dict'
import { PLACE_DICT_CITIES, PLACE_DICT_COUNTRIES, PLACE_DICT_SUPPLEMENT } from '@/lib/parse2/common/place-dict'
import { POI_KO_TO_EN } from '@/lib/pexels-keyword'
import { PHOTO_CONTENT_MISMATCH } from '@/lib/overseas-list-photo-content-mismatch'

/** 보충 도시 키(오키나와→okinawa 등) — #313(parse2 사전 보충)이 들어오면 쓰고, 없으면 빈 표 */
const PLACE_DICT_SUPPLEMENT_CITY_KEYS: Record<string, string> =
  (PlaceDict as unknown as { PLACE_DICT_SUPPLEMENT_CITY_KEYS?: Record<string, string> }).PLACE_DICT_SUPPLEMENT_CITY_KEYS ?? {}

/**
 * 카드 도시 → 실제 장소 영문명·별칭(저장 사진 파일 이름·장소 메타와 맞춰 보는 데만 씀). 사진을 새로 가져오지 않는다.
 * 사전 키가 짧거나(nyc·la) 없는 도시, 2026-12-12 목록 카드 도시 전부.
 */
export const CARD_CITY_EN: Record<string, readonly string[]> = {
  곤명: ['kunming', 'stone forest'], 구이린: ['guilin', 'reed flute', 'li river'], 청도: ['qingdao'], 대마도: ['tsushima'], 루앙프라방: ['luang prabang'], 골드코스트: ['gold coast', 'surfers paradise'], 괌: ['guam', 'tumon'], 귀주: ['guizhou', 'guiyang', 'huangguoshu'],
  그랜드캐년: ['grand canyon'], 나이로비: ['nairobi'], 나이아가라: ['niagara'], 난디: ['nadi', 'fiji'], 내몽골: ['inner mongolia', 'hohhot', 'xilamuren', 'kubuqi'],
  뉴욕: ['new york', 'manhattan', 'brooklyn', 'times square', 'statue of liberty', 'central park'], 니가타: ['niigata'], 다카야마: ['takayama', 'hida'],
  델리: ['delhi', 'new delhi'], 두브로브니크: ['dubrovnik'], 드레스덴: ['dresden'], 라파스: ['la paz'], 런던: ['london', 'big ben', 'tower bridge'],
  레이캬비크: ['reykjavik'], 로스앤젤레스: ['los angeles', 'hollywood', 'santa monica', 'griffith'], 로토루아: ['rotorua'], 룩소르: ['luxor', 'karnak'],
  리마: ['lima'], 리스본: ['lisbon', 'lisboa'], 마드리드: ['madrid'], 마츠야마: ['matsuyama', 'dogo onsen'], 마카오: ['macau', 'macao', 'senado', 'ruins of st paul'],
  마테라: ['matera'], 메르주가: ['merzouga'], 모나코: ['monaco', 'monte carlo'], 미야코지마: ['miyakojima', 'miyako'], 밀라노: ['milan', 'milano', 'duomo di milano'],
  바라나시: ['varanasi', 'ganges'], 바쿠: ['baku'], 반다르세리베가완: ['bandar seri begawan', 'brunei'], 베르겐: ['bergen', 'bryggen'], 벳부: ['beppu', 'jigoku'],
  보르도: ['bordeaux'], 볼차노: ['bolzano'], 부다페스트: ['budapest'], 브레멘: ['bremen'], 비엔나: ['vienna', 'wien', 'schonbrunn', 'belvedere'], 비엔티안: ['vientiane'],
  빅아일랜드: ['big island', 'kilauea', 'kona', 'hilo', 'mauna kea'], 빌니우스: ['vilnius'], 사가: ['saga'], 사마르칸트: ['samarkand', 'registan'],
  산티아고: ['santiago'], 상파울루: ['sao paulo'], 센다이: ['sendai', 'matsushima'], 셀바디발가르데나: ['val gardena', 'selva', 'dolomites', 'dolomiti'],
  소피아: ['sofia'], 스팍스: ['sfax'], 심천: ['shenzhen'], 아사히카와: ['asahikawa', 'asahiyama'], 아키타: ['akita', 'kakunodate', 'tazawa'], 아테네: ['athens', 'acropolis', 'parthenon'],
  알래스카: ['alaska', 'anchorage', 'juneau'], 알마티: ['almaty'], 오슬로: ['oslo'], 오클랜드: ['auckland'], 오타루: ['otaru'], 와카야마: ['wakayama', 'koyasan', 'shirahama'],
  울란바타르: ['ulaanbaatar', 'ulan bator'], 워싱턴: ['washington'], 자그레브: ['zagreb'], 자이푸르: ['jaipur', 'amber fort', 'hawa mahal'], 자카르타: ['jakarta'],
  잘츠부르크: ['salzburg', 'hallstatt'], 정주: ['zhengzhou', 'shaolin'], '체스키 부데요비치': ['ceske budejovice', 'budejovice'], 취리히: ['zurich'], 카우아이: ['kauai'],
  카이로: ['cairo', 'giza'], 카파도키아: ['cappadocia', 'goreme'], 칸쿤: ['cancun'], 코트다쥐르: ['cote d azur', 'nice', 'cannes', 'eze'], 코펜하겐: ['copenhagen', 'nyhavn'],
  콜롬보: ['colombo'], 쿠스코: ['cusco', 'cuzco', 'machu picchu'], 테를지: ['terelj'], 튀니스: ['tunis', 'sidi bou said'], 트빌리시: ['tbilisi'], 파리: ['paris', 'eiffel', 'louvre'],
  파타야: ['pattaya'], 푸저우: ['fuzhou'], 피사: ['pisa'], 하코네: ['hakone', 'owakudani'], 호놀룰루: ['honolulu', 'waikiki', 'diamond head'], 히로시마: ['hiroshima', 'miyajima', 'itsukushima'],
  샤먼: ['xiamen', 'gulangyu'], 오키나와: ['okinawa', 'naha', 'churaumi'], 광주: ['guangzhou', 'canton tower'], 홍콩: ['hong kong', 'victoria peak', 'tsim sha tsui', 'mong kok'],
  연길: ['yanji'], 장가계: ['zhangjiajie', 'tianmen'], 북경: ['beijing', 'forbidden city', 'tiananmen'], 상해: ['shanghai'], 오사카: ['osaka', 'dotonbori'], 도쿄: ['tokyo'],
  삿포로: ['sapporo'], 후쿠오카: ['fukuoka'], 다낭: ['da nang', 'danang'], 나트랑: ['nha trang'], 방콕: ['bangkok'], 치앙마이: ['chiang mai'], 밴쿠버: ['vancouver'],
  밴프: ['banff'], 캘거리: ['calgary'], 시드니: ['sydney'], 로마: ['rome', 'colosseum', 'vatican'], 프라하: ['prague', 'praha'], 하노이: ['hanoi'], 타이베이: ['taipei'],
  라스베이거스: ['las vegas'], 샌프란시스코: ['san francisco', 'golden gate'], 인터라켄: ['interlaken', 'jungfrau'], 루체른: ['lucerne', 'luzern'], 체르마트: ['zermatt', 'matterhorn'],
  베른: ['bern'], 탈린: ['tallinn'], 리가: ['riga'], 헬싱키: ['helsinki'], 이스탄불: ['istanbul'], 두바이: ['dubai', 'burj khalifa'], 아부다비: ['abu dhabi'],
}

const cityRowsByKey = new Map<string, { countryKey: string }[]>()
for (const c of PLACE_DICT_CITIES) {
  const arr = cityRowsByKey.get(c.cityKey)
  if (arr) arr.push({ countryKey: c.countryKey })
  else cityRowsByKey.set(c.cityKey, [{ countryKey: c.countryKey }])
}

const cleanCity = (city: string | null | undefined) => String(city ?? '').replace(/\(.*?\)/g, '').trim()

/** 카드 도시 이름 → 사전 도시 키들(이름 + 보충 별칭) */
export function cityKeysOfCardCity(city: string | null | undefined): string[] {
  const n = cleanCity(city)
  if (!n) return []
  const keys = new Set(PLACE_DICT_CITIES.filter((c) => c.label === n).map((c) => c.cityKey))
  const sup = PLACE_DICT_SUPPLEMENT_CITY_KEYS[n]
  if (sup) keys.add(sup)
  return [...keys]
}

/** 카드 도시가 속한 나라 이름 — 사전에서 나라가 하나로 정해질 때만(여러 나라 이름·사전에 없는 이름은 null) */
export function cardCityCountryLabel(city: string | null | undefined): string | null {
  const countries = new Set<string>()
  for (const k of cityKeysOfCardCity(city)) for (const r of cityRowsByKey.get(k) ?? []) countries.add(r.countryKey)
  const n = cleanCity(city)
  if (!countries.size && PLACE_DICT_SUPPLEMENT[n] && PLACE_DICT_COUNTRIES[PLACE_DICT_SUPPLEMENT[n]!]) countries.add(PLACE_DICT_SUPPLEMENT[n]!)
  if (countries.size !== 1) return null
  return PLACE_DICT_COUNTRIES[[...countries][0]!] ?? null
}

const norm = (k: string) => k.toLowerCase().replace(/[^a-z]/g, '')
const words = (s: string) => ' ' + s.toLowerCase().replace(/[^a-z]+/g, ' ').trim() + ' '
const ALL_CITY_KEYS = [...new Set(PLACE_DICT_CITIES.flatMap((c) => [norm(c.cityKey), norm(c.cityKey.split('-')[0] ?? '')]))].filter((k) => k.length >= 5)
const ALL_EN = [...new Set(Object.values(CARD_CITY_EN).flat().map(norm))].filter((k) => k.length >= 5)
const SOURCE_WORDS = /(pexels|pixabay|openverse|wikimedia|unsplash|photopool|primary|cover|main|manual|slot|detail|webp|jpe?g|png)/gi

/** 카드 도시의 영문 이름들(사전 키 + 영문명·별칭) */
function enNamesOf(city: string | null | undefined): string[] {
  const out = new Set<string>()
  for (const k of cityKeysOfCardCity(city)) { out.add(k.toLowerCase().replace(/-/g, ' ')); out.add((k.split('-')[0] ?? '').toLowerCase()) }
  for (const e of CARD_CITY_EN[cleanCity(city)] ?? []) out.add(e.toLowerCase())
  return [...out].filter(Boolean)
}

function textMatchesEn(text: string, names: readonly string[]): boolean {
  if (!text) return false
  const w = words(text)
  const latin = norm(text)
  return names.some((n) => {
    if (w.includes(' ' + n.replace(/[^a-z]+/g, ' ').trim() + ' ')) return true
    const nn = norm(n)
    return nn.length >= 6 && latin.includes(nn)
  })
}

const COUNTRY_LABELS = new Set(Object.values(PLACE_DICT_COUNTRIES))
const CITY_LABELS = new Set(PLACE_DICT_CITIES.map((c) => c.label))

/**
 * 사진이 카드 도시 사진인지(외부 요청 0). 저장 사진 파일 이름이 실제 사진 이름이라 먼저 본다.
 * ① 파일 이름 로마자 부분이 카드 도시(영문명·별칭·사전 키)를 말하고 다른 도시 이름은 없음 → 맞음.
 * ② 파일 이름 로마자 부분에 다른 도시 이름이 있으면(「Niagara … New York」「Sendai … Tokyo」) → 아님.
 * ③ 파일 이름에 도시가 없으면 저장된 장소 메타(일차 사진 imageKeyword·imageCityName·imagePlaceName)로 — 단 파일 이름 첫 한글 낱말이 다른 도시·다른 나라면(「짐바브웨_…」「푸저우_…」) 아님.
 * ④ 그것도 없으면 파일 이름 첫 한글 낱말(그 사진을 저장한 장소)이 카드 도시 이름일 때만.
 * 「홍콩_마카오_피크트램」은 첫 낱말이 홍콩이라 마카오 카드 사진이 아니다.
 */
export type PhotoPlaceVerdict = { ok: boolean; why: 'subject' | 'subjectLandmark' | 'noUrl' | 'contentMismatch' | 'otherCityPrefix' | 'otherCityName' | 'otherCityLandmark' | 'transitDay' | 'noisyQuery' | 'noPlaceEvidence' | 'sourceOtherPlace' | 'sourceNoPlace' | 'aiPhoto' }

/** 명소(영문) → 그 명소가 있는 도시 영문명. pexels-keyword POI 표의 「명소 + 도시」 값에서만(예: West Lake Hangzhou → west lake/hangzhou) */
const CITY_EN_NAMES = [...new Set([...Object.values(CARD_CITY_EN).flat().map((e) => e.toLowerCase()), ...PLACE_DICT_CITIES.map((c) => c.cityKey.toLowerCase().replace(/-/g, ' '))])].filter((n) => n.length >= 4).sort((a, b) => b.length - a.length)
const LANDMARKS: Array<{ ko: string; landmark: string; cityEn: string }> = (() => {
  const out: Array<{ ko: string; landmark: string; cityEn: string }> = []
  for (const [ko, en] of Object.entries(POI_KO_TO_EN)) {
    const lw = en.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
    const cityEn = CITY_EN_NAMES.find((n) => lw.endsWith(' ' + n))
    if (!cityEn) continue
    const landmark = lw.slice(0, -cityEn.length - 1).trim()
    if (landmark.replace(/ /g, '').length >= 6) out.push({ ko, landmark, cityEn })
  }
  return out
})()
const TRANSIT_META = /귀국|출국|공항|인천|김포|김해|도착|출발/
/** 검색어가 사진 장소가 아니라 상품 글(제목·안내·항공·호텔 문구)에서 온 이름 — 「외_13도시」「수하물_규정」「비즈니스_클래스」 */
const NOISY_QUERY = /외|도시|규정|안내|수속|절차|클래스|객실|호텔|담당자|소개|정보|읽어주세요|좌석|확보|항공|일정|프리미엄|옵션|인솔자|직항|예약|맛집|페스타|마라톤|호스트/
const SUP_KEYS: Record<string, string> = (PlaceDict as unknown as { PLACE_DICT_SUPPLEMENT_CITY_KEYS?: Record<string, string> }).PLACE_DICT_SUPPLEMENT_CITY_KEYS ?? {}
const OTHER_EN = [...new Set([...ALL_CITY_KEYS, ...ALL_EN, ...Object.values(SUP_KEYS).map(norm)])].filter((k) => k.length >= 5)
/** 나라 이름은 다른 도시가 아니다(다나라 상품이 받아 온 「프랑스_Colosseum_Rome」) — 나라이자 도시인 홍콩·마카오·싱가포르만 도시로 */
const CITY_STATE = new Set(['홍콩', '마카오', '싱가포르'])
const OTHER_KO = new Set([...CITY_STATE, ...[...CITY_LABELS, ...Object.keys(SUP_KEYS)].filter((k) => !COUNTRY_LABELS.has(k))])
/** 한글 도시 이름 → 영문 키(사전·보충) — 카드 도시의 다른 이름(니스 → 코트다쥐르)인지 볼 때 */
const KO_CITY_KEY = new Map<string, string>([...PLACE_DICT_CITIES.map((c) => [c.label, c.cityKey] as [string, string]), ...Object.entries(SUP_KEYS)])

/**
 * 사진이 카드 도시 사진인지(외부 요청 0). 원인(봉실장 12/12 21:43 눈 확인): 사진 저장 이름 「도시_명소_출처」의 첫 낱말은
 * 사진 장소가 아니라 그 사진을 받아 온 상품의 도시다(lib/photo-pool.ts savePhotoToPool → lib/webp-filename.ts:29-33
 * buildWebpFilename(cityName=상품 도시·목적지, attractionName=검색어)). 그래서 첫 낱말만 보고 맞다고 하면
 * 청도 상품이 받은 「청도_Qingdao_West_Lake」(항주 뇌봉탑)·방콕 상품이 받은 「방콕_파타야_…」(담넌사두억)이 통과했다.
 * 규칙: ① 첫 낱말은 증거가 아니다 — 다른 도시면 아님. ② 사진 이름 나머지(검색어)·메타에 다른 도시 이름·다른 도시 명소가 있으면 아님.
 * ③ 맞음은 검색어 부분이 카드 도시 이름·카드 도시 명소를 말할 때만. ④ 메타(일차 꼬리표 imageKeyword 등)도 상품 일정에서 붙인 꼬리표라 맞음의 증거로 쓰지 않고, 다른 도시·다른 명소를 말할 때 빼는 데만 쓴다(이름에 장소가 없는 「pkg-yb-0067_D1_pexels-…」 장가계 정자 사진).
 * ⑤ 눈으로 확인한 내용 불일치 사진(overseas-list-photo-content-mismatch)은 아님.
 */
/** AI 생성 사진 표시 — 사장님 기준 「AI·Gemini 사진 금지」. 파일 이름 · 저장 사진 출처 기록(PhotoPool source, 일차 imageSource.source·photographer, 대표 bgImageSource 등) · 외부 후보의 제목·꼬리표에서 같은 낱말을 본다 */
const AI_WORDS = /(gemini|imagen|dall-?e|midjourney|stable[ _-]?diffusion|generated|(?:^|[^a-z0-9])ai(?:[ _-]?(?:gen|generated|image|art|photo))?(?:[^a-z0-9]|$))/i
export function isAiMarkerText(v: unknown): boolean {
  return typeof v === 'string' && v.length > 0 && AI_WORDS.test(v)
}
/** 저장 사진 주소의 파일 이름에 AI 표시가 있는가(PhotoPool 의 Gemini 578장은 모두 이름에 Gemini 가 들어 있음) */
export function isAiPhotoUrl(url: string | null | undefined): boolean {
  if (!url) return false
  let file = String(url).split('?')[0]!.split('/').pop() ?? ''
  try { file = decodeURIComponent(file) } catch { /* 그대로 */ }
  return isAiMarkerText(file.replace(/\.[a-z0-9]+$/i, '').replace(/__[a-z0-9]+$/i, ''))
}

export function photoPlaceVerdict(url: string | null | undefined, city: string | null | undefined, meta?: string | null, source?: string | null): PhotoPlaceVerdict {
  const no0 = (why: PhotoPlaceVerdict['why']): PhotoPlaceVerdict => ({ ok: false, why })
  const v = photoPlaceVerdictByName(url, city, meta, source)
  if (!v.ok || !source) return v
  // ⑥ 원본 페이지 이름(사진 자체의 제목·꼬리표) — 저장 이름은 검색어일 뿐이라(오키나와 「Kokusai_Street」 = pixabay old-town-buildings-street-twilight, 프라하 골목),
  // 원본 페이지 이름이 있으면 그 이름이 카드 도시·그 도시 명소를 말해야 맞음. 다른 도시면 아님.
  const st = sourceTitleWords(source)
  if (!st) return v
  const t = sourceTitleVerdict(st, city)
  return t === 'ok' ? v : no0(t)
}

/** 사진 제목 글(원본 페이지 제목·꼬리표)이 카드 도시를 말하는지 — 'ok' · 다른 곳('sourceOtherPlace') · 장소 없음('sourceNoPlace'). 외부 사진 채우기 작업도 같은 기준 */
export function sourceTitleVerdict(st: string, city: string | null | undefined): 'ok' | 'sourceOtherPlace' | 'sourceNoPlace' {
  const names = enNamesOf(city)
  const own = new Set(names.map(norm))
  const isOwn = (k: string) => own.has(k) || [...own].some((o) => o.includes(k) || k.includes(o))
  const l = norm(st)
  const w = words(st)
  const lms = LANDMARKS.filter((m) => w.includes(' ' + m.landmark + ' '))
  if (OTHER_EN.some((k) => !isOwn(k) && l.includes(k)) || lms.some((m) => !isOwn(norm(m.cityEn)))) return 'sourceOtherPlace'
  if (textMatchesEn(st, names) || lms.some((m) => isOwn(norm(m.cityEn)))) return 'ok'
  return 'sourceNoPlace'
}

/** 원본 페이지 주소 → 사진 제목 낱말. pixabay.com/photos/<제목>-<id>/ · pexels.com/photo/<제목>-<id>/ · unsplash.com/photos/<제목>-<id> · commons.wikimedia.org/wiki/File:<파일 이름>. 그 밖·제목 없음은 '' */
export function sourceTitleWords(source: string | null | undefined): string {
  const u = String(source ?? '').trim()
  if (!u) return ''
  let m = /(?:pixabay\.com\/(?:[a-z]{2}\/)?(?:photos|illustrations|vectors)|pexels\.com\/(?:[a-z-]{2,5}\/)?photo|unsplash\.com\/photos)\/([^/?#]+)/i.exec(u)
  if (m) { const t = decodeURIComponent(m[1]!).replace(/-?[A-Za-z0-9]{0,3}\d{3,}$/, '').replace(/[-_]+/g, ' ').trim(); return /[a-z]{3,}/i.test(t) ? t : '' }
  m = /wikimedia\.org\/wiki\/File:([^?#]+)/i.exec(u)
  if (m) { let t = m[1]!; try { t = decodeURIComponent(t) } catch { /* 그대로 */ } return t.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() }
  return ''
}

function photoPlaceVerdictByName(url: string | null | undefined, city: string | null | undefined, meta?: string | null, _source?: string | null): PhotoPlaceVerdict {
  const no = (why: PhotoPlaceVerdict['why']): PhotoPlaceVerdict => ({ ok: false, why })
  if (!url) return no('noUrl')
  let file = String(url).split('?')[0]!.split('/').pop() ?? ''
  try { file = decodeURIComponent(file) } catch { /* 그대로 */ }
  if (PHOTO_CONTENT_MISMATCH.has(file)) return no('contentMismatch')
  if (isAiPhotoUrl(url)) return no('aiPhoto')
  const names = enNamesOf(city)
  const own = new Set(names.map(norm))
  const label = cleanCity(city)
  const labels = new Set(PLACE_DICT_CITIES.filter((c) => own.has(norm(c.cityKey))).map((c) => c.label))
  if (label) labels.add(label)
  const countryLabel = cardCityCountryLabel(city)
  const base = file.replace(/\.[a-z0-9]+$/i, '').replace(/__[a-z0-9]+$/i, '')
  const segs = base.split(/[_\s]+/).filter(Boolean)
  if (segs[0]) segs[0] = segs[0].replace(/^[0-9A-Za-z-]+-(?=[가-힣])/, '')
  const pool = /^[가-힣]/.test(segs[0] ?? '')
  const first = pool ? segs[0]! : ''
  const subjectSegs = (pool ? segs.slice(1) : segs).filter((t) => !new RegExp('^' + SOURCE_WORDS.source + '$', 'i').test(t) && !/^\d+$/.test(t))
  const subject = subjectSegs.join(' ')
  const isOwnCityName = (k: string) => own.has(k) || [...own].some((o) => o.includes(k) || k.includes(o))
  const otherLatinCity = (text: string) => { const l = norm(text); return OTHER_EN.some((k) => !isOwnCityName(k) && l.includes(k)) }
  const ownKo = (t: string) => CITY_STATE.has(t) ? labels.has(t) : labels.has(t) || t === countryLabel || (KO_CITY_KEY.has(t) && isOwnCityName(norm(KO_CITY_KEY.get(t)!)))
  const otherKoCity = (tokens: string[]) => tokens.some((t) => /^[가-힣]+$/.test(t) && OTHER_KO.has(t) && !ownKo(t))
  const landmarkHits = (text: string) => { const w = words(text); return LANDMARKS.filter((m) => w.includes(' ' + m.landmark + ' ') || (m.ko.length >= 3 && text.replace(/\s+/g, '').includes(m.ko.replace(/\s+/g, '')))) }
  const ownLandmark = (m: { cityEn: string }) => isOwnCityName(norm(m.cityEn))
  // ① 첫 낱말(받아 온 상품 도시)이 다른 도시
  // 홍콩처럼 나라이자 도시인 이름도 카드 도시·카드 나라가 아니면 다른 곳(「홍콩_마카오_피크트램」 → 마카오 카드 아님)
  // 검색어의 로마자 부분(실제 검색어)이 카드 도시를 직접 말하는지 — 「센다이_Hakodate」「이스탄불_Cappadocia」는 하코다테·카파도키아 사진
  const latinSubject = subjectSegs.filter((t) => /^[A-Za-z][A-Za-z.'-]*$/.test(t)).join(' ')
  const latinSaysCity = !!latinSubject && textMatchesEn(latinSubject, names)
  if (first && OTHER_KO.has(first) && !ownKo(first) && !latinSaysCity) return no('otherCityPrefix')
  // ② 검색어·메타에 다른 도시 / 다른 도시 명소
  if (otherLatinCity(subject) || (otherKoCity(subjectSegs) && !latinSaysCity)) return no('otherCityName')
  const metaUse = meta && !TRANSIT_META.test(meta) ? meta : null
  if (metaUse && (otherLatinCity(metaUse) || otherKoCity(metaUse.split(/[\s,·/_-]+/)))) return no('otherCityName')
  const lm = [...landmarkHits(subject), ...(metaUse ? landmarkHits(metaUse) : [])]
  if (lm.some((m) => !ownLandmark(m))) return no('otherCityLandmark')
  // ③' 검색어가 상품 글에서 온 이름이면 한글 도시 낱말은 증거가 아니고, 로마자 부분이 카드 도시 + 다른 장소 낱말까지 말해야 함
  if (NOISY_QUERY.test(subject)) {
    const latinSegs = subjectSegs.filter((t) => /^[A-Za-z][A-Za-z.'-]*$/.test(t))
    const latin = latinSegs.join(' ')
    const ownWords = new Set(names.flatMap((n) => n.split(/\s+/)))
    const extra = latinSegs.filter((t) => !ownWords.has(t.toLowerCase()) && t.length >= 3)
    if (latin && textMatchesEn(latin, names) && extra.length) return { ok: true, why: 'subject' }
    if (lm.some(ownLandmark) && latin) return { ok: true, why: 'subjectLandmark' }
    return no('noisyQuery')
  }
  // ③ 검색어가 카드 도시를 말함
  if (textMatchesEn(subject, names) || subjectSegs.some((t) => labels.has(t))) return { ok: true, why: 'subject' }
  if (lm.some(ownLandmark)) return { ok: true, why: 'subjectLandmark' }
  // ④ 이름에 장소가 없는 사진만 메타로
  if (meta && TRANSIT_META.test(meta)) return no('transitDay')
  return no('noPlaceEvidence')
}

export function photoMatchesCardCity(url: string | null | undefined, city: string | null | undefined, meta?: string | null, source?: string | null): boolean {
  return photoPlaceVerdict(url, city, meta, source).ok
}

/** 사진 내용 지문(dHash 16진 16자리) 두 개가 거의 같은 사진인지(해밍 거리 ≤ 6) */
export function sameImageHash(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i += 4) {
    let x = parseInt(a.slice(i, i + 4), 16) ^ parseInt(b.slice(i, i + 4), 16)
    while (x) { d += x & 1; x >>= 1 }
  }
  return d <= 6
}

/** 카드 아래 작은 글씨 — 박을 아는 카드는 없음(라벨이 이미 도시+박일), 박을 모르는 카드는 「도시 N일」 */
export function cardSubtitleOf(cityName: string | null, lengthLabel: string, tripDays: number | null): string | null {
  if (lengthLabel || !cityName || tripDays == null) return null
  return cityName + ' ' + tripDays + '일'
}

export type OverseasListCardCheckCard = { label: string; city: string | null; title: string | null; coverUrl: string | null; coverMeta?: string | null; coverSource?: string | null; coverHash?: string | null }
export type OverseasListCardCheckBlock = { country: string; cards: readonly OverseasListCardCheckCard[] }

/**
 * 전체 검사·CI 검사 항목(목표 0): 작은 글씨 ≠ 카드 도시, 카드 도시 ∉ 블록 나라, 대표사진 장소 ≠ 카드 도시, 같은 사진(주소·내용 지문) 두 카드.
 * 사진 없는 카드(맞는 사진 없음)는 noPhoto 목록으로 따로 센다.
 */
export function auditOverseasListCards(blocks: readonly OverseasListCardCheckBlock[]) {
  const subtitleNotCity: { country: string; label: string; subtitle: string }[] = []
  const cityNotInBlock: { country: string; label: string; cityCountry: string }[] = []
  const photoNotCity: { country: string; label: string; coverUrl: string; why: PhotoPlaceVerdict['why'] }[] = []
  const duplicatePhoto: { country: string; label: string; sameAs: string }[] = []
  const noPhoto: { country: string; label: string; city: string | null }[] = []
  const seen: { url: string; hash: string | null; label: string }[] = []
  for (const b of blocks) {
    for (const c of b.cards) {
      if (c.title && c.city && !c.title.startsWith(c.city)) subtitleNotCity.push({ country: b.country, label: c.label, subtitle: c.title })
      const cc = cardCityCountryLabel(c.city)
      if (c.city && cc && cc !== b.country && c.city !== b.country) cityNotInBlock.push({ country: b.country, label: c.label, cityCountry: cc })
      if (c.city && c.coverUrl) {
        const v = photoPlaceVerdict(c.coverUrl, c.city, c.coverMeta, c.coverSource)
        if (!v.ok) photoNotCity.push({ country: b.country, label: c.label, coverUrl: c.coverUrl, why: v.why })
      }
      if (c.coverUrl) {
        const dup = seen.find((s) => s.url === c.coverUrl || sameImageHash(s.hash, c.coverHash))
        if (dup) duplicatePhoto.push({ country: b.country, label: c.label, sameAs: dup.label })
        seen.push({ url: c.coverUrl, hash: c.coverHash ?? null, label: b.country + ' ' + c.label })
      } else noPhoto.push({ country: b.country, label: c.label, city: c.city })
    }
  }
  return { subtitleNotCity, cityNotInBlock, photoNotCity, duplicatePhoto, noPhoto }
}
