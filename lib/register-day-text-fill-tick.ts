/**
 * 서버에서 일차 글 채우기 실행(요청 행이 있을 때만) — 사장님 2026-12-07 23:33 「Railway 서버에 있는 Gemini 키로 서버에서 돌려」.
 * 요청 행 `register-day-text-fill-1207:request`(lastStartedAt) → 실행 행 `…:run` 선점. 새 요청이면 다시 돈다(이전 실행이 끝났을 때).
 * 대상: lib/__fixtures__/day-text-fill-targets-1207.json(에어텔·패키지 자유일·기준 다른 일정 요약 상품, 12/7 DB 읽기로 뽑음). 실제 대상 일차는 공통 함수가 다시 고른다.
 * 쓰기 전 상품별 백업은 NCloud 비공개 `day-text-fill-1207/<run시각>/backup/<productId>.json`, 보고서는 `day-text-fill-1207/<run시각>/report.json`.
 * 키가 없으면 실행 행을 잡지 않는다(키 값은 읽기만, 출력 안 함). Gemini 간격 없음·동시 3·429/결제 오류 멈춤.
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 서버 채우기도 공통 함수 — manifest
 */
import type { PrismaClient } from '@prisma/client'
import { reclaimStaleRun } from '@/lib/scraper-state-stale-reclaim'
import targets from '@/lib/__fixtures__/day-text-fill-targets-1207.json'
import { fillRegisterDayTexts, geminiDayTextGenerate, type DayTextFillReport } from '@/lib/register-day-text-persist'
import {
  DAY_TEXT_FILL_STATE_KEY,
  applyDayTextResult,
  dayKey,
  prevRequestCompleted,
  loadDayTextFillState,
  shouldSkipDayTextDay,
  summarizeDayTextFailing,
} from '@/lib/register-day-text-fill-state'

export const DAY_TEXT_FILL_1207 = { requestKey: 'register-day-text-fill-1207:request', runKey: 'register-day-text-fill-1207:run', prefix: 'day-text-fill-1207' }

