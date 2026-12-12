/**
 * 한진관광 출발일별 가격·상태 — 02:00 정기 가격 창(lib/price-window-0200.ts) 전용 sweep. 봉실장 12/7 10:25 지시 ①.
 *
 * 한진은 API 대신 화면 방식만 쓴다(사장님 22:37 「한진은 API가 안될거야 화면녹화형으로 변경해」). 기존 화면 세션(lib/hanjintour-screen/collect.ts)을 그대로 쓴다:
 *  사람 경로 메인 메뉴 → 목록(상품 카드 확인, 분류 번호 dspCtgNo 는 목록 화면이 받은 목록 JSON 에서만 — category-resolve.ts) → 상세 → '출발일 변경' 모달.
 *  모달을 열 때 화면이 스스로 받는 달력 JSON(POST /api/v1/dp/display/calendar, eventCalendarList)에 전 출발일의 행사 번호·상태·성인가가 한 번에 들어온다
 *  (저장 원문 hanjintour/KW41B17 2026-12-07 02:30 KST: 38행·9개월). 그래서 날짜 칸은 누르지 않는다(maxDateClicks 0) — 상품당 화면 동작은 상세 열기·모달 열기·닫기뿐.
 *
 * 막힘: 화면 가드(lib/hanjintour-screen/guard.ts) — 동시 1(세션 1·탭 1), 동작 간격 4~7초, 시간당 300 동작(넘으면 대기), 고정 UA 1종,
 *  403·429·문서 5xx·차단 페이지·빈 화면·이동 실패(연결 실패)·요소 미표시면 즉시 멈춤, 재시도 없음. 멈추면 이 sweep 의 남은 상품은 돌지 않는다.
 *  예외 하나: 상세가 메인으로 넘어감(detail_not_rendered — 마감된 행사 번호로 연 경우, 2026-12-06 박스 실측)은 막힘이 아니라 그 상품만 실패로 넘긴다(내용 수집 content4 와 같은 처리).
 *
 * 쓰기: 출발일별 성인가·상태만(upsertHanjintourDeparturePriceStatus — 등록 경로와 같은 출발 키), 출발 캐시 재계산, lastPriceObservedAt(성공한 상품만, due 기준).
 *  상품 내용 칸(제목·일정·포함/불포함·사진 등)·아동/유아가·항공사는 쓰지 않는다. 가격은 달력 원문 값 그대로(추정 없음).
 *  단 하나: 출발공항 칸이 빈 상품은 이 화면이 이미 받은 event-detail 의 가는편 출발공항으로 채운다(lib/departure-airport-fill-1211-sweep.ts, 추가 요청 0).
 *  수집 실패(collectFailure: 화면 멈춤·달력 JSON 없음·분류 못 찾음)는 빈 목록으로 보지 않는다. 출발 행 삭제·비공개는 어떤 경우에도 하지 않는다(#274 모두 방어와 같은 원칙).
 */
import type { PrismaClient } from '@prisma/client'
import { createHanjintourCategoryResolver, hintTokens, type HanjintourCategoryResolve } from '@/lib/hanjintour-screen/category-resolve'
import type { HanjintourScreenSession } from '@/lib/hanjintour-screen/collect'
import type { HanjintourScreenNetworkRow, HanjintourScreenRaw } from '@/lib/hanjintour-screen/types'
import { parseHanjintourCalendar } from '@/lib/hanjintour-parse'
import { upsertHanjintourDeparturePriceStatus, type HanjintourDeparturePriceStatusRow } from '@/lib/hanjintour-register'
import { supplierDailySweepDueCutoff, supplierDailySweepDueOr, supplierDailySweepDueOrderBy } from '@/lib/supplier-daily-sweep-due'
import { kstTodayYmd } from '@/lib/calendar-ymd'
import { priceWindowShouldStopSupplier } from '@/lib/price-window-humanlike'

export type HanjinPriceSession = Pick<HanjintourScreenSession, 'collect' | 'visit' | 'stopped' | 'close'>

export type HanjinPriceProductResult = {
  productId: string
  originCode: string
  status: 'written' | 'empty' | 'collect_failure'
  /** collect_failure 사유: screen_stop:<사유> · detail_not_rendered · calendar_missing · no_evt · dsp_ctg_not_found 등 */
  reason: string | null
  departures: number
}

export type HanjinPriceSweepResult = {
  supplier: 'hanjintour'
  selected: number
  written: number
  empty: number
  collectFailures: number
  /** 화면 막힘으로 멈춘 사유(멈췄으면 남은 상품은 돌지 않음) */
  stoppedReason: string | null
  /** 시간 예산(HANJIN_PRICE_SWEEP_BUDGET_MS)을 넘겨 새 상품을 시작하지 않음(막힘 아님) */
  budgetExhausted: boolean
  screenActions: number | null
  products: HanjinPriceProductResult[]
}

type Db = Pick<PrismaClient, 'product' | 'productDeparture'>

