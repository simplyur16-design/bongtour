/**
 * 승인 재수집(parse2-recollect-1206) 실행 중 다른 정기 공급사 수집을 다음 회차로 미루기 (봉실장 21:56 결정).
 *
 * 빈 시간이 없다: 판매정책 확인 cron 이 5분마다 공급사 1회 호출(lib/instrumentation-product-sales-policy-cron.ts:25),
 * 야간 신규 수집이 KST 22:00~10:00 매분(lib/register-pre-photo-ingest-night-window.ts:24-25), 공급사 sweep 04:00~10:30.
 * 그래서 실행 동안은
 *  1) 정기 작업 틱 입구에서 deferIfRecollect1206Active() 로 이번 회차를 건너뛰고(다음 정기 시각에 다시 돈다),
 *  2) 이미 돌고 있던 작업의 공급사 요청은 가드가 실행 끝까지 붙잡아 두었다가 원래 fetch 로 보낸다
 *     (재수집 요청 수·80회 상한에 안 섞이고, 같은 공급사에 동시 2개가 나가지 않는다. 오류로 던지지 않아 sweep 이 '출발 없음'으로 오판하지 않는다).
 * 실행 중 판정: 같은 프로세스 표시(worker) + DB 실행 행(parse2-recollect-1206:run, 시작됨·안 끝남·3시간 이내) — web 프로세스도 같은 답을 본다.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { PrismaClient } from '@prisma/client'
import { setSeqOwnerCheck } from '@/lib/supplier-sequential'

export const RECOLLECT_1206_RUN_STATE_KEY = 'parse2-recollect-1206:run'
/** 2차 실행(trigger-1206b.ts) 실행 행 — 같은 미루기 규칙 */
export const RECOLLECT_1206B_RUN_STATE_KEY = 'parse2-recollect-1206b:run'
/** 02시 정기 가격 창(lib/price-window-0200.ts) 실행 행 — 매일 갱신(upsert), 같은 미루기 규칙 */
export const PRICE_WINDOW_RUN_STATE_KEY = 'price-window-0200:run'
/** 3차 한진 화면 실행(trigger-1206c-hanjin.ts) 실행 행 3개 — 같은 미루기 규칙(10:30 한진 정기 수집도 이 동안 미룸) */
export const RECOLLECT_1206C_HANJIN_RUN_STATE_KEYS = ['parse2-recollect-1206c-hanjin1:run', 'parse2-recollect-1206c-hanjin1b:run', 'parse2-recollect-1206c-hanjin-rest:run'] as const
/** 한진 내용 전용 수집(trigger-1206c-hanjin-content.ts) 실행 행 — 같은 미루기 규칙 */
export const RECOLLECT_1206C_HANJIN_CONTENT_RUN_STATE_KEY = 'parse2-recollect-1206c-hanjin-content5:run'
/** 노랑풍선 내용 수집(trigger-1207-ybtour-content.ts) 실행 행 — 같은 미루기 규칙 */
export const RECOLLECT_1207_YBTOUR_CONTENT_RUN_STATE_KEY = 'parse2-recollect-1207-ybtour-content:run'
/** 모두투어 내용 수집(trigger-1207-modetour-content.ts) 실행 행 — 같은 미루기 규칙 */
export const RECOLLECT_1207_MODETOUR_CONTENT_RUN_STATE_KEY = 'parse2-recollect-1207-modetour-content3:run'
/** 모두투어 출발별 상세 요청 확인(trigger-1207-modetour-content.ts 의 pidcheck) 실행 행 — 같은 미루기 규칙 */
export const RECOLLECT_1207_MODETOUR_PIDCHECK_RUN_STATE_KEY = 'parse2-recollect-1207-modetour-pidcheck:run'
/** 참좋은 가격 확인(trigger-1207-verygoodtour-price.ts) 실행 행 — 같은 미루기 규칙 */
export const RECOLLECT_1207_VERYGOODTOUR_PRICE_RUN_STATE_KEY = 'parse2-recollect-1207-verygoodtour-content2:run'
/** 교원이지 내용 수집(trigger-1207-kyowontour-content.ts) 실행 행 — 같은 미루기 규칙 */
export const RECOLLECT_1207_KYOWONTOUR_CONTENT_RUN_STATE_KEY = 'parse2-recollect-1207-kyowontour-content2:run'
/** 롯데관광 내용 수집(trigger-1207-lottetour-content.ts) 실행 행 — 같은 미루기 규칙 */
export const RECOLLECT_1207_LOTTETOUR_CONTENT_RUN_STATE_KEY = 'parse2-recollect-1207-lottetour-content:run'
/** 교원이지 목록 HTTP 확인(trigger-1207-kyowontour-listing-http.ts) 실행 행 — 같은 미루기 규칙 */
export const RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_RUN_STATE_KEY = 'parse2-recollect-1207-kyowontour-listing-http:run'
/** 실행 행이 끝 표시 없이 남아도(프로세스 재시작) 3시간 뒤엔 정기 수집을 다시 막지 않는다 */
export const RECOLLECT_1206_ACTIVE_STALE_MS = 3 * 60 * 60 * 1000

