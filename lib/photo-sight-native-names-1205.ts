/**
 * 명소 영문·현지어·한글 표기 자료 — 위키데이터(Wikidata) 항목 표기만 옮겼다(추측 번역 없음, R03-23).
 * 근거: 각 항목 qid → https://www.wikidata.org/wiki/<qid> 의 labels(en·ko·현지어). 2026-12-05 15:2x~15:4x KST wbsearchentities·wbgetentities 로 확인.
 * 넣은 기준: (1) 등록대기 상품 일정의 한글 이름이 그 항목의 한국어 라벨·별칭과 같음(ko 칸), 또는 사전 영문 명소명이 영어 라벨·별칭과 같음,
 *            (2) 항목 나라(P17)가 상품 나라와 맞음, (3) 도시·행정구역·영화·회사 등은 뺌, (4) 사람이 한 번 더 보고 틀린 항목(경주장·역 등)을 뺌.
 * 현지어(native)는 나라(P17)의 공용어 라벨이고 lang 은 Pixabay 문서 lang 값이다. Pixabay 미지원 언어(크로아티아어·슬로베니아어 등)는 native 없음.
 * 근거 원본: 작업 기록 /workspace/live/photo-query-1205/wikidata/ (lookup*.jsonl, table-*.json).
 * REGRESSION-FREEZE[photo-query-en-native-1205]: 근거(QID) 없는 표기를 넣지 않는다 — manifest
 */
export type SourcedSightName = { qid: string; en: string; ko: readonly string[]; native: string | null; lang: string | null }

export const SOURCED_SIGHT_NAMES_1205: readonly SourcedSightName[] = [
  { qid: 'Q11609171', en: "American Village", ko: [], native: "美浜タウンリゾート・アメリカンビレッジ", lang: "ja" },
  { qid: 'Q4848477', en: "Bailong Elevator", ko: [], native: "百龙天梯", lang: "zh" },
  { qid: 'Q204871', en: "Charles Bridge", ko: [], native: "Karlův most", lang: "cs" },
  { qid: 'Q540794', en: "Chiang Kai-shek Memorial Hall", ko: [], native: "中正紀念堂", lang: "zh" },
  { qid: 'Q1445750', en: "Churaumi Aquarium", ko: [], native: "沖縄美ら海水族館", lang: "ja" },
  { qid: 'Q10285', en: "Colosseum", ko: [], native: "Colosseo", lang: "it" },
  { qid: 'Q10800905', en: "Da Nang Cathedral", ko: [], native: "Nhà thờ chính tòa Đà Nẵng", lang: "vi" },
  { qid: 'Q10825643', en: "Datanla falls", ko: ["다딴라 폭포"], native: "Thác Datanla", lang: "vi" },
  { qid: 'Q5305270', en: "Dragon Bridge", ko: [], native: "Cầu Rồng", lang: "vi" },
  { qid: 'Q143650', en: "Drake Passage", ko: ["드레이크 해협"], native: "Mar de Hoces", lang: "es" },
  { qid: 'Q847033', en: "Fukuoka Tower", ko: ["후쿠오카 타워"], native: "福岡タワー", lang: "ja" },
  { qid: 'Q1306549', en: "Genoa Cathedral", ko: ["제노바 대성당"], native: "cattedrale di San Lorenzo", lang: "it" },
  { qid: 'Q1047061', en: "Giant Wild Goose Pagoda", ko: [], native: "大雁塔", lang: "zh" },
  { qid: 'Q55954790', en: "Golden Bridge", ko: [], native: "Cầu Vàng", lang: "vi" },
  { qid: 'Q118841', en: "Grand Canyon", ko: ["그랜드 캐년", "그랜드 캐니언"], native: null, lang: null },
  { qid: 'Q5965459', en: "Hoi An Ancient Town", ko: [], native: "Phố cổ Hội An", lang: "vi" },
  { qid: 'Q15935866', en: "Hongkeng Tulou Cluster", ko: [], native: "洪坑土楼群", lang: "zh" },
  { qid: 'Q36034', en: "Huangshan", ko: [], native: "黄山", lang: "zh" },
  { qid: 'Q1091054', en: "Japanese Covered Bridge", ko: [], native: "Chùa Cầu", lang: "vi" },
  { qid: 'Q221716', en: "Kiyomizu-dera", ko: [], native: "清水寺", lang: "ja" },
  { qid: 'Q4616917', en: "Kokusai Street", ko: [], native: "国際通り", lang: "ja" },
  { qid: 'Q613355', en: "Kumamoto Castle", ko: ["구마모토성"], native: "熊本城", lang: "ja" },
  { qid: 'Q10748461', en: "Linh Phuoc Temple", ko: ["린프억 사원"], native: "Chùa Linh Phước", lang: "vi" },
  { qid: 'Q18277260', en: "Linh Ung Pagoda", ko: [], native: "Chùa Linh Ứng", lang: "vi" },
  { qid: 'Q981357', en: "Matsuyama Castle", ko: [], native: "松山城", lang: "ja" },
  { qid: 'Q98740412', en: "Miudahama Beach", ko: ["미우다 해수욕장"], native: "三宇田浜海水浴場", lang: "ja" },
  { qid: 'Q651388', en: "Mont Saint Michel abbey", ko: [], native: "abbaye du Mont-Saint-Michel", lang: "fr" },
  { qid: 'Q10796763', en: "My Khe Beach", ko: [], native: "Mỹ Khê", lang: "vi" },
  { qid: 'Q540668', en: "National Palace Museum Taipei", ko: [], native: "国立故宫博物院", lang: "zh" },
  { qid: 'Q11446709', en: "Nyoirin-ji Temple (Ogori)", ko: ["뇨이린지"], native: "如意輪寺", lang: "ja" },
  { qid: 'Q3107971', en: "Odori Park", ko: [], native: "大通公園", lang: "ja" },
  { qid: 'Q1186292', en: "One Pillar Pagoda", ko: [], native: "Chùa Một Cột", lang: "vi" },
  { qid: 'Q321242', en: "Osaka Castle", ko: [], native: "大坂城", lang: "ja" },
  { qid: 'Q10959355', en: "Otaru Canal", ko: [], native: "小樽運河", lang: "ja" },
  { qid: 'Q48765500', en: "Otaru Music Box Museum", ko: [], native: "小樽オルゴール堂", lang: "ja" },
  { qid: 'Q1411612', en: "piazza De Ferrari", ko: ["페라리 광장"], native: null, lang: null },
  { qid: 'Q15903', en: "Postojna Cave", ko: ["포스토이나 동굴"], native: null, lang: null },
  { qid: 'Q193369', en: "Prague Castle", ko: [], native: "Pražský hrad", lang: "cs" },
  { qid: 'Q7306648', en: "Reed Flute Cave", ko: [], native: "芦笛岩", lang: "zh" },
  { qid: 'Q1140619', en: "Sapporo Clock Tower", ko: [], native: "札幌市時計台", lang: "ja" },
  { qid: 'Q231606', en: "Seville Cathedral", ko: [], native: "Catedral de Santa María de la Sede de Sevilla", lang: "es" },
  { qid: 'Q56963453', en: "Shiroi Koibito Park", ko: [], native: "白い恋人パーク", lang: "ja" },
  { qid: 'Q907052', en: "Shuri Castle", ko: [], native: "首里城", lang: "ja" },
  { qid: 'Q47672', en: "Terracotta Army", ko: [], native: "秦始皇兵马俑", lang: "zh" },
  { qid: 'Q183536', en: "Tokyo Tower", ko: [], native: "東京タワー", lang: "ja" },
  { qid: 'Q780905', en: "Tottori Sand Dunes", ko: [], native: "鳥取砂丘", lang: "ja" },
  { qid: 'Q931733', en: "Walls of Dubrovnik", ko: ["두브로브니크 성벽"], native: null, lang: null },
  { qid: 'Q11264855', en: "Yufuin Onsen", ko: [], native: "由布院温泉", lang: "ja" },
  { qid: 'Q27925184', en: "Zhangjiajie Grand Canyon Glass Bridge", ko: [], native: "云天渡", lang: "zh" },
  { qid: 'Q3895620', en: "Zhangjiajie National Forest Park", ko: [], native: "张家界国家森林公园", lang: "zh" },
]

