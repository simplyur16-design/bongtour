/**
 * 상품 코드 → 분류 번호(dspCtgNo) 찾기 — 사람 경로(메인 메뉴 → 목록 → 상품 카드)를 화면으로 따라가서 확인한다.
 * 저장 원문·DB(2026-12-06 23:4x SELECT)에는 한진 dspCtgNo 가 없다(Product.rawMeta·originUrl·publicDetailPayloadJson·
 * RegisterAdminInputSnapshot 0건, NCloud hanjintour/ 원문 1건(event-detail)에도 없음). 그래서:
 *  1) 메인 화면이 받은 메뉴 JSON(/api/v1/main/gnb-menu/{siteNo})에서 패키지 목록 칸을 읽고(parseHanjintourPackageLeaves),
 *  2) 상품 DB 값(제목·목적지·나라·도시)과 이름이 겹치는 목록 칸만 차례로 열어
 *  3) 목록 화면이 받은 목록 JSON(goodsList[].gdsNo)에 그 상품이 있을 때만 그 dspCtgNo 를 쓴다(출처: 목록 주소·받은 시각).
 *  못 찾으면 사유 코드(dsp_ctg_not_found / gnb_missing / no_leaf_match)로 그 상품만 멈춘다. 값을 지어내지 않는다.
 * 목록 화면에서 본 모든 상품의 dspCtgNo 는 캐시해 같은 목록을 다시 열지 않는다.
 */
import { parseHanjintourDisplayList, parseHanjintourPackageLeaves, type HanjintourCategoryLeaf } from '@/lib/hanjintour-parse'
import { HANJINTOUR_SCREEN_BASE, HANJINTOUR_SCREEN_SITE_NO_FROM_RECORDING, hanjintourListUrl, type HanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import type { HanjintourScreenNetworkRow } from '@/lib/hanjintour-screen/types'

export type HanjintourCategorySource = { dspCtgNo: string; listUrl: string; at: string; leafPath: string[] }
export type HanjintourCategoryResolve =
  | { ok: true; source: HanjintourCategorySource }
  | { ok: false; reason: 'dsp_ctg_not_found' | 'gnb_missing' | 'no_leaf_match' | 'screen_stop'; tried: string[]; stop?: string }

const GNB_RE = /^\/api\/v1\/main\/gnb-menu\/(\d+)$/

export function pickGnb(rows: HanjintourScreenNetworkRow[]): { siteNo: string; json: unknown } | null {
  for (const r of [...rows].reverse()) {
    const m = r.status === 200 && r.json != null ? r.path.match(GNB_RE) : null
    if (m) return { siteNo: m[1]!, json: r.json }
  }
  return null
}

/** 이름 겹침 점수: 목록 칸 경로의 각 이름(‘/’로 나눈 조각 포함)이 상품 값 중 하나에 들어 있거나 그 반대면 1점 */
export function hintTokens(hints: Array<string | null | undefined>): string[] {
  const out = new Set<string>()
  for (const h of hints) {
    for (const t of (h ?? '').split(/[^0-9A-Za-z가-힣]+/u)) if (t.length >= 2 && !/^\d+일?$/.test(t)) out.add(t)
  }
  return [...out]
}
export function rankLeavesForProduct(leaves: HanjintourCategoryLeaf[], hints: string[]): HanjintourCategoryLeaf[] {
  const score = (l: HanjintourCategoryLeaf) => {
    let n = 0
    for (const seg of l.path.flatMap((p) => p.split('/')).map((x) => x.trim()).filter((x) => x.length >= 2))
      if (hints.some((h) => h.includes(seg) || seg.includes(h))) n++
    return n
  }
  return leaves
    .map((l, i) => ({ l, i, s: score(l) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.l.level - a.l.level || a.i - b.i)
    .map((x) => x.l)
}

export function createHanjintourCategoryResolver() {
  let leaves: HanjintourCategoryLeaf[] | null = null
  let siteNo = HANJINTOUR_SCREEN_SITE_NO_FROM_RECORDING
  const known = new Map<string, HanjintourCategorySource>()
  const opened = new Set<string>()

  /** 목록 화면이 받은 목록 JSON 을 기록(정기 수집 목록 화면에서도 부른다) */
  function noteList(dspCtgNo: string, leafPath: string[], listUrl: string, rows: HanjintourScreenNetworkRow[]) {
    for (const r of rows) {
      if (r.status !== 200 || r.path !== '/api/v1/dp/display' || r.json == null) continue
      for (const it of parseHanjintourDisplayList(r.json).items)
        if (!known.has(it.gdsNo)) known.set(it.gdsNo, { dspCtgNo, listUrl, at: r.at, leafPath })
    }
  }

  async function resolve(session: HanjintourScreenSession, gdsNo: string, hints: string[]): Promise<HanjintourCategoryResolve> {
    const hit = known.get(gdsNo)
    if (hit) return { ok: true, source: hit }
    const tried: string[] = []
    if (!leaves) {
      const v = await session.visit(`${HANJINTOUR_SCREEN_BASE}/`)
      if (v.stop) return { ok: false, reason: 'screen_stop', tried, stop: v.stop.reason }
      const g = pickGnb(v.network)
      if (!g) return { ok: false, reason: 'gnb_missing', tried }
      siteNo = g.siteNo
      leaves = parseHanjintourPackageLeaves(g.json)
    }
    const ranked = rankLeavesForProduct(leaves, hints)
    if (!ranked.length) return { ok: false, reason: 'no_leaf_match', tried }
    for (const leaf of ranked) {
      if (opened.has(leaf.dspCtgNo)) continue
      opened.add(leaf.dspCtgNo)
      const url = hanjintourListUrl(leaf.dspCtgNo, siteNo)
      tried.push(leaf.dspCtgNo)
      const v = await session.visit(url)
      if (v.stop) return { ok: false, reason: 'screen_stop', tried, stop: v.stop.reason }
      noteList(leaf.dspCtgNo, leaf.path, url, v.network)
      const found = known.get(gdsNo)
      if (found) return { ok: true, source: found }
    }
    return { ok: false, reason: 'dsp_ctg_not_found', tried }
  }

  return { resolve, noteList, known: () => known, siteNo: () => siteNo }
}
export type HanjintourCategoryResolver = ReturnType<typeof createHanjintourCategoryResolver>
