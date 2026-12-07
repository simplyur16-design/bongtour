import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ModetourB2cApiError } from '@/lib/modetour-sd1-policy'
import {
  collectModetourPriceInputsWithE2eFallback,
} from '@/lib/modetour-price-collect'
import { addCalendarDaysToYmd, scrapeCalendarTodayYmd } from '@/lib/scrape-date-bounds'

/**
 * E2E 폴백은 오늘 이전 출발일을 버리므로 고정 날짜를 쓰면 그 날이 지나는 순간 깨진다.
 * 모든 날짜를 오늘 기준 상대값으로 잡는다.
 */
const ymdFromToday = (days: number) => addCalendarDaysToYmd(scrapeCalendarTodayYmd(), days)
const FROM_YMD = ymdFromToday(-45)
const TO_YMD = ymdFromToday(150)

const scrapeLiveCalendar = vi.fn()
const collectModetourDepartureInputsForDateRange = vi.fn()
const fetchModetourGroupDetailInfo = vi.fn()
const resolveModetourDetailByOriginCode = vi.fn()
vi.mock('@/lib/admin-departure-rescrape', () => ({
  scrapeLiveCalendar: (...args: unknown[]) => scrapeLiveCalendar(...args),
  mapScrapedRowsToInputs: (
    rows: Array<{
      date?: string
      adultPrice?: number
      price?: number
    }>,
    _statusByDate: Map<string, unknown>,
  ) =>
    rows.map((r) => ({
      departureDate: r.date,
      adultPrice: r.adultPrice ?? r.price,
    })),
}))
vi.mock('@/lib/modetour-origin-code-resolve', () => ({
  resolveModetourDetailByOriginCode: (...args: unknown[]) =>
    resolveModetourDetailByOriginCode(...args),
}))
vi.mock('@/lib/modetour-departures', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/modetour-departures')>()
  return {
    ...actual,
    collectModetourDepartureInputsForDateRange: (...args: unknown[]) =>
      collectModetourDepartureInputsForDateRange(...args),
    fetchModetourGroupDetailInfo: (...args: unknown[]) => fetchModetourGroupDetailInfo(...args),
  }
})

