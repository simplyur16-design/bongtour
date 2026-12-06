/**
 * 자가 힐 — 등록 전 사진 게이트가 막은 칸을 다음 후보로 교체하고, 칸당 후보 5개 안에 못 고치면 예외 목록에 올린다.
 * 일차 사진의 공개 중복만으로는 바꾸지 않는다(대표 사진 중복만 교체 대상).
 * (그 상품만 보류 — 상품 단위 보류는 호출부의 자동 등록 검사가 그대로 한다).
 * 바꾸는 것은 막힌 칸의 사진 필드뿐. 외부 호출은 acquireVerifiedPhoto(순차·간격+지터·재시도 1회)만 쓴다.
 * REGRESSION-FREEZE[photo-heal]: 막힌 칸만 교체·5개 상한·못 고치면 예외 — manifest
 */
import type { AcquireInput, AcquireResult } from '@/lib/photo-autofill-acquire'
import { photoIdentityKeys, type PublicPhotoUsage } from '@/lib/photo-autofill-gate'
import type { RegistrationPhotoBlock, RegistrationPhotoReason } from '@/lib/register-photo-registration-gate'
import { isCityOnlySight, scheduleOtherDaysText, scheduleRowSupplierText, sightProfile, sightsOverlap } from '@/lib/photo-autofill-sight'
import { applyDayPhotoClear, applyDayPhotoReplacement, coverClearData, coverReplacementData, replaceNote, type ReplacementPhoto } from '@/lib/photo-slot-apply'
import { photoIsBannedSource } from '@/lib/photo-banned-source-1129'
import { planDayPhotoSave } from '@/lib/photo-day-save-gate-1128'
import type { PhotoException } from '@/lib/photo-exception-list'
import { shouldSkipItemForOverallCap } from '@/lib/photo-run-order-cap-1129'
import { coverPhotoGateTrial, dayPhotoGateTrial } from '@/lib/photo-gate-trial-1206'

export const HEAL_MAX_SLOTS_PER_PRODUCT = 8

const HEALABLE: ReadonlySet<RegistrationPhotoReason> = new Set([
  'photo_sight_mismatch',
  'photo_public_duplicate',
  'photo_irrelevant_subject',
  'photo_low_res',
  'photo_over_bytes',
  // REGRESSION-FREEZE[photo-replace-wrong-1128]: 지도·간판·AI 생성·흑백 표시·상품 안 중복도 실사진으로 교체(못 찾으면 기존 유지 + 예외 사유) — manifest
  'photo_text_map',
  'photo_ai_generated',
  'photo_monochrome_text',
  'photo_in_product_duplicate',
  'photo_travel_day_empty',
  // REGRESSION-FREEZE[photo-run-budget-judge-1129]: Wikimedia·Wikipedia·Commons 사진은 교체(못 찾으면 공개 단계만 빈칸) — manifest
  // REGRESSION-FREEZE[photo-leave-existing-wikimedia-1129]: 기존 Wikimedia 칸은 이 사유만으로 교체·비우지 않음(사장님 2026-11-29 17:34). 신규 후보는 계속 거부 — manifest
  'photo_banned_source',
])

