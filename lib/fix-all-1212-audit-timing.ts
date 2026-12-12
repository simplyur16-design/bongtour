/**
 * 서버 점검 작업(fix-all-1212-audit) 응답 시간 항목 — 우리 사이트 공개 주소만(공급사 요청 0).
 *  - 메가메뉴 개수 API(/api/mega-menu/counts) + 도시 목록 화면 몇 개(메가메뉴 도시 링크 앞 3개)
 *  - 주소마다 처음(cold) 1번, 바로 다시(warm) 1번 — ms 기록. 순서대로 1개씩.
 *  - 목록 묶음 나눔 항목(listGroupSplit)은 #314 작업자가 넣는다 — 여기 자리만 둔다(LIST_GROUP_SPLIT_HOOK).
 * REGRESSION-FREEZE[fix-all-1212-audit]: manifest
 */

export const AUDIT_TIMING_ORIGIN = 'https://bongtour.com'
export const AUDIT_TIMING_CITY_PAGES = 3

/** #314(목록 묶음 나눔) 작업자가 이 항목을 채운다. 지금은 'pending_314' 로만 남긴다. */
export const LIST_GROUP_SPLIT_HOOK = { item: 'listGroupSplit', status: 'pending_314' } as const

export type TimingRow = { path: string; kind: 'megaMenuCounts' | 'cityList'; coldMs: number | null; warmMs: number | null; coldStatus: number | null; warmStatus: number | null }

const SUPPLIER_HOST = /hanatour|modetour|verygoodtour|ybtour|kyowontour|lottetour|hanjintour|naeiltour/i

export function auditTimingPaths(cityHrefs: readonly string[], n: number = AUDIT_TIMING_CITY_PAGES): Array<{ path: string; kind: TimingRow['kind'] }> {
  const cities = cityHrefs.filter((h) => h.startsWith('/') && /[?&](city|leaf|cityLabel|destination)=/i.test(h)).slice(0, n)
  const fallback = cities.length ? cities : cityHrefs.filter((h) => h.startsWith('/')).slice(0, n)
  return [{ path: '/api/mega-menu/counts', kind: 'megaMenuCounts' as const }, ...fallback.map((path) => ({ path, kind: 'cityList' as const }))]
}

export async function timeSiteEndpoints(opts: {
  origin?: string
  paths: Array<{ path: string; kind: TimingRow['kind'] }>
  fetchFn: (url: string) => Promise<{ status: number }>
  now: () => number
}): Promise<TimingRow[]> {
  const origin = (opts.origin ?? AUDIT_TIMING_ORIGIN).replace(/\/$/, '')
  if (SUPPLIER_HOST.test(origin)) throw new Error('supplier host not allowed')
  const rows: TimingRow[] = []
  for (const p of opts.paths) {
    const one = async () => {
      const t0 = opts.now()
      try {
        const r = await opts.fetchFn(origin + p.path)
        return { ms: opts.now() - t0, status: r.status }
      } catch {
        return { ms: null, status: null }
      }
    }
    const cold = await one()
    const warm = await one()
    rows.push({ path: p.path, kind: p.kind, coldMs: cold.ms, warmMs: warm.ms, coldStatus: cold.status, warmStatus: warm.status })
  }
  return rows
}

export function renderTimingMd(rows: readonly TimingRow[]): string {
  const l = ['## 응답 시간(우리 사이트 공개 주소, cold/warm ms)', '', '| 종류 | 주소 | cold ms | warm ms | 상태 |', '|---|---|---|---|---|']
  for (const r of rows) l.push('| ' + r.kind + ' | ' + r.path + ' | ' + (r.coldMs ?? '-') + ' | ' + (r.warmMs ?? '-') + ' | ' + (r.coldStatus ?? '-') + '/' + (r.warmStatus ?? '-') + ' |')
  l.push('', '- ' + LIST_GROUP_SPLIT_HOOK.item + ': ' + LIST_GROUP_SPLIT_HOOK.status + ' (#314 작업자 항목)')
  return l.join('\n')
}

export async function timeSiteEndpointsLive(): Promise<TimingRow[]> {
  const { collectMegaMenuHrefs } = await import('@/lib/mega-menu-live-menu')
  const { TOP_NAV_MEGA_REGIONS } = await import('@/lib/top-nav-resolve')
  return timeSiteEndpoints({
    paths: auditTimingPaths(collectMegaMenuHrefs(TOP_NAV_MEGA_REGIONS)),
    fetchFn: async (url) => {
      const res = await fetch(url, { headers: { 'User-Agent': 'bongtour-audit/1212' }, cache: 'no-store', signal: AbortSignal.timeout(30_000) })
      await res.arrayBuffer().catch(() => null)
      return { status: res.status }
    },
    now: () => Date.now(),
  })
}