describe('collectModetourPriceInputsWithE2eFallback', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    scrapeLiveCalendar.mockReset()
    collectModetourDepartureInputsForDateRange.mockReset()
    fetchModetourGroupDetailInfo.mockReset()
    resolveModetourDetailByOriginCode.mockReset()
    resolveModetourDetailByOriginCode.mockImplementation(async (_code, opts) => {
      const storedNo = (opts?.storedOriginUrl ?? '').match(/\/package\/(\d+)/)?.[1] ?? null
      return {
        originCode: '',
        productNo: storedNo,
        detailUrl: storedNo ? `https://www.modetour.com/package/${storedNo}` : opts?.storedOriginUrl ?? null,
        source: storedNo ? 'stored-origin-url' : 'unresolved',
      }
    })
    global.fetch = vi.fn() as typeof fetch
  })

  it('returns API rows when priced departures exist', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        result: [{ departureDate: ymdFromToday(10), minPrice: 1200000, pId: 99 }],
      }),
    } as Response)

    const out = await collectModetourPriceInputsWithE2eFallback(
      'https://www.modetour.com/package/12345',
      FROM_YMD,
      TO_YMD,
    )

    expect(out.source).toBe('api')
    expect(out.inputs).toHaveLength(1)
    expect(out.e2eAttempted).toBe(false)
    expect(scrapeLiveCalendar).not.toHaveBeenCalled()
  })

  it('falls back to E2E on SD1 and returns scraped prices', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () =>
        JSON.stringify({
          errorMessages: [{ errorCode: '상품이 존재하지 않습니다. [SD1]' }],
          isOK: false,
        }),
    } as Response)

    scrapeLiveCalendar.mockResolvedValueOnce({
      rows: [{ date: ymdFromToday(20), adultPrice: 990000 }],
      stderr: '',
    })

    const out = await collectModetourPriceInputsWithE2eFallback(
      'https://www.modetour.com/package/12345',
      FROM_YMD,
      TO_YMD,
    )

    expect(out.apiFailedSd1).toBe(true)
    expect(out.source).toBe('e2e')
    expect(out.inputs).toHaveLength(1)
    expect(out.inputs[0]?.adultPrice).toBe(990000)
    expect(scrapeLiveCalendar).toHaveBeenCalledTimes(1)
  })

  it('falls back to E2E on SD2 and returns scraped prices', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () =>
        JSON.stringify({
          errorMessages: [{ errorCode: '상품이 존재하지 않습니다. [SD2]' }],
          isOK: false,
        }),
    } as Response)

    scrapeLiveCalendar.mockResolvedValueOnce({
      rows: [{ date: ymdFromToday(30), adultPrice: 880000 }],
      stderr: '',
    })

    const out = await collectModetourPriceInputsWithE2eFallback(
      'https://www.modetour.com/package/12345',
      FROM_YMD,
      TO_YMD,
    )

    expect(out.apiFailedSd1).toBe(true)
    expect(out.source).toBe('e2e')
    expect(out.inputs).toHaveLength(1)
    expect(scrapeLiveCalendar).toHaveBeenCalledTimes(1)
  })

  it('marks e2eModalOpenFailed when stderr reports modal open failure', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () =>
        JSON.stringify({
          errorMessages: [{ errorCode: '상품이 존재하지 않습니다. [SD1]' }],
          isOK: false,
        }),
    } as Response)

    scrapeLiveCalendar.mockResolvedValueOnce({
      rows: [],
      stderr: '[modetour-modal] phase=modetour-open failed',
    })

    const out = await collectModetourPriceInputsWithE2eFallback(
      'https://www.modetour.com/package/12345',
      FROM_YMD,
      TO_YMD,
    )

    expect(out.e2eAttempted).toBe(true)
    expect(out.e2eModalOpenFailed).toBe(true)
    expect(out.inputs).toHaveLength(0)
  })

  it('falls back to E2E when API returns zero priced rows', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        result: [{ departureDate: ymdFromToday(10), minPrice: 0 }],
      }),
    } as Response)

    scrapeLiveCalendar.mockResolvedValueOnce({
      rows: [{ date: ymdFromToday(40), adultPrice: 1100000 }],
      stderr: '',
    })

    const out = await collectModetourPriceInputsWithE2eFallback(
      'https://www.modetour.com/package/12345',
      FROM_YMD,
      TO_YMD,
    )

    expect(out.source).toBe('e2e')
    expect(out.inputs).toHaveLength(1)
  })

  it('airHotel uses GetProductDetailInfo group row when calendar API is SD1', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () =>
        JSON.stringify({
          errorMessages: [{ errorCode: '상품이 존재하지 않습니다. [SD1]' }],
          isOK: false,
        }),
    } as Response)

    fetchModetourGroupDetailInfo.mockResolvedValueOnce({
      groupNumber: 102323588,
      departureDate: ymdFromToday(50),
      sellingPriceAdultTotalAmount: 579900,
    })

    const out = await collectModetourPriceInputsWithE2eFallback(
      'https://www.modetour.com/package/102323588',
      FROM_YMD,
      TO_YMD,
      { airHotel: true, originCode: 'ADA920TWB4' },
    )

    expect(out.source).toBe('api')
    expect(out.inputs).toHaveLength(1)
    expect(out.inputs[0]?.adultPrice).toBe(579900)
    expect(out.e2eAttempted).toBe(false)
    expect(scrapeLiveCalendar).not.toHaveBeenCalled()
    expect(collectModetourDepartureInputsForDateRange).not.toHaveBeenCalled()
  })

  it('airHotel SD1 group row is not intercepted by same-product lookup', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () =>
        JSON.stringify({
          errorMessages: [{ errorCode: '상품이 존재하지 않습니다. [SD1]' }],
          isOK: false,
        }),
    } as Response)

    fetchModetourGroupDetailInfo.mockResolvedValueOnce({
      groupNumber: 102323588,
      departureDate: ymdFromToday(50),
      sellingPriceAdultTotalAmount: 579900,
    })
    fetchModetourGroupDetailInfo.mockResolvedValueOnce({
      productCode2: 'OTHERCODE1',
      productName: '다른 상품',
      groupName: '다른 상품',
      groupNumber: 999999999,
      departureDate: ymdFromToday(40),
      sellingPriceAdultTotalAmount: 1,
    })

    const out = await collectModetourPriceInputsWithE2eFallback(
      'https://www.modetour.com/package/102323588',
      FROM_YMD,
      TO_YMD,
      { airHotel: true, originCode: 'ADA920TWB4' },
    )

    expect(out.source).toBe('api')
    expect(out.inputs).toHaveLength(1)
    expect(out.inputs[0]?.adultPrice).toBe(579900)
    expect(out.resolvedProductNo).toBe('102323588')
    expect(out.e2eAttempted).toBe(false)
    expect(fetchModetourGroupDetailInfo).toHaveBeenCalledTimes(1)
    expect(scrapeLiveCalendar).not.toHaveBeenCalled()
    expect(collectModetourDepartureInputsForDateRange).not.toHaveBeenCalled()
  })

  it('airHotel uses full API collector when lightweight returns zero rows', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ result: [] }),
    } as Response)
    collectModetourDepartureInputsForDateRange.mockResolvedValueOnce([
      { departureDate: ymdFromToday(60), adultPrice: 550000, seatsStatusRaw: '잔여3' },
    ])

    const out = await collectModetourPriceInputsWithE2eFallback(
      'https://go.modetour.co.kr/package/99999',
      FROM_YMD,
      TO_YMD,
      { airHotel: true },
    )

    expect(out.source).toBe('api')
    expect(out.inputs).toHaveLength(1)
    expect(out.inputs[0]?.adultPrice).toBe(550000)
    expect(collectModetourDepartureInputsForDateRange).toHaveBeenCalledWith(
      'https://www.modetour.com/package/99999',
      FROM_YMD,
      TO_YMD,
      { skipBaselineMatch: true },
    )
    expect(scrapeLiveCalendar).not.toHaveBeenCalled()
  })

  it('singleDeparture skips calendar API and uses GetProductDetailInfo group row', async () => {
    fetchModetourGroupDetailInfo.mockResolvedValueOnce({
      groupNumber: 107583036,
      departureDate: ymdFromToday(90),
      sellingPriceAdultTotalAmount: 4990000,
    })

    const out = await collectModetourPriceInputsWithE2eFallback(
      'https://www.modetour.com/package/109317452',
      FROM_YMD,
      TO_YMD,
      { singleDeparture: true, originCode: 'NWQ210KEF1' },
    )

    expect(out.source).toBe('api')
    expect(out.inputs).toHaveLength(1)
    expect(out.inputs[0]?.adultPrice).toBe(4990000)
    expect(global.fetch).not.toHaveBeenCalled()
    expect(scrapeLiveCalendar).not.toHaveBeenCalled()
  })

  it('rethrows non-SD1 API errors without E2E', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 503,
      text: async () => 'unavailable',
    } as Response)

    await expect(
      collectModetourPriceInputsWithE2eFallback(
        'https://www.modetour.com/package/12345',
        FROM_YMD,
        TO_YMD,
      ),
    ).rejects.toBeInstanceOf(ModetourB2cApiError)

    expect(scrapeLiveCalendar).not.toHaveBeenCalled()
  })

  // 02:00 방어(2026-12-07): 달력을 못 읽은 0건과 진짜 빈 목록을 구분한다. 공급사 요청 0(가짜 fetch).
  describe('calendar failure vs real empty', () => {
    const URL = 'https://www.modetour.com/package/12345'
    const e2eEmpty = () => scrapeLiveCalendar.mockResolvedValueOnce({ rows: [], stderr: '' })

    it('2xx + result: [] (진짜 빈 목록) + E2E 도 0건 → collectFailure 없음(기존 삭제 판단 유지)', async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ result: [] }) } as Response)
      e2eEmpty()
      const out = await collectModetourPriceInputsWithE2eFallback(URL, FROM_YMD, TO_YMD)
      expect(out.inputs).toHaveLength(0)
      expect(out.collectFailure).toBeUndefined()
      expect(out.e2eAttempted).toBe(true)
    })
    it('2xx 인데 본문 null → result_not_array(productNo·200 기록), 0건이어도 실패로 표시', async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce({ ok: true, json: async () => null } as Response)
      e2eEmpty()
      const out = await collectModetourPriceInputsWithE2eFallback(URL, FROM_YMD, TO_YMD)
      expect(out.inputs).toHaveLength(0)
      expect(out.collectFailure).toEqual({ reason: 'result_not_array', productNo: '12345', httpStatus: 200 })
    })
    it('2xx 인데 result 가 배열이 아님 → result_not_array', async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ isOK: false }) } as Response)
      e2eEmpty()
      const out = await collectModetourPriceInputsWithE2eFallback(URL, FROM_YMD, TO_YMD)
      expect(out.collectFailure?.reason).toBe('result_not_array')
    })
    it('달력은 null 이어도 E2E 가 가격을 가져오면 정상 결과(실패 표시 없음)', async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce({ ok: true, json: async () => null } as Response)
      scrapeLiveCalendar.mockResolvedValueOnce({ rows: [{ date: ymdFromToday(20), adultPrice: 990000 }], stderr: '' })
      const out = await collectModetourPriceInputsWithE2eFallback(URL, FROM_YMD, TO_YMD)
      expect(out.inputs).toHaveLength(1)
      expect(out.collectFailure).toBeUndefined()
    })
    it('비2xx(503) 는 던진다 — 0건으로 바뀌지 않는다', async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce({ ok: false, status: 503, text: async () => 'x' } as Response)
      await expect(collectModetourPriceInputsWithE2eFallback(URL, FROM_YMD, TO_YMD)).rejects.toMatchObject({ status: 503 })
      expect(scrapeLiveCalendar).not.toHaveBeenCalled()
    })
    it('SD1 이 아닌 400 도 던진다', async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce({ ok: false, status: 400, text: async () => JSON.stringify({ errorMessages: [{ errorCode: 'X9' }] }) } as Response)
      await expect(collectModetourPriceInputsWithE2eFallback(URL, FROM_YMD, TO_YMD)).rejects.toBeInstanceOf(ModetourB2cApiError)
    })
    it('요청 예외(연결 실패)는 던진다', async () => {
      vi.mocked(global.fetch).mockRejectedValueOnce(new TypeError('fetch failed'))
      await expect(collectModetourPriceInputsWithE2eFallback(URL, FROM_YMD, TO_YMD)).rejects.toBeInstanceOf(TypeError)
    })
    it('SD1 + E2E 정상 0건 → 실패 표시 없음(단종 판단 기존대로)', async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ errorMessages: [{ errorCode: '상품이 존재하지 않습니다. [SD1]' }], isOK: false }),
      } as Response)
      e2eEmpty()
      const out = await collectModetourPriceInputsWithE2eFallback(URL, FROM_YMD, TO_YMD)
      expect(out.apiFailedSd1).toBe(true)
      expect(out.collectFailure).toBeUndefined()
    })
    it('빈 달력 + E2E 예외 → e2e_error 로 표시', async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ result: [] }) } as Response)
      scrapeLiveCalendar.mockRejectedValueOnce(new Error('playwright crashed'))
      const out = await collectModetourPriceInputsWithE2eFallback(URL, FROM_YMD, TO_YMD)
      expect(out.collectFailure).toEqual({ reason: 'e2e_error', productNo: '12345' })
    })
    it('주소 없음 → no_url 로 표시(요청 0)', async () => {
      const out = await collectModetourPriceInputsWithE2eFallback(null, FROM_YMD, TO_YMD)
      expect(out.inputs).toHaveLength(0)
      expect(out.collectFailure?.reason).toBe('no_url')
      expect(global.fetch).not.toHaveBeenCalled()
    })
  })
})
