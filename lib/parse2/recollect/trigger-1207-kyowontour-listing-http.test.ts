import { describe, expect, it } from 'vitest'
import { isRecollect1206Active, RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_RUN_STATE_KEY } from '@/lib/parse2/recollect/active-1206'
import {
  KYOWONTOUR_LISTING_HTTP_CAP,
  RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP,
  createLiveKyowonListingHttpOps,
  probeKyowontourListingHtml,
  tickRecollect1207KyowontourListingHttp,
  type KyowonListingHttpOps,
} from '@/lib/parse2/recollect/trigger-1207-kyowontour-listing-http'

// 공급사 호출 0 — 가짜 DB·가짜 fetch·가짜 저장소만.
type Row = { supplierKey: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }
function fakeDb(preset: string[] = []) {
  const rows = new Map<string, Row>()
  for (const k of preset) rows.set(k, { supplierKey: k, lastStartedAt: new Date(), lastFinishedAt: null })
  const db = {
    scraperSupplierState: {
      findUnique: async ({ where }: { where: { supplierKey: string } }) => rows.get(where.supplierKey) ?? null,
      create: async ({ data }: { data: { supplierKey: string; lastStartedAt: Date } }) => {
        if (rows.has(data.supplierKey)) throw Object.assign(new Error('dup'), { code: 'P2002' })
        rows.set(data.supplierKey, { supplierKey: data.supplierKey, lastStartedAt: data.lastStartedAt, lastFinishedAt: null })
        return rows.get(data.supplierKey)
      },
      update: async ({ where, data }: { where: { supplierKey: string }; data: { lastFinishedAt: Date } }) => {
        rows.get(where.supplierKey)!.lastFinishedAt = data.lastFinishedAt
      },
    },
  }
  return { rows, db: db as never }
}

const HOME_HTML = `<!doctype html><html><head>
<script src="/resources/js/common.js?v=3"></script>
<script src="https://www.kyowontour.com/resources/js/gnb.js"></script>
<script>
  var CTX = '';
  function loadNation(menuCode){ $.ajax({ url: '/goods/selectNationGoodsList', type: 'POST', data: { menuCode: menuCode } }) }
  fetch("/api/menu/gnbList.do?brandId=3").then(r => r.json())
  var logo = "/resources/img/logo.png";
</script>
</head><body>
<img src="https://img.kyowontour.com/a/b/photo.jpg">
<div data-list-url="/goods/goodsList?menuCode=PKG&amp;nation=ES"></div>
<a href="/goods/goodsList?menuCode=PKG&nationCode=ES">스페인</a>
<a href="javascript:void(0)">열기</a>
<a href="https://other.example.com/x">밖</a>
<a href="/goods/goodsEventDetail?tourCode=ABC12345XY&menuCode=PKG">상품</a>
</body></html>`

function makeOps(httpCalls: () => number) {
  const puts = new Map<string, unknown>()
  const ops: KyowonListingHttpOps = { now: () => new Date('2026-12-07T01:00:00Z'), putPrivateJson: async (k, v) => void puts.set(k, v), httpCalls }
  return { ops, puts }
}

describe('교원 목록 HTML 분석(요청 없음)', () => {
  it('외부 스크립트는 주소만, 인라인 스크립트·data 속성의 요청 주소 후보, 메뉴 링크, 상품 코드 수', () => {
    const p = probeKyowontourListingHtml(HOME_HTML, 'https://www.kyowontour.com/')
    expect(p.scriptSrcs).toEqual(['https://www.kyowontour.com/resources/js/common.js?v=3', 'https://www.kyowontour.com/resources/js/gnb.js'])
    expect(p.inlineScriptCount).toBe(1)
    const urls = p.endpointCandidates.map((c) => c.url)
    expect(urls).toContain('https://www.kyowontour.com/goods/selectNationGoodsList')
    expect(urls).toContain('https://www.kyowontour.com/api/menu/gnbList.do?brandId=3')
    expect(urls).toContain('https://www.kyowontour.com/goods/goodsList?menuCode=PKG&nation=ES')
    expect(urls.some((u) => /logo\.png/.test(u))).toBe(false)
    expect(p.endpointCandidates.find((c) => c.url.endsWith('selectNationGoodsList'))?.context).toContain('$.ajax')
    expect(p.menuLinks).toEqual([
      { text: '스페인', href: 'https://www.kyowontour.com/goods/goodsList?menuCode=PKG&nationCode=ES' },
      { text: '상품', href: 'https://www.kyowontour.com/goods/goodsEventDetail?tourCode=ABC12345XY&menuCode=PKG' },
    ])
    expect(p.tourCodeCount).toBe(1)
  })
})

