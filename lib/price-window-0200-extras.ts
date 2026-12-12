/**
 * 02:00 정기 창 추가 단계 — 사장님 2026-12-12 09:09 「제안대로 빌드·CI 실시간 검사와 서버 크론 3개는 02:00 안으로 옮기고」.
 * 가격 sweep(runPriceWindow)이 끝난 뒤 같은 02:00 문맥(lib/supplier-request-gate.ts) 안에서 하나씩 순서대로 돈다:
 *  1) 공급사 실시간 검사 18개(예전 CI) — lib/price-window-0200-live-checks.ts
 *  2) 한진 신규 수집(예전 KST 10:30 cron) — runHanjintourDailyIngestInPriceWindow
 *  3) 모두투어 1207 재수집 기존 키 content3·pidcheck(예전 5분 cron, 요청 행 있을 때만·평생 1번)
 *  4) 등록대기 사진 전 단계 야간 수집(예전 22시~10시 매분 cron) — runRegisterPrePhotoIngestInPriceWindow
 *  5) 교원 핵심 포인트 원문(저장 원문 없는 교원 상품만, 교원 하룻밤 몫 남은 만큼만) — lib/kyowontour-keypoints-0200.ts
 * 한 단계가 실패해도 다음 단계는 돈다(각 단계 안의 멈춤 규칙은 그대로).
 * REGRESSION-FREEZE[supplier-request-gate-1212]: manifest
 */
import type { PrismaClient } from '@prisma/client'

export const PRICE_WINDOW_0200_EXTRA_STEPS = ['live-checks', 'hanjintour-daily-ingest', 'recollect-1207-modetour', 'register-pre-photo-ingest', 'kyowontour-keypoints'] as const
export type PriceWindowExtraStep = (typeof PRICE_WINDOW_0200_EXTRA_STEPS)[number]
export type PriceWindowExtraResult = { step: PriceWindowExtraStep; ok: boolean; ms: number; note?: string }

export type PriceWindowExtrasDeps = Partial<Record<PriceWindowExtraStep, (prisma: PrismaClient) => Promise<string | void>>>

const liveSteps: Required<PriceWindowExtrasDeps> = {
  'live-checks': async () => {
    const { runPriceWindowLiveChecks } = await import('@/lib/price-window-0200-live-checks')
    const r = await runPriceWindowLiveChecks()
    const by: Record<string, number> = {}
    for (const row of r.rows) by[row.status] = (by[row.status] ?? 0) + 1
    return JSON.stringify({ ...by, stop: r.stop })
  },
  'hanjintour-daily-ingest': async () => {
    const { runHanjintourDailyIngestInPriceWindow } = await import('@/lib/instrumentation-hanjintour-sweep-cron')
    await runHanjintourDailyIngestInPriceWindow()
  },
  'recollect-1207-modetour': async (prisma) => {
    const { tickRecollect1207ModetourContent, RECOLLECT_1207_MODETOUR_CONTENT, RECOLLECT_1207_MODETOUR_PIDCHECK } = await import('@/lib/parse2/recollect/trigger-1207-modetour-content')
    const { createLiveModetourContentOps } = await import('@/lib/parse2/recollect/ops-live-1207-modetour-content')
    const out: string[] = []
    for (const run of [RECOLLECT_1207_MODETOUR_CONTENT, RECOLLECT_1207_MODETOUR_PIDCHECK]) {
      const r = await tickRecollect1207ModetourContent(prisma, (httpCalls) => createLiveModetourContentOps(prisma, httpCalls), undefined, run)
      out.push(`${run.runId}:${r.ran ? `ran http=${r.report.httpCalls} stop=${r.report.stop?.reason ?? '-'}` : r.why}`)
    }
    return out.join(' ')
  },
  'register-pre-photo-ingest': async () => {
    const { runRegisterPrePhotoIngestInPriceWindow } = await import('@/lib/instrumentation-register-pre-photo-self-heal-cron')
    return JSON.stringify(await runRegisterPrePhotoIngestInPriceWindow())
  },
  'kyowontour-keypoints': async (prisma) => {
    const { runKyowonKeyPoints0200Live } = await import('@/lib/kyowontour-keypoints-0200')
    const r = await runKyowonKeyPoints0200Live(prisma)
    return JSON.stringify({ budget: r.budget, candidates: r.candidates, requests: r.requests, saved: r.saved.length, skipped: r.skipped.length, stop: r.stop })
  },
}

export async function runPriceWindowExtras(prisma: PrismaClient, deps: PriceWindowExtrasDeps = {}): Promise<PriceWindowExtraResult[]> {
  const results: PriceWindowExtraResult[] = []
  for (const step of PRICE_WINDOW_0200_EXTRA_STEPS) {
    const t0 = Date.now()
    try {
      const note = await (deps[step] ?? liveSteps[step])(prisma)
      results.push({ step, ok: true, ms: Date.now() - t0, ...(note ? { note: String(note).slice(0, 500) } : {}) })
    } catch (e) {
      results.push({ step, ok: false, ms: Date.now() - t0, note: (e instanceof Error ? e.message : String(e)).slice(0, 300) })
    }
  }
  return results
}