export type HanjinPriceSweepDeps = {
  /** 테스트: 가짜 화면 세션. 없으면 실제 화면 세션(브라우저 1개, 공유 pacer) */
  session?: HanjinPriceSession
  /** 테스트: 출발 캐시 재계산 대신 */
  recompute?: (productId: string) => Promise<unknown>
  now?: () => Date
  screenActions?: () => number
  /** 테스트: 분류 번호 찾기(기본 createHanjintourCategoryResolver — 메인 메뉴 → 목록 화면) */
  resolveCategory?: (session: HanjinPriceSession, gdsNo: string, hints: string[]) => Promise<HanjintourCategoryResolve>
  /** 테스트용 예산(기본 HANJIN_PRICE_SWEEP_BUDGET_MS) */
  budgetMs?: number
  /**
   * 출발공항 칸 채우기(departure-airport-fill-1211) — 방금 받은 화면 원문으로 빈 칸만. 추가 요청 0. 기본: 실제 세션일 때만 실제 채우기, 테스트 세션이면 하지 않음
   */
  fillDepartureAirport?: (p: { id: string; originCode: string }, raw: HanjintourScreenRaw) => Promise<unknown>
}

/**
 * 한진 몫 시간 예산 2시간 30분. 창 실행 행은 공급사마다 한 번 갱신되고(price-window-0200.ts touch), 다른 작업은 그 행이 3시간
 * (RECOLLECT_1206_ACTIVE_STALE_MS) 지나면 끝난 것으로 본다 — 한진이 그보다 오래 돌아 다른 작업과 겹치지 않게 예산을 넘기면 새 상품을 시작하지 않는다
 * (남은 상품은 due 그대로 다음 날 02:00). 예상: 상품당 화면 동작 3~4(상세·모달·닫기)+분류 목록 화면(분류당 1회) → 120상품 약 520 동작,
 * 시간당 300 상한으로 약 1시간 45분~2시간.
 */
export const HANJIN_PRICE_SWEEP_BUDGET_MS = 150 * 60 * 1000

const CALENDAR_PATH = '/api/v1/dp/display/calendar'

/** 화면이 받은 달력 JSON(마지막 성공 응답)에서 출발일별 성인가·상태. 응답이 없으면 null(수집 실패 — 빈 목록과 구분) */
export function hanjinCalendarRowsFromScreen(network: readonly HanjintourScreenNetworkRow[], gdsNo: string, todayYmd: string): HanjintourDeparturePriceStatusRow[] | null {
  const hit = [...network].reverse().find((r) => r.status === 200 && r.path === CALENDAR_PATH && r.json != null && (r.requestBody ?? '').includes(gdsNo))
  if (!hit) return null
  const j = hit.json as { result?: unknown }
  if (j && typeof j === 'object' && j.result === false) return null
  const out: HanjintourDeparturePriceStatusRow[] = []
  for (const d of parseHanjintourCalendar(hit.json)) {
    if (d.date < todayYmd) continue
    const a = d.adultPrice
    if (a == null || !Number.isInteger(a) || a <= 0) continue
    out.push({ evtNo: d.evtNo, date: d.date, adultPrice: a, statusRaw: d.status })
  }
  return out
}

async function liveSession(): Promise<HanjinPriceSession> {
  const [{ createHanjintourScreenSession }, { getSharedScreenPacer }, { createHanjintourScreenBlockSink }, { uploadStorageObjectPrivate }] = await Promise.all([
    import('@/lib/hanjintour-screen/collect'),
    import('@/lib/hanjintour-screen/guard'),
    import('@/lib/hanjintour-screen/raw-store'),
    import('@/lib/object-storage'),
  ])
  return createHanjintourScreenSession({
    pacer: getSharedScreenPacer(),
    blockSink: createHanjintourScreenBlockSink((objectKey, body, contentType) => uploadStorageObjectPrivate({ objectKey, body, contentType })),
  })
}

