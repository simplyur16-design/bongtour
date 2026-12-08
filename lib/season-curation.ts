/**
 * 메인 시즌 추천 도시 사이클 — Gemini + Product 도시 분포 (PR-D3-A).
 * 사이클 기간: KST 매달 1일 00:00 ~ 다음 달 1일 00:00(배타).
 * 메모리 #28 시즌 SSOT, #25 노출: registered + publicProductWhereClause (공개 목록과 같은 판정).
 */
import type { SeasonalDestinationCuration } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { publicProductWhereClause } from '@/lib/product-sales-policy'
import { extractFirstBalancedJsonObject, stripLlmMarkdownJsonFence } from '@/lib/llm-json-extract'
import { getGenAI, getModelName, geminiTimeoutOpts } from '@/lib/gemini-client'
import { loadMegaMenuSsotCityKeys } from '@/lib/mega-menu-ssot-city-keys'
import { megaMenuPlacementForCityKey } from '@/lib/mega-menu-city-group-coherence'
import { findMegaMenuGroup } from '@/lib/mega-menu-browse-group'
import {
  loadHeroEligibleCityKeySet,
  logHeroCityKeyReplacements,
  resolveHeroCityKeysWithProductFallback,
} from '@/lib/season-hero-city-keys'
import { resolveSeasonCurationSubline } from '@/lib/season-curation-subline'
import { shouldSkipDbAtBuild } from '@/lib/build-time-db'
import { classifyGeminiError, describeLedgerSkip, ledgerCheck, ledgerRecord, type LedgerCtx, type LedgerDeps } from '@/lib/gemini-call-ledger'

const SEASON_MODEL = process.env.GEMINI_SEASON_CURATION_MODEL?.trim() || getModelName()

/** 활성 시즌 큐레이션 사이클 — `getCurrentCycle` 반환 타입 SSOT */
export type SeasonCurationCycle = SeasonalDestinationCuration | null

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value)
}

/** `unstable_cache` JSON 직렬화 후 Date → string 복원 */
export function rehydrateSeasonCurationCycle(cycle: SeasonCurationCycle): SeasonCurationCycle {
  if (!cycle) return null
  return {
    ...cycle,
    cycleStartDate: asDate(cycle.cycleStartDate as Date | string),
    cycleEndDate: asDate(cycle.cycleEndDate as Date | string),
    createdAt: asDate(cycle.createdAt as Date | string),
    updatedAt: asDate(cycle.updatedAt as Date | string),
  }
}

export type CityDistributionRow = {
  count: number
  koreanLabel: string
  country: string
  countryKey: string
  /** 메가메뉴 열(간사이·홋카이도 등) — Gemini·운영 참고 */
  megaMenuGroupLabel: string | null
}

/** 서울 벽시계 + 계절 힌트 — Gemini `현재 시기` 컨텍스트 */
export function buildSeasonContext(now = new Date()): string {
  const wall = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(now)
  const m = parseInt(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', month: 'numeric' }).format(now),
    10,
  )
  let seasonalHint = '계절 전환기'
  if (m >= 3 && m <= 5) seasonalHint = '늦봄, 동남아 우기 시작, 일본 골든위크 직후, 유럽 성수기 진입 전'
  else if (m >= 6 && m <= 8) seasonalHint = '한여름, 휴가·피서 수요, 장마·태풍 시즌 고려'
  else if (m >= 9 && m <= 11) seasonalHint = '가을 성수기, 단풍·온화한 유럽·동남아 건기 전환'
  else seasonalHint = '겨울·연말연시, 남반구·스키·온천 시즌'
  return `${wall} (${seasonalHint})`
}

function getKstYmdParts(d: Date): { y: number; m: number; day: number } {
  const s = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
  const [y, mo, day] = s.split('-').map((x) => parseInt(x, 10)) as [number, number, number]
  return { y, m: mo, day }
}

/** 해당 월 1일 00:00 KST 시각(UTC 인스턴트). */
function kstMonthStartInstant(y: number, month: number): Date {
  return new Date(`${y}-${String(month).padStart(2, '0')}-01T00:00:00+09:00`)
}

function nextCalendarMonth(y: number, month: number): { y: number; m: number } {
  if (month === 12) return { y: y + 1, m: 1 }
  return { y, m: month + 1 }
}

/**
 * 시즌 큐레이션 DB 사이클: 이번 달 1일 00:00 KST ≤ 시작 < 다음 달 1일 00:00 KST (= cycleEndDate, 배타).
 * `getCurrentCycle` / `rotateCycleIfDue` 와 동일한 KST 달력 기준.
 */
