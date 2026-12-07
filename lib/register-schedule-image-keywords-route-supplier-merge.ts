/**
 * routeText SSOT 1순위 — 공급사별 allocate는 routeText 키워드가 비었을 때만 fallback.
 * per-supplier switch는 apply.ts가 아닌 이 모듈에만 둔다 (routing-parity freeze).
 */
import { applyItineraryPlaceKeywordsToRows } from '@/lib/parse2/common/register-keywords'
import { applyKyowontourScheduleImageKeywordsToRows } from '@/lib/kyowontour-schedule-image-keyword'
import { applyLottetourScheduleImageKeywordsToRows } from '@/lib/lottetour-schedule-image-keyword'
import { applyModetourScheduleImageKeywordsToRows } from '@/lib/modetour-schedule-image-keyword'
import { normalizeSupplierOrigin } from '@/lib/normalize-supplier-origin'
import type { RegisterScheduleDay as VerygoodRegisterScheduleDay } from '@/lib/register-llm-schema-verygoodtour'
import { applyVerygoodScheduleImageKeywordsToRows } from '@/lib/verygoodtour-schedule-image-keyword'
import { applyYbtourScheduleImageKeywordsToRows } from '@/lib/ybtour-schedule-image-keyword'
import {
  applyRegisterScheduleRouteTextImageKeywordsToRows,
  type RegisterScheduleRouteTextKeywordRow,
} from '@/lib/register-schedule-route-text-image-keyword-ssot'
import { resolveScheduleKeywordSlotKind } from '@/lib/schedule-image-keyword-adjacent-poi'
import { isRegisterScheduleCrossContinentHallucinationKeyword } from '@/lib/register-schedule-cross-continent-keyword-guard'
import { isBareCityOrCountryKeyword } from '@/lib/pexels-place-name-keyword'
import { findAllMappedKoreanPoisInText } from '@/lib/pexels-keyword'
import { scheduleImageKeywordsSemanticallyOverlap } from '@/lib/register-schedule-llm-image-keyword-fallback'

export type RegisterScheduleRouteSupplierFallbackOpts = {
  supplierKey: string | null | undefined
  productDestination?: string | null
  productTitle?: string | null
  optionalTourNames?: readonly string[]
  scheduleSectionByDay?: ReadonlyMap<number, string> | null
  /** 정리 전 일차 routeText(하나: 정리로 잘린 구간의 지명 매핑용) */
  rawRouteTextByDay?: ReadonlyMap<number, string | null> | null
}

/** 공급사 allocate 입력 — title/description null → undefined (supplier row 타입 호환) */
type SupplierScheduleImageKeywordRow = {
  day: number
  title?: string
  description?: string
  routeText?: string | null
  imageKeyword?: string | null
  imageKeyword2?: string | null
}

function toSupplierScheduleRows(
  rows: RegisterScheduleRouteTextKeywordRow[],
): SupplierScheduleImageKeywordRow[] {
  return rows.map((row) => ({
    ...row,
    title: row.title ?? undefined,
    description: row.description ?? undefined,
  }))
}

function acceptSupplierFallbackKeyword(
  kw: string,
  productDestination: string | null | undefined,
  scheduleRows?: readonly RegisterScheduleRouteTextKeywordRow[],
): string {
  const t = String(kw ?? '').trim()
  if (!t) return ''
  if (isRegisterScheduleCrossContinentHallucinationKeyword(t, productDestination, scheduleRows)) return ''
  if (isBareCityOrCountryKeyword(t)) return ''
  return t
}

