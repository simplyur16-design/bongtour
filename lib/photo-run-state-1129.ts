/**
 * 자동 사진 회차 상태 기록 — 회차 ID·시작/종료 시각·단계별 stopReason 을 DB 에서 SELECT 로 볼 수 있게 한다.
 * (auto-photo-attempt 로그는 console 전용이라 Railway 로그 없이는 회차를 확인할 수 없었다.)
 * REGRESSION-FREEZE[photo-run-budget-judge-1129]: 기존 ScraperSupplierState 행(스키마·env 변경 없음)에 회차·단계 시각 기록, 실패해도 작업을 막지 않음 — manifest
 *
 * 저장 위치(스키마 변경 없음): ScraperSupplierState(supplierKey 기본키, lastStartedAt, lastFinishedAt).
 *   'photo-autofill:run'                      회차 행. lastStartedAt = 회차 시작(= 회차 ID, epoch ms), lastFinishedAt = 종료(끝나기 전·비정상 종료면 NULL).
 *   'photo-autofill:stage:<단계>:<stopReason>' 단계 행. 같은 키는 다음 회차에 덮어쓴다(키 수 상한: 단계 10 × 사유 8. 'switches' 단계 = 이번 회차 스위치 상태 코드).
 *                                              lastStartedAt/lastFinishedAt = 그 단계가 그 사유로 마지막에 돈 시각.
 * 확인 SELECT:
 *   select "supplierKey","lastStartedAt","lastFinishedAt" from "ScraperSupplierState"
 *    where "supplierKey" like 'photo-autofill:%' order by "lastFinishedAt" desc nulls first;
 * 회차 ID 는 'photo-autofill:run' 의 lastStartedAt 에 해당하는 epoch ms 이며, 단계 행은 그 시각 이후 시각으로 연결된다.
 * ID·시각·사유만 저장한다(키·URL·개인정보 없음).
 */
export const PHOTO_RUN_STATE_KEY = 'photo-autofill:run'
export const PHOTO_RUN_STAGE_KEY_PREFIX = 'photo-autofill:stage:'
/**
 * 회차를 돌린 프로세스 역할 행(2026-12-01 worker 이전). 'photo-autofill:role:worker' 등.
 * lastStartedAt = 그 역할에서 마지막 회차 시작(= 'photo-autofill:run' 의 lastStartedAt 과 같으면 그 회차를 그 역할이 돌림),
 * lastFinishedAt = 종료(진행 중이면 NULL). 역할 이름만 저장(키·URL·개인정보 없음).
 */
export const PHOTO_RUN_ROLE_KEY_PREFIX = 'photo-autofill:role:'

export function photoRunRoleKey(role: string): string {
  const r = String(role || 'unknown').replace(/[^a-z0-9_-]/gi, '_').slice(0, 20)
  return `${PHOTO_RUN_ROLE_KEY_PREFIX}${r}`
}
const STORE_TIMEOUT_MS = 3000

export type PhotoRunStage =
  | 'switches'
  | 'site-health'
  | 'public-wrong'
  | 'pending-wrong'
  | 'pending-wrong-continued'
  | 'pending-register'
  | 'fill'
  | 'nightly'
  | 'public-wrong-continued'

export type RunStateRow = { key: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }

export type RunStateWrite = { key: string; startedAt: Date; finishedAt: Date | null }

export type RunStateStore = {
  /** 키 하나를 시작·종료 시각으로 덮어쓴다(없으면 만든다). finishedAt 이 null 이면 종료 칸을 비운다. */
  save: (key: string, startedAt: Date, finishedAt: Date | null) => Promise<void>
  /** 여러 키를 한 번에 저장한다(한 트랜잭션 또는 한 번의 묶음). 없으면 save 를 동시에 부른다. */
  saveMany?: (rows: readonly RunStateWrite[]) => Promise<void>
  /** 커서 이어가기용. 없으면 빈 목록(기록 실패와 같이 작업을 막지 않는다). */
  listPrefix?: (prefix: string) => Promise<RunStateRow[]>
}