export function getKstMonthlySeasonWindow(now: Date): { startDate: Date; endDate: Date } {
  const { y, m } = getKstYmdParts(now)
  const startDate = kstMonthStartInstant(y, m)
  const next = nextCalendarMonth(y, m)
  const endDate = kstMonthStartInstant(next.y, next.m)
  return { startDate, endDate }
}

/**
 * Gemini 프롬프트 본문 — 변수만 치환하고 문구는 스펙 그대로 유지.
 * (distributionTop30: 상위 도시 cityKey + 건수 + 한글 라벨 요약 문자열)
 */
export function buildSeasonCurationGeminiPrompt(
  context: string,
  distributionTop30: string,
  primaryTargetMonths1To12?: number[],
): string {
  const monthLine =
    primaryTargetMonths1To12 && primaryTargetMonths1To12.length >= 5
      ? `이번 큐레이션 생성 달 기준, 5개 도시는 각각 아래 **여행 출발·방문 목표 월**에 맞게 고릅니다(현재 달·과거 달 추천 금지).
primary 5도시 순서대로 목표 월(서울): ${primaryTargetMonths1To12
          .slice(0, 5)
          .map((m) => `${m}월`)
          .join(', ')}.
- reasoning.{cityKey}는 **한 문장**(25~55자). 반드시 배정 월로 시작(예: "7월 …"). 그 월의 시즌·기후·분위기만. "7월 다낭 베트남"·"도쿄 · 일본"처럼 도시·국가 나열만 금지. 생성 달·지난달 기준 문구 금지.
`
      : ''
  return `한국 출발 패키지 여행사의 메인 페이지 '시즌 추천 여행지' 5개 도시를 골라줘.
현재 시기(큐레이션 생성 시점): ${context}
${monthLine}조건: 
- **현재 달에 여행하기 위한 추천이 아님** — 반드시 위에 배정된 +1~+3개월 목표 월에 맞는 도시만
- **메가메뉴에 노출된 도시(cityKey)만** — 아래 분포는 메가메뉴 browse와 동일한 ProductCityTag·등록 상품 기준
- 우리 카탈로그에 registered 상품이 있는 도시만 (아래 분포 참고)
- 시기 적합성(기후·이벤트·계절) 우선 — 배정 월과 맞출 것
- 다양성 (같은 국가 중복 최소화, 권역 분산)
- 가족 패키지(40대 후반 부모님과 가족) 친화
도시 분포(상품 수): ${distributionTop30}
응답: JSON {"primary": [cityKey 5], "fallback": [cityKey 10], "reasoning": {cityKey: 한줄 이유}}`
}

function formatDistributionTop30(dist: Map<string, CityDistributionRow>): string {
  const lines: string[] = []
  let i = 0
  for (const [cityKey, row] of dist) {
    if (i++ >= 30) break
    const group = row.megaMenuGroupLabel ? ` · 메가메뉴 ${row.megaMenuGroupLabel}` : ''
    lines.push(`${cityKey}: ${row.count}건 (${row.country} · ${row.koreanLabel}${group})`)
  }
  return lines.join('\n')
}

type GeminiCityPick = {
  primary: string[]
  fallback: string[]
  reasoning?: Record<string, string>
}

/** KST 기준 `monthOffset`달 뒤(음수 가능)의 시즌 사이클 창. */
export function getKstMonthlySeasonWindowForOffset(
  now: Date,
  monthOffset: number,
): { startDate: Date; endDate: Date } {
  const { y, m } = getKstYmdParts(now)
  let targetY = y
  let targetM = m + monthOffset
  while (targetM > 12) {
    targetM -= 12
    targetY += 1
  }
  while (targetM < 1) {
    targetM += 12
    targetY -= 1
  }
  const startDate = kstMonthStartInstant(targetY, targetM)
  const next = nextCalendarMonth(targetY, targetM)
  const endDate = kstMonthStartInstant(next.y, next.m)
  return { startDate, endDate }
}

/**
 * 서울 기준 +1·+2·+3월 등 미래 사이클이 없으면 Gemini로 생성(추천 여행지 선행 준비).
 * 실패한 offset은 로그만 남기고 다음 offset을 시도한다.
 */
