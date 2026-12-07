/**
 * 서버에서 일차 글 채우기 실행(요청 행이 있을 때만) — 사장님 2026-12-07 23:33 「Railway 서버에 있는 Gemini 키로 서버에서 돌려」.
 * 요청 행 `register-day-text-fill-1207:request`(lastStartedAt) → 실행 행 `…:run` 선점. 새 요청이면 다시 돈다(이전 실행이 끝났을 때).
 * 대상: lib/__fixtures__/day-text-fill-targets-1207.json(에어텔·패키지 자유일·기준 다른 일정 요약 상품, 12/7 DB 읽기로 뽑음). 실제 대상 일차는 공통 함수가 다시 고른다.
 * 쓰기 전 상품별 백업은 NCloud 비공개 `day-text-fill-1207/<run시각>/backup/<productId>.json`, 보고서는 `day-text-fill-1207/<run시각>/report.json`.
 * 키가 없으면 실행 행을 잡지 않는다(키 값은 읽기만, 출력 안 함). Gemini 간격 없음·동시 3·429/결제 오류 멈춤.
 * REGRESSION-FREEZE[register-day-text-gemini-1207]: 서버 채우기도 공통 함수 — manifest
 */
import type { PrismaClient } from '@prisma/client'
import targets from '@/lib/__fixtures__/day-text-fill-targets-1207.json'
import { fillRegisterDayTexts, geminiDayTextGenerate, type DayTextFillReport } from '@/lib/register-day-text-persist'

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
    if (c.count !== 1) return { ran: false, why: 'already_claimed' }
  }
  const { uploadStorageObjectPrivate } = await import('@/lib/object-storage')
  const { rebuildProductPublicDetailPayload } = await import('@/lib/product-public-detail/persist-payload')
  const prefix = `${DAY_TEXT_FILL_1207.prefix}/${now.toISOString().replace(/[:.]/g, '-')}`
  const put = (key: string, v: unknown) =>
    uploadStorageObjectPrivate({ objectKey: `${prefix}/${key}`, body: Buffer.from(JSON.stringify(v), 'utf8'), contentType: 'application/json; charset=utf-8' })
  try {
    const report = await fillRegisterDayTexts(prisma, targets as string[], geminiDayTextGenerate, {
      concurrency: 3,
      backup: (id, data) => put(`backup/${id}.json`, data),
      afterWrite: (id) => rebuildProductPublicDetailPayload(id),
      onProgress: (r) => put('report.json', { ...r, finished: false }),
    })
    await put('report.json', { ...report, finished: true })
    return { ran: true, report, prefix }
  } finally {
    await prisma.scraperSupplierState.update({ where: { supplierKey: DAY_TEXT_FILL_1207.runKey }, data: { lastFinishedAt: new Date() } })
  }
}