type StateClient = {
  scraperSupplierState: {
    upsert: (args: {
      where: { supplierKey: string }
      update: { lastStartedAt: Date; lastFinishedAt: Date | null }
      create: { supplierKey: string; lastStartedAt: Date; lastFinishedAt: Date | null }
    }) => Promise<unknown>
    findMany: (args: {
      where: { supplierKey: { startsWith: string } }
      select: { supplierKey: true; lastStartedAt: true; lastFinishedAt: true }
    }) => Promise<Array<{ supplierKey: string; lastStartedAt: Date | null; lastFinishedAt: Date | null }>>
  }
  $transaction?: (ops: Promise<unknown>[]) => Promise<unknown>
}

export function photoRunStageKey(stage: PhotoRunStage, stopReason: string): string {
  const reason = String(stopReason || 'unknown').replace(/[^a-z0-9_]/gi, '_').slice(0, 40)
  return `${PHOTO_RUN_STAGE_KEY_PREFIX}${stage}:${reason}`
}

function upsertArgs(key: string, startedAt: Date, finishedAt: Date | null) {
  return {
    where: { supplierKey: key },
    update: { lastStartedAt: startedAt, lastFinishedAt: finishedAt },
    create: { supplierKey: key, lastStartedAt: startedAt, lastFinishedAt: finishedAt },
  }
}

export function prismaRunStateStore(prisma: StateClient): RunStateStore {
  return {
    save: async (key, startedAt, finishedAt) => {
      await prisma.scraperSupplierState.upsert(upsertArgs(key, startedAt, finishedAt))
    },
    saveMany: async (rows) => {
      if (rows.length === 0) return
      const ops = rows.map((r) => prisma.scraperSupplierState.upsert(upsertArgs(r.key, r.startedAt, r.finishedAt)))
      if (prisma.$transaction) await prisma.$transaction(ops)
      else await Promise.all(ops)
    },
    listPrefix: async (prefix) => {
      const rows = await prisma.scraperSupplierState.findMany({
        where: { supplierKey: { startsWith: prefix } },
        select: { supplierKey: true, lastStartedAt: true, lastFinishedAt: true },
      })
      return rows.map((r) => ({ key: r.supplierKey, lastStartedAt: r.lastStartedAt, lastFinishedAt: r.lastFinishedAt }))
    },
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('photo_run_state_timeout')), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    )
  })
}

/** 운영 저장소: 지연 import 한 공용 prisma. DB 가 없으면(빌드·vitest) 던지고 기록기가 삼킨다. */
export function liveRunStateStore(): RunStateStore {
  return {
    save: (key, s, f) =>
      withTimeout(
        import('@/lib/prisma').then((m) => prismaRunStateStore(m.prisma as unknown as StateClient).save(key, s, f)),
        STORE_TIMEOUT_MS,
      ),
    listPrefix: (prefix) =>
      withTimeout(
        import('@/lib/prisma').then((m) => prismaRunStateStore(m.prisma as unknown as StateClient).listPrefix!(prefix)),
        STORE_TIMEOUT_MS,
      ),
    saveMany: (rows) =>
      withTimeout(
        import('@/lib/prisma').then((m) => prismaRunStateStore(m.prisma as unknown as StateClient).saveMany!(rows)),
        STORE_TIMEOUT_MS,
      ),
  }
}

export type PhotoRunRecorder = {
  /** 회차 ID(= 시작 epoch ms, 문자열) */
  runId: string
  start: () => Promise<void>
  stage: (stage: PhotoRunStage, stopReason: string, stageStartedAtMs: number) => Promise<void>
  finish: () => Promise<void>
}

/** 저장 실패는 모두 삼킨다(기록 때문에 사진 작업이 멈추면 안 된다). */
export function createPhotoRunRecorder(
  store: RunStateStore,
  now: () => number = Date.now,
  opts?: { role?: string | null },
): PhotoRunRecorder {
  const startedAtMs = now()
  const roleKey = opts?.role ? photoRunRoleKey(opts.role) : null
  const safe = async (key: string, s: number, f: number | null) => {
    try {
      await store.save(key, new Date(s), f == null ? null : new Date(f))
    } catch {
      /* 기록 실패 — 작업은 계속 */
    }
  }
  return {
    runId: String(startedAtMs),
    start: async () => {
      await safe(PHOTO_RUN_STATE_KEY, startedAtMs, null)
      if (roleKey) await safe(roleKey, startedAtMs, null)
    },
    stage: (stage, stopReason, stageStartedAtMs) => safe(photoRunStageKey(stage, stopReason), stageStartedAtMs, now()),
    finish: async () => {
      const f = now()
      await safe(PHOTO_RUN_STATE_KEY, startedAtMs, f)
      if (roleKey) await safe(roleKey, startedAtMs, f)
    },
  }
}