function fold(v: string): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** 영문 명소명(사전 표기, 뒤에 도시가 붙을 수 있음)에 맞는 자료 항목. 두 낱말 이상 영어 라벨이 앞부분과 같을 때만. */
export function sourcedSightByEnglish(sight: string): SourcedSightName | null {
  const f = fold(sight)
  if (!f) return null
  for (const e of SOURCED_SIGHT_NAMES_1205) {
    const ef = fold(e.en)
    if (!ef) continue
    if (f === ef) return e
    if (ef.split(' ').length >= 2 && f.startsWith(`${ef} `)) return e
  }
  return null
}

/** 별칭 그룹(소문자 영문, 현지어, 한글) — photo-autofill-sight SIGHT_ALIAS_GROUPS 에 더한다. */
export function sourcedSightAliasGroups(): string[][] {
  return SOURCED_SIGHT_NAMES_1205.map((e) => [e.en.toLowerCase(), ...(e.native ? [e.native] : []), ...e.ko].filter((x, i, a) => x && a.indexOf(x) === i))
}

/** 이미 있는 그룹에 같은 영문명이 있으면 그 그룹에 붙이고, 없으면 새 그룹으로 더한다. */
export function mergeSourcedAliasGroups(base: ReadonlyArray<readonly string[]>, extra: string[][]): ReadonlyArray<readonly string[]> {
  const out: string[][] = base.map((g) => [...g])
  for (const g of extra) {
    const head = fold(g[0] ?? '')
    const hit = head ? out.find((b) => b.some((m) => fold(m) === head)) : undefined
    if (hit) {
      for (const m of g) if (!hit.includes(m)) hit.push(m)
    } else out.push([...g])
  }
  return out
}
