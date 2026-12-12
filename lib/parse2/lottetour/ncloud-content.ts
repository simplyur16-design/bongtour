/**
 * 롯데관광 저장 원문(NCloud lottetour/<code>/*.json) → 핵심 포인트·선택관광(이름·통화·금액) — fix-all-1212 공통 경로.
 * 네트워크 0. 원문 글자 그대로만 쓴다(추정·LLM·환율 0).
 *  - 핵심 포인트: basicAjaxHtml '<!-- 핵심 POINT -->' 블록의 dd#core_point_*(bnfExpl·mealExpl·trafficExpl·insExpl·etcExpl), 앞 dt 글자(관광·식사·숙박…)를 머리로.
 *  - 선택관광: spotListAjaxHtml '<!-- 선택관광 -->' ~ '<!-- //travel_info_cont : 선택관광 -->' 블록 글자에서
 *    '<이름> 선택관광 상세 … 1인요금 <금액> <통화> …' 항목. 금액·통화가 둘 다 적힌 것만 금액으로 넣는다.
 * REGRESSION-FREEZE[lottetour-ncloud-content-1212]: manifest
 */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export function lottetourHtmlText(h: string): string {
  return h
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(p|li|div|dd|dt|tr)>/giu, '\n')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/gu, "'")
    .replace(/[ \t]+/gu, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
}

/** 핵심 POINT 블록 → '[관광]\n…\n[식사]\n…' (원문 글자 그대로). 없으면 null */
export function lottetourKeyPointsFromBasicHtml(basicAjaxHtml: string | null | undefined): string | null {
  const b = typeof basicAjaxHtml === 'string' ? basicAjaxHtml : ''
  const i = b.indexOf('<!-- 핵심 POINT -->')
  if (i < 0) return null
  const e = b.indexOf('<!--', i + 10)
  const block = b.slice(i, e > i ? e : undefined)
  const out: string[] = []
  const re = /<dt>((?:(?!<dt>)[\s\S])*?)<\/dt>\s*<dd\s+id="core_point_[A-Za-z]+"\s*>([\s\S]*?)<\/dd>/gu
  for (const m of block.matchAll(re)) {
    const label = lottetourHtmlText(m[1]).replace(/\n/gu, ' ').trim()
    const text = lottetourHtmlText(m[2])
    if (!text) continue
    out.push(label ? '[' + label + ']\n' + text : text)
  }
  return out.length ? out.join('\n') : null
}

export type LottetourOptionalTour = { name: string; adultPrice: number | null; currency: string | null; priceText: string | null }

const CUR = '(EUR|USD|JPY|CNY|GBP|CHF|AUD|NZD|CAD|HKD|SGD|THB|VND|TWD|PHP|MYR|IDR|CZK|HUF|TRY|AED|원|KRW|유로|달러|엔|\\$|€|¥)'
const CUR_NORM: Record<string, string> = { '원': 'KRW', '유로': 'EUR', '달러': 'USD', '엔': 'JPY', '€': 'EUR', '¥': 'JPY' }

/** 선택관광 블록 글자 → 항목. 항목은 '<이름> 선택관광 상세 … 1인요금 … 상세보기' 모양. 표시가 없으면 [] (NO옵션 상품은 안내문만 있다) */
export function lottetourOptionalToursFromText(text: string): LottetourOptionalTour[] {
  const out: LottetourOptionalTour[] = []
  for (const chunk of text.split(/상세보기/u)) {
    const mk = /선택관광\s*상세/u.exec(chunk)
    if (!mk) continue
    const before = chunk.slice(0, mk.index).split('\n').map((l) => l.trim()).filter(Boolean)
    const name = (before.pop() ?? '').replace(/\s+/gu, ' ').trim()
    const body = chunk.slice(mk.index + mk[0].length).replace(/\s+/gu, ' ')
    const pm = new RegExp('1\\s*인\\s*요금\\s*:?\\s*' + CUR + '?\\s*([\\d,]+(?:\\.\\d+)?)\\s*' + CUR + '?', 'u').exec(body)
    let adultPrice: number | null = null, currency: string | null = null, priceText: string | null = null
    if (pm) {
      const cur = pm[3] ?? pm[1] ?? null
      const n = Number(pm[2].replace(/,/gu, ''))
      if (cur && Number.isFinite(n) && n > 0) {
        adultPrice = n
        currency = cur === '$' ? null : CUR_NORM[cur] ?? cur
        priceText = pm[0].trim()
      }
    }
    if (name && name.length <= 80) out.push({ name, adultPrice, currency, priceText })
  }
  return out
}

export function lottetourOptionalBlockText(spotListAjaxHtml: string | null | undefined): string | null {
  const s = typeof spotListAjaxHtml === 'string' ? spotListAjaxHtml : ''
  const i = s.indexOf('<!-- 선택관광 -->')
  if (i < 0) return null
  const e = s.indexOf('<!-- //travel_info_cont : 선택관광 -->', i)
  return lottetourHtmlText(s.slice(i, e > i ? e : undefined))
}

export function lottetourNcloudContent(json: unknown): { keyPoints: string | null; optionalTours: LottetourOptionalTour[] } {
  if (!isObj(json)) return { keyPoints: null, optionalTours: [] }
  const keyPoints = lottetourKeyPointsFromBasicHtml(json.basicAjaxHtml as string)
  const block = lottetourOptionalBlockText(json.spotListAjaxHtml as string)
  return { keyPoints, optionalTours: block ? lottetourOptionalToursFromText(block) : [] }
}
