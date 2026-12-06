import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchModetourOtherDepartureDatesWithStatus } from '@/lib/register-facts/modetour'

// 공급사 호출 0 — 가짜 fetch 만.
describe('모두 달력 1회(재수집 러너용): 비정상 응답의 상태 코드를 남긴다', () => {
  afterEach(() => vi.unstubAllGlobals())
  const url = 'https://www.modetour.com/package/114774277'

  it('정상(2xx)이면 본문 그대로, 요청은 1회·GetOtherDepartureDates 주소·productNo·기간', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ result: [{ pId: 1, departureDate: '2026-12-08', minPrice: 1000 }] }), { status: 200 }))
    vi.stubGlobal('fetch', f)
    const r = (await fetchModetourOtherDepartureDatesWithStatus(url, '2026-12-07', '2027-06-05')) as { result: unknown[] }
    expect(r.result).toHaveLength(1)
    expect(f).toHaveBeenCalledTimes(1)
    const [calledUrl] = f.mock.calls[0] as unknown as [string]
    expect(calledUrl).toContain('/Package/GetOtherDepartureDates?productNo=114774277&searchFrom=2026-12-07&searchTo=2027-06-05')
  })
  it('비정상 응답(400·404 등)이면 null 이 아니라 상태 코드만 담은 표시를 돌려준다(본문·헤더 없음)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"errorMessages":["SD1 secret-body"]}', { status: 400 })))
    const r = await fetchModetourOtherDepartureDatesWithStatus(url, '2026-12-07', '2027-06-05')
    expect(r).toEqual({ _calendarNotOk: true, status: 400, productNo: '114774277' })
    expect(JSON.stringify(r)).not.toMatch(/secret|SD1/)
  })
  it('상품 번호를 못 읽으면 요청 없이 null', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    expect(await fetchModetourOtherDepartureDatesWithStatus('https://example.com/x', '2026-12-07', '2027-06-05')).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })
})