export async function ensureSeasonDestinationCyclesForMonthOffsets(
  offsets: number[],
  now = new Date(),
  opts: { bypassLedger?: boolean; ledger?: LedgerDeps } = {},
): Promise<void> {
  // offset 0 = 당월(현재 사이클) — 월 전환 후 기동 시드 실패 시 빈 히어로 방지
  // REGRESSION-FREEZE[admin-empty-json-response]: ensure offset 0 current month — manifest
  const uniq = [...new Set(offsets.filter((n) => Number.isFinite(n) && n >= 0))].sort((a, b) => a - b)
  for (const offset of uniq) {
    const { startDate, endDate } =
      offset === 0 ? getKstMonthlySeasonWindow(now) : getKstMonthlySeasonWindowForOffset(now, offset)
    const existing = await prisma.seasonalDestinationCuration.findUnique({
      where: { cycleStartDate: startDate },
    })
    if (existing) continue
    try {
      await generateNewCycleWithLedger({ startDate, endDate }, opts)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.error(`[season-curation] ahead seed offset=+${offset}`, msg)
    }
  }
}

export async function getCurrentCycle(now = new Date()): Promise<SeasonCurationCycle> {
  if (shouldSkipDbAtBuild()) return null
  return prisma.seasonalDestinationCuration.findFirst({
    where: {
      cycleStartDate: { lte: now },
      cycleEndDate: { gt: now },
    },
    orderBy: { cycleStartDate: 'desc' },
  })
}

/**
 * registered 해외 — 메가메뉴 SSOT 도시만, 상품 수는 browse와 동일한 ProductCityTag 기준.
 */
export async function getProductCityDistribution(now = new Date()): Promise<Map<string, CityDistributionRow>> {
  const ssotKeys = await loadMegaMenuSsotCityKeys(prisma)
  if (ssotKeys.size === 0) return new Map()

  const grouped = await prisma.productCityTag.groupBy({
    by: ['cityKey'],
    where: {
      cityKey: { in: [...ssotKeys] },
      product: {
        registrationStatus: 'registered',
        NOT: { travelScope: 'domestic' },
        AND: [publicProductWhereClause(now)],
      },
    },
    _count: { productId: true },
  })

  const sorted = [...grouped].sort((a, b) => b._count.productId - a._count.productId)
  const keys = sorted.map((s) => s.cityKey)
  if (keys.length === 0) return new Map()

  const cities = await prisma.city.findMany({
    where: { cityKey: { in: keys } },
    include: { country: true },
  })
  const cityMeta = new Map(cities.map((c) => [c.cityKey, c]))

  const out = new Map<string, CityDistributionRow>()
  for (const row of sorted) {
    const ck = row.cityKey
    const meta = cityMeta.get(ck)
    const placement = megaMenuPlacementForCityKey(ck)
    const megaMenuGroupLabel = placement
      ? (findMegaMenuGroup(placement.regionId, placement.menuGroupSlug)?.countryLabel ?? null)
      : null
    out.set(ck, {
      count: row._count.productId,
      koreanLabel: meta?.koreanLabel ?? ck,
      country: meta?.country?.koreanLabel ?? '',
      countryKey: meta?.countryKey ?? '',
      megaMenuGroupLabel,
    })
  }
  return out
}

