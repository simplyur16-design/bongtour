/**
 * 야간 점검(기존 자동 등록 cron 의 야간 구간에 붙는 단계) — 공개 상품 사진의 HTTP 깨짐과 대표 사진 중복을 다시 확인하고,
 * 같은 게이트를 통과한 후보로 사진 칸만 자동 교체한다.
 * - 공개 상품은 사진 칸만 바꾼다(title·가격·일정 글 불변). 관리자가 고른 칸은 건드리지 않는다.
 * - 교체 전 값은 AssetUsageLog 노트(photo-replace:…)로 남겨 되돌릴 수 있다.
 * - 한 번 실행당 교체 상한 NIGHTLY_MAX_REPLACEMENTS_PER_RUN. 넘는 건 다음 밤으로 미룬다(deferred).
 * - 끝내 못 고친 것만 예외 목록. 외부 호출: 순차·간격+지터·읽기 재시도 1회·외부 장애는 SKIP+사유.
 * REGRESSION-FREEZE[photo-nightly-audit]: 깨짐·중복 재확인·교체 상한·되돌리기 기록 — manifest
 * REGRESSION-FREEZE[photo-nightly-audit-cap-1130]: HEAD 루프는 회차 상한·간격+15초 타임아웃 여유를 보고 중단, 상한 뒤 커서 재저장 없음 — manifest
 */
import type { AcquireInput, AcquireResult } from '@/lib/photo-autofill-acquire'
import { buildPublicPhotoUsage, photoIdentityKeys, type PublicPhotoUsage } from '@/lib/photo-autofill-gate'
import { deriveDaySights, sightProfile } from '@/lib/photo-autofill-sight'
import { applyDayPhotoReplacement, coverReplacementData, replaceNote } from '@/lib/photo-slot-apply'
import type { PhotoException } from '@/lib/photo-exception-list'
import { mapDestination } from '@/lib/pexels-keyword'
import { shouldSkipStageForOverallCap } from '@/lib/photo-run-order-cap-1129'

export const NIGHTLY_MAX_REPLACEMENTS_PER_RUN = 10
export const NIGHTLY_MAX_PRODUCTS_PER_RUN = 60
export const NIGHTLY_HEAD_GAP_MS = 400
export const NIGHTLY_HEAD_JITTER_MS = 300
/** HEAD 한 번의 Abort 상한(ms). photo-gate-runner headStatus 와 같고, 늘리지 않는다. */
export const NIGHTLY_HEAD_TIMEOUT_MS = 15_000
/** pause 최대(간격+지터)와 HEAD 타임아웃을 더한 1회 시도 예산. 이보다 잔여가 짧으면 다음 HEAD를 시작하지 않아 상한을 넘기지 않는다. */
export const NIGHTLY_HEAD_ATTEMPT_BUDGET_MS = NIGHTLY_HEAD_TIMEOUT_MS + NIGHTLY_HEAD_GAP_MS + NIGHTLY_HEAD_JITTER_MS

/** 고유 URL 하나(또는 재시도)를 시작하려면 회차 잔여가 1회 시도 예산보다 짧으면 건너뛴다. */
export function shouldSkipNightlyHeadForOverallCap(nowMs: number, deadlineAtMs: number): boolean {
  return shouldSkipStageForOverallCap(nowMs, deadlineAtMs, NIGHTLY_HEAD_ATTEMPT_BUDGET_MS)
}

/** 한국 시간 22시~다음날 5시 59분 */
export function isNightlyAuditWindowKst(now: Date): boolean {
  const h = (now.getUTCHours() + 9) % 24
  return h >= 22 || h < 6
}

export type PublicProductPhotos = {
  id: string
  createdAt: Date | string
  bgImageUrl: string | null
  bgImageExternalId?: string | null
  bgImageSourceUrl?: string | null
  bgImageSource?: string | null
  bgImageRehostSearchLabel?: string | null
  destination: string | null
  primaryDestination?: string | null
  schedule: string | null
}

export type PhotoIssueReason = 'broken_http' | 'public_duplicate'

export type PhotoIssue = {
  productId: string
  kind: 'day' | 'cover'
  day: number | null
  reason: PhotoIssueReason
  url: string
  detail: string
}

type Slot = { kind: 'day' | 'cover'; day: number | null; url: string; keys: string[]; manual: boolean }

function parseRows(schedule: string | null): Array<Record<string, unknown>> {
  try {
    const v = schedule ? JSON.parse(schedule) : []
    return Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []
  } catch {
    return []
  }
}

