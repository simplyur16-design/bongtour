/**
 * 수집(등록 전) 지역 일관성 점검 — 제목·목적지·일정에서 읽은 나라와 저장된 countryKey·ProductCountryTag 가 맞는지.
 * REGRESSION-FREEZE[ingest-region-guard-1204]: region_mismatch 시험 모드(기록만, 보류 안 함) 기본 — manifest
 *
 * 2026-12-04 사장님 '가져올 때부터 문제가 안 나게'. 판정 순수 함수 + DB 입력 로더.
 * - 시험 모드(기본): 게이트는 사유를 기록만 한다(보류 안 함). 공개(registered) 상품에는 적용하지 않는다.
 * - 보류 전환: REGION_MISMATCH_GATE_ENFORCE 를 true 로 — 코드 기본값이며 환경변수는 쓰지 않는다.
 *   (나중에 env 스위치가 필요하면 이름 제안: REGISTER_REGION_MISMATCH_ENFORCE)
 */
import type { Prisma } from '@prisma/client'
import { detectMultiCountryAutoPlan } from '@/lib/normalize-product-geo-master'
import { isRegisterIngestDomesticKoreaProduct } from '@/lib/register-ingest-reject-domestic-korea'

/** false = 시험 모드(기록만). true 로 바꾸면 게이트가 region_mismatch 로 보류한다. */
export const REGION_MISMATCH_GATE_ENFORCE = false

/** 트리 클러스터(Country 마스터 FK 아님) — 개별 나라 비교에서 제외 */
const REGIONAL_CLUSTER_KEYS = new Set([
  'latin-caribbean',
  'nordic-baltic',
  'africa',
  'caucasus',
  'central-asia',
  'balkans',
  'india-nepal-sri-bhutan',
  'sea-multi',
])

export type RegionRuleId =
  | 'R1_empty_country'
  | 'R2_title_dest_country_not_ck'
  | 'R3_pd_country_not_in_tags'
  | 'R4_ck_not_in_tags'
  | 'R5_no_tag_matches_title'
  | 'R6_extra_tag_without_evidence'

export type RegionConsistencyInput = {
  title: string
  primaryDestination: string | null
  countryKey: string | null
  /** 저장된 ProductCountryTag.countryKey 전부 */
  countryTagKeys: readonly string[]
  /** 제목·목적지에서 읽은 나라(2개 이상일 때만 채워짐 — 1개면 []) */
  titleDestCountryKeys: readonly string[]
  /** 목적지(primaryDestination)에서만 읽은 나라 */
  pdCountryKeys: readonly string[]
  /** 지금 코드가 제목·목적지·정화된 일정으로 다시 읽은 나라(2개 이상일 때만) */
  currentDetectedCountryKeys: readonly string[]
}

export type RegionConsistencyResult = {
  ok: boolean
  rules: RegionRuleId[]
  /** 자동 재계산(rematerialize)으로 고칠 수 있는 종류인가 — R1·R5만 사람이 봐야 함 */
  fixable: boolean
  detail: string[]
}

const IGNORED_EXTRA = new Set(['china', 'united-states'])

/** 순수 판정 — DB 접속 없음 */
export function evaluateRegionConsistency(input: RegionConsistencyInput): RegionConsistencyResult {
  const rules: RegionRuleId[] = []
  const detail: string[] = []
  const ck = (input.countryKey ?? '').trim() || null
  const tags = [...new Set(input.countryTagKeys.map((k) => k.trim()).filter(Boolean))]
  const t1 = input.titleDestCountryKeys
  const regional = ck != null && REGIONAL_CLUSTER_KEYS.has(ck)

  const domestic = isRegisterIngestDomesticKoreaProduct(input.title, input.primaryDestination, ck)
  if (domestic) return { ok: true, rules: [], fixable: true, detail: ['domestic'] }

  if (!ck && tags.length === 0) rules.push('R1_empty_country')
  if (ck && !regional && t1.length > 0 && !t1.includes(ck)) rules.push('R2_title_dest_country_not_ck')
  if (
    ck &&
    !regional &&
    input.pdCountryKeys.length > 0 &&
    !input.pdCountryKeys.some((k) => k === ck || tags.includes(k))
  ) {
    rules.push('R3_pd_country_not_in_tags')
  }
  if (tags.length > 0 && ck && !regional && !tags.includes(ck)) rules.push('R4_ck_not_in_tags')
  if (t1.length > 0 && tags.length > 0 && !t1.some((k) => tags.includes(k)) && !(ck && tags.includes(ck))) {
    rules.push('R5_no_tag_matches_title')
  }
  const supported = new Set<string>([...t1, ...input.currentDetectedCountryKeys, ...(ck ? [ck] : [])])
  const unsupported = tags.filter((k) => !supported.has(k) && !IGNORED_EXTRA.has(k) && !REGIONAL_CLUSTER_KEYS.has(k))
  // 현재 코드로 읽은 나라가 하나도 없으면(1개 이하 일정) 비교 근거가 없으므로 R6 은 보지 않는다.
  if (unsupported.length > 0 && (input.currentDetectedCountryKeys.length > 0 || t1.length > 0)) {
    rules.push('R6_extra_tag_without_evidence')
    detail.push(`unsupported_tags=${unsupported.join(',')}`)
  }
  const needsHuman = rules.includes('R1_empty_country') || rules.includes('R5_no_tag_matches_title')
  return { ok: rules.length === 0, rules, fixable: rules.length > 0 && !needsHuman, detail }
}

