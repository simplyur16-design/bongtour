/**
 * 모두투어 내용 수집 실제 연결 — b2c-api HTTP(전역 fetch 가 가드로 바뀐 동안). DB 는 읽기만(등록 상태·미래 출발 pId SELECT).
 */
import type { PrismaClient } from '@prisma/client'
import { fetchModetourPidDetailRaw, modetourPidDetailMatchesPid } from '@/lib/modetour-departures'
import { fetchModetourRegisterDetailBundle } from '@/lib/modetour-register-api-detail'
import { fetchModetourOtherDepartureDatesWithStatus, fetchModetourScheduleListRaw } from '@/lib/register-facts/modetour'
import { addDaysUtcYmd, kstTodayYmd, RULE_A_WINDOW_DAYS } from '@/lib/product-sales-policy'
import { uploadStorageObjectPrivate } from '@/lib/object-storage'
import type { ModetourContentOps } from '@/lib/parse2/recollect/run-1207-modetour-content'

export function createLiveModetourContentOps(prisma: PrismaClient, httpCalls: () => number): ModetourContentOps {
  return {
    now: () => new Date(),
    async productState(productId) {
      const p = await prisma.product.findUnique({ where: { id: productId }, select: { registrationStatus: true } })
      return p ? (p.registrationStatus ?? 'unknown') : null
    },
    async collectContent(target) {
      // 요청 7회(상세·패키지·핵심포인트·선택관광·쇼핑·항공 구간 + 일정). 전역 fetch 가 가드라 동시 1·간격이 지켜진다.
      const b = await fetchModetourRegisterDetailBundle(target.originUrl, { includeOptShop: true, includeFlight: true })
      if (!b) return null
      const schedule = await fetchModetourScheduleListRaw(target.originUrl)
      return {
        originUrl: target.originUrl,
        detail: b.detailInfo,
        schedule,
        packageInfo: b.packageInfo,
        keyPoint: b.keyPointInfo,
        optionalTours: b.optionalTourList,
        shopping: b.shoppingList,
        flightRoutes: b.flightRoutes,
      }
    },
    async pickPricePids(productId) {
      const rows = await prisma.productDeparture.findMany({
        where: { productId, departureDate: { gte: new Date() }, localPriceText: { startsWith: 'modetour:pId=' } },
        orderBy: { departureDate: 'asc' },
        select: { localPriceText: true },
      })
      const pids = rows.map((r) => /pId=(\d+)/.exec(r.localPriceText ?? '')?.[1]).filter((x): x is string => !!x)
      if (pids.length <= 3) return pids
      return [pids[0]!, pids[Math.floor(pids.length / 2)]!, pids[pids.length - 1]!]
    },
    fetchCalendar: (originUrl) => {
      const from = kstTodayYmd()
      return fetchModetourOtherDepartureDatesWithStatus(originUrl, from, addDaysUtcYmd(from, RULE_A_WINDOW_DAYS))
    },
    // 출발마다 productNo=pId 로 1회. 응답의 단체번호가 pId 와 다르면 상세 값은 버리고 불일치 사실(받은 단체번호·출발일)만 보고서에 남긴다
    fetchPidDetail: async (_originUrl, pId) => {
      const d = await fetchModetourPidDetailRaw(pId)
      if (!d || modetourPidDetailMatchesPid(d, pId)) return d
      return { _pidMismatch: true, requestedPId: pId, receivedGroupNumber: d.groupNumber ?? null, receivedDepartureDate: d.departureDate ?? null }
    },
    async putPrivateJson(objectKey, value) {
      await uploadStorageObjectPrivate({ objectKey, body: Buffer.from(JSON.stringify(value), 'utf8'), contentType: 'application/json; charset=utf-8' })
    },
    httpCalls,
  }
}