export async function tickDayTextFill1207(prisma: PrismaClient): Promise<{ ran: false; why: string } | { ran: true; report: DayTextFillReport; prefix: string }> {
  const req = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: DAY_TEXT_FILL_1207.requestKey } })
  if (!req?.lastStartedAt) return { ran: false, why: 'not_requested' }
  if (!(process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '').trim()) return { ran: false, why: 'no_key' }
  const now = new Date()
  const prev = await prisma.scraperSupplierState.findUnique({ where: { supplierKey: DAY_TEXT_FILL_1207.runKey } })
  if (!prev) {
    try {
      await prisma.scraperSupplierState.create({ data: { supplierKey: DAY_TEXT_FILL_1207.runKey, lastStartedAt: now } })
    } catch {
      return { ran: false, why: 'already_claimed' }
    }
  } else {
    const c = await prisma.scraperSupplierState.updateMany({
      where: { supplierKey: DAY_TEXT_FILL_1207.runKey, lastFinishedAt: { not: null }, lastStartedAt: { lt: req.lastStartedAt } },
      data: { lastStartedAt: now, lastFinishedAt: null },
    })
    // 배포로 죽은 실행은 이어서(같은 대상, 이미 기준을 맞춘 일차는 공통 함수가 다시 고르지 않음) — scraper-state-stale-reclaim-1208
    if (c.count !== 1 && !(await reclaimStaleRun(prisma, DAY_TEXT_FILL_1207.runKey, prev, now))) return { ran: false, why: 'already_claimed' }
  }
  const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
  const { rebuildProductPublicDetailPayload } = await import('@/lib/product-public-detail/persist-payload')
  const { generateFitItineraryForProduct } = await import('@/lib/fit-itinerary-generate-for-product')
  const { isAirHotelFitItineraryProduct } = await import('@/lib/air-hotel-product-ssot')
  const { DAY_TEXT_STOP_RE } = await import('@/lib/register-day-text-gemini')
  const prefix = `${DAY_TEXT_FILL_1207.prefix}/${now.toISOString().replace(/[:.]/g, '-')}`
  const put = (key: string, v: unknown) =>
    uploadStorageObjectPrivate({ objectKey: `${prefix}/${key}`, body: Buffer.from(JSON.stringify(v), 'utf8'), contentType: 'application/json; charset=utf-8' })
  // 진행 상태(NCloud 한 파일): 재시작하면 처리한 상품은 건너뛰고, 같은 날 반복 실패는 상한에서 멈춘다
  const { readStorageObject } = await import('@/lib/object-storage')
  const requestAt = req.lastStartedAt.toISOString()
  const prevRaw: unknown = await readStorageObject(DAY_TEXT_FILL_STATE_KEY).then((b) => JSON.parse(b.toString('utf8'))).catch(() => null)
  const st = loadDayTextFillState(prevRaw, requestAt)
  // 실패한 날만 다시(사장님 2026-12-08 04:18 「남은 4일 다시 만들어」): 앞 요청이 대상 상품을 모두 처리했으면 새 요청은 그때 실패로 남은 날만 대상.
  // 다른 날(이미 저장된 정상 글)은 대상에서 빠져 덮어쓰지 않는다. 재시작해도 같은 목록을 쓴다(상태 파일에 저장).
  const allIds = targets as string[]
  if (!st.retryOnly && prevRequestCompleted(prevRaw, requestAt, allIds)) st.retryOnly = Object.keys(st.failing)
  const retryKeys = st.retryOnly ? new Set(st.retryOnly) : null
  const retryProducts = retryKeys ? new Set([...retryKeys].map((k) => k.split(':')[0])) : null
  const visited = new Set(st.visited)
  const saveState = () =>
    uploadStorageObjectPrivate({ objectKey: DAY_TEXT_FILL_STATE_KEY, body: Buffer.from(JSON.stringify(st), 'utf8'), contentType: 'application/json; charset=utf-8' })
  const withSummary = (r: DayTextFillReport, finished: boolean) => ({ ...r, finished, resumedSkippedProducts: visited.size, retryOnlyDays: st.retryOnly?.length ?? null, ...summarizeDayTextFailing(st) })
  try {
    const report = await fillRegisterDayTexts(prisma, targets as string[], geminiDayTextGenerate, {
      concurrency: 3,
      skipProduct: (id) => visited.has(id) || (retryProducts !== null && !retryProducts.has(id)),
      skipDay: (id, day) => shouldSkipDayTextDay(st, id, day) || (retryKeys !== null && !retryKeys.has(dayKey(id, day))),
      forceDay: retryKeys ? (id, day) => retryKeys.has(dayKey(id, day)) : undefined,
      onResult: async (id, r) => {
        applyDayTextResult(st, id, r)
        if (r.status === 'generated' || r.status === 'nothing_to_do' || r.status === 'skipped_domestic') visited.add(id)
        if (st.visited.length % 3 === 0 || r.failures?.length) await saveState()
      },
      backup: (id, data) => put(`backup/${id}.json`, data),
      afterWrite: (id) => rebuildProductPublicDetailPayload(id),
      // 사장님 2026-12-08 00:04 「넣어야지」「원래있던거잖아」: Fit(항목 카드·추정 금액)이 없는 에어텔은 기존 생성기로 먼저 만든다(기존 Fit 은 건너뜀, 삭제·교체 0)
      prepare: async (id) => {
        const p = await prisma.product.findUnique({ where: { id }, select: { productType: true, listingKind: true } })
        if (!p || !isAirHotelFitItineraryProduct(p)) return
        if (await prisma.fitItineraryMaster.findUnique({ where: { productId: id }, select: { id: true } })) return
        const r = await generateFitItineraryForProduct(id)
        const msg = 'detail' in r ? String((r as { detail?: unknown }).detail ?? '') : ''
        if (!r.success && DAY_TEXT_STOP_RE.test(msg)) return { stop: msg.slice(0, 200) }
      },
      onProgress: (r) => put('report.json', withSummary(r, false)),
    })
    await saveState()
    await put('report.json', withSummary(report, true))
    return { ran: true, report, prefix }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: DAY_TEXT_FILL_1207.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
