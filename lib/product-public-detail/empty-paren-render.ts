/**
 * REGRESSION-FREEZE[empty-paren-display-1208]: 공개 상세 화면 출력 직전에만 일차 장소줄·제목·설명의 빈 괄호 "( )"를 지운다.
 * DB(ItineraryDay·schedule)와 publicDetailPayloadJson 캐시는 바꾸지 않는다. 규칙은 공통 기준(lib/register-standard.ts) 하나 — manifest
 */
import type { ProductPublicDetailRenderModel } from '@/lib/product-public-detail/types'
import { stripEmptyParensForDisplay } from '@/lib/register-standard'

type AnyRec = Record<string, unknown>

export const EMPTY_PAREN_RENDER_DAY_KEYS = ['routeText', 'title', 'description'] as const

function mapKeys(o: AnyRec, keys: readonly string[]): AnyRec {
  let out: AnyRec | null = null
  for (const k of keys) {
    const v = o[k]
    if (typeof v !== 'string' || !v) continue
    const nv = stripEmptyParensForDisplay(v)
    if (nv !== v) {
      out ??= { ...o }
      out[k] = nv
    }
  }
  return out ?? o
}

function mapArr(arr: unknown, keys: readonly string[]): unknown {
  if (!Array.isArray(arr)) return arr
  let changed = false
  const next = arr.map((x) => {
    if (!x || typeof x !== 'object') return x
    const y = mapKeys(x as AnyRec, keys)
    if (y !== x) changed = true
    return y
  })
  return changed ? next : arr
}

export function applyEmptyParenCleanupToDetailModel(
  model: ProductPublicDetailRenderModel,
): ProductPublicDetailRenderModel {
  if (!model || typeof model !== 'object') return model
  const vp0 = model.viewProduct as unknown as AnyRec
  if (!vp0 || typeof vp0 !== 'object') return model
  const schedule = mapArr(vp0.schedule, EMPTY_PAREN_RENDER_DAY_KEYS)
  const itineraries = mapArr(vp0.itineraries, ['description'])
  if (schedule === vp0.schedule && itineraries === vp0.itineraries) return model
  return { ...model, viewProduct: { ...vp0, schedule, itineraries } } as unknown as ProductPublicDetailRenderModel
}