describe('교원 목록 HTTP 확인 실행(가짜 fetch)', () => {
  it('요청 행이 없으면 아무것도 안 한다', async () => {
    const { db } = fakeDb()
    let called = 0
    const r = await tickRecollect1207KyowontourListingHttp(db, (h) => makeOps(h).ops, { fetchImpl: (async () => ((called += 1), new Response('x'))) as never, sleep: async () => {} })
    expect(r).toEqual({ ran: false, why: 'not_requested' })
    expect(called).toBe(0)
  })

  it('HTML 을 정확히 1번 받고, 사진 주소를 지운 원문과 결과를 비공개 저장, 실행 행 끝 표시, 다시 돌지 않음', async () => {
    const { db, rows } = fakeDb([RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.requestKey])
    const seen: { url: string; ua: string | null }[] = []
    const fetchImpl = (async (input: string, init?: RequestInit) => {
      seen.push({ url: String(input), ua: new Headers(init?.headers).get('User-Agent') })
      return new Response(HOME_HTML, { status: 200, headers: { 'content-type': 'text/html' } })
    }) as never
    let puts!: Map<string, unknown>
    const r = await tickRecollect1207KyowontourListingHttp(db, (h) => { const m = makeOps(h); puts = m.puts; return m.ops }, { fetchImpl, sleep: async () => {} })
    expect(r.ran).toBe(true)
    if (!r.ran) return
    expect(seen.map((s) => s.url)).toEqual(['https://www.kyowontour.com/'])
    expect(seen[0]!.ua).toBeTruthy()
    expect(r.report.httpCalls).toBe(1)
    expect(r.report.status).toBe(200)
    expect(r.report.stop).toBeNull()
    expect(r.report.dbProductWrites).toBe(0)
    expect(r.report.supplierImageFetches).toBe(0)
    expect(r.report.imageUrlsStripped).toBe(1)
    const raw = puts.get(RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.rawKey) as { html: string }
    expect(raw.html).not.toContain('photo.jpg')
    expect(raw.html).toContain('selectNationGoodsList')
    expect(puts.get(RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.reportKey)).toEqual(r.report)
    expect(rows.get(RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.runKey)?.lastFinishedAt).toBeInstanceOf(Date)
    const again = await tickRecollect1207KyowontourListingHttp(db, (h) => makeOps(h).ops, { fetchImpl, sleep: async () => {} })
    expect(again).toEqual({ ran: false, why: 'already_claimed' })
    expect(seen.length).toBe(1)
  })

  for (const [status, reason] of [[403, 'http_403'], [429, 'http_429'], [503, 'http_5xx']] as const) {
    it(`${status} 이면 즉시 정지·원문 저장 없음·재시도 없음`, async () => {
      const { db } = fakeDb([RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.requestKey])
      let n = 0
      let puts!: Map<string, unknown>
      const r = await tickRecollect1207KyowontourListingHttp(db, (h) => { const m = makeOps(h); puts = m.puts; return m.ops }, { fetchImpl: (async () => ((n += 1), new Response('no', { status }))) as never, sleep: async () => {} })
      expect(r.ran && r.report.stop?.reason).toBe(reason)
      expect(n).toBe(1)
      expect(puts.has(RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.rawKey)).toBe(false)
    })
  }

  it('빈 응답·연결 실패도 즉시 정지, 404 는 원문 없이 http_404 로 끝', async () => {
    for (const [impl, reason] of [
      [async () => new Response('   ', { status: 200 }), 'empty_body'],
      [async () => { throw new TypeError('fetch failed') }, 'network_error'],
      [async () => new Response('nf', { status: 404 }), 'http_404'],
    ] as const) {
      const { db } = fakeDb([RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.requestKey])
      const r = await tickRecollect1207KyowontourListingHttp(db, (h) => makeOps(h).ops, { fetchImpl: impl as never, sleep: async () => {} })
      expect(r.ran && r.report.stop?.reason).toBe(reason)
      expect(r.ran && r.report.rawKey).toBeNull()
    }
  })

  it('요청 상한은 1(두 번째 요청은 가드가 막는다), 실행 중 정기 작업은 미뤄진다', async () => {
    expect(KYOWONTOUR_LISTING_HTTP_CAP).toBe(1)
    const { db } = fakeDb([RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_RUN_STATE_KEY])
    expect(await isRecollect1206Active(db)).toBe(true)
    expect(typeof createLiveKyowonListingHttpOps(() => 0).putPrivateJson).toBe('function')
  })

  it('키·주소 고정', () => {
    expect(RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.requestKey).toBe('parse2-recollect-1207-kyowontour-listing-http:request')
    expect(RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.runKey).toBe(RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_RUN_STATE_KEY)
    expect(RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP.url).toBe('https://www.kyowontour.com/')
  })
})
