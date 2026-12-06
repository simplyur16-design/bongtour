/**
 * parse2 원문 대조 — 원문에 값이 있는데 결과가 비면 fail 로 잡기 위한 원문 쪽 탐지.
 * 탐지는 넓게(놓치지 않게) 잡고, 파서가 그 값을 실제로 읽었는지는 파서 결과와 비교해 판정한다.
 */

/** 편명 토큰: 'KE908편', 'KE 908 편', '7C1101편', 'LX123편으로' — 2자 항공사 코드(영문+숫자 조합 포함) + 2~4자리 숫자 + '편' */
const FLIGHT_NO_TOKEN_RE = /(?<![A-Za-z0-9])((?:[A-Z]{2}|[A-Z][0-9]|[0-9][A-Z]))\s?(\d{2,4})\s*편/g

export function rawFlightNoTokens(text: string | null | undefined): string[] {
  const out: string[] = []
  const s = String(text ?? '')
  for (const m of s.matchAll(FLIGHT_NO_TOKEN_RE)) {
    const no = `${m[1]}${m[2]}`
    if (!out.includes(no)) out.push(no)
  }
  return out
}

/** 'N일' 일수 표기(제목 등). '8/9일'처럼 둘 이상이면 모두 돌려준다. */
export function rawDayCountHints(text: string | null | undefined): number[] {
  const s = String(text ?? '')
  const out: number[] = []
  const slash = s.match(/(\d{1,2})\s*\/\s*(\d{1,2})\s*일/)
  if (slash) out.push(Number(slash[1]), Number(slash[2]))
  for (const m of s.matchAll(/(?<![\d/])(\d{1,2})\s*일(?![차정])/g)) {
    const n = Number(m[1])
    if (n > 0 && n < 40 && !out.includes(n)) out.push(n)
  }
  return out
}


/** 자가힐이 공급사 문장 대신 써 넣은 합성문(원문 아님). 공급사 원문은 '_@@_'·'▣' 표식이나 시각을 가진다. */
const HEAL_COMPOSED_RE = /에서 일정을 마무리한 뒤 귀국 이동으로 이어갑니다\.|(?:을|를) 둘러봅니다\.\s*\S.*(?:을|를) 이어서 방문합니다\./
export function isHealComposed(body: string): boolean {
  return !/_@@_|▣|\[\d{1,2}:\d{2}\]/.test(body) && HEAL_COMPOSED_RE.test(body)
}