export async function sweepDueHanjintourProducts(prisma: Db, opts: { limit: number }, deps: HanjinPriceSweepDeps = {}): Promise<HanjinPriceSweepResult> {
  const now = deps.now ?? (() => new Date())
  const startedMs = now().getTime()
  const budgetMs = deps.budgetMs ?? HANJIN_PRICE_SWEEP_BUDGET_MS
  const today = kstTodayYmd()
  const rows = await prisma.product.findMany({
    where: { registrationStatus: 'registered', originSource: 'hanjintour', OR: [...supplierDailySweepDueOr(supplierDailySweepDueCutoff(now().getTime()))] },
    orderBy: supplierDailySweepDueOrderBy(),
    take: opts.limit,
    select: { id: true, originCode: true, title: true, destination: true, primaryDestination: true, country: true, city: true },
  })
  const result: HanjinPriceSweepResult = { supplier: 'hanjintour', selected: rows.length, written: 0, empty: 0, collectFailures: 0, stoppedReason: null, budgetExhausted: false, screenActions: null, products: [] }
  if (rows.length === 0) return result
  const session = deps.session ?? (await liveSession())
  const categories = createHanjintourCategoryResolver()
  const resolveCategory = deps.resolveCategory ?? ((s: HanjinPriceSession, g: string, h: string[]) => categories.resolve(s as HanjintourScreenSession, g, h))
  const recompute =
    deps.recompute ??
    (async (productId: string) => {
      const { recomputeProductDepartureCacheSafe } = await import('@/lib/product-departure-cache')
      return recomputeProductDepartureCacheSafe(prisma as PrismaClient, productId, 'price-window-0200:hanjintour')
    })
  const fillAirport =
    deps.fillDepartureAirport ??
    (deps.session
      ? null
      : async (p: { id: string; originCode: string }, r: HanjintourScreenRaw) => {
          const { fillDepartureAirportFromWindowRaw } = await import('@/lib/departure-airport-fill-1211-sweep')
          return fillDepartureAirportFromWindowRaw(prisma as PrismaClient, { id: p.id, originSource: 'hanjintour', originCode: p.originCode }, r, now())
        })
  const fail = (p: (typeof rows)[number], reason: string) => {
    result.collectFailures += 1
    result.products.push({ productId: p.id, originCode: p.originCode ?? '', status: 'collect_failure', reason, departures: 0 })
  }
  try {
    for (const p of rows) {
      // 02:00 창 공급사 시간 예산(lib/price-window-0200.ts PRICE_WINDOW_SUPPLIER_BUDGET_MS)도 같이 본다 — 창 밖이면 null
      if (now().getTime() - startedMs >= budgetMs || priceWindowShouldStopSupplier('hanjintour') === 'time_budget') {
        result.budgetExhausted = true
        break
      }
      const stopped = session.stopped()
      if (stopped) {
        result.stoppedReason = stopped.reason
        break
      }
      const gdsNo = (p.originCode ?? '').trim()
      if (!gdsNo) {
        fail(p, 'no_origin_code')
        continue
      }
      // 상세 주소의 행사 번호: DB 의 가장 가까운 미래 출발(마감 행사로 열면 상세가 메인으로 넘어감)
      const evt = await prisma.productDeparture.findFirst({
        where: { productId: p.id, departureDate: { gte: new Date(`${today}T00:00:00.000Z`) }, supplierDepartureCodeCandidate: { not: null } },
        orderBy: { departureDate: 'asc' },
        select: { supplierDepartureCodeCandidate: true },
      })
      const evtNo = (evt?.supplierDepartureCodeCandidate ?? '').trim()
      if (!evtNo) {
        fail(p, 'no_evt')
        continue
      }
      const cat = await resolveCategory(session, gdsNo, hintTokens([p.title, p.destination, p.primaryDestination, p.country, p.city]))
      if (!cat.ok) {
        if (cat.reason === 'screen_stop') {
          result.stoppedReason = cat.stop ?? 'screen_stop'
          break
        }
        fail(p, cat.reason)
        continue
      }
      const raw: HanjintourScreenRaw = await session.collect({
        gdsNo,
        evtNo,
        dspCtgNo: cat.source.dspCtgNo,
        months: 1,
        maxDateClicks: 0,
        schedule: false,
        continueAfterDetailNotRendered: true,
      })
      if (raw.stop) {
        if (raw.stop.reason === 'detail_not_rendered') {
          fail(p, 'detail_not_rendered')
          continue
        }
        result.stoppedReason = raw.stop.reason
        fail(p, `screen_stop:${raw.stop.reason}`)
        break
      }
      const deps2 = hanjinCalendarRowsFromScreen(raw.network, gdsNo, today)
      if (deps2 == null) {
        fail(p, 'calendar_missing')
        continue
      }
      if (deps2.length === 0) {
        // 빈 달력: 아무것도 지우거나 비공개하지 않는다(다음 회차에 다시 본다)
        result.empty += 1
        result.products.push({ productId: p.id, originCode: gdsNo, status: 'empty', reason: null, departures: 0 })
        continue
      }
      const n = await upsertHanjintourDeparturePriceStatus(prisma, p.id, deps2)
      await recompute(p.id)
      await prisma.product.update({ where: { id: p.id }, data: { lastPriceObservedAt: now() } })
      result.written += 1
      result.products.push({ productId: p.id, originCode: gdsNo, status: 'written', reason: null, departures: n })
      // 출발공항 칸이 비어 있으면 이 화면 원문의 가는편 출발공항으로 채운다(같은 화면 — 추가 요청 0, 실패해도 수집은 계속)
      if (fillAirport) await fillAirport({ id: p.id, originCode: gdsNo }, raw).catch(() => undefined)
    }
  } finally {
    result.screenActions = deps.screenActions ? deps.screenActions() : null
    if (!deps.session) await session.close().catch(() => undefined)
  }
  return result
}
