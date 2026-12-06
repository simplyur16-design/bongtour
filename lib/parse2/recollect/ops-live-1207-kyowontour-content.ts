/**
 * 교원이지 내용 수집 실제 연결 — 상세 HTML·탭 원문·달력 HTTP(전역 fetch 가 가드로 바뀐 동안). DB 는 읽기만(이미 있는 상품코드 SELECT).
 * 목록 찾기는 기존 Playwright 목록 찾기(lib/register-listing-discover-kyowontour.ts, 슬롯 1개씩 순차, 사이트 자체 사람 간격 10~16초)를 그대로 쓴다.
 */
import type { PrismaClient } from '@prisma/client'
import { buildKyowontourDepartDateHeaders, postDifferentDepartDateMonth } from '@/lib/kyowontour-departures'
import { fetchKyowontourListingDetailUrlMap } from '@/lib/register-listing-discover-kyowontour'
import { extractKyowontourHiddenFieldsFromDetailHtml, extractTabDetailFromTabData, fetchKyowontourTourEventTabData } from '@/lib/kyowontour-tour-event-tab-data'
import { kstTodayYmd } from '@/lib/product-sales-policy'
import { uploadStorageObjectPrivate } from '@/lib/object-storage'
import { buildListingDiag, type ListingDiag } from '@/lib/parse2/recollect/listing-diag'
import { describeRecollectFetchError, recollectEndpointPath } from '@/lib/parse2/recollect/guard'
import { KyowonListingStopError, kyowonTourCodeOfUrl, type KyowonContentOps, type KyowonHidden, type KyowonPriceRaw } from '@/lib/parse2/recollect/run-1207-kyowontour-content'

const TAB_IDS = ['goodsEvtTab_1', 'goodsEvtTab_2', 'goodsEvtTab_3', 'goodsEvtTab_7']
const PRICE_TIMEOUT_MS = 25_000

const ymdCompact = (s: string) => s.replace(/\D/g, '').slice(0, 8)

function nextMonthYm(ym: string): string {
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(4, 6))
  return m >= 12 ? `${y + 1}01` : `${y}${String(m + 1).padStart(2, '0')}`
}

/** 앞·가운데·끝 최대 3개 */
function pick3<T>(xs: T[]): T[] {
  if (xs.length <= 3) return xs
  return [xs[0]!, xs[Math.floor(xs.length / 2)]!, xs[xs.length - 1]!]
}

export function createLiveKyowonContentOps(prisma: PrismaClient, httpCalls: () => number): KyowonContentOps {
  return {
    now: () => new Date(),
    async knownTourCodes() {
      const rows = await prisma.product.findMany({ where: { originSource: 'kyowontour' }, select: { originCode: true, originUrl: true } })
      const out = new Set<string>()
      for (const r of rows) {
        if (r.originCode) out.add(r.originCode.trim().toUpperCase())
        const c = kyowonTourCodeOfUrl(r.originUrl ?? '')
        if (c) out.add(c.toUpperCase())
      }
      return out
    },
    async discover(slot) {
      let map: Map<string, string[]>
      let diag: ListingDiag | undefined
      try {
        // listingMenu 는 기존 목록 찾기 규칙(자유일정=FIT, 그 외 PKG). 시드 주소는 비움(제외할 시드 없음)
        const payload = [{ id: slot.id, searchWord: slot.searchWord, seedOriginUrl: '', listingMenu: slot.kind === 'air_hotel_free' ? 'FIT' : 'PKG' }]
        map = await fetchKyowontourListingDetailUrlMap(payload, { onDiag: (d) => void (diag = buildListingDiag(d)) })
      } catch (e) {
        throw new KyowonListingStopError('listing_error', slot.id, describeRecollectFetchError(e), diag)
      }
      const urls = map.get(slot.id) ?? []
      if (urls.length === 0) throw new KyowonListingStopError('listing_empty', slot.id, undefined, diag)
      return urls
    },
    async collectContent(originUrl) {
      const res = await fetch(originUrl, { headers: { Accept: 'text/html,application/xhtml+xml' }, signal: AbortSignal.timeout(25_000) })
      const detailHtml = await res.text()
      const hidden = extractKyowontourHiddenFieldsFromDetailHtml(detailHtml)
      const detailPath = recollectEndpointPath(originUrl)
      if (!hidden) return { detailPath, detailHtml, hidden: null, tabs: { core: null, schedule: null, reservation: null, optShop: null } }
      const { data } = await fetchKyowontourTourEventTabData(hidden, TAB_IDS, { refererUrl: originUrl })
      return {
        detailPath,
        detailHtml,
        hidden,
        tabs: {
          core: extractTabDetailFromTabData(data, 'goodsEvtTab_1'),
          schedule: extractTabDetailFromTabData(data, 'goodsEvtTab_2'),
          reservation: extractTabDetailFromTabData(data, 'goodsEvtTab_3'),
          optShop: extractTabDetailFromTabData(data, 'goodsEvtTab_7'),
        },
      }
    },
    async collectPrice(hidden: KyowonHidden, originUrl): Promise<KyowonPriceRaw | null> {
      const headers = buildKyowontourDepartDateHeaders({ refererUrl: originUrl })
      const today = ymdCompact(kstTodayYmd())
      const call = (ym: string, departDate: string) =>
        postDifferentDepartDateMonth({ masterCode: hidden.masterCode, departMonth: ym, departDate, timeoutMs: PRICE_TIMEOUT_MS, headers, maxRetries: 1 })
      let ym = today.slice(0, 6)
      let seedRes = await call(ym, `${ym}01`)
      let future = seedRes.monthEvtYmds.filter((d) => d > today).sort()
      if (future.length === 0) {
        // 이번 달에 남은 출발이 없으면 다음 달 시드 1회만 더 본다
        ym = nextMonthYm(ym)
        seedRes = await call(ym, `${ym}01`)
        future = seedRes.monthEvtYmds.filter((d) => d > today).sort()
      }
      if (future.length === 0) return null
      const out: KyowonPriceRaw = { seed: { ym, httpStatus: seedRes.httpStatus, monthEvtCount: seedRes.monthEvtYmds.length }, departures: [] }
      for (const ymd of pick3(future)) {
        const r = await call(ymd.slice(0, 6), ymd)
        out.departures.push({ ymd, dayAirList: r.dayAirList })
      }
      return out
    },
    async putPrivateJson(objectKey, value) {
      await uploadStorageObjectPrivate({ objectKey, body: Buffer.from(JSON.stringify(value), 'utf8'), contentType: 'application/json; charset=utf-8' })
    },
    httpCalls,
  }
}
