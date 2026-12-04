/**
 * 공개 상세 render model 의 인천공항 터미널 안내를 화면 출력 직전에 현행 기준으로 맞춘다.
 *
 * 캐시된 publicDetailPayloadJson(DB)에는 옛 기준 문구(대표 항공사 1곳·체크인 구역·지방출발에도 인천 터미널)가
 * 들어 있다. DB 는 바꾸지 않고(place-name-spelling-render 와 같은 방식), 출력 때 `lib/icn-terminal.ts` 로 다시 만든다.
 * - 지방·김포 출발(departureAirportLabelDisplay / localDepartureDisplayTags / 제목 김포출발 / GMP 공항): 인천 터미널 문구 제거 → 기본 상담 안내
 * - 그 외: 출발 회차별 항공사(departureKeyFactsByDate[].airline)를 모아 터미널 요약. '(공동운항)' 표기는 확인 필요.
 * - 출발 회차 항공사가 없으면 캐시 문구 속 항공사명으로만 재판정(문구가 우리 형식일 때)
 * - 일정표 key facts meetingSummary 의 체크인 구역 문구는 출력 전에 제거(원문 DB 불변)
 */
// REGRESSION-FREEZE[icn-terminal-1204]: 지방·김포는 상담 안내, 공동운항은 확인 필요, 체크인 구역 비노출, DB 불변
// REGRESSION-FREEZE[icn-terminal-mixed-weekly-1204]: 인천+김포 혼합 출발도 상담 안내
import {
  ICN_CODESHARE_NOTE,
  shouldSuppressIcnTerminalGuide,
  stripUnverifiedIcnCheckinZoneText,
  summarizeIcnTerminals,
  type IcnCarrierInput,
} from '@/lib/icn-terminal'
import { DEFAULT_MEETING_FALLBACK } from '@/lib/meeting-operator-ssot'
import type { ProductPublicDetailRenderModel } from '@/lib/product-public-detail/types'

const OLD_TEXT_AIRLINE_RE = /^인천공항 제[12]터미널 출발 예정 · (.+?) 체크인 /

export function applyIcnTerminalGuideToDetailModel(
  model: ProductPublicDetailRenderModel
): ProductPublicDetailRenderModel {
  if (!model || typeof model !== 'object' || !model.viewProduct) return model
  return sanitizeKeyFactsMeetingSummaries(applyIcnTerminalGuideToDetailModelInner(model))
}

