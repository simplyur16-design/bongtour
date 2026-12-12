/**
 * 지리 매칭용 haystack — 목적지 필드 우선, 한 글자 국명(괌 등) 경계 매칭.
 */

/** 트리·마스터에 정의된 1글자 국가·지역 표기 (leaf 매칭 min length 예외) */
export const SINGLE_CHAR_GEO_TERMS = new Set(['괌', '몰', '몽'])

/** 일정 본문에서 도시명 뒤에 붙는 조사·어미 — `샌프란시스코의` 등이 매칭되도록 */
/** `관광` 제외 — 「아일랜드관광」(섬 관광)이 EU 아일랜드로 잡히지 않게. REGRESSION-FREEZE[saipan-island-tour-geo-priority] */
/** REGRESSION-FREEZE[mega-menu-compound-geo-haystack]: 영국일주·유후인료칸 등 상품접미 — manifest */
const KOREAN_GEO_TERM_PARTICLE_SUFFIX =
  '(?:의|에|에서|으로|로|와|과|이|가|을|를|도|만|부터|까지|입성|출발|도착|경유|일주|완전일주|온천|료칸|호텔|여행|투어|패키지|크루즈|직항|왕복|자유여행)?'

/** REGRESSION-FREEZE[ingest-region-guard-1204]: strictGlue 허용 꼬리(멕시코시티 등). 「그리스도」「카이로우안」「아테네오」「러시아워」는 불허 */
const STRICT_GEO_TAIL = '(?:시티|국제공항|공항|항|주|섬)'

export function buildMultiCountryDetectionHaystack(opts: {
  title: string
  primaryDestination: string | null
  destinationRaw: string | null
  scheduleHaystack?: string | null
}): string {
  const title = opts.title.trim()
  const pd = (opts.primaryDestination ?? '').trim()
  const dr = (opts.destinationRaw ?? '').trim()
  const sched = (opts.scheduleHaystack ?? '').trim()
  return [pd, dr, sched, title].filter(Boolean).join('\n')
}

function irelandIslandBleedBlocks(haystack: string): boolean {
  const h = haystack
  if (/ireland|dublin|더블린|아일랜드\s*공화국/i.test(h)) return false
  // 앞에 한글 지명이 붙은 「○○ 아일랜드」는 섬 표기
  if (/[\uac00-\ud7a3]{2,}\s*아일랜드/.test(h)) return true
  return false
}

export type TermAppearsOptions = {
  /**
   * REGRESSION-FREEZE[ingest-region-guard-1204]: 국가 판정용 엄격 모드 — 붙여쓰기(glue 접미·접두) 매칭 금지.
   * 「카이로우안」→카이로, 「그리스도 교회」→그리스, 「엘 아테네오」→아테네 같은 남의 단어 속 오매칭을 막는다.
   * 허브 섹션·메뉴 판정은 기본값(false) 그대로 — 유후인노모리·쏙쏙도쿄 등 상호 붙여쓰기 유지.
   */
  strictGlue?: boolean
}

/** 한글·라틴 토큰이 haystack에 독립적으로 등장하는지 (부분 문자열 오매칭 완화) */
export function termAppearsInHaystack(term: string, haystack: string, opts?: TermAppearsOptions): boolean {
  const t = term.trim()
  const h = haystack.trim()
  if (!t || !h) return false
  let low = h.toLowerCase()
  const tl = t.toLowerCase()
  // strictGlue: 「그리스도(교·교회·교인)」의 「도」는 조사가 아니다 — 그리스(국가)로 읽지 않는다
  if (opts?.strictGlue && tl === '그리스') low = low.replace(/그리스도/g, ' ')
  if (/[\uac00-\ud7a3]/.test(tl)) {
    if (SINGLE_CHAR_GEO_TERMS.has(t)) {
      const re = new RegExp(`(^|[^\\uac00-\\ud7a3])${escapeRegExp(tl)}([^\\uac00-\\ud7a3]|$)`)
      return re.test(low)
    }
    const re = new RegExp(
      `(^|[^\\uac00-\\ud7a3])${escapeRegExp(tl)}${KOREAN_GEO_TERM_PARTICLE_SUFFIX}([^\\uac00-\\ud7a3]|$)`,
    )
    let hit = re.test(low)
    // REGRESSION-FREEZE[mega-menu-compound-geo-haystack]: 「유후인노모리」「유후인카이카테이」지명+상호 붙여쓰기 — manifest
    // REGRESSION-FREEZE[mega-menu-misc6-geo]: 「쏙쏙도쿄」등 접두 붙여쓰기 — manifest
    // 접미 glue: 3글자+ / 접두 glue: 2글자+(나라·카이 등 일상어 제외)
    const hangulLen = [...t].length
    // strictGlue 에서도 허용하는 지명 꼬리: 「멕시코시티」「시드니항」「뉴욕주」「제주섬」 등 — 라벨 뒤 한글이 이 꼬리뿐일 때만
    if (!hit && opts?.strictGlue && hangulLen >= 3) {
      const tailRe = new RegExp(
        `(^|[^\\uac00-\\ud7a3])${escapeRegExp(tl)}${STRICT_GEO_TAIL}${KOREAN_GEO_TERM_PARTICLE_SUFFIX}([^\\uac00-\\ud7a3]|$)`,
      )
      hit = tailRe.test(low)
    }
    if (!hit && !opts?.strictGlue && hangulLen >= 3 && tl !== '아일랜드') {
      const glueSuffixRe = new RegExp(
        `(^|[^\\uac00-\\ud7a3])${escapeRegExp(tl)}[\\uac00-\\ud7a3]{1,12}([^\\uac00-\\ud7a3]|$)`,
      )
      hit = glueSuffixRe.test(low)
    }
    if (
      !hit &&
      !opts?.strictGlue &&
      hangulLen >= 2 &&
      tl !== '아일랜드' &&
      tl !== '나라' &&
      tl !== '카이' &&
      tl !== '고베' &&
      // 지역분류 12/04: 「비즈니스」→니스(프랑스), 「사막사파리」→파리 — 접두 붙여쓰기로 남의 단어 속에서 맞던 오분류
      tl !== '니스' &&
      tl !== '파리' &&
      // 12/12 규칙 3: 「썬라이즈」「사이즈」→이즈(시즈오카 · 이즈) — 태국 골프 상품(한진 mgdr02 「차층사오 썬라이즈」)이 일본 칸에 들던 원인
      tl !== '이즈'
    ) {
      const gluePrefixRe = new RegExp(
        `(^|[^\\uac00-\\ud7a3])[\\uac00-\\ud7a3]{2,12}${escapeRegExp(tl)}([^\\uac00-\\ud7a3]|$)`,
      )
      hit = gluePrefixRe.test(low)
    }
    if (!hit) return false
    // REGRESSION-FREEZE[saipan-island-tour-geo-priority]: 「지명+아일랜드」(섬) ≠ EU 아일랜드 — manifest
    // 그랜빌 아일랜드·야스 아일랜드·보홀 아일랜드 파티 등. 더블린/Ireland/공화국·국가목록 문맥만 허용.
    if (tl === '아일랜드' && irelandIslandBleedBlocks(h)) return false
    return true
  }
  if (/^[a-z0-9]+$/i.test(tl) && tl.length <= 4) {
    const re = new RegExp(`\\b${escapeRegExp(tl)}\\b`, 'i')
    return re.test(h)
  }
  return low.includes(tl)
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