export function slotsOfProduct(p: PublicProductPhotos): Slot[] {
  const out: Slot[] = []
  const cover = String(p.bgImageUrl ?? '').trim()
  if (cover) {
    out.push({
      kind: 'cover',
      day: null,
      url: cover,
      manual: /manual|admin/i.test(String(p.bgImageSource ?? '')),
      keys: photoIdentityKeys({ url: cover, externalId: p.bgImageExternalId, originalLink: p.bgImageSourceUrl }),
    })
  }
  for (const [i, r] of parseRows(p.schedule).entries()) {
    const url = String(r.imageUrl ?? '').trim()
    if (!url) continue
    const s = r.imageSource && typeof r.imageSource === 'object' ? (r.imageSource as Record<string, unknown>) : {}
    out.push({
      kind: 'day',
      day: Math.floor(Number(r.day)) > 0 ? Math.floor(Number(r.day)) : i + 1,
      url,
      manual: r.imageManualSelected === true,
      keys: photoIdentityKeys({ url, externalId: String(s.externalId ?? ''), originalLink: String(s.originalLink ?? r.imageSourcePageUrl ?? '') }),
    })
  }
  return out
}

/**
 * 대표가 다른 상품과 같아도 교체 대상이 아니다. 고르기는 덜 쓴 사진과 상품 id 회전이 한다.
 * 깨진 주소만 야간 점검이 바꾼다. 일차 사진이 다른 상품과 같은 것도 교체하지 않는다.
 */
export function planDuplicateIssues(_products: readonly PublicProductPhotos[]): PhotoIssue[] {
  return []
}

export type HeadResult = { status: number | null; error?: string }

export type HeadOutcome = { url: string; outcome: 'ok' | 'broken' | 'skip'; status: number | null; reason: string }

/** HEAD 한 번 + 실패 시 재시도 1회. 404/410/403 등 4xx 는 깨짐, 5xx·429·시간초과는 외부 장애로 SKIP. */
export async function checkPhotoUrl(
  url: string,
  head: (url: string) => Promise<HeadResult>,
  pause: () => Promise<void>,
  cap?: { deadlineAtMs?: number; nowMs?: () => number },
): Promise<HeadOutcome> {
  if (!/^https:\/\//i.test(url)) return { url, outcome: 'skip', status: null, reason: 'not_https' }
  let last: HeadResult = { status: null, error: 'no_attempt' }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      if (cap?.deadlineAtMs != null && shouldSkipNightlyHeadForOverallCap(cap.nowMs?.() ?? Date.now(), cap.deadlineAtMs)) {
        return { url, outcome: 'skip', status: last.status, reason: 'time_budget' }
      }
      await pause()
    }
    try {
      last = await head(url)
    } catch (e) {
      last = { status: null, error: e instanceof Error ? e.name : 'Error' }
    }
    if (last.status != null && last.status >= 200 && last.status < 400) return { url, outcome: 'ok', status: last.status, reason: 'ok' }
    if (last.status != null && last.status >= 400 && last.status < 500 && last.status !== 429) {
      if (attempt === 1) return { url, outcome: 'broken', status: last.status, reason: `http_${last.status}` }
    }
  }
  return { url, outcome: 'skip', status: last.status, reason: last.status != null ? `http_${last.status}` : (last.error ?? 'error') }
}

/** 이번 밤 점검할 상품: id 순 회전 */
export function nightlyProductWindow<T extends { id: string }>(products: readonly T[], now: Date, size = NIGHTLY_MAX_PRODUCTS_PER_RUN): T[] {
  const sorted = [...products].sort((a, b) => a.id.localeCompare(b.id))
  if (sorted.length <= size) return sorted
  const dayIndex = Math.floor((now.getTime() + 9 * 3600_000) / 86_400_000)
  const start = (dayIndex * size) % sorted.length
  return Array.from({ length: size }, (_, i) => sorted[(start + i) % sorted.length]!)
}

export type NightlyDeps = {
  listProducts: () => Promise<PublicProductPhotos[]>
  head: (url: string) => Promise<HeadResult>
  pause: () => Promise<void>
  acquire: (input: AcquireInput) => Promise<AcquireResult>
  writeSchedule: (productId: string, expected: string | null, next: string) => Promise<boolean>
  writeCover: (productId: string, expectedUrl: string | null, data: Record<string, unknown>) => Promise<boolean>
  recordException: (e: PhotoException) => Promise<void>
  recordReplace: (input: { productId: string; day: number; assetPath: string; sourceType: string; notes: string }) => Promise<void>
  afterChange?: (productId: string) => Promise<void>
  now?: () => Date
  deadlineAtMs?: number
  nowMs?: () => number
}