/** 커서는 기존 표의 키에 상품 id 를 넣어 저장한다(컬럼 추가·스키마 변경 없음). lastFinishedAt 이 null 이면 아직 남은 대상. */
export const PHOTO_RUN_CURSOR_PREFIX = 'photo-autofill:cursor:'

export function photoRunCursorKey(stage: string, productId: string): string {
  return `${PHOTO_RUN_CURSOR_PREFIX}${stage}:${productId}`
}

export function parsePhotoRunCursorKey(key: string): { stage: string; productId: string } | null {
  if (!key.startsWith(PHOTO_RUN_CURSOR_PREFIX)) return null
  const rest = key.slice(PHOTO_RUN_CURSOR_PREFIX.length)
  const cut = rest.indexOf(':')
  if (cut <= 0) return null
  const stage = rest.slice(0, cut)
  const productId = rest.slice(cut + 1)
  if (!stage || !productId) return null
  return { stage, productId }
}

async function listCursorRows(store: RunStateStore, stage: string): Promise<RunStateRow[]> {
  if (!store.listPrefix) return []
  try {
    return await store.listPrefix(`${PHOTO_RUN_CURSOR_PREFIX}${stage}:`)
  } catch {
    return []
  }
}

/** 남은 상품 id. 저장 실패·목록 도구 없음이면 빈 배열(작업을 막지 않음). */
export async function loadRunCursor(store: RunStateStore, stage: string): Promise<string[]> {
  const rows = await listCursorRows(store, stage)
  const ids: string[] = []
  for (const r of rows) {
    if (r.lastFinishedAt != null) continue
    const p = parsePhotoRunCursorKey(r.key)
    if (p && p.stage === stage) ids.push(p.productId)
  }
  return ids
}

/**
 * 이 단계의 남은 상품을 덮어쓴다. 이전에 남은 것으로 표시된 id 중 이번 목록에 없는 것은 종료 시각을 넣어 해제한다(행 삭제 없음).
 * 이미 열린 잔여 id 는 다시 upsert 하지 않는다(20:30 회차: 잔여 250건 재저장이 단계 종료 후 약 2분을 씀).
 * 실패해도 던지지 않는다.
 * REGRESSION-FREEZE[photo-run-cap-fix-1129]: 열린 잔여 커서는 재저장하지 않고 해제·신규만 쓴다 — manifest
 */
async function persistCursorWrites(store: RunStateStore, writes: RunStateWrite[]): Promise<void> {
  if (writes.length === 0) return
  if (store.saveMany) await store.saveMany(writes)
  else await Promise.all(writes.map((w) => store.save(w.key, w.startedAt, w.finishedAt)))
}

export async function saveRunCursor(store: RunStateStore, stage: string, remainingIds: readonly string[], now: () => number = Date.now, deadlineAtMs?: number): Promise<void> {
  const keep = new Set(remainingIds.filter(Boolean))
  try {
    const existing = await listCursorRows(store, stage)
    const at = new Date(now())
    const openIds = new Set<string>()
    const closes: RunStateWrite[] = []
    const opens: RunStateWrite[] = []
    for (const r of existing) {
      const p = parsePhotoRunCursorKey(r.key)
      if (!p || p.stage !== stage) continue
      if (r.lastFinishedAt == null) openIds.add(p.productId)
      if (!keep.has(p.productId) && r.lastFinishedAt == null) {
        closes.push({ key: r.key, startedAt: r.lastStartedAt ?? at, finishedAt: at })
      }
    }
    for (const id of keep) {
      if (openIds.has(id)) continue
      opens.push({ key: photoRunCursorKey(stage, id), startedAt: at, finishedAt: null })
    }
    // REGRESSION-FREEZE[photo-run-cap-all-1130]: 커서는 한 번에 묶어 저장한다. 이미 상한을 지났으면 종료 갱신은 생략하고(다음 회차가 열린 커서로 이어감, 사진은 이미 저장됨) 아직 없는 잔여 키만 남긴다 — manifest
    const late = deadlineAtMs != null && now() >= deadlineAtMs
    await persistCursorWrites(store, late ? opens : [...closes, ...opens])
  } catch {
    /* 커서 저장 실패 — 작업은 계속 */
  }
}
