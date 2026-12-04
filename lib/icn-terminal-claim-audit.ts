/**
 * 상품 등록·자동 치유 단계의 인천공항 터미널 문구 검사.
 * 화면 교정은 `applyIcnTerminalGuideToDetailModel` / `resolveOperationalMeetingDisplay` 가 하고,
 * 이 모듈은 불일치 유형별 건수만 로그한다. DB 본문·rawMeta 는 쓰지 않는다.
 * REGRESSION-FREEZE[icn-terminal-1204]
 */
import {
  hasUnverifiedIcnCheckinZone,
  isIcnCodeshareAirlineLabel,
  resolveIcnTerminal,
  shouldSuppressIcnTerminalGuide,
} from '@/lib/icn-terminal'

export const ICN_TERMINAL_AUDIT_LOG_KEY = 'icn-terminal-claim-audit'
export const ICN_TERMINAL_AUDIT_BATCH_LOG_KEY = 'icn-terminal-claim-audit-batch'

export type IcnTerminalAuditKind =
  | 'departure_terminal_mismatch'
  | 'airline_terminal_mismatch'
  | 'unverified_checkin_zone'

export type IcnTerminalAuditInput = {
  id: string
  originCode?: string | null
  title?: string | null
  airline?: string | null
  departureAirportLabel?: string | null
  localDepartureTag?: readonly string[] | string | null
  schedule?: string | null
  rawMeta?: unknown
  airports?: readonly (string | null | undefined)[]
  carriers?: readonly (string | null | undefined)[]
  meetingTexts?: readonly (string | null | undefined)[]
}

export type IcnTerminalAuditResult = {
  productId: string
  originCode: string | null
  counts: Record<IcnTerminalAuditKind, number>
  total: number
}

const ICN_TERMINAL_CLAIM_RE = /인천(?:국제)?공항\s*제\s*([12])\s*터미널|인천공항\s*T\s*([12])|\bICN\s*T\s*([12])\b/i
const TERMINAL_DIGIT_RE = /제\s*([12])\s*터미널|\bT\s*([12])\b/i

function asTagList(v: IcnTerminalAuditInput['localDepartureTag']): string[] {
  if (Array.isArray(v)) return v.map((t) => String(t ?? '').trim()).filter(Boolean)
  if (typeof v === 'string' && v.trim()) {
    try {
      const p = JSON.parse(v) as unknown
      if (Array.isArray(p)) return p.map((t) => String(t ?? '').trim()).filter(Boolean)
    } catch {
      return [v.trim()]
    }
    return [v.trim()]
  }
  return []
}

function collectTexts(input: IcnTerminalAuditInput): string[] {
  const out: string[] = []
  for (const t of input.meetingTexts ?? []) if (t?.trim()) out.push(t)
  if (input.schedule?.trim()) out.push(input.schedule.slice(0, 80_000))
  if (input.title?.trim()) out.push(input.title)
  if (input.airline?.trim()) out.push(input.airline)
  if (input.rawMeta != null) {
    try {
      const s = typeof input.rawMeta === 'string' ? input.rawMeta : JSON.stringify(input.rawMeta)
      if (s) out.push(s.slice(0, 80_000))
    } catch {
      /* ignore */
    }
  }
  return out
}

function claimedTerminalIn(text: string): 'T1' | 'T2' | null {
  const m = text.match(ICN_TERMINAL_CLAIM_RE) ?? text.match(TERMINAL_DIGIT_RE)
  if (!m) return null
  const d = m[1] ?? m[2] ?? m[3]
  return d === '1' ? 'T1' : d === '2' ? 'T2' : null
}

function emptyCounts(): Record<IcnTerminalAuditKind, number> {
  return {
    departure_terminal_mismatch: 0,
    airline_terminal_mismatch: 0,
    unverified_checkin_zone: 0,
  }
}

/** 공급사·캐시 원문에서 출발지/항공사/구역 불일치를 센다. 쓰기는 하지 않는다. */
export function auditIcnTerminalClaims(input: IcnTerminalAuditInput): IcnTerminalAuditResult {
  const counts = emptyCounts()
  const texts = collectTexts(input)
  const tags = asTagList(input.localDepartureTag)
  const suppress = shouldSuppressIcnTerminalGuide({
    airportLabel: input.departureAirportLabel,
    title: input.title,
    localDepartureTags: tags,
    departureAirports: input.airports ?? [],
  })
  const carriers = [...(input.carriers ?? []), input.airline].map((c) => String(c ?? '').trim()).filter(Boolean)

  for (const text of texts) {
    if (hasUnverifiedIcnCheckinZone(text)) counts.unverified_checkin_zone += 1
    if (suppress && ICN_TERMINAL_CLAIM_RE.test(text)) counts.departure_terminal_mismatch += 1
    if (!suppress) {
      const claimed = claimedTerminalIn(text)
      if (claimed) {
        for (const name of carriers) {
          if (isIcnCodeshareAirlineLabel(name)) continue
          const r = resolveIcnTerminal({ name })
          if (r.status === 'confirmed' && r.terminal !== claimed) {
            counts.airline_terminal_mismatch += 1
            break
          }
        }
      }
    }
  }

  const total = counts.departure_terminal_mismatch + counts.airline_terminal_mismatch + counts.unverified_checkin_zone
  return {
    productId: input.id,
    originCode: input.originCode ?? null,
    counts,
    total,
  }
}

export function logIcnTerminalClaimAudit(result: IcnTerminalAuditResult, source: string): void {
  if (result.total <= 0) return
  console.info(
    `[${ICN_TERMINAL_AUDIT_LOG_KEY}]`,
    JSON.stringify({
      key: ICN_TERMINAL_AUDIT_LOG_KEY,
      source,
      productId: result.productId,
      originCode: result.originCode,
      counts: result.counts,
      total: result.total,
    }),
  )
}

export function logIcnTerminalClaimAuditBatch(
  results: readonly IcnTerminalAuditResult[],
  source: string,
): Record<IcnTerminalAuditKind, number> & { scanned: number; productsWithIssues: number } {
  const counts = emptyCounts()
  let productsWithIssues = 0
  for (const r of results) {
    if (r.total > 0) productsWithIssues += 1
    counts.departure_terminal_mismatch += r.counts.departure_terminal_mismatch
    counts.airline_terminal_mismatch += r.counts.airline_terminal_mismatch
    counts.unverified_checkin_zone += r.counts.unverified_checkin_zone
  }
  const payload = {
    key: ICN_TERMINAL_AUDIT_BATCH_LOG_KEY,
    source,
    scanned: results.length,
    productsWithIssues,
    counts,
  }
  console.info(`[${ICN_TERMINAL_AUDIT_BATCH_LOG_KEY}]`, JSON.stringify(payload))
  return { ...counts, scanned: results.length, productsWithIssues }
}
