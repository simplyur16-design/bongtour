/**
 * 하나투어 선택관광 금액을 설명 글(chcStsngCont·카드 본문)에서 읽는다.
 * API 금액 칸(adtAmt·chdAmt·currCd)이 0·빈칸인데 설명 글에 '성인/아동 USD50' 같은 명시가 있을 때만 쓴다.
 * 통화 기호·통화 코드가 숫자 바로 옆에 있는 경우만 읽고, 그 밖의 자유 서식은 읽지 않는다(추정 금지).
 */
export type HanatourOptionPriceFromText = {
  currency: string
  adultPrice: number
  childPrice: number
  /** 글에서 읽은 부분(대조용) */
  matched: string
}

const CUR = '(USD|CAD|EUR|AUD|SGD|HKD|CNY|JPY|THB|\\$|US\\$)'
const NUM = '([0-9][0-9,]*)'
const ADULT_RE = new RegExp(
  `성인(\\s*[/／]\\s*(?:아동|소아))?\\s*[:：]?\\s*(?:${CUR}\\s*${NUM}|${NUM}\\s*(\\$|달러|USD|CAD|EUR))`,
  'i',
)
const CHILD_RE = new RegExp(
  `(?:아동|소아)\\s*[:：]?\\s*(?:${CUR}\\s*${NUM}|${NUM}\\s*(\\$|달러|USD|CAD|EUR))`,
  'i',
)

function curCode(raw: string): string {
  const t = raw.toUpperCase().replace(/\s/g, '')
  return t === '$' || t === 'US$' || t === '달러' ? 'USD' : t
}
const toNum = (s: string) => Number(s.replace(/,/g, ''))

export function readHanatourOptionPriceFromText(text: string | null | undefined): HanatourOptionPriceFromText | null {
  const t = String(text ?? '').replace(/\s+/g, ' ')
  const a = ADULT_RE.exec(t)
  if (!a) return null
  const currency = curCode(a[2] ?? a[5] ?? '')
  const adult = toNum(a[3] ?? a[4] ?? '')
  if (!currency || !Number.isFinite(adult) || adult <= 0) return null
  let child = adult
  if (!a[1]) {
    const c = CHILD_RE.exec(t.slice(a.index))
    if (c) {
      const cc = curCode(c[1] ?? c[4] ?? '')
      const cn = toNum(c[2] ?? c[3] ?? '')
      if (cc === currency && Number.isFinite(cn) && cn >= 0) child = cn
    }
  }
  return { currency, adultPrice: adult, childPrice: child, matched: a[0] }
}
