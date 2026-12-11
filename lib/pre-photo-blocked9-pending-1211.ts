/**
 * 차단 상태만 남은 9개 → 등록대기(사장님 2026-12-11 22:48 「⑤ 차단 9개 대기로 돌려」, 22:45 보고 5번).
 * 일정 검사(등록 검사와 같은 verify + 그날 동선 보정)는 지금 통과하는데 상태만 pre_photo_blocked 로 남은 9개.
 *  - 쓰는 칸: registrationStatus = 'pending', autoRegisterBlockReason = null(차단→대기로 올릴 때만 사유를 비우는 기존 규칙). 다른 칸·스키마·DELETE 0.
 *  - 쓰기 전 확인: 9개 모두 지금 pre_photo_blocked 이고 일정 검사 사유가 0이어야 한다. 하나라도 아니면 쓰지 않는다.
 *  - 쓰기 전 상품별 NCloud 비공개 백업(`pre-photo-blocked9-pending-1211/<run시각>/backup/<id>.json`). 백업 실패면 쓰지 않는다.
 *  - 한 트랜잭션 안에서 9개를 쓰고 쓴 행 수가 9가 아니면 전부 되돌린다.
 *  - 공급사 요청 0(이 모듈에는 네트워크 호출이 없다 — deps 로 DB·NCloud 만).
 *  - 요청 행 `pre-photo-blocked9-pending-1211:request` 가 있을 때만 한 번 돈다(배포만으로는 안 돈다).
 * REGRESSION-FREEZE[pre-photo-blocked9-pending-1211]: manifest
 */
import { dropOwnRouteIssuesOnDayPlan } from '@/lib/register-after-photo-1205'
import { verifyRegisterPrePhotoForStoredProduct } from '@/lib/register-pre-photo-verify'

export const PRE_PHOTO_BLOCKED9_PENDING_1211 = {
  requestKey: 'pre-photo-blocked9-pending-1211:request',
  runKey: 'pre-photo-blocked9-pending-1211:run',
  prefix: 'pre-photo-blocked9-pending-1211',
  ids: [
    'cmwr6jt2z00v3atvyupx8ucu9',
    'cmx6ohrka1ynkrparrsb2kecs',
    'cmx6mw22o1yb0rpars5ylg2jp',
    'cmwi1xs6i0396fz6m0htmm4cz',
    'cmwruw9xe009dqx3a5jctotaa',
    'cmws41m2g0b0bqx3a4g9mp94d',
    'cmwqocm1w02m7lkhkqeec9bld',
    'cmwr6m8s70134atvyq1ihu2ey',
    'cmwsm0bbq1gwzqx3am0bv0ijp',
  ] as readonly string[],
  fromStatus: 'pre_photo_blocked',
} as const

export type Blocked9Row = {
  id: string
  registrationStatus: string | null
  autoRegisterBlockReason: string | null
  listingKind: string | null
  productType: string | null
  sportsThemeTag: string[]
  schedule: string | null
  destination: string | null
  primaryDestination: string | null
  title: string | null
  countryKey: string | null
}

export type Blocked9Check = { id: string; ok: boolean; why: string; issues: string[] }

/** 등록 검사(register-auto-register-gate)와 같은 일정 검사 — 남은 사유 */
export function scheduleIssuesOf(r: Blocked9Row): string[] {
  const v = verifyRegisterPrePhotoForStoredProduct({
    listingKind: r.listingKind,
    productType: r.productType,
    sportsThemeTag: r.sportsThemeTag,
    schedule: r.schedule,
    destination: r.destination,
    title: r.title,
    countryKey: r.countryKey,
  })
  return dropOwnRouteIssuesOnDayPlan(v.ok ? [] : (v.issues ?? []), r.schedule, [r.destination, r.primaryDestination].filter(Boolean).join(' '))
}

/** 쓰기 전 확인(순수) — 9개 모두 ok 여야 쓴다 */
export function checkBlocked9(rows: readonly Blocked9Row[]): { ok: boolean; checks: Blocked9Check[] } {
  const k = PRE_PHOTO_BLOCKED9_PENDING_1211
  const byId = new Map(rows.map((r) => [r.id, r]))
  const checks: Blocked9Check[] = k.ids.map((id) => {
    const r = byId.get(id)
    if (!r) return { id, ok: false, why: 'not_found', issues: [] }
    if (r.registrationStatus !== k.fromStatus) return { id, ok: false, why: `status_changed:${r.registrationStatus ?? ''}`, issues: [] }
    const issues = scheduleIssuesOf(r)
    if (issues.length) return { id, ok: false, why: 'schedule_verify_failed', issues }
    return { id, ok: true, why: 'ok', issues: [] }
  })
  return { ok: checks.length === 9 && checks.every((c) => c.ok), checks }
}

export type Blocked9Deps = {
  load(ids: string[]): Promise<Blocked9Row[]>
  backup(id: string, data: unknown): Promise<void>
  /** 한 트랜잭션: id·지금 상태(pre_photo_blocked) 조건으로 9개 쓰기, 쓴 행 수 합이 9가 아니면 throw 로 전부 되돌림. 쓴 행 수 */
  writeAll(ids: string[]): Promise<number>
}

export type Blocked9Result =
  | { written: 0; status: 'check_failed' | 'backup_failed' | 'rolled_back'; checks: Blocked9Check[]; error?: string }
  | { written: 9; status: 'written'; checks: Blocked9Check[]; after: Blocked9Row[] }

export async function runBlocked9(deps: Blocked9Deps): Promise<Blocked9Result> {
  const ids = [...PRE_PHOTO_BLOCKED9_PENDING_1211.ids]
  const rows = await deps.load(ids)
  const { ok, checks } = checkBlocked9(rows)
  if (!ok) return { written: 0, status: 'check_failed', checks }
  try {
    for (const r of rows) await deps.backup(r.id, { id: r.id, registrationStatus: r.registrationStatus, autoRegisterBlockReason: r.autoRegisterBlockReason })
  } catch (e) {
    return { written: 0, status: 'backup_failed', checks, error: e instanceof Error ? e.message : String(e) }
  }
  try {
    const n = await deps.writeAll(ids)
    if (n !== 9) return { written: 0, status: 'rolled_back', checks, error: `count:${n}` }
  } catch (e) {
    return { written: 0, status: 'rolled_back', checks, error: e instanceof Error ? e.message : String(e) }
  }
  const after = await deps.load(ids)
  return { written: 9, status: 'written', checks, after }
}
