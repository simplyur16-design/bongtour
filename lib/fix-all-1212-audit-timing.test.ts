import { describe, expect, it } from 'vitest'
import { auditTimingPaths, timeSiteEndpoints, renderTimingMd, LIST_GROUP_SPLIT_HOOK } from '@/lib/fix-all-1212-audit-timing'

describe('점검 작업 응답 시간 항목(우리 사이트만)', () => {
  it('메가메뉴 개수 API + 도시 목록 3개, cold/warm 각 1번, 공급사 주소 금지', async () => {
    const paths = auditTimingPaths(['/products?regionId=a', '/products?regionId=a&city=x', '/products?regionId=a&city=y', '/products?regionId=b&city=z', '/products?regionId=b&city=w'])
    expect(paths.map((p) => p.path)).toEqual(['/api/mega-menu/counts', '/products?regionId=a&city=x', '/products?regionId=a&city=y', '/products?regionId=b&city=z'])
    let t = 0
    const urls: string[] = []
    const rows = await timeSiteEndpoints({ paths, fetchFn: async (u) => { urls.push(u); t += 40; return { status: 200 } }, now: () => t })
    expect(urls.length).toBe(8)
    expect(urls.every((u) => u.startsWith('https://bongtour.com/'))).toBe(true)
    expect(rows[0]).toMatchObject({ kind: 'megaMenuCounts', coldMs: 40, warmMs: 40, coldStatus: 200 })
    await expect(timeSiteEndpoints({ origin: 'https://www.hanatour.com', paths, fetchFn: async () => ({ status: 200 }), now: () => 0 })).rejects.toThrow()
    expect(renderTimingMd(rows)).toContain(LIST_GROUP_SPLIT_HOOK.status)
  })
})
