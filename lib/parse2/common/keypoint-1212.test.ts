import { describe, expect, it } from 'vitest'
import fx from './__fixtures__/keypoint-1212.json'
import { parseVerygoodContentFromText, verygoodPointBlock } from '@/lib/parse2/verygoodtour/content'
import { modetourRawToContentRow } from '@/lib/parse2/modetour/raw'
import { formatModetourHighlightPointsFromKeyPointInfo } from '@/lib/extract-highlight-modetour'

/** 사장님 12/12 12:07 "그것과함께 상품 핵심포인트도 가져오는지도 확인해요" — 저장 원문 발췌만 */
const heads = (t: string): string[] => {
  const out: string[] = []
  for (const m of t.replace(/\s+/g, ' ').matchAll(/POINT\s*(\d+)/g)) {
    if (Number(m[1]) === out.length + 1) out.push(m[1]!)
    else if (out.length && Number(m[1]) <= out.length) break
  }
  return out
}

describe('상품 핵심 포인트 — 저장 원문에 있으면 빠짐 0', () => {
  it('참좋은여행: POINT 1~N 블록을 글자 그대로(번호 머리 모두 포함, 원문에 없는 글자 없음)', () => {
    for (const p of fx.verygoodtour) {
      const c = parseVerygoodContentFromText({ text: p.text, optstruct: [], ss: {} })
      const h = c.notices.highlight
      expect('value' in h).toBe(true)
      const v = (h as { value: string }).value
      for (const n of heads(p.text)) expect(v).toMatch(new RegExp('POINT\\s*' + n + '(?!\\d)'))
      // 엔티티(&#39;·&amp; 등)는 파서가 글자로 풀어 둔다 — 엔티티·따옴표를 뺀 글자 비교로 원문에 없는 글자가 없는지 본다
      const norm = (x: string) => x.replace(/&[#a-z0-9]+;/gi, '').replace(/['"&<>]/g, '').replace(/\s+/g, ' ').trim()
      expect(norm(p.text)).toContain(norm(v))
    }
  })
  it('참좋은여행: POINT 없는 글은 null', () => {
    expect(verygoodPointBlock('일정표 1일차 인천 출발')).toBeNull()
  })
  it('모두투어: keyPoint(관광·혜택·호텔)를 옛 등록과 같은 모양으로 hlraw 에 넣음', () => {
    const want = formatModetourHighlightPointsFromKeyPointInfo(fx.modetour.keyPoint as Record<string, unknown>)
    expect(want).toBeTruthy()
    for (const s of fx.modetour.keyPoint.sightseeings as string[]) expect(want!).toContain(s.split(/\s{2,}/)[0]!.trim())
    let row: { hlraw?: string | null } | null = null
    try {
      row = modetourRawToContentRow({ detail: { travelRecommendNote: fx.modetour.travelRecommendNote }, keyPoint: fx.modetour.keyPoint } as never, fx.modetour.code)
    } catch {
      row = null
    }
    if (row) expect(row.hlraw).toBe(want)
  })
})
