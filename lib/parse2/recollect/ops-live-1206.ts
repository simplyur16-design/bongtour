/**
 * 재수집 1회 실행기의 운영 구현. 공급사 요청은 모두 guard 로 들어간다:
 * - 한진: 화면 방식(lib/hanjintour-screen, 사장님 22:37 '한진은 API가 안될거야 화면녹화형으로 변경해') — 브라우저 1개·동시 1·4~7초·고정 UA·막힘 즉시 멈춤
 * - 하나·모두·참좋은·노랑: 수집 함수가 전역 fetch 를 쓰므로 실행기(trigger-1206.ts)가 실행 동안 전역 fetch 를 guard 로 바꾼다.
 * 가격은 공급사 API 수집 함수만 쓴다(E2E·Playwright 폴백 함수는 import 하지 않음). 출발 행은 upsert 만(prune 없음).
 */
import type { PrismaClient } from '@prisma/client'
import { createHanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import { getSharedScreenPacer } from '@/lib/hanjintour-screen/guard'
import { createHanjintourScreenBlockSink } from '@/lib/hanjintour-screen/raw-store'
import { createHanjintourCategoryResolver, hintTokens } from '@/lib/hanjintour-screen/category-resolve'
import { parseHanjintourFlightsFromEventDetail } from '@/lib/flight-parser-hanjintour'
import { addDaysUtcYmd, kstTodayYmd } from '@/lib/calendar-ymd'
import { RULE_A_WINDOW_DAYS } from '@/lib/product-sales-policy'
import { departureInputToYmd, resolveHanatourAdminE2eMonthsForward } from '@/lib/scrape-date-bounds'
import { buildHanatourKstTargetMonths } from '@/lib/hanatour-departures'
import {
  collectHanatourApiDepartureInputsForMonths,
  parseHanatourPkgCdFromUrl,
} from '@/lib/hanatour-api-departures'
import { collectModetourApiDepartureInputs } from '@/lib/modetour-price-collect'
import { collectVerygoodHxrOnlyForDateRange } from '@/lib/verygoodtour-price-collect'
import { normalizeVerygoodtourDetailUrlForCollect } from '@/lib/verygoodtour-detail-url-health'
import { collectYbtourByGoodsApiDepartureInputsForUrl } from '@/lib/ybtour-api-departures'
import { fetchYbtourRegisterDetailBundle, ybtourScheduleBundleToRegisterSchedule } from '@/lib/ybtour-register-api-detail'
import { resolveSupplierProductTripDuration } from '@/lib/supplier-trip-duration'
import { isAirHotelProduct } from '@/lib/air-hotel-product-ssot'
import { recomputeProductDepartureCacheSafe } from '@/lib/product-departure-cache'
import * as updHanatour from '@/lib/upsert-product-departures-hanatour'
import * as updModetour from '@/lib/upsert-product-departures-modetour'
import * as updVerygood from '@/lib/upsert-product-departures-verygoodtour'
import * as updYbtour from '@/lib/upsert-product-departures-ybtour'
import { uploadStorageObjectPrivate } from '@/lib/object-storage'
import { buildDetailUrl } from '@/lib/admin-departure-rescrape'
import type { RecollectOps } from '@/lib/parse2/recollect/run-1206'
import type { RecollectTarget } from '@/lib/parse2/recollect/targets-1206'

/** 한진 화면 동작 간격은 대상 사이에도 이어진다(브라우저를 대상마다 새로 띄워도 간격·시간당 상한 유지) */
const hanjinScreenPacer = getSharedScreenPacer()

type DepTarget = Extract<RecollectTarget, { kind: 'departure-price' | 'ybtour-schedule' }>
type DepInput = updHanatour.DepartureInput

const PRODUCT_CACHE_SELECT = {
  priceFrom: true,
  minBookableAdultPrice: true,
  nextBookableDepartureAt: true,
  bookableDepartureCount: true,
  hasBookableDepartures: true,
  lastFutureDepartureDate: true,
  noFutureDepartureConfirmedAt: true,
  lastPriceObservedAt: true,
} as const

function detailUrlFor(target: DepTarget, originUrl: string | null): string {
  const stored = (originUrl ?? '').trim()
  const base = stored.startsWith('http') ? stored : buildDetailUrl(target.supplier, target.code)
  if (target.supplier === 'verygoodtour') return normalizeVerygoodtourDetailUrlForCollect(base)
  if (target.supplier === 'ybtour') {
    try {
      const u = new URL(base)
      if (/prdt\.ybtour\.co\.kr$/i.test(u.hostname) && u.pathname.includes('detailPackage') && !u.searchParams.get('goodsCd')) {
        u.searchParams.set('goodsCd', target.code)
        if (!u.searchParams.get('menu')) u.searchParams.set('menu', 'PKG')
      }
      return u.toString()
    } catch {
      return base
    }
  }
  return base
}

function pricedInWindow(inputs: DepInput[], fromYmd: string, toYmd: string): DepInput[] {
  return inputs.filter((x) => {
    const d = departureInputToYmd(x.departureDate)
    return d != null && d >= fromYmd && d <= toYmd && typeof x.adultPrice === 'number' && x.adultPrice > 0
  })
}

function upsertModule(supplier: DepTarget['supplier']) {
  if (supplier === 'hanatour') return updHanatour
  if (supplier === 'modetour') return updModetour
  if (supplier === 'verygoodtour') return updVerygood
  return updYbtour
}

export type LiveRecollectOpsOptions = {
  /**
   * 한진 화면 범위. 기본 { months: 0, schedule: false } = 상세 화면만(항공).
   * 1206c 첫 1건 시험은 { months: 1, schedule: true } 로 달력 첫 달 칸·카드·일정까지 남겨 비교표(출발일 수·성인/아동/유아·상태·항공)를 만든다.
   */
  hanjinScreen?: { months: number; schedule: boolean; maxDateClicks?: number }
}

/** 막힘 화면 저장(비공개) — hanjintour-screen-block/<코드>/<시각>.html·.png·.json */
const hanjinBlockSink = createHanjintourScreenBlockSink((objectKey, body, contentType) =>
  uploadStorageObjectPrivate({ objectKey, body, contentType }),
)

export function createLiveRecollectOps(prisma: PrismaClient, opts: LiveRecollectOpsOptions = {}): RecollectOps {
  const hanjinScope = opts.hanjinScreen ?? { months: 0, schedule: false }
  // 분류 번호(dspCtgNo)는 메뉴 → 목록 화면에서 확인한 것만(이 실행 동안 캐시)
  const hanjinCategories = createHanjintourCategoryResolver()
  const window = () => {
    const from = kstTodayYmd()
    return { from, to: addDaysUtcYmd(from, RULE_A_WINDOW_DAYS) }
  }
  return {
    now: () => new Date(),

    async productExists(productId) {
      return (await prisma.product.count({ where: { id: productId } })) === 1
    },

    async snapshotTargetFields(target) {
      if (target.kind === 'hanjin-flight') {
        return prisma.product.findUnique({ where: { id: target.productId }, select: { id: true, rawMeta: true } })
      }
      const [product, departures] = await Promise.all([
        prisma.product.findUnique({ where: { id: target.productId }, select: { id: true, ...PRODUCT_CACHE_SELECT } }),
        prisma.productDeparture.findMany({ where: { productId: target.productId }, orderBy: { departureDate: 'asc' } }),
      ])
      return { product, departures }
    },

    async putPrivateJson(objectKey, value) {
      await uploadStorageObjectPrivate({
        objectKey,
        body: Buffer.from(JSON.stringify(value), 'utf8'),
        contentType: 'application/json; charset=utf-8',
      })
    },

    async collectHanjinFlight(target) {
      // 상세 화면(gdsNo+evtNo)을 사람처럼 열고, 화면이 받은 행사 상세(event-detail) 원문에서 항공을 읽는다.
      const session = createHanjintourScreenSession({ pacer: hanjinScreenPacer, blockSink: hanjinBlockSink })
      try {
        // 사람 경로: 메인 메뉴 → 목록(상품 카드 확인) → 상세. 힌트는 DB 값(제목·목적지·나라·도시) — 목록 칸 고르는 순서에만 쓰고, 값은 목록 JSON 에서 확인
        const p = await prisma.product.findUnique({
          where: { id: target.productId },
          select: { title: true, destination: true, primaryDestination: true, country: true, city: true },
        })
        const cat = await hanjinCategories.resolve(
          session,
          target.code,
          hintTokens([p?.title, p?.destination, p?.primaryDestination, p?.country, p?.city]),
        )
        if (!cat.ok) {
          const stopped = session.stopped()
          if (cat.reason === 'screen_stop' && stopped) {
            return {
              flight: null,
              screenStop: stopped.reason,
              screenStopUrl: stopped.url,
              screenBlockKeys: stopped.artifacts ?? [],
            }
          }
          return { flight: null, skipReason: `${cat.reason} tried=${cat.tried.join(',') || '-'}` }
        }
        const raw = await session.collect({
          gdsNo: target.code,
          evtNo: target.evtNo,
          dspCtgNo: cat.source.dspCtgNo,
          months: hanjinScope.months,
          schedule: hanjinScope.schedule,
          maxDateClicks: hanjinScope.maxDateClicks,
        })
        const hit = [...raw.network]
          .reverse()
          .find((n) => n.status === 200 && n.path === '/api/v1/dp/display/event-detail' && (n.query ?? '').includes(target.evtNo) && n.json != null)
        return {
          flight: hit ? parseHanjintourFlightsFromEventDetail(hit.json) : null,
          screenRaw: { ...raw, category: cat.source },
          screenStop: raw.stop?.reason ?? null,
          screenStopUrl: raw.stop?.url ?? null,
          screenBlockKeys: raw.stop?.artifacts ?? [],
        }
      } finally {
        await session.close()
      }
    },

    async writeHanjinFlight(productId, flight, meta) {
      await prisma.$transaction(async (tx) => {
        const row = await tx.product.findUnique({ where: { id: productId }, select: { rawMeta: true } })
        let rm: Record<string, unknown> = {}
        try {
          const parsed = row?.rawMeta ? (JSON.parse(row.rawMeta) as unknown) : {}
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) rm = parsed as Record<string, unknown>
        } catch {
          throw new Error(`rawMeta_not_json ${productId}`)
        }
        const ss = (rm.structuredSignals && typeof rm.structuredSignals === 'object' ? rm.structuredSignals : {}) as Record<string, unknown>
        const f = flight as { outbound?: { flightNo?: string | null } | null; inbound?: { flightNo?: string | null } | null; airlineName?: string | null }
        const nextSs: Record<string, unknown> = { ...ss, flightStructured: flight }
        if (!ss.outboundFlightNo && f.outbound?.flightNo) nextSs.outboundFlightNo = f.outbound.flightNo
        if (!ss.inboundFlightNo && f.inbound?.flightNo) nextSs.inboundFlightNo = f.inbound.flightNo
        if (!ss.airlineName && f.airlineName) nextSs.airlineName = f.airlineName
        const next = { ...rm, structuredSignals: nextSs, parse2Recollect1206: { at: meta.at, rawKeys: meta.rawKeys } }
        await tx.product.update({ where: { id: productId }, data: { rawMeta: JSON.stringify(next) } })
      })
    },

    async collectDepartures(target, _fetchImpl) {
      const p = await prisma.product.findUnique({
        where: { id: target.productId },
        select: { originUrl: true, originCode: true, duration: true, tripNights: true, tripDays: true, listingKind: true, productType: true },
      })
      if (!p) return { inputs: [], futureEvCd: null }
      const { from, to } = window()
      const url = detailUrlFor(target, p.originUrl)
      let inputs: DepInput[] = []
      if (target.supplier === 'hanatour') {
        const pkgCd = parseHanatourPkgCdFromUrl(url) ?? target.code
        const months = buildHanatourKstTargetMonths(resolveHanatourAdminE2eMonthsForward())
        const adminTravelScope = isAirHotelProduct(p) ? 'air_hotel_free' : (p.listingKind ?? '').trim() === 'travel' ? 'overseas' : null
        inputs = (await collectHanatourApiDepartureInputsForMonths(pkgCd, months, { adminTravelScope })).inputs
      } else if (target.supplier === 'modetour') {
        inputs = (await collectModetourApiDepartureInputs(url, from, to)).inputs
      } else if (target.supplier === 'verygoodtour') {
        inputs = (await collectVerygoodHxrOnlyForDateRange(url, from, to, { expectedTripDuration: resolveSupplierProductTripDuration(p) })).inputs
      } else {
        inputs = (
          await collectYbtourByGoodsApiDepartureInputsForUrl(url, from, to, {
            originCode: target.code,
            enrichEvCdPrice: true,
            expectedTripDuration: resolveSupplierProductTripDuration(p),
          })
        ).inputs
      }
      const priced = pricedInWindow(inputs, from, to)
      const future = priced.find((x) => String(x.supplierDepartureCodeCandidate ?? '').startsWith('ybtour:'))
      const futureEvCd = future ? String(future.supplierDepartureCodeCandidate).slice('ybtour:'.length) || null : null
      return { inputs: priced, futureEvCd }
    },

    async writeDepartures(target, inputs) {
      const mod = upsertModule(target.supplier)
      const n = await mod.upsertProductDepartures(prisma, target.productId, inputs as DepInput[])
      await recomputeProductDepartureCacheSafe(prisma, target.productId, `parse2-recollect-1206:${target.supplier}`)
      return n
    },

    async collectYbtourSchedule(target, evCd, _fetchImpl) {
      const url = `https://prdt.ybtour.co.kr/product/detailPackage?menu=PKG&evCd=${encodeURIComponent(evCd)}&goodsCd=${encodeURIComponent(target.code)}`
      const bundle = await fetchYbtourRegisterDetailBundle(url, { originCode: target.code, includeTourDetail: false })
      const sch = bundle?.schedule
      if (!sch) return { dayCount: null }
      const days = ybtourScheduleBundleToRegisterSchedule(sch.scheduleDetail ?? [], sch.scheduleDetailTm ?? [])
      return { dayCount: days.length }
    },
  }
}