export type HealDeps = {
  acquire: (input: AcquireInput) => Promise<AcquireResult>
  /** schedule 이 expected 와 같을 때만 쓴다. 다르면 false(동시 수정 보호). */
  writeSchedule: (productId: string, expected: string | null, next: string) => Promise<boolean>
  writeCover: (productId: string, data: Record<string, unknown>) => Promise<boolean>
  recordException: (e: PhotoException) => Promise<void>
  /** 되돌리기용 기록(교체 전 값) */
  recordReplace: (input: { productId: string; day: number; assetPath: string; sourceType: string; notes: string }) => Promise<void>
  usage: PublicPhotoUsage
  now?: () => Date
  /** 한 실행 전체 교체 상한(외부 검색 쿼터 보호). false 면 이 칸은 다음 실행으로 미룬다(기존 사진 유지). */
  takeRunBudget?: () => boolean
  /** 회차·단계 상한(ms). 다음 칸을 시작하기 전에 이 시각을 넘겼으면 acquire 하지 않는다. */
  deadlineAtMs?: number
  nowMs?: () => number
  /** 한 상품에서 한 번에 고치는 칸 수 상한(기본 8). 공개 상품 자가치유는 틀린 칸을 모두 고치려고 무제한으로 넘긴다. */
  maxSlotsPerProduct?: number
  /** false 면 칸을 비우는 처리(이동·공항만의 날)를 하지 않고 건너뛴다(틀린 칸 교체 단계는 비우기 0). 기본 true. */
  allowClear?: boolean
  /**
   * 맞는 사진을 못 찾았을 때 이 칸을 비울지 정한다(공개 상품 교체 단계만 넘긴다. 등록대기 단계는 넘기지 않아 교체만 한다).
   * 틀린·쓰지 않는 출처(Wikimedia 등) 사진을 그대로 두지 않기 위한 것(사장님 2026-11-29 00:14).
   */
  /**
   * true 면 쓰지 않는 출처(Wikimedia 등)만이 사유인 기존 칸도 교체한다(등록대기 전용, 사장님 2026-12-06 00:21).
   * 못 찾으면 비우지 않고 기존 사진을 둔다. 기본 false(공개 상품은 11/29 17:34 대로 그대로 둔다).
   * REGRESSION-FREEZE[pending-wikimedia-replace-1206]: 등록대기만 기존 Wikimedia 칸을 교체 — manifest
   */
  replaceBannedSource?: boolean
  clearUnreplaceable?: (ctx: { productId: string; day: number | null; reasons: readonly string[]; details: readonly string[]; externalId?: unknown }) => boolean
}

export type HealCover = {
  url: string
  externalId?: string | null
  originalLink?: string | null
  source?: string | null
  photographer?: string | null
  sourceUrl?: string | null
  placeLabel?: string | null
}

export type HealInput = {
  productId: string
  destinationTerms: readonly string[]
  /** 영문 도시 낱말(검색어 보강·도시 일치) */
  cityTerms: readonly string[]
  schedule: string | null
  cover: HealCover | null
  blocks: readonly RegistrationPhotoBlock[]
}

export type HealResult = {
  replaced: Array<{ kind: 'day' | 'cover'; day: number | null; reason: string }>
  exceptions: PhotoException[]
  schedule: string | null
  /** 실행 상한으로 미룬 칸(기존 사진 그대로) */
  deferred?: number
  /** 시간 한도에 다음 칸을 시작하지 못하고 멈춤(상품은 미완료) */
  deadlineReached?: boolean
  /** 맞는 사진을 못 찾아 비운 칸 수(replaced 에도 포함) */
  cleared?: number
}

function slotKey(b: RegistrationPhotoBlock): string {
  return b.kind === 'cover' ? 'cover' : `day:${b.day}`
}

function parseRows(schedule: string | null): Array<Record<string, unknown>> {
  try {
    const v = schedule ? JSON.parse(schedule) : []
    return Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []
  } catch {
    return []
  }
}

function keysOfSchedule(schedule: string | null, exceptDay: number | null): Set<string> {
  const out = new Set<string>()
  for (const [i, r] of parseRows(schedule).entries()) {
    const day = Math.floor(Number(r.day)) > 0 ? Math.floor(Number(r.day)) : i + 1
    if (day === exceptDay) continue
    const u = String(r.imageUrl ?? '').trim()
    if (!u) continue
    const s = r.imageSource && typeof r.imageSource === 'object' ? (r.imageSource as Record<string, unknown>) : {}
    for (const k of photoIdentityKeys({ url: u, externalId: String(s.externalId ?? ''), originalLink: String(s.originalLink ?? '') })) out.add(k)
  }
  return out
}