const owner = new AsyncLocalStorage<true>()
let active: { done: Promise<void>; release: () => void } | null = null

/** 재수집 본 작업을 이 안에서 돌리면 그 안의 공급사 요청만 '재수집 요청'으로 센다 */
export function runAsRecollect1206Owner<T>(fn: () => Promise<T>): Promise<T> {
  return owner.run(true, fn)
}

export function isRecollect1206OwnerContext(): boolean {
  return owner.getStore() === true
}

// 순차 발송 도구(화면 번들에도 들어올 수 있어 node:async_hooks 를 직접 못 가짐)에 러너 안 판정을 등록
setSeqOwnerCheck(isRecollect1206OwnerContext)

/** 실행 시작 표시. 돌려받은 함수를 부르면 끝 표시 + 붙잡아 둔 요청을 놓아준다 */
export function markRecollect1206Active(): () => void {
  let release!: () => void
  const done = new Promise<void>((r) => {
    release = r
  })
  const mine = { done, release }
  active = mine
  return () => {
    if (active === mine) active = null
    mine.release()
  }
}

export function isRecollect1206ActiveInProcess(): boolean {
  return active !== null
}

/** 재수집이 끝날 때까지 기다림(실행 중이 아니면 바로) */
export function waitRecollect1206End(): Promise<void> {
  return active?.done ?? Promise.resolve()
}

type StateReader = Pick<PrismaClient, 'scraperSupplierState'>

export async function isRecollect1206Active(db: StateReader, now: Date = new Date()): Promise<boolean> {
  if (isRecollect1206ActiveInProcess()) return true
  for (const key of [RECOLLECT_1206_RUN_STATE_KEY, RECOLLECT_1206B_RUN_STATE_KEY, PRICE_WINDOW_RUN_STATE_KEY, ...RECOLLECT_1206C_HANJIN_RUN_STATE_KEYS, RECOLLECT_1206C_HANJIN_CONTENT_RUN_STATE_KEY, RECOLLECT_1207_YBTOUR_CONTENT_RUN_STATE_KEY, RECOLLECT_1207_MODETOUR_CONTENT_RUN_STATE_KEY, RECOLLECT_1207_MODETOUR_PIDCHECK_RUN_STATE_KEY, RECOLLECT_1207_VERYGOODTOUR_PRICE_RUN_STATE_KEY, RECOLLECT_1207_KYOWONTOUR_CONTENT_RUN_STATE_KEY, RECOLLECT_1207_LOTTETOUR_CONTENT_RUN_STATE_KEY, RECOLLECT_1207_KYOWONTOUR_LISTING_HTTP_RUN_STATE_KEY]) {
    const row = await db.scraperSupplierState.findUnique({
      where: { supplierKey: key },
      select: { lastStartedAt: true, lastFinishedAt: true },
    })
    if (!row?.lastStartedAt || row.lastFinishedAt) continue
    if (now.getTime() - row.lastStartedAt.getTime() < RECOLLECT_1206_ACTIVE_STALE_MS) return true
  }
  return false
}

/**
 * 정기 공급사 작업 틱 입구에서 부른다. 재수집 실행 중이면 true(이번 회차 건너뜀 — 다음 정기 시각에 다시 돈다).
 * 판정 자체가 실패하면(DB 오류) 기존 동작을 바꾸지 않도록 false.
 */
export async function deferIfRecollect1206Active(label: string, db?: StateReader): Promise<boolean> {
  try {
    const client = db ?? (await import('@/lib/prisma')).prisma
    if (!(await isRecollect1206Active(client))) return false
    console.log(`[${label}] deferred: parse2-recollect-1206 running → 다음 회차`)
    return true
  } catch {
    return false
  }
}
