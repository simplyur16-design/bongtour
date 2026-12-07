import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSupplierSeqSleep } from '@/lib/supplier-sequential'
import {
  buildModetourPidDetailRequest,
  collectModetourDepartureInputs,
  fetchModetourPidDetailInfo,
  modetourPidDetailMatchesPid,
} from '@/lib/modetour-departures'

// 공급사 호출 0 — fetch 를 가짜로 바꾼다. 단체번호(productNo)마다 다른 상세를 돌려주고 `&pId=` 는 무시한다(실제 응답 동작, 2026-12-07 AHP4017CDDP0SQ 원문).
const TODAY_PLUS = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const detailFor = (productNo: string) => ({
  groupNumber: Number(productNo),
  departureDate: productNo === '114774277' ? '2026-12-01' : productNo === '114774201' ? '2026-12-07' : '2027-02-02',
  reserveStatusKorean: productNo === '114774277' ? '마감' : '예약가능',
  sellingPriceAdultTotalAmount: productNo === '114774277' ? 559000 : productNo === '114774201' ? 549000 : 659000,
})

let urls: string[] = []
let headersSeen: Array<Record<string, string>> = []
const realFetch = globalThis.fetch

beforeEach(() => {
  urls = []
  headersSeen = []
  setSupplierSeqSleep(async () => {})
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    urls.push(url)
    headersSeen.push((init?.headers ?? {}) as Record<string, string>)
    const u = new URL(url)
    if (url.includes('GetProductDetailInfo')) {
      return { ok: true, status: 200, json: async () => ({ result: detailFor(u.searchParams.get('productNo')!) }), text: async () => '' } as unknown as Response
    }
    if (url.includes('GetOtherDepartureDates')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ result: [{ departureDate: TODAY_PLUS(20), minPrice: 549000, pId: 114774201 }, { departureDate: TODAY_PLUS(60), minPrice: 659000, pId: 114774242 }] }),
        text: async () => '',
      } as unknown as Response
    }
    return { ok: false, status: 404, text: async () => '', json: async () => ({}) } as unknown as Response
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  setSupplierSeqSleep(null)
})

describe('모두투어 출발(pId)별 상세 — productNo 는 그 출발의 pId', () => {
  it('요청 URL 의 productNo 가 pId 이고, 상품 URL 의 단체번호·&pId= 를 쓰지 않는다', () => {
    const r = buildModetourPidDetailRequest('114774201')!
    const u = new URL(r.url)
    expect(u.pathname).toMatch(/GetProductDetailInfo$/)
    expect(u.searchParams.get('productNo')).toBe('114774201')
    expect(u.searchParams.has('pId')).toBe(false)
    const h = r.headers as Record<string, string>
    expect(h.referer).toBe('https://www.modetour.com/package/114774201')
    expect(h['x-incomming-pathname']).toBe('/package/114774201')
    expect(buildModetourPidDetailRequest('abc')).toBeNull()
    expect(buildModetourPidDetailRequest('0')).toBeNull()
  })
  it('같은 상품의 출발 3개를 요청하면 출발마다 자기 상세가 온다(옛 동작은 3개 모두 원문 URL 단체 상세)', async () => {
    const origin = 'https://www.modetour.com/package/114774277'
    const got = [] as Array<Record<string, unknown> | null>
    for (const pid of ['114774201', '114774242', '114774285']) got.push(await fetchModetourPidDetailInfo(origin, pid))
    expect(got.map((d) => d?.departureDate)).toEqual(['2026-12-07', '2027-02-02', '2027-02-02'])
    expect(got.map((d) => d?.sellingPriceAdultTotalAmount)).toEqual([549000, 659000, 659000])
    expect(urls.map((u) => new URL(u).searchParams.get('productNo'))).toEqual(['114774201', '114774242', '114774285'])
    expect(urls.some((u) => u.includes('114774277'))).toBe(false)
  })
  it('응답의 단체번호가 요청한 pId 와 다르면 null — 다른 출발의 값을 붙이지 않는다', async () => {
    expect(modetourPidDetailMatchesPid({ groupNumber: 114774277 }, '114774201')).toBe(false)
    expect(modetourPidDetailMatchesPid({ groupNumber: '114774201' }, '114774201')).toBe(true)
    expect(modetourPidDetailMatchesPid({}, '114774201')).toBe(true)
    expect(modetourPidDetailMatchesPid(null, '114774201')).toBe(false)
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ result: { groupNumber: 114774277, departureDate: '2026-12-01' } }), text: async () => '' }) as unknown as Response) as typeof fetch
    expect(await fetchModetourPidDetailInfo('https://www.modetour.com/package/114774277', '114774201')).toBeNull()
  })
  it('02:00 수집 경로(collectModetourDepartureInputs)도 출발마다 productNo=pId 로 요청하고 출발별 상태·가격을 저장 입력에 싣는다', async () => {
    const out = await collectModetourDepartureInputs('https://www.modetour.com/package/114774277', { skipBaselineMatch: true, monthsForward: 3 })
    const detailCalls = urls.filter((u) => u.includes('GetProductDetailInfo')).map((u) => new URL(u).searchParams.get('productNo'))
    // 단체 상세 1회(상품 URL 번호) + 출발 2개 각각 자기 pId — 출발 요청에 상품 URL 번호를 다시 쓰지 않는다
    expect(detailCalls.filter((n) => n === '114774201')).toHaveLength(1)
    expect(detailCalls.filter((n) => n === '114774242')).toHaveLength(1)
    expect(urls.filter((u) => u.includes('pId=')).length).toBe(0)
    const byPid = Object.fromEntries(out.inputs.map((i) => [i.supplierDepartureCodeCandidate, i]))
    expect(byPid['modetour:114774201']?.statusRaw).toBe('예약가능')
    expect(out.inputs).toHaveLength(2)
    expect(out.meta.mappingStatus).toBe('per-date-confirmed')
  })
})