/** Product.schedule(JSON 일차 배열) → 일차 제목·경로·설명 합본(국가 판정용 원문). 파싱 실패는 빈 문자열 */
export function scheduleJsonToRegionText(schedule: unknown): string {
  let v: unknown = schedule
  if (typeof schedule === 'string') {
    try {
      v = JSON.parse(schedule)
    } catch {
      return ''
    }
  }
  if (!Array.isArray(v)) return ''
  return (v as Array<Record<string, unknown>>)
    .map((d) => [d?.title, d?.routeText, d?.description].map((x) => (typeof x === 'string' ? x : '')).filter(Boolean).join(' '))
    .filter(Boolean)
    .join('\n')
}

export type RegionConsistencyProductFields = {
  id: string
  title: string | null
  primaryDestination: string | null
  destinationRaw: string | null
  countryKey: string | null
  /** 정화 전 일정 텍스트(일차 제목·경로·설명). 없으면 제목·목적지만으로 판정 */
  scheduleText: string | null
}

async function countriesOf(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  opts: { title: string; primaryDestination: string | null; destinationRaw: string | null; scheduleHaystack: string | null },
  ck: string | null,
): Promise<string[]> {
  const plan = await detectMultiCountryAutoPlan(db, opts, ck)
  return plan.kind === 'multi' ? plan.countryKeys : []
}

/** DB 에서 태그를 읽고 현재 코드로 나라를 다시 읽어 판정 입력을 만든다(읽기 전용). */
export async function loadRegionConsistencyInput(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  p: RegionConsistencyProductFields,
): Promise<RegionConsistencyInput> {
  const ck = (p.countryKey ?? '').trim() || null
  const title = p.title ?? ''
  const tagRows = await db.productCountryTag.findMany({
    where: { productId: p.id },
    select: { countryKey: true },
  })
  const [titleDest, pdKeys, detected] = await Promise.all([
    countriesOf(db, { title, primaryDestination: p.primaryDestination, destinationRaw: p.destinationRaw, scheduleHaystack: null }, ck),
    p.primaryDestination
      ? countriesOf(db, { title: '', primaryDestination: p.primaryDestination, destinationRaw: null, scheduleHaystack: null }, ck)
      : Promise.resolve([] as string[]),
    countriesOf(
      db,
      { title, primaryDestination: p.primaryDestination, destinationRaw: p.destinationRaw, scheduleHaystack: p.scheduleText },
      ck,
    ),
  ])
  return {
    title,
    primaryDestination: p.primaryDestination,
    countryKey: ck,
    countryTagKeys: tagRows.map((t) => t.countryKey),
    titleDestCountryKeys: titleDest,
    pdCountryKeys: pdKeys,
    currentDetectedCountryKeys: detected,
  }
}

/** 로더 + 판정 한 번에 — 실패해도 등록 흐름을 막지 않는다(시험 모드 안전). */
export async function evaluateRegionConsistencyForProduct(
  db: Prisma.TransactionClient | Prisma.DefaultPrismaClient,
  p: RegionConsistencyProductFields,
): Promise<RegionConsistencyResult | null> {
  try {
    return evaluateRegionConsistency(await loadRegionConsistencyInput(db, p))
  } catch {
    return null
  }
}