function uniqPreserveOrder(keys: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const k of keys) {
    const t = k.trim()
    if (!t || seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out
}

async function loadCityMasterKeys(cityKeys: string[]): Promise<Set<string>> {
  if (cityKeys.length === 0) return new Set()
  const rows = await prisma.city.findMany({
    where: { cityKey: { in: cityKeys } },
    select: { cityKey: true },
  })
  return new Set(rows.map((r) => r.cityKey))
}

function normalizePicks(
  parsed: GeminiCityPick,
  allowedCatalog: Set<string>,
  masterKeys: Set<string>,
  sortedCatalogKeys: string[],
): { primary: string[]; fallback: string[]; reasoning: Record<string, string> } {
  const reasoning = parsed.reasoning && typeof parsed.reasoning === 'object' ? parsed.reasoning : {}

  const rawPrimary = uniqPreserveOrder(Array.isArray(parsed.primary) ? parsed.primary.map(String) : [])
  const rawFallback = uniqPreserveOrder(Array.isArray(parsed.fallback) ? parsed.fallback.map(String) : [])

  const valid = (k: string) => allowedCatalog.has(k) && masterKeys.has(k)

  let primary = rawPrimary.filter(valid)
  let fallback = rawFallback.filter(valid).filter((k) => !primary.includes(k))

  for (const k of sortedCatalogKeys) {
    if (primary.length >= 5) break
    if (!valid(k) || primary.includes(k)) continue
    primary.push(k)
  }
  for (const k of sortedCatalogKeys) {
    if (fallback.length >= 10) break
    if (!valid(k) || primary.includes(k) || fallback.includes(k)) continue
    fallback.push(k)
  }

  primary = primary.slice(0, 5)
  fallback = fallback.slice(0, 10)

  return { primary, fallback, reasoning }
}

export type GenerateNewCycleInput = {
  startDate: Date
  endDate: Date
  /** 예약: D3-B에서 동일 호출 경로 확장 시 사용 */
  force?: boolean
}

/** 사이클 생성 호출 장부 버전 — 프롬프트·검사 규칙을 바꾸면 올린다(gemini-ledger-1208) */
export const SEASON_CYCLE_LEDGER_VERSION = 'v1'
/** 실패한 사이클 창은 이 시간 안에는 다시 부르지 않는다(재시작마다 같은 달을 다시 부르던 것: 배포가 하루 20번 넘음) */
export const SEASON_CYCLE_FAILED_COOLDOWN_MS = 6 * 3_600_000

/**
 * generateNewCycle 를 장부로 감싼다. 같은 달 창(startDate)이 최근에 실패했으면 Gemini 를 부르지 않고 던진다.
 * 성공하면 사이클 행이 생겨 호출부가 이미 건너뛰므로 성공 기록은 필요 없다(남기지 않음).
 * bypassLedger: 관리자가 직접 다시 생성할 때(버튼·스크립트)만 true.
 */
export async function generateNewCycleWithLedger(
  input: GenerateNewCycleInput,
  opts: { bypassLedger?: boolean; ledger?: LedgerDeps } = {},
): Promise<SeasonalDestinationCuration> {
  const ctx: LedgerCtx = {
    kind: 'season-cycle',
    model: 'season',
    promptVersion: SEASON_CYCLE_LEDGER_VERSION,
    input: `${input.startDate.toISOString()}|${input.endDate.toISOString()}`,
    ttl: { failed: SEASON_CYCLE_FAILED_COOLDOWN_MS, applied: 0 },
    force: opts.bypassLedger,
  }
  const d = await ledgerCheck(ctx, opts.ledger)
  if (d.skip) {
    console.log(describeLedgerSkip('season-cycle', d))
    throw new Error(`season-cycle ledger skip (${d.reason}, ${Math.round(d.ageMs / 60_000)}분 전 기록)`)
  }
  try {
    return await generateNewCycle(input)
  } catch (e) {
    await ledgerRecord(ctx, classifyGeminiError(e), opts.ledger)
    throw e
  }
}

export async function generateNewCycle(input: GenerateNewCycleInput): Promise<SeasonalDestinationCuration> {
  const { startDate, endDate, force = false } = input
  const now = new Date()
  const dist = await getProductCityDistribution(now)
  if (dist.size === 0) {
    throw new Error(
      '도시 분포가 비어 있습니다. 메가메뉴 SSOT 도시·ProductCityTag 동기화(`npm run resync:mega-menu-geo:apply`)를 확인하세요.',
    )
  }

  const ssotKeys = await loadMegaMenuSsotCityKeys(prisma)
  const sortedCatalogKeys = [...dist.keys()].filter((k) => ssotKeys.has(k))
  const allowedCatalog = new Set(sortedCatalogKeys)

  const context = buildSeasonContext(now)
  const distributionTop30 = formatDistributionTop30(dist)
  const cycleBaseMonth = getKstYmdParts(startDate).m
  const { seasonHeroTargetMonthsForBase } = await import('@/lib/season-hero-target-months')
  const primaryTargetMonths = seasonHeroTargetMonthsForBase(cycleBaseMonth)
  const prompt = buildSeasonCurationGeminiPrompt(context, distributionTop30, primaryTargetMonths)

  const apiKey = (process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '').trim()
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY(또는 GOOGLE_API_KEY)가 설정되어 있지 않습니다.')
  }

  const model = getGenAI().getGenerativeModel({ model: SEASON_MODEL })
  let text: string
  try {
    const result = await model.generateContent(
      {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.65,
          maxOutputTokens: 4096,
          ...( { responseMimeType: 'application/json' } as { responseMimeType?: string }),
        },
      },
      geminiTimeoutOpts(120_000),
    )
    text = result.response.text()
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    throw new Error(`Gemini 호출 실패: ${msg}`)
  }

  const rawStripped = stripLlmMarkdownJsonFence(text.trim())
  const objStr = extractFirstBalancedJsonObject(rawStripped) ?? extractFirstBalancedJsonObject(text)
  if (!objStr) {
    throw new Error('응답에서 JSON 객체를 찾지 못했습니다.')
  }
  let parsedUnknown: unknown
  try {
    parsedUnknown = JSON.parse(objStr) as unknown
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    throw new Error(`JSON.parse 실패: ${msg}`)
  }
  if (!parsedUnknown || typeof parsedUnknown !== 'object') {
    throw new Error('최상위 JSON이 객체가 아닙니다.')
  }
  const p = parsedUnknown as Record<string, unknown>
  const parsed: GeminiCityPick = {
    primary: Array.isArray(p.primary) ? (p.primary as unknown[]).map(String) : [],
    fallback: Array.isArray(p.fallback) ? (p.fallback as unknown[]).map(String) : [],
    reasoning:
      p.reasoning && typeof p.reasoning === 'object' && !Array.isArray(p.reasoning)
        ? (p.reasoning as Record<string, string>)
        : undefined,
  }

  const candidateKeys = uniqPreserveOrder([...parsed.primary, ...parsed.fallback])
  const masterKeys = await loadCityMasterKeys(
    candidateKeys.length ? candidateKeys : sortedCatalogKeys.slice(0, 40),
  )

  const { primary: rawPrimary, fallback, reasoning } = normalizePicks(parsed, allowedCatalog, masterKeys, sortedCatalogKeys)

  const heroPool = uniqPreserveOrder([...rawPrimary, ...fallback])
  const { eligible } = await loadHeroEligibleCityKeySet(heroPool, now)
  const { resolved: primary, replacements: heroReplacements } = resolveHeroCityKeysWithProductFallback(
    rawPrimary,
    fallback,
    eligible,
    5,
  )
  if (heroReplacements.length > 0) {
    logHeroCityKeyReplacements(heroReplacements, '[season-curation] hero city replace:')
  }

  if (primary.length < 5) {
    throw new Error(`primary 도시가 5개 미만입니다 (${primary.length}). 카탈로그·City 마스터를 확인하세요.`)
  }
  if (fallback.length < 10) {
    throw new Error(`fallback 도시가 10개 미만입니다 (${fallback.length}). 카탈로그·City 마스터를 확인하세요.`)
  }

  const sanitizedReasoning: Record<string, string> = { ...reasoning }
  for (let i = 0; i < primary.length; i++) {
    const ck = primary[i]!
    const row = dist.get(ck)
    sanitizedReasoning[ck] = resolveSeasonCurationSubline({
      targetMonth1To12: primaryTargetMonths[i] ?? primaryTargetMonths[0]!,
      geminiLine: reasoning[ck],
      cityLabel: row?.koreanLabel ?? ck,
      countryLabel: row?.country ?? null,
    })
  }

  const geminiResponse = {
    primary,
    fallback,
    reasoning: sanitizedReasoning,
    heroReplacements,
    rawText: text,
    model: SEASON_MODEL,
  }

  if (force) {
    await prisma.seasonalDestinationCuration.deleteMany({ where: { cycleStartDate: startDate } })
  }

  return prisma.$transaction(async (tx) => {
    return tx.seasonalDestinationCuration.create({
      data: {
        cycleStartDate: startDate,
        cycleEndDate: endDate,
        cityKeys: primary,
        fallbackKeys: fallback,
        geminiPrompt: prompt,
        geminiResponse: geminiResponse as object,
        notes: null,
      },
    })
  })
}

export async function rotateCycleIfDue(
  now = new Date(),
  opts?: { force?: boolean; bypassLedger?: boolean; ledger?: LedgerDeps },
): Promise<{ rotated: boolean; cycle: SeasonalDestinationCuration | null; message?: string }> {
  const force = Boolean(opts?.force)

  if (!force) {
    const current = await getCurrentCycle(now)
    if (current && current.cycleEndDate > now) {
      return { rotated: false, cycle: current }
    }
  } else {
    await prisma.seasonalDestinationCuration.updateMany({
      where: {
        cycleStartDate: { lte: now },
        cycleEndDate: { gt: now },
      },
      data: { cycleEndDate: now },
    })
  }

  const { startDate, endDate } = getKstMonthlySeasonWindow(now)
  try {
    const cycle = await generateNewCycleWithLedger({ startDate, endDate, force }, { bypassLedger: opts?.bypassLedger, ledger: opts?.ledger })
    return { rotated: true, cycle }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    console.error('[season-curation] rotateCycleIfDue', e)
    return { rotated: false, cycle: null, message }
  }
}