function mergeRouteTextKeywordWithSupplierKeyword<T extends RegisterScheduleRouteTextKeywordRow>(
  routeRows: T[],
  supplierRows: T[],
  productDestination: string | null | undefined,
  itineraryOnly = false,
): T[] {
  const supplierByDay = new Map(supplierRows.map((r) => [Number(r.day), r]))
  const maxDay = routeRows.reduce((m, r) => Math.max(m, Number(r.day)), 0)
  return routeRows.map((row) => {
    const day = Number(row.day)
    const slot = resolveScheduleKeywordSlotKind(day, maxDay, routeRows.length)
    const supplier = supplierByDay.get(day)
    const routeKw = String(row.imageKeyword ?? '').trim()
    const routeKw2 = String(row.imageKeyword2 ?? '').trim()
    const supplierKw = acceptSupplierFallbackKeyword(
      String(supplier?.imageKeyword ?? ''),
      productDestination,
      routeRows,
    )
    const supplierKw2 = acceptSupplierFallbackKeyword(
      String(supplier?.imageKeyword2 ?? ''),
      productDestination,
      routeRows,
    )
    let imageKeyword = routeKw || supplierKw
    // REGRESSION-FREEZE[schedule-image-keyword-dual-slot]: route kw2∩primary → supplier kw2 — manifest
    // route SSOT가 Leh Palace를 kw1·kw2에 중복 넣으면 supplier Leh Market이 막힘
    // 출발·귀국은 kw2 금지 — routeKw2도 중간일만 유지
    const routeKw2Distinct =
      slot === 'middle' &&
      routeKw2 &&
      imageKeyword &&
      !scheduleImageKeywordsSemanticallyOverlap(routeKw2, imageKeyword)
        ? routeKw2
        : ''
    let imageKeyword2: string | null =
      routeKw2Distinct || (slot === 'middle' && imageKeyword ? supplierKw2 : '') || null
    // 자유일·관광일 route가 bare 도시뿐이면 공급사 명소(만따나니·반딧불)를 1순위로 올린다.
    if (
      slot === 'middle' &&
      routeKw &&
      isBareCityOrCountryKeyword(routeKw) &&
      supplierKw &&
      !isBareCityOrCountryKeyword(supplierKw)
    ) {
      imageKeyword = supplierKw
      const kw2 = String(imageKeyword2 ?? '').trim()
      if (!kw2 || isBareCityOrCountryKeyword(kw2) || scheduleImageKeywordsSemanticallyOverlap(kw2, imageKeyword)) {
        // 하나투어는 일정(routeText)에서만 2순위를 찾는다 — 생성된 제목·설명 문장은 읽지 않는다
        const hay = (itineraryOnly ? [row.routeText] : [row.routeText, row.title, row.description]).filter(Boolean).join('\n')
        const second = findAllMappedKoreanPoisInText(hay).find(
          (en) =>
            !isBareCityOrCountryKeyword(en) &&
            !scheduleImageKeywordsSemanticallyOverlap(en, imageKeyword),
        )
        imageKeyword2 = second
          ? second
          : scheduleImageKeywordsSemanticallyOverlap(routeKw, imageKeyword)
            ? null
            : routeKw
      }
    }
    return {
      ...row,
      imageKeyword,
      imageKeyword2,
    }
  })
}

function applySupplierScheduleImageKeywordFallback(
  rows: RegisterScheduleRouteTextKeywordRow[],
  opts: RegisterScheduleRouteSupplierFallbackOpts,
): RegisterScheduleRouteTextKeywordRow[] {
  const supplier =
    normalizeSupplierOrigin(String(opts.supplierKey ?? '').trim()) ?? String(opts.supplierKey ?? '').trim()
  const dest = opts.productDestination ?? null
  const title = opts.productTitle ?? null
  const supplierRows = toSupplierScheduleRows(rows)

  switch (supplier) {
    case 'hanatour':
      // 하나투어: 일정 원문 장소(supplierOriginal.items·routeText)에서만 — 상품명·제목·설명·LLM 키워드 미사용 (lib/parse2/common/keywords.ts)
      return applyItineraryPlaceKeywordsToRows(supplierRows as unknown as Parameters<typeof applyItineraryPlaceKeywordsToRows>[0], { rawRouteTextByDay: opts.rawRouteTextByDay ?? null, optionalTourNames: opts.optionalTourNames ?? null, productDestination: dest }) as unknown as RegisterScheduleRouteTextKeywordRow[]
    case 'modetour':
      return applyModetourScheduleImageKeywordsToRows(supplierRows, { productDestination: dest }) as RegisterScheduleRouteTextKeywordRow[]
    case 'ybtour':
      return applyYbtourScheduleImageKeywordsToRows(supplierRows, { productDestination: dest }) as RegisterScheduleRouteTextKeywordRow[]
    case 'verygoodtour':
      return applyVerygoodScheduleImageKeywordsToRows(supplierRows, {
        detRows: supplierRows as VerygoodRegisterScheduleDay[],
        productDestination: dest,
        totalDays: supplierRows.length,
      }) as RegisterScheduleRouteTextKeywordRow[]
    case 'lottetour':
      return applyLottetourScheduleImageKeywordsToRows(supplierRows, {
        productDestination: dest,
        productTitle: title ?? undefined,
      }) as RegisterScheduleRouteTextKeywordRow[]
    case 'kyowontour':
      return applyKyowontourScheduleImageKeywordsToRows(supplierRows, {
        productDestination: dest,
        productTitle: title ?? undefined,
      }) as RegisterScheduleRouteTextKeywordRow[]
    default:
      return rows
  }
}

/** 6공급사 — routeText 순서 SSOT, 빈 슬롯만 공급사 allocate로 보완 */
export function applyRegisterScheduleRouteTextKeywordsWithSupplierFallback<
  T extends RegisterScheduleRouteTextKeywordRow,
>(rows: T[], opts: RegisterScheduleRouteSupplierFallbackOpts): T[] {
  const routeTextOut = applyRegisterScheduleRouteTextImageKeywordsToRows(rows)
  const supplierOut = applySupplierScheduleImageKeywordFallback(rows, opts) as T[]
  const itineraryOnly = (normalizeSupplierOrigin(String(opts.supplierKey ?? '').trim()) ?? String(opts.supplierKey ?? '').trim()) === 'hanatour'
  return mergeRouteTextKeywordWithSupplierKeyword(routeTextOut, supplierOut, opts.productDestination ?? null, itineraryOnly)
}
