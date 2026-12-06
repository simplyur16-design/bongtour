/**
 * 참좋은여행 상세(PackageDetail) '상품가격' 표 → 성인·아동·유아 원문 금액.
 * 원문 예(저장 본문 AGP9523-261129TW06): '상품가격 성인 749,000 원 1 2 … 유류할증료 247,000 원 포함 아동 749,000 원 0 1 … 유아 100,000 원 … 총 금액 749,000 원'
 * - '상품가격'부터 '총 금액' 앞까지만 본다(1인1실·총액·유류할증료 금액은 라벨이 달라 안 잡힌다).
 * - 라벨 바로 뒤 금액만 읽는다. 없으면 null(추정·대체 없음).
 * 2026-12-06: 출발일 유아가가 DB 3169행 전부 비어 있던 원인 — ProCode 상세 메타가 productJson.price(성인)만 읽고
 *   이 표를 안 읽었다(lib/verygoodtour-procode-detail-meta.ts:66), HXR 달력에는 유아가가 없다
 *   → lib/verygoodtour-register-api-price-inject.ts:33 productPriceTable.infantPrice 가 늘 null.
 */
export type VerygoodTierPrices = { adult: number | null; child: number | null; infant: number | null }

const TIER_RE = /(성인|아동|유아)\s*([\d,]{3,12})\s*원/g

export function htmlToVerygoodPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
}

export function parseVerygoodTierPricesFromText(text: string | null | undefined): VerygoodTierPrices | null {
  const t = String(text ?? '')
  const i = t.indexOf('상품가격')
  if (i < 0) return null
  const j = t.indexOf('총 금액', i)
  const block = t.slice(i, j > i ? j : i + 1200)
  const out: VerygoodTierPrices = { adult: null, child: null, infant: null }
  for (const m of block.matchAll(TIER_RE)) {
    const n = Number(m[2].replace(/,/g, ''))
    if (!Number.isInteger(n) || n <= 0) continue
    const k = m[1] === '성인' ? 'adult' : m[1] === '아동' ? 'child' : 'infant'
    if (out[k] == null) out[k] = n
  }
  return out.adult == null && out.child == null && out.infant == null ? null : out
}
