import { describe, expect, it } from 'vitest'
import gnb from '@/lib/__fixtures__/hanjintour/gnb-subset.json'
import { parseHanjintourPackageLeaves } from '@/lib/hanjintour-parse'
import { createHanjintourCategoryResolver, hintTokens, rankLeavesForProduct } from '@/lib/hanjintour-screen/category-resolve'
import { hanjintourDetailUrl, hanjintourListUrl, type HanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import type { HanjintourScreenNetworkRow } from '@/lib/hanjintour-screen/types'

const row = (path: string, json: unknown, extra: Partial<HanjintourScreenNetworkRow> = {}): HanjintourScreenNetworkRow => ({
  at: '2026-12-06T15:00:00.000Z', method: 'POST', status: 200, path, query: null, requestBody: null, json, ...extra,
})
const leaves = parseHanjintourPackageLeaves(gnb)

function fakeSession(lists: Record<string, string[]>, stopAt?: string) {
  const visited: string[] = []
  const s = {
    async visit(url: string) {
      visited.push(url)
      if (url === stopAt) return { network: [], pageText: '', finalUrl: url, stop: { reason: 'http_403', url, at: 'a' } }
      if (url === 'https://i.hanjintravel.com/') return { network: [row('/api/v1/main/gnb-menu/1000000470', gnb, { method: 'GET' })], pageText: 'x', finalUrl: url, stop: null }
      const dsp = new URL(url).searchParams.get('dspCtgNo')!
      return { network: [row('/api/v1/dp/display', { goodsList: (lists[dsp] ?? []).map((g) => ({ gdsNo: g, gdsNm: g })) })], pageText: 'x', finalUrl: url, stop: null }
    },
  }
  return { session: s as unknown as HanjintourScreenSession, visited }
}

describe('분류 번호 찾기(사람 경로: 메인 메뉴 → 목록 → 상품 카드)', () => {
  it('주소 모양은 녹화(rec2.mp4)와 같음', () => {
    expect(hanjintourListUrl('1000002826')).toBe('https://i.hanjintravel.com/dp/display/displayList?siteNo=1000000470&dspCtgNo=1000002826')
    expect(hanjintourDetailUrl('KW26142', 'OP202612180692', '1000002826')).toBe(
      'https://i.hanjintravel.com/dp/display/displayDetail?dspCtgNo=1000002826&gdsNo=KW26142&evtNo=OP202612180692',
    )
  })

  it('DB 값과 이름이 겹치는 목록 칸만, 겹침 많은 순', () => {
    const hk = leaves.find((l) => l.path[l.path.length - 1] === '홍콩')!
    const ranked = rankLeavesForProduct(leaves, hintTokens(['홍콩/마카오 4일', '홍콩', null]))
    expect(ranked[0]!.dspCtgNo).toBe(hk.dspCtgNo)
    expect(rankLeavesForProduct(leaves, hintTokens(['남극 10일']))).toEqual([])
  })

  it('목록 JSON 에서 상품을 본 칸의 번호만 쓰고(출처 기록), 같은 목록은 다시 열지 않음', async () => {
    const ranked = rankLeavesForProduct(leaves, hintTokens(['홍콩/마카오 4일', '홍콩']))
    const target = ranked[ranked.length - 1]!.dspCtgNo
    const { session, visited } = fakeSession({ [target]: ['KWHK1', 'KWHK2'] })
    const r = createHanjintourCategoryResolver()
    const a = await r.resolve(session, 'KWHK1', hintTokens(['홍콩/마카오 4일', '홍콩']))
    expect(a).toMatchObject({ ok: true, source: { dspCtgNo: target, listUrl: hanjintourListUrl(target, '1000000470') } })
    const n = visited.length
    const b = await r.resolve(session, 'KWHK2', hintTokens(['홍콩']))
    expect(b).toMatchObject({ ok: true, source: { dspCtgNo: target } })
    expect(visited.length).toBe(n)
    expect(visited[0]).toBe('https://i.hanjintravel.com/')
  })

  it('못 찾으면 사유 코드(값을 지어내지 않음), 막힘이면 screen_stop', async () => {
    const r = createHanjintourCategoryResolver()
    const { session } = fakeSession({})
    expect(await r.resolve(session, 'KWX', hintTokens(['남극']))).toMatchObject({ ok: false, reason: 'no_leaf_match' })
    expect(await r.resolve(session, 'KWX', hintTokens(['홍콩']))).toMatchObject({ ok: false, reason: 'dsp_ctg_not_found' })
    const r2 = createHanjintourCategoryResolver()
    const s2 = fakeSession({}, 'https://i.hanjintravel.com/')
    expect(await r2.resolve(s2.session, 'KWX', ['홍콩'])).toMatchObject({ ok: false, reason: 'screen_stop', stop: 'http_403' })
  })
})
