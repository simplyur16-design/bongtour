/**
 * 롯데관광 내용 수집 실제 연결 — 상세 조각 5갈래·월별 달력 HTTP(전역 fetch 가 가드로 바뀐 동안). DB 는 읽기만(이미 있는 godId·행사 코드 SELECT).
 * 목록 찾기는 기존 Playwright 목록 찾기(lib/register-listing-discover-lottetour.ts, 슬롯 1개씩 순차, 사이트 자체 사람 간격 13~19초)를 그대로 쓴다.
 */
import type { PrismaClient } from '@prisma/client'
import { fetchLottetourRegisterDetailBundle, fetchLottetourEvtListMonthHtmlOnce } from '@/lib/lottetour-register-api-detail'
import { parseLottetourEvtListAjaxHtml } from '@/lib/lottetour-departures'
import { extractLottetourMasterIdsFromBlob } from '@/lib/lottetour-paste-deterministic-patch'
import { fetchLottetourListingDetailUrlMap } from '@/lib/register-listing-discover-lottetour'
import { kstTodayYmd } from '@/lib/product-sales-policy'
import { uploadStorageObjectPrivate } from '@/lib/object-storage'
import { buildListingDiag, type ListingDiag } from '@/lib/parse2/recollect/listing-diag'
import { describeRecollectFetchError, recollectEndpointPath } from '@/lib/parse2/recollect/guard'
import { LotteListingStopError, type LotteContentOps, type LottePriceRaw } from '@/lib/parse2/recollect/run-1207-lottetour-content'

const PRICE_MAX_MONTHS = 4

function ymAdd(ymd: string, add: number): string {
  const y = Number(ymd.slice(0, 4))
  const m = Number(ymd.slice(5, 7)) - 1 + add
  return `${y + Math.floor(m / 12)}${String((m % 12) + 1).padStart(2, '0')}`
}

export function createLiveLotteContentOps(prisma: PrismaClient, httpCalls: () => number): LotteContentOps {
  return {
    now: () => new Date(),
    async known() {
      const rows = await prisma.product.findMany({ where: { originSource: 'lottetour' }, select: { originCode: true, originUrl: true } })
      const godIds = new Set<string>()
      const evtCds = new Set<string>()
      for (const r of rows) {
        if (r.originCode) evtCds.add(r.originCode.trim().toUpperCase())
        const ids = extractLottetourMasterIdsFromBlob(r.originUrl ?? '')
        if (ids.godId) godIds.add(ids.godId)
        if (ids.evtCd) evtCds.add(ids.evtCd.toUpperCase())
      }
      return { godIds, evtCds }
    },
    async discover(slot) {
      let map: Map<string, string[]>
      let diag: ListingDiag | undefined
      try {
        // listingMenu: 자유여행 슬롯만 FIT. 시드 주소는 비움(제외할 시드 없음)
        const payload = [{ id: slot.id, searchWord: slot.searchWord, seedOriginUrl: '', listingMenu: slot.kind === 'air_hotel_free' ? ('FIT' as const) : ('PKG' as const) }]
        map = await fetchLottetourListingDetailUrlMap(payload, { onDiag: (d) => void (diag = buildListingDiag(d)) })
      } catch (e) {
        throw new LotteListingStopError('listing_error', slot.id, describeRecollectFetchError(e), diag)
      }
      const urls = map.get(slot.id) ?? []
      if (urls.length === 0) throw new LotteListingStopError('listing_empty', slot.id, undefined, diag)
      return urls
    },
    async collectContent(c) {
      // 등록 코드와 같은 요청: 행사 코드 시드(달력 최대 4회) + 기본·핵심·일정·장소 조각. 전역 fetch 가 가드라 동시 1·간격이 지켜진다.
      const b = await fetchLottetourRegisterDetailBundle(c.url)
      if (!b) return null
      return {
        detailPath: recollectEndpointPath(c.url),
        godId: b.godId,
        evtCd: b.evtCd,
        godScheId: b.godScheId,
        basicAjaxHtml: b.basicAjaxHtml,
        coreInfoHtml: b.coreInfoHtml,
        scheduleAjaxHtml: b.scheduleAjaxHtml,
        spotListAjaxHtml: b.spotListAjaxHtml,
        evtListRow: b.evtListRow,
      }
    },
    async collectPrice(c): Promise<LottePriceRaw | null> {
      const today = kstTodayYmd()
      const out: LottePriceRaw = { months: [], departures: [] }
      for (let i = 0; i < PRICE_MAX_MONTHS && out.departures.length < 3; i += 1) {
        const depDt = ymAdd(today, i)
        const r = await fetchLottetourEvtListMonthHtmlOnce({ depDt, godId: c.godId, menuNos: c.menuNos, referer: c.url })
        const rows = r.html ? parseLottetourEvtListAjaxHtml(r.html, { depYm: depDt, godId: c.godId }).rows : []
        out.months.push({ depDt, status: r.status, rowCount: rows.length })
        for (const row of rows) {
          if (out.departures.length >= 3) break
          if (row.departDate > today && row.adultPrice > 0) out.departures.push({ evtCd: row.evtCd, ymd: row.departDate, row })
        }
      }
      return out.departures.length > 0 ? out : null
    },
    async putPrivateJson(objectKey, value) {
      await uploadStorageObjectPrivate({ objectKey, body: Buffer.from(JSON.stringify(value), 'utf8'), contentType: 'application/json; charset=utf-8' })
    },
    httpCalls,
  }
}