function applyIcnTerminalGuideToDetailModelInner(
  model: ProductPublicDetailRenderModel
): ProductPublicDetailRenderModel {
  if (!model || typeof model !== 'object' || !model.viewProduct) return model
  const vp = model.viewProduct
  const cachedInfo = vp.meetingInfoRaw?.trim() || null
  const cachedFallback = vp.meetingFallbackText?.trim() || null
  const titleHay = [vp.title, (vp as { displayTitle?: string }).displayTitle, (vp as { name?: string }).name]
    .map((x) => (typeof x === 'string' ? x : ''))
    .join('\n')
  const factAirports: string[] = []
  for (const f of Object.values(vp.departureKeyFactsByDate ?? {})) {
    const out = f?.outbound?.departureAirport
    if (out) factAirports.push(out)
  }
  const local = shouldSuppressIcnTerminalGuide({
    airportLabel: typeof (vp as { departureAirportLabel?: string }).departureAirportLabel === 'string'
      ? (vp as { departureAirportLabel?: string }).departureAirportLabel
      : null,
    title: titleHay,
    localDepartureTags: Array.isArray(vp.localDepartureDisplayTags) ? vp.localDepartureDisplayTags : null,
    departureAirports: factAirports,
  }) || Boolean(vp.departureAirportLabelDisplay?.trim())

  // 운영자가 직접 쓴 미팅 문구 등 터미널 문구가 아닌 값은 건드리지 않는다.
  const isTerminalText = cachedInfo != null && /터미널/.test(cachedInfo) && /^인천공항 /.test(cachedInfo)
  if (cachedInfo != null && !isTerminalText) return model

  const alreadyCurrent = cachedInfo != null && cachedInfo.includes(ICN_CODESHARE_NOTE)

  if (local) {
    if (cachedInfo == null && cachedFallback) return model
    return { ...model, viewProduct: { ...vp, meetingInfoRaw: null, meetingFallbackText: DEFAULT_MEETING_FALLBACK } } as ProductPublicDetailRenderModel
  }

  const carriers: IcnCarrierInput[] = []
  for (const [date, f] of Object.entries(vp.departureKeyFactsByDate ?? {})) {
    const name = f?.airline?.trim()
    if (name) carriers.push({ name, date })
  }
  if (carriers.length === 0 && alreadyCurrent) return model
  if (carriers.length === 0 && cachedInfo) {
    const m = cachedInfo.match(OLD_TEXT_AIRLINE_RE)
    if (m?.[1]) carriers.push({ name: m[1] })
  }
  if (carriers.length === 0) {
    if (cachedInfo == null) return model
    // 옛 문구인데 항공사를 알 수 없으면 확정 표시를 거둔다(추측 금지).
    return { ...model, viewProduct: { ...vp, meetingInfoRaw: null, meetingFallbackText: DEFAULT_MEETING_FALLBACK } } as ProductPublicDetailRenderModel
  }
  const summary = summarizeIcnTerminals(carriers)
  const nextInfo = summary.text
  const nextFallback = summary.text ? null : DEFAULT_MEETING_FALLBACK
  if (nextInfo === cachedInfo && (nextFallback ?? null) === (cachedFallback ?? null)) return model
  return {
    ...model,
    viewProduct: { ...vp, meetingInfoRaw: nextInfo, meetingFallbackText: nextFallback },
  } as ProductPublicDetailRenderModel
}

function sanitizeKeyFactsMeetingSummaries(
  model: ProductPublicDetailRenderModel
): ProductPublicDetailRenderModel {
  const vp = model.viewProduct as unknown as Record<string, any>
  let changed = false
  const nextFacts: Record<string, any> = {}
  const src = vp.departureKeyFactsByDate ?? {}
  for (const [date, f] of Object.entries(src as Record<string, any>)) {
    if (!f || typeof f !== 'object') {
      nextFacts[date] = f
      continue
    }
    const raw = typeof f.meetingSummary === 'string' ? f.meetingSummary : null
    if (!raw) {
      nextFacts[date] = f
      continue
    }
    const cleaned = stripUnverifiedIcnCheckinZoneText(raw)
    if (cleaned === raw) {
      nextFacts[date] = f
      continue
    }
    changed = true
    nextFacts[date] = { ...f, meetingSummary: cleaned || null }
  }
  const byId = vp.departureKeyFactsByDepartureId
  let nextById = byId
  if (byId && typeof byId === 'object') {
    const mapped: Record<string, any> = {}
    for (const [id, f] of Object.entries(byId as Record<string, any>)) {
      if (!f || typeof f !== 'object') {
        mapped[id] = f
        continue
      }
      const raw = typeof f.meetingSummary === 'string' ? f.meetingSummary : null
      if (!raw) {
        mapped[id] = f
        continue
      }
      const cleaned = stripUnverifiedIcnCheckinZoneText(raw)
      if (cleaned === raw) {
        mapped[id] = f
        continue
      }
      changed = true
      mapped[id] = { ...f, meetingSummary: cleaned || null }
    }
    if (changed) nextById = mapped
  }
  if (!changed) return model
  const nextVp: Record<string, unknown> = { ...vp }
  if (src && typeof src === 'object') nextVp.departureKeyFactsByDate = nextFacts
  if (nextById !== byId) nextVp.departureKeyFactsByDepartureId = nextById
  return { ...model, viewProduct: nextVp } as ProductPublicDetailRenderModel
}