export type NightlyResult = {
  products: number
  scanned: number
  headChecked: number
  broken: number
  headSkipped: Array<{ url: string; reason: string }>
  duplicates: number
  replaced: Array<{ productId: string; kind: 'day' | 'cover'; day: number | null; reason: PhotoIssueReason }>
  deferred: number
  exceptions: PhotoException[]
  deadlineReached: boolean
}

function coverSight(p: PublicProductPhotos, destTerms: string): string[] {
  const label = String(p.bgImageRehostSearchLabel ?? '').trim()
  if (label && ['sight', 'generic'].includes(sightProfile(label).kind)) return [label]
  for (const r of parseRows(p.schedule)) {
    const d = deriveDaySights(
      {
        title: typeof r.title === 'string' ? r.title : null,
        routeText: typeof r.routeText === 'string' ? r.routeText : null,
        description: typeof r.description === 'string' ? r.description : null,
        imageKeyword: typeof r.imageKeyword === 'string' ? r.imageKeyword : null,
        imageKeyword2: typeof r.imageKeyword2 === 'string' ? r.imageKeyword2 : null,
      },
      destTerms,
    )
    if (d.sights[0]) return [d.sights[0]]
  }
  return []
}

export async function runPublicPhotoNightlyAudit(deps: NightlyDeps): Promise<NightlyResult> {
  const now = deps.now?.() ?? new Date()
  const at = now.toISOString()
  const all = await deps.listProducts()
  const result: NightlyResult = { products: all.length, scanned: 0, headChecked: 0, broken: 0, headSkipped: [], duplicates: 0, replaced: [], deferred: 0, exceptions: [], deadlineReached: false }
  const byId = new Map(all.map((p) => [p.id, { ...p }]))

  const dupIssues = planDuplicateIssues(all)
  result.duplicates = dupIssues.length

  const windowProducts = nightlyProductWindow(all, now)
  result.scanned = windowProducts.length
  const brokenIssues: PhotoIssue[] = []
  const headCache = new Map<string, HeadOutcome>()
  // REGRESSION-FREEZE[photo-nightly-audit-cap-1130]
  headLoop: for (const p of windowProducts) {
    for (const s of slotsOfProduct(p)) {
      let o = headCache.get(s.url)
      if (!o) {
        if (deps.deadlineAtMs != null && shouldSkipNightlyHeadForOverallCap(deps.nowMs?.() ?? Date.now(), deps.deadlineAtMs)) {
          result.deadlineReached = true
          break headLoop
        }
        await deps.pause()
        o = await checkPhotoUrl(s.url, deps.head, deps.pause, { deadlineAtMs: deps.deadlineAtMs, nowMs: deps.nowMs })
        headCache.set(s.url, o)
        result.headChecked++
        if (o.outcome === 'skip') result.headSkipped.push({ url: s.url, reason: o.reason })
        if (o.reason === 'time_budget') result.deadlineReached = true
      }
      if (o.outcome === 'broken') {
        result.broken++
        brokenIssues.push({ productId: p.id, kind: s.kind, day: s.day, reason: 'broken_http', url: s.url, detail: o.reason })
      }
    }
  }

  const seenSlots = new Set<string>()
  const issues = [...brokenIssues, ...dupIssues].filter((i) => {
    const k = `${i.productId}:${i.kind}:${i.day}`
    if (seenSlots.has(k)) return false
    seenSlots.add(k)
    return true
  })

  const usage: PublicPhotoUsage = buildPublicPhotoUsage(
    [...byId.values()].map((p) => ({ productId: p.id, bgImageUrl: p.bgImageUrl, bgImageExternalId: p.bgImageExternalId, bgImageSourceUrl: p.bgImageSourceUrl, schedule: p.schedule })),
  )
  const addException = async (e: PhotoException) => {
    result.exceptions.push(e)
    await deps.recordException(e)
  }

  for (const issue of issues) {
    if (deps.deadlineAtMs != null && shouldSkipStageForOverallCap(deps.nowMs?.() ?? Date.now(), deps.deadlineAtMs)) {
      result.deadlineReached = true
      result.deferred++
      continue
    }
    if (result.replaced.length >= NIGHTLY_MAX_REPLACEMENTS_PER_RUN) {
      result.deferred++
      continue
    }
    const p = byId.get(issue.productId)
    if (!p) continue
    const destTerms = [p.destination, p.primaryDestination, mapDestination(p.destination ?? null), mapDestination(p.primaryDestination ?? null)].filter(Boolean).join(' ')
    const cityTerms = [mapDestination(p.destination ?? null), mapDestination(p.primaryDestination ?? null)].filter((x): x is string => Boolean(x)).map((x) => String(x))
    const exclude = new Set<string>()
    for (const s of slotsOfProduct(p)) for (const k of s.keys) exclude.add(k)
    const cur = slotsOfProduct(p).find((s) => s.kind === issue.kind && s.day === issue.day)
    if (cur?.manual) continue

    if (issue.kind === 'cover') {
      const res = await deps.acquire({ productId: p.id, kind: 'cover', day: null, sights: coverSight(p, destTerms), cityTerms, destinationText: destTerms, usage, exclude, origin: 'nightly' })
      if (!res.ok) {
        await addException({ ...res.exception, detail: `${issue.reason}; ${res.exception.detail}` })
        continue
      }
      const ok = await deps.writeCover(p.id, p.bgImageUrl, coverReplacementData(res.photo))
      if (!ok) {
        await addException({ productId: p.id, day: null, kind: 'cover', sight: res.photo.sight, query: res.photo.query, reason: 'write_failed', detail: issue.reason, origin: 'nightly', at })
        continue
      }
      await deps.recordReplace({
        productId: p.id,
        day: 1,
        assetPath: res.photo.url,
        sourceType: 'nightly-cover',
        notes: replaceNote({
          reason: issue.reason,
          slot: 'cover',
          origin: 'nightly',
          prev: {
            bgImageUrl: p.bgImageUrl,
            bgImageExternalId: p.bgImageExternalId ?? null,
            bgImageSource: p.bgImageSource ?? null,
            bgImagePhotographer: null,
            bgImageSourceUrl: p.bgImageSourceUrl ?? null,
          },
        }),
      })
      p.bgImageUrl = res.photo.url
      p.bgImageExternalId = res.photo.externalId ?? null
      p.bgImageSourceUrl = res.photo.originalLink
      usage.add(p.id, 'cover', photoIdentityKeys({ url: res.photo.url, externalId: res.photo.externalId, originalLink: res.photo.originalLink }))
      await deps.afterChange?.(p.id)
      result.replaced.push({ productId: p.id, kind: 'cover', day: null, reason: issue.reason })
      continue
    }

    const row = parseRows(p.schedule).find((r, i) => (Math.floor(Number(r.day)) > 0 ? Math.floor(Number(r.day)) : i + 1) === issue.day)
    if (!row) continue
    const res = await deps.acquire({
      productId: p.id,
      kind: 'day',
      day: issue.day,
      dayFacts: {
        title: typeof row.title === 'string' ? row.title : null,
        routeText: typeof row.routeText === 'string' ? row.routeText : null,
        description: typeof row.description === 'string' ? row.description : null,
        imageKeyword: typeof row.imageKeyword === 'string' ? row.imageKeyword : null,
        imageKeyword2: typeof row.imageKeyword2 === 'string' ? row.imageKeyword2 : null,
      },
      cityTerms,
      destinationText: destTerms,
      usage,
      exclude,
      origin: 'nightly',
    })
    if (!res.ok) {
      await addException({ ...res.exception, detail: `${issue.reason}; ${res.exception.detail}` })
      continue
    }
    const applied = applyDayPhotoReplacement(p.schedule, issue.day as number, res.photo, 'nightly')
    if ('error' in applied) {
      await addException({ productId: p.id, day: issue.day, kind: 'day', sight: res.photo.sight, query: res.photo.query, reason: `apply_${applied.error}`, detail: issue.reason, origin: 'nightly', at })
      continue
    }
    const wrote = await deps.writeSchedule(p.id, p.schedule, applied.schedule)
    if (!wrote) {
      await addException({ productId: p.id, day: issue.day, kind: 'day', sight: res.photo.sight, query: res.photo.query, reason: 'write_conflict', detail: issue.reason, origin: 'nightly', at })
      continue
    }
    await deps.recordReplace({
      productId: p.id,
      day: issue.day as number,
      assetPath: res.photo.url,
      sourceType: 'nightly-day',
      notes: replaceNote({ reason: issue.reason, slot: 'day', origin: 'nightly', prev: applied.previous }),
    })
    p.schedule = applied.schedule
    usage.add(p.id, 'day', photoIdentityKeys({ url: res.photo.url, externalId: res.photo.externalId, originalLink: res.photo.originalLink }))
    await deps.afterChange?.(p.id)
    result.replaced.push({ productId: p.id, kind: 'day', day: issue.day, reason: issue.reason })
  }
  return result
}