export async function healBlockedSlots(input: HealInput, deps: HealDeps): Promise<HealResult> {
  const at = (deps.now?.() ?? new Date()).toISOString()
  const result: HealResult = { replaced: [], exceptions: [], schedule: input.schedule }
  const byKey = new Map<string, { block: RegistrationPhotoBlock; reasons: string[]; details: string[] }>()
  for (const b of input.blocks) {
    if (!HEALABLE.has(b.reason)) continue
    // REGRESSION-FREEZE[photo-wrong-path-1128]: 다른 상품과 같은 파일도 교체·비움 대상 — manifest
    const k = slotKey(b)
    const cur = byKey.get(k)
    if (cur) {
      cur.reasons.push(b.reason)
      cur.details.push(b.detail)
    } else byKey.set(k, { block: b, reasons: [b.reason], details: [b.detail] })
  }
  let healed = 0
  const addException = async (e: PhotoException) => {
    result.exceptions.push(e)
    await deps.recordException(e)
  }
  const dest = input.destinationTerms.join(' ')

  for (const { block, reasons, details } of byKey.values()) {
    // REGRESSION-FREEZE[photo-run-cap-fix-1129]: 다음 칸은 상한이 지나기 전에만 시작한다 — manifest
    const nowMs = deps.nowMs?.() ?? deps.now?.().getTime() ?? Date.now()
    // REGRESSION-FREEZE[photo-run-cap-all-1130]: 칸 시작 전 최소 여유(HEAD 15초+기록). 04:30은 now>=deadline 만 봐 예외가 상한+3.7초에 남았다 — manifest
    if (deps.deadlineAtMs != null && shouldSkipItemForOverallCap(nowMs, deps.deadlineAtMs)) {
      result.deadlineReached = true
      result.deferred = (result.deferred ?? 0) + 1
      break
    }
    if (deps.deadlineAtMs != null && nowMs >= deps.deadlineAtMs) {
      result.deadlineReached = true
      result.deferred = (result.deferred ?? 0) + 1
      break
    }
    if (healed >= (deps.maxSlotsPerProduct ?? HEAL_MAX_SLOTS_PER_PRODUCT)) {
      await addException({ productId: input.productId, day: block.day, kind: block.kind, sight: null, query: null, reason: 'heal_cap', detail: `max ${HEAL_MAX_SLOTS_PER_PRODUCT} slots per product`, origin: 'heal', at })
      continue
    }
    if (deps.takeRunBudget && !deps.takeRunBudget()) {
      result.deferred = (result.deferred ?? 0) + 1
      continue
    }
    healed++
    const reasonText = reasons.join(',')
    // 사장님 2026-11-29 17:34: 기존 Wikimedia 는 그 이유만으로 교체·비우지 않는다. 다른 사유는 그대로.
    const bannedOnly = reasons.every((r) => r === 'photo_banned_source')
    if (bannedOnly && deps.replaceBannedSource !== true) continue

    if (block.kind === 'cover') {
      const cover = input.cover
      // 교체 사진을 못 찾았을 때 대표 칸을 비운다(공개 단계 전용·쓰지 않는 출처 등). 교체 전 값은 되돌릴 수 있게 기록한다.
      const clearCover = async (why: string): Promise<void> => {
        if (!deps.clearUnreplaceable?.({ productId: input.productId, day: null, reasons, details, externalId: cover?.externalId })) return
        const ok = await deps.writeCover(input.productId, coverClearData())
        if (!ok) {
          await addException({ productId: input.productId, day: null, kind: 'cover', sight: null, query: null, reason: 'write_failed', detail: `${reasonText}; clear`, origin: 'heal', at })
          return
        }
        await addException({ productId: input.productId, day: null, kind: 'cover', sight: null, query: null, reason: 'cleared_no_replacement', detail: `${reasonText}; ${why}`.slice(0, 200), origin: 'heal', at })
        await deps.recordReplace({
          productId: input.productId,
          day: 1,
          assetPath: '',
          sourceType: 'heal-cover-clear',
          notes: replaceNote({
            reason: reasonText,
            slot: 'cover',
            origin: 'heal',
            prev: {
              bgImageUrl: cover?.url ?? null,
              bgImageExternalId: cover?.externalId ?? null,
              bgImageSource: cover?.source ?? null,
              bgImagePhotographer: cover?.photographer ?? null,
              bgImageSourceUrl: cover?.sourceUrl ?? cover?.originalLink ?? null,
            },
          }),
        })
        result.replaced.push({ kind: 'cover', day: null, reason: `${reasonText}:cleared_no_replacement` })
        result.cleared = (result.cleared ?? 0) + 1
      }
      const exclude = keysOfSchedule(result.schedule, null)
      if (cover) for (const k of photoIdentityKeys({ url: cover.url, externalId: cover.externalId, originalLink: cover.originalLink })) exclude.add(k)
      const res = await deps.acquire({
        productId: input.productId,
        kind: 'cover',
        day: null,
        sights: cover?.placeLabel ? [cover.placeLabel] : [],
        cityTerms: input.cityTerms,
        destinationText: dest,
        usage: deps.usage,
        exclude,
        origin: 'heal',
        // REGRESSION-FREEZE[pending-heal-gate-trial-1206]: 게이트가 대표 칸을 다시 막을 사진은 넣지 않는다 — manifest
        gateTrial: (ph) => coverPhotoGateTrial({ productId: input.productId, destinationTerms: input.destinationTerms, placeLabel: cover?.placeLabel ?? null, photo: ph }).map((b) => b.reason),
      })
      if (!res.ok) {
        await addException({ ...res.exception, detail: `${reasonText}; ${res.exception.detail}` })
        await clearCover('no_candidate')
        continue
      }
      // 쓰지 않는 출처(Wikimedia 등)는 후보로 와도 쓰지 않는다
      if (photoIsBannedSource(res.photo)) {
        await addException({ productId: input.productId, day: null, kind: 'cover', sight: res.photo.sight, query: res.photo.query, reason: 'banned_source_candidate', detail: reasonText, origin: 'heal', at })
        await clearCover('banned_source_candidate')
        continue
      }
      const photo: ReplacementPhoto = res.photo
      const ok = await deps.writeCover(input.productId, coverReplacementData(photo))
      if (!ok) {
        await addException({ productId: input.productId, day: null, kind: 'cover', sight: res.photo.sight, query: res.photo.query, reason: 'write_failed', detail: reasonText, origin: 'heal', at })
        continue
      }
      deps.usage.add(input.productId, 'cover', photoIdentityKeys({ url: photo.url, externalId: photo.externalId, originalLink: photo.originalLink }))
      await deps.recordReplace({
        productId: input.productId,
        day: 1,
        assetPath: photo.url,
        sourceType: 'heal-cover',
        notes: replaceNote({
          reason: reasonText,
          slot: 'cover',
          origin: 'heal',
          prev: {
            bgImageUrl: cover?.url ?? null,
            bgImageExternalId: cover?.externalId ?? null,
            bgImageSource: cover?.source ?? null,
            bgImagePhotographer: cover?.photographer ?? null,
            bgImageSourceUrl: cover?.sourceUrl ?? cover?.originalLink ?? null,
          },
        }),
      })
      result.replaced.push({ kind: 'cover', day: null, reason: reasonText })
      continue
    }

    const day = block.day as number
    // 일차의 공개 중복만으로는 바꾸지 않는다(사장님 12:01). 라벨 불일치·다른 일차 키워드 등 틀린 사진만 교체.
    if (reasons.every((r) => r === 'photo_public_duplicate')) continue
    const row = parseRows(result.schedule).find((r, i) => (Math.floor(Number(r.day)) > 0 ? Math.floor(Number(r.day)) : i + 1) === day)
    if (!row) {
      await addException({ productId: input.productId, day, kind: 'day', sight: null, query: null, reason: 'day_not_found', detail: reasonText, origin: 'heal', at })
      continue
    }
    // 관리자가 고른 칸은 건드리지 않는다. 기존 Wikimedia 도 사장님 2026-11-29 17:34로 이 사유만으로는 예외가 아니다.
    // 등록대기의 기존 Wikimedia 칸은 관리자가 골랐어도 교체한다(사장님 2026-12-06 00:21). 다른 사유는 그대로 건드리지 않는다.
    const overrideManual = deps.replaceBannedSource === true && reasons.includes('photo_banned_source')
    if (row.imageManualSelected === true && !overrideManual) continue
    const rowsNow = parseRows(result.schedule)
    const maxDay = Math.max(1, ...rowsNow.map((r, i) => (Math.floor(Number(r.day)) > 0 ? Math.floor(Number(r.day)) : i + 1)))
    const plan = planDayPhotoSave(
      {
        day,
        title: typeof row.title === 'string' ? row.title : null,
        routeText: typeof row.routeText === 'string' ? row.routeText : null,
        description: typeof row.description === 'string' ? row.description : null,
        hotelText: typeof row.hotelText === 'string' ? row.hotelText : null,
        imageKeyword: typeof row.imageKeyword === 'string' ? row.imageKeyword : null,
        imageKeyword2: typeof row.imageKeyword2 === 'string' ? row.imageKeyword2 : null,
        supplierText: scheduleRowSupplierText(row as never),
        otherDaysText: scheduleOtherDaysText(rowsNow as never, day),
      },
      { destinationText: dest, maxDay, allRows: rowsNow as never },
    )
    if (bannedOnly && plan.action === 'empty') {
      // 출처만 문제인 칸은 사진이 필요 없는 날이어도 비우지 않는다(교체 못 하면 기존 사진 유지)
      await addException({ productId: input.productId, day, kind: 'day', sight: null, query: null, reason: 'clear_skipped', detail: `${reasonText}; banned-source slot is never cleared`, origin: 'heal', at })
      continue
    }
    if (plan.action === 'empty' || reasons.includes('photo_travel_day_empty')) {
      if (deps.allowClear === false) {
        await addException({ productId: input.productId, day, kind: 'day', sight: null, query: null, reason: 'clear_skipped', detail: `${reasonText}; clear not allowed in wrong-photo replace stage`, origin: 'heal', at })
        continue
      }
      const applied = applyDayPhotoClear(result.schedule, day, { overrideManual })
      if ('error' in applied) {
        await addException({ productId: input.productId, day, kind: 'day', sight: null, query: null, reason: `apply_${applied.error}`, detail: reasonText, origin: 'heal', at })
        continue
      }
      const wrote = await deps.writeSchedule(input.productId, result.schedule, applied.schedule)
      if (!wrote) {
        await addException({ productId: input.productId, day, kind: 'day', sight: null, query: null, reason: 'write_conflict', detail: reasonText, origin: 'heal', at })
        continue
      }
      result.schedule = applied.schedule
      await deps.recordReplace({
        productId: input.productId,
        day,
        assetPath: '',
        sourceType: 'heal-clear',
        notes: replaceNote({ reason: reasonText, slot: 'day', origin: 'heal', prev: applied.previous }),
      })
      result.replaced.push({ kind: 'day', day, reason: reasonText })
      continue
    }
    const curSrc0 = row.imageSource && typeof row.imageSource === 'object' ? (row.imageSource as Record<string, unknown>) : {}
    // 맞는 사진을 못 찾았을 때 칸을 비운다(공개 단계 전용: 쓰지 않는 출처·확정 명소 불일치·확정 오답). 되돌릴 수 있게 교체 전 값을 남긴다.
    const clearDay = async (why: string): Promise<void> => {
      if (!deps.clearUnreplaceable?.({ productId: input.productId, day, reasons, details, externalId: curSrc0.externalId })) return
      const applied = applyDayPhotoClear(result.schedule, day, { overrideManual })
      if ('error' in applied) {
        await addException({ productId: input.productId, day, kind: 'day', sight: null, query: null, reason: `apply_${applied.error}`, detail: `${reasonText}; clear`, origin: 'heal', at })
        return
      }
      const wrote = await deps.writeSchedule(input.productId, result.schedule, applied.schedule)
      if (!wrote) {
        await addException({ productId: input.productId, day, kind: 'day', sight: null, query: null, reason: 'write_conflict', detail: `${reasonText}; clear`, origin: 'heal', at })
        return
      }
      result.schedule = applied.schedule
      await addException({ productId: input.productId, day, kind: 'day', sight: null, query: null, reason: 'cleared_no_replacement', detail: `${reasonText}; ${why}`.slice(0, 200), origin: 'heal', at })
      await deps.recordReplace({
        productId: input.productId,
        day,
        assetPath: '',
        sourceType: 'heal-clear',
        notes: replaceNote({ reason: reasonText, slot: 'day', origin: 'heal', prev: applied.previous }),
      })
      result.replaced.push({ kind: 'day', day, reason: `${reasonText}:cleared_no_replacement` })
      result.cleared = (result.cleared ?? 0) + 1
    }
    const exclude = keysOfSchedule(result.schedule, day)
    const curSrc = row.imageSource && typeof row.imageSource === 'object' ? (row.imageSource as Record<string, unknown>) : {}
    for (const k of photoIdentityKeys({ url: String(row.imageUrl ?? ''), externalId: String(curSrc.externalId ?? ''), originalLink: String(curSrc.originalLink ?? '') })) exclude.add(k)
    if (input.cover) for (const k of photoIdentityKeys({ url: input.cover.url, externalId: input.cover.externalId, originalLink: input.cover.originalLink })) exclude.add(k)
    const res = await deps.acquire({
      productId: input.productId,
      kind: 'day',
      day,
      dayFacts: {
        title: typeof row.title === 'string' ? row.title : null,
        routeText: typeof row.routeText === 'string' ? row.routeText : null,
        description: typeof row.description === 'string' ? row.description : null,
        imageKeyword: typeof row.imageKeyword === 'string' ? row.imageKeyword : null,
        imageKeyword2: typeof row.imageKeyword2 === 'string' ? row.imageKeyword2 : null,
        // REGRESSION-FREEZE[photo-replace-wrong-1128]: 교체 검색도 그날 공급사 원문·다른 일차 글로 명소 판정 — manifest
        supplierText: scheduleRowSupplierText(row as never),
        otherDaysText: scheduleOtherDaysText(parseRows(result.schedule) as never, day),
      },
      cityTerms: input.cityTerms,
      destinationText: dest,
      // 등록 게이트와 같은 계획(일정 전체·마지막 일차)으로 명소를 정한다 — 안 넘기면 마지막 일차=이 일차로 보고 다른 명소를 골라 게이트가 다시 불일치로 판정한다.
      maxDay,
      allRows: rowsNow,
      usage: deps.usage,
      exclude,
      origin: 'heal',
      // REGRESSION-FREEZE[pending-heal-gate-trial-1206]: 그 일차에 넣었을 때 게이트가 다시 막을 사진(출처 메타 불일치 등)은 넣지 않는다 — manifest
      gateTrial: (ph) => dayPhotoGateTrial({ productId: input.productId, destinationTerms: input.destinationTerms, schedule: result.schedule, day, photo: ph }).map((b) => b.reason),
    })
    if (!res.ok) {
      await addException({ ...res.exception, detail: `${reasonText}; ${res.exception.detail}` })
      await clearDay('no_candidate')
      continue
    }
    if (photoIsBannedSource(res.photo)) {
      await addException({ productId: input.productId, day, kind: 'day', sight: res.photo.sight, query: res.photo.query, reason: 'banned_source_candidate', detail: reasonText, origin: 'heal', at })
      await clearDay('banned_source_candidate')
      continue
    }
    // 엄격 확인: 고른 사진의 명소 이름표가 게이트 계획(그날 공식 명소)에 없으면 쓰지 않는다(도시명·다른 명소 라벨 불허, R03-01/02/23).
    const gateSights = (plan.action === 'search' ? plan.sights : []).filter((s) => !isCityOnlySight(s) && sightProfile(s).kind !== 'city')
    if (gateSights.length > 0 && (isCityOnlySight(res.photo.sight) || !gateSights.some((s) => sightsOverlap(sightProfile(s), sightProfile(res.photo.sight))))) {
      await addException({
        productId: input.productId,
        day,
        kind: 'day',
        sight: res.photo.sight,
        query: res.photo.query,
        reason: 'sight_not_in_day_plan',
        detail: `${reasonText}; "${res.photo.sight.slice(0, 40)}" vs ${gateSights.slice(0, 2).join(' / ').slice(0, 60)}`,
        origin: 'heal',
        at,
      })
      await clearDay('sight_not_in_day_plan')
      continue
    }
    const applied = applyDayPhotoReplacement(result.schedule, day, res.photo, 'heal', { overrideManual })
    if ('error' in applied) {
      await addException({ productId: input.productId, day, kind: 'day', sight: res.photo.sight, query: res.photo.query, reason: `apply_${applied.error}`, detail: reasonText, origin: 'heal', at })
      continue
    }
    const wrote = await deps.writeSchedule(input.productId, result.schedule, applied.schedule)
    if (!wrote) {
      await addException({ productId: input.productId, day, kind: 'day', sight: res.photo.sight, query: res.photo.query, reason: 'write_conflict', detail: reasonText, origin: 'heal', at })
      continue
    }
    result.schedule = applied.schedule
    deps.usage.add(input.productId, 'day', photoIdentityKeys({ url: res.photo.url, externalId: res.photo.externalId, originalLink: res.photo.originalLink }))
    await deps.recordReplace({
      productId: input.productId,
      day,
      assetPath: res.photo.url,
      sourceType: 'heal-day',
      notes: replaceNote({ reason: reasonText, slot: 'day', origin: 'heal', prev: applied.previous }),
    })
    result.replaced.push({ kind: 'day', day, reason: reasonText })
  }
  return result
}
