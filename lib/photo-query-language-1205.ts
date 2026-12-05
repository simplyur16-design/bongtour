/**
 * 사진 검색어 언어 규칙 (사장님 2026-12-05 13:45, 봉실장 전달):
 * 「봉투어 대기열에있는 사진가져오기 한글로하면 받을수있는것 없다. 영어와 현지(원어)로 찾아서 넣어야하는것이다.」
 * - 외부 사진 API(Pixabay·Openverse)로 나가는 검색어에 한글이 있으면 보내지 않는다(query_hangul_blocked).
 * - 현지어 검색어는 Pixabay 공식 문서의 lang 값으로만 보낸다.
 *   https://pixabay.com/api/docs/ (2026-12-05 15:12 KST 확인) lang: "Language code of the language to be searched in.
 *   Accepted values: cs, da, de, en, es, fr, id, it, hu, nl, no, pl, pt, ro, sk, fi, sv, tr, vi, th, bg, ru, el, ja, ko, zh  Default: "en""
 *   ko 는 목록에 있지만 한글 검색어를 보내지 않으므로 쓰지 않는다.
 * 이 파일은 순수 함수만 둔다(네트워크·DB 없음).
 * REGRESSION-FREEZE[photo-query-en-native-1205]: 한글 검색어 전송 0, 현지어는 Pixabay 문서 lang 만 — manifest
 */

/** 한글 음절·자모(호환 자모 포함). */
export const HANGUL_RE = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/u

export function queryHasHangul(q: string | null | undefined): boolean {
  return HANGUL_RE.test(String(q ?? ''))
}

/** Pixabay 문서 lang 허용값(ko 제외 — 한글 검색어는 보내지 않는다). */
export const PIXABAY_SEARCH_LANGS: ReadonlySet<string> = new Set([
  'cs', 'da', 'de', 'en', 'es', 'fr', 'id', 'it', 'hu', 'nl', 'no', 'pl', 'pt', 'ro', 'sk', 'fi', 'sv', 'tr', 'vi', 'th', 'bg', 'ru', 'el', 'ja', 'zh',
])

export function normalizePixabayLang(lang: string | null | undefined): string | null {
  const l = String(lang ?? '').trim().toLowerCase()
  return l && PIXABAY_SEARCH_LANGS.has(l) ? l : null
}

/**
 * 상품 나라(한글 상품 칸 country·destination) → 그 나라 현지어(Pixabay lang 허용값만).
 * 여러 공용어(스위스·벨기에 등)나 Pixabay 미지원 언어(크로아티아어·아랍어·말레이어 등)는 넣지 않는다 — 영어만 검색한다.
 */
const COUNTRY_NATIVE_LANG: ReadonlyArray<{ re: RegExp; lang: string }> = [
  { re: /일본|japan/i, lang: 'ja' },
  { re: /중국|china|대만|타이완|taiwan|홍콩|hong\s*kong|마카오|macau|macao/i, lang: 'zh' },
  { re: /베트남|vietnam/i, lang: 'vi' },
  { re: /태국|thailand/i, lang: 'th' },
  { re: /이탈리아|italy/i, lang: 'it' },
  { re: /스페인|spain|멕시코|mexico|페루|peru|아르헨티나|argentina|칠레|chile|볼리비아|bolivia|우루과이|uruguay|콜롬비아|colombia|쿠바|cuba/i, lang: 'es' },
  { re: /프랑스|france/i, lang: 'fr' },
  { re: /독일|germany|오스트리아|austria/i, lang: 'de' },
  { re: /체코|czech/i, lang: 'cs' },
  { re: /포르투갈|portugal|브라질|brazil/i, lang: 'pt' },
  { re: /튀르키예|터키|turkey|turkiye/i, lang: 'tr' },
  { re: /그리스|greece/i, lang: 'el' },
  { re: /인도네시아|indonesia/i, lang: 'id' },
  { re: /헝가리|hungary/i, lang: 'hu' },
  { re: /폴란드|poland/i, lang: 'pl' },
  { re: /네덜란드|netherlands/i, lang: 'nl' },
  { re: /노르웨이|norway/i, lang: 'no' },
  { re: /스웨덴|sweden/i, lang: 'sv' },
  { re: /핀란드|finland/i, lang: 'fi' },
  { re: /덴마크|denmark/i, lang: 'da' },
  { re: /루마니아|romania/i, lang: 'ro' },
  { re: /슬로바키아|slovakia/i, lang: 'sk' },
  { re: /불가리아|bulgaria/i, lang: 'bg' },
  { re: /러시아|russia/i, lang: 'ru' },
]

/** 상품 목적지·나라 글에서 현지어 하나(여러 나라가 섞이면 null — 추측하지 않는다). */
export function nativeLangForDestination(destinationText: string | null | undefined): string | null {
  const t = String(destinationText ?? '')
  const hits = new Set(COUNTRY_NATIVE_LANG.filter((r) => r.re.test(t)).map((r) => r.lang))
  return hits.size === 1 ? [...hits][0]! : null
}

const KANA_RE = /[\u3040-\u30ff\u31f0-\u31ff]/u
const HAN_RE = /[\u3400-\u9fff]/u
const THAI_RE = /[\u0e00-\u0e7f]/u

/**
 * 현지어 표기 한 개의 lang. 문자로 정해지는 것(가나=ja, 태국 문자=th)은 문자로, 한자만 있으면 목적지 나라가 일본이면 ja 아니면 zh.
 * 라틴 문자 현지어(베트남어·이탈리아어 등)는 자료에 적힌 lang 을 그대로 쓴다(entryLang).
 */
export function pixabayLangForNativeText(text: string, destinationText: string | null | undefined, entryLang?: string | null): string | null {
  const s = String(text ?? '')
  if (!s.trim() || queryHasHangul(s)) return null
  if (KANA_RE.test(s)) return 'ja'
  if (THAI_RE.test(s)) return 'th'
  if (HAN_RE.test(s)) {
    const dest = nativeLangForDestination(destinationText)
    if (entryLang === 'ja' || dest === 'ja') return 'ja'
    return 'zh'
  }
  return normalizePixabayLang(entryLang ?? null)
}
