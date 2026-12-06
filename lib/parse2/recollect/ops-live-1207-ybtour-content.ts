/**
 * 노랑풍선 내용 수집 실제 연결 — papi HTTP(전역 fetch 가 가드로 바뀐 동안). DB 는 읽기만(등록 상태·미래 출발 evCd SELECT).
 */
import type { PrismaClient } from '@prisma/client'
import { fetchYbtourEventPrice } from '@/lib/ybtour-api-departures'
import { fetchYbtourRegisterDetailBundle } from '@/lib/ybtour-register-api-detail'
import { uploadStorageObjectPrivate } from '@/lib/object-storage'
import type { YbtourContentOps } from '@/lib/parse2/recollect/run-1207-ybtour-content'

export function createLiveYbtourContentOps(prisma: PrismaClient, httpCalls: () => number): YbtourContentOps {
  return {
    now: () => new Date(),
    async productState(productId) {
      const p = await prisma.product.findUnique({ where: { id: productId }, select: { registrationStatus: true } })
      return p ? (p.registrationStatus ?? 'unknown') : null
    },
    async collectContent(target) {
      const url = `https://prdt.ybtour.co.kr/product/detailPackage?menu=PKG&evCd=${encodeURIComponent(target.evCd)}&goodsCd=${encodeURIComponent(target.code)}`
      const b = await fetchYbtourRegisterDetailBundle(url, { originCode: target.code, includeOptShop: true, includeTourDetail: true })
      return b ? { evCd: target.evCd, notice: b.notice, schedule: b.schedule, tourDetail: b.tourDetail, optionalTourDetail: b.optionalTourDetail } : null
    },
    async pickPriceEvCds(productId) {
      const rows = await prisma.productDeparture.findMany({
        where: { productId, departureDate: { gte: new Date() }, localPriceText: { startsWith: 'ybtour:' } },
        orderBy: { departureDate: 'asc' },
        select: { localPriceText: true },
      })
      const evs = rows.map((r) => /evCd=([^\s]+)/.exec(r.localPriceText ?? '')?.[1]).filter((x): x is string => !!x)
      if (evs.length <= 3) return evs
      return [evs[0]!, evs[Math.floor(evs.length / 2)]!, evs[evs.length - 1]!]
    },
    fetchPrice: (evCd, referer) => fetchYbtourEventPrice(evCd, referer),
    async putPrivateJson(objectKey, value) {
      await uploadStorageObjectPrivate({ objectKey, body: Buffer.from(JSON.stringify(value), 'utf8'), contentType: 'application/json; charset=utf-8' })
    },
    httpCalls,
  }
}
