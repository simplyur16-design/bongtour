import { isPexelsPaused } from '@/lib/pexels-pause'
/**
 * 사진 자동 채움·자가 힐·야간 점검이 같이 쓰는 후보 찾기(외부 호출은 주입).
 * 등록대기 자동 힐 순서(사장님 2026-12-06 12:32·13:41 확정): ① 저장된 기존 사진(풀·다른 상품 같은 장소, 기존 Pexels 포함) ② Pixabay ③ Openverse(cc0·pdm)
 *   ④ 그래도 없을 때만 Wikimedia(CC0·PD, 고해상도, 일차 칸만 — deps.searchWikimediaPd). 구글 스토리지는 연결하지 않는다. 새 Pexels 호출은 2026-12-21까지 멈춤.
 * 순서(R03-06·R03-17·R03-25·R03-26): 풀 → Pexels → Pixabay → 출처불필요 CC0·PD. Unsplash 는 가져오는 경로 없음(사장님 2026-12-05 13:25). iStock 신규 연동 없음(기존 구매분만). 공공누리 연동 없음. Gemini·AI 금지, 못 찾으면 비움.
 * 호출 규칙: 동시 호출 없음(순차), 호출마다 간격+지터(pause), 읽기 재시도 최대 1회, 외부 장애·한도는 사유만 남기고 다음으로.
 * 칸당 확인하는 후보는 AUTOFILL_MAX_CANDIDATES_PER_SLOT(5)개까지 — 넘으면 예외 목록으로.
 * 흑백 사진은 대표·일차 모두 저장 전에 버린다(deps.isMonochrome, 사장님 11/22).
 * REGRESSION-FREEZE[photo-monochrome-all-slots-1122]: 자동 채움 후보는 대표·일차 모두 흑백 판정 후 저장 — manifest
 * REGRESSION-FREEZE[photo-autofill-acquire]: 순차·재시도 1회·후보 5개 상한·생성 금지(못 찾으면 비움) — manifest
 */
import {
  AUTOFILL_MAX_CANDIDATES_PER_SLOT,
  evaluateAutofillCandidate,
  evaluateStoredPhotoSize,
  photoIdentityKeys,
  rankAutofillCandidates,
  type AutofillCandidate,
  type AutofillSlotKind,
  type PublicPhotoUsage,
} from '@/lib/photo-autofill-gate'
import {
  deriveDaySights,
  sightCoreQuery,
  sightProfile,
  sightSearchQueries,
  sightSearchQueriesWithNative,
  sightsOverlap,
  type DaySightInput,
} from '@/lib/photo-autofill-sight'
import { planDayPhotoSave } from '@/lib/photo-day-save-gate-1128'
import { sourcePageEvidenceText } from '@/lib/photo-pool-evidence-1122'
import type { PhotoException, PhotoExceptionOrigin } from '@/lib/photo-exception-list'
import { orderThumbnailCandidates } from '@/lib/thumbnail-pick'

/** 'unsplash' 는 차단 판별용으로만 남김 — live-deps 가 항상 빈 결과(호출 없음, R03-26·12/05 경로 제거) */
export type StockTier = 'pexels' | 'unsplash' | 'pixabay'

export type AcquireCommitOk = {
  ok: true
  url: string
  bytes: number | null
  width: number | null
  source: string
  photographer: string
  originalLink: string
  externalId?: string
}
export type AcquireCommitResult = AcquireCommitOk | { ok: false; reason: string }

export type AcquireDeps = {
  search: (tier: StockTier, query: string, perPage: number) => Promise<AutofillCandidate[]>
  stockStopped: (tier: StockTier) => boolean
  /** 출처를 아예 건너뛸 사유(키 없음 등). 있으면 그 사유를 notes 에 남기고 부르지 않는다 */
  stockOffReason?: (tier: StockTier) => string | null
  /** 사진 풀(NCLOUD)에 올리고 저장본을 측정한다. DB 쓰기는 이 안에서만 일어난다. */
  commit: (c: AutofillCandidate, ctx: { kind: AutofillSlotKind; day: number | null; label: string }) => Promise<AcquireCommitResult>
  /** 외부 호출 전 간격+지터 */
  pause: () => Promise<void>
  /** 새로 찾기 전에 사진 풀에서 같은 방문지 사진을 읽는다. 없으면 빈 배열. 도시 이름만 맞는 행은 관문이 버린다. */
  lookupPool?: (sight: string, cityTerms: readonly string[]) => Promise<AutofillCandidate[]>
  /**
   * 다른 상품 일정에 이미 쓰인 우리 저장소 사진(같은 방문지로 관문을 통과해 저장된 것, 출처 표기 불필요 출처만).
   * 풀 다음·새 검색 전에 본다(사장님 2026-12-05 18:06 R03-28 '기존 가지고있는 사진들을 이용해서'). 없으면 생략.
   */
  lookupOwned?: (sight: string, cityTerms: readonly string[]) => Promise<AutofillCandidate[]>
  /** 표기 의무 없는 CC0·퍼블릭도메인. 없으면 이 단계는 건너뛴다. */
  searchCc0?: (query: string, perPage: number) => Promise<AutofillCandidate[]>
  /**
   * ④ 마지막 단계 — 앞 단계(가진 사진·Pixabay·Openverse)를 모든 명소에 다 돌고도 못 찾은 일차 칸만 Wikimedia Commons(CC0·PD, 고해상도만).
   * 사장님 2026-12-06 12:32 '그리고도 안되면 위키메디아다', 13:41 순서 확정(구글 스토리지 연결 안 함). 없으면 생략. 대표 칸은 쓰지 않는다.
   * REGRESSION-FREEZE[pending-heal-wikimedia-last-1206] — manifest
   */
  searchWikimediaPd?: (query: string, perPage: number) => Promise<AutofillCandidate[]>
  /** 재고가 하나도 없을 때만 1장. null 이면 예외 '생성 대상'. */
  generate?: (input: { sight: string; cityTerms: readonly string[] }) => Promise<AutofillCandidate | null>
  /** 흑백 판정(사장님 11/22: 대표·일차 모두 흑백 금지). true 면 저장 전에 버린다. 판정 실패는 false(막지 않음). */
  isMonochrome?: (c: AutofillCandidate) => Promise<boolean>
  now?: () => Date
}

/** 실사진 출처를 모두 돌고도 못 찾은 칸(생성 없음) — 오늘 우선 상한 뒤로 보내는 표시 */
export const NO_REAL_PHOTO_NOTE = 'no_real_photo'

export type AcquireTried = { tier: StockTier | 'pool' | 'owned' | 'cc0' | 'wikimedia' | 'generate'; query: string; id: string; outcome: 'rejected' | 'commit_failed' | 'stored_rejected' | 'adopted'; reasons: string[] }

export type AcquireInput = {
  productId: string
  kind: AutofillSlotKind
  day: number | null
  /** 일차 사실(명소 추출용). sights 가 있으면 그것을 우선 */
  dayFacts?: DaySightInput
  sights?: readonly string[]
  /** 도시 낱말(영문) — 검색어 보강·도시 일치 판정. 없으면 dayFacts 에서 읽는다 */
  cityTerms?: readonly string[]
  destinationText: string
  usage: PublicPhotoUsage
  /** 일정 마지막 일차(출국·귀국 판정). 없으면 day */
  maxDay?: number
  /**
   * 일정 전체 행(출국·귀국·이동일 대표 명소 판정에 쓴다). 등록 게이트(evaluateRegistrationPhotos)와 같은 계획을 세우려면 maxDay 와 함께 넘긴다.
   * REGRESSION-FREEZE[photo-run-budget-judge-1129]: 게이트와 다른 계획으로 고른 사진이 나중에 불일치로 판정되던 것(2026-11-28 22:30 회차 발리·홍콩·파리) 교정 — manifest
   */
  allRows?: ReadonlyArray<Record<string, unknown>>
  /** 이미 쓰고 있거나(같은 상품) 방금 막힌 사진의 식별 키 */
  exclude?: ReadonlySet<string>
  maxCandidates?: number
  origin: PhotoExceptionOrigin
  /**
   * 넣기 전 등록 게이트 시험 판정(lib/photo-gate-trial-1206). 후보를 그 칸에 넣었을 때 게이트가 남길 차단 사유를 돌려준다(빈 배열=통과).
   * 저장 전(후보 메타)과 저장 후(저장본 메타) 두 번 본다. 없으면 생략.
   * REGRESSION-FREEZE[pending-heal-gate-trial-1206]: 게이트가 다시 막을 사진은 넣지 않는다 — manifest
   */
  gateTrial?: (photo: GateTrialPhoto) => readonly string[]
}

/** 게이트 시험 판정에 넘기는 사진(ReplacementPhoto 와 같은 모양) */
export type GateTrialPhoto = {
  url: string
  source: string
  photographer: string
  originalLink: string
  externalId?: string
  sight: string
  matched: string
  title: string | null
  tags: string[]
  /** 후보 판정에 쓴 출처 설명(altText). 가진 사진(owned)은 우리 라벨이 섞여 있어 넣지 않는다 */
  alt: string | null
  /** 찾은 단계·라이선스(내부 기록) — 게이트가 Wikimedia 마지막 단계 CC0·PD 를 알아본다 */
  via: string
  license: string
}

/** Wikimedia 마지막 단계 최소 가로(고해상도만, 사장님 12:32 '고화질만') */
export const WIKIMEDIA_LAST_MIN_WIDTH = 1920
/**
 * Wikimedia 마지막 단계에서 버리는 '현장 사진 아님' 파일(위성·지도·도면·옛 사진·그림·문장·로고). 판정 기준을 더 엄하게만 한다.
 * 예: Matsuyama_Castle_1906.jpg(옛 사진), Cam_Ranh_Bay_satellite_view.jpg(위성) — 12/06 표본 dry-run 에서 확인
 */
export const WIKIMEDIA_NON_PHOTO_RE =
  /satellite|\bmap\b|\bplan\b|diagram|drawing|engraving|painting|illustration|postcard|\blogo\b|coat[ _-]of[ _-]arms|\bflag\b|\bseal\b|poster|\bstamp\b|(?:^|[^0-9])(?:1[0-8][0-9]{2}|19[0-4][0-9])(?:[^0-9]|$)/i
export function isWikimediaNonPhoto(c: Pick<AutofillCandidate, 'url' | 'originalLink' | 'title'>): boolean {
  const name = (s: unknown) => { try { return decodeURIComponent(String(s ?? '')) } catch { return String(s ?? '') } }
  const file = name(c.originalLink).split('File:').pop() ?? ''
  return WIKIMEDIA_NON_PHOTO_RE.test(`${name(c.title)} ${file}`.replace(/_/g, ' '))
}

/** 후보의 출처 설명(관문이 읽은 altText) — 가진 사진은 우리 라벨(sight·sightMatch)이 섞여 있어 근거로 저장하지 않는다 */
function candidateAlt(c: Pick<AutofillCandidate, 'altText'>, tier: string): string | null {
  if (tier === 'owned') return null
  const t = String(c.altText ?? '').trim()
  return t ? t.slice(0, 300) : null
}

/** 후보의 출처 메타(제목·태그) — 저장해서 게이트가 같은 근거를 읽게 한다 */
function candidateTitle(c: Pick<AutofillCandidate, 'title'>): string | null {
  const t = String(c.title ?? '').trim()
  return t ? t.slice(0, 200) : null
}
function candidateTags(c: AutofillCandidate): string[] {
  const raw = (c as { tags?: unknown }).tags
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()).slice(0, 30) : []
}

export type AcquireOk = {
  ok: true
  /** license·filledAt: 넣는 사진의 내부 기록(화면 출처 표기 없음, 사장님 12/05 18:18 '출처하고 내용들 다') */
  photo: AcquireCommitOk & { sight: string; matched: string; query: string; via: AcquireTried['tier']; license: string; filledAt: string; title: string | null; tags: string[]; alt: string | null }
  tried: AcquireTried[]
}
export type AcquireFail = {
  ok: false
  /** 명소가 없는 날(검색 대상 아님) — 예외 목록 대상이 아니다 */
  skipped: boolean
  exception: PhotoException
  tried: AcquireTried[]
}
export type AcquireResult = AcquireOk | AcquireFail

const MAX_SIGHTS_PER_SLOT = 2

/** 'A B / 묘사 / 구도' → 첫 구간 'A B' 를 맨 앞 검색어로, 꼬리를 붙인 전체 검색어는 뺀다(첫 구간이 4자 미만이면 그대로). */
export function slashHeadFirst(sight: string, queries: readonly string[]): string[] {
  const parts = String(sight ?? '').split('/').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (parts.length < 2 || parts[0].length < 4 || /[가-힣]/.test(parts[0])) return [...queries]
  const head = parts[0]
  const full = parts.join(' ').toLowerCase()
  const rest = queries.filter((q) => q.trim().toLowerCase() !== head.toLowerCase() && q.replace(/\s+/g, ' ').trim().toLowerCase() !== full)
  return [head, ...rest]
}

/** 원본 페이지 주소(내부 기록). 없으면 '' — 이런 사진은 쓰지 않는다(12/05 18:18). */
export function candidateOriginalLink(c: Pick<AutofillCandidate, 'originalLink' | 'pageUrl'>): string {
  const link = String(c.originalLink ?? '').trim() || String(c.pageUrl ?? '').trim()
  return isPhotoPageLink(link) ? link : ''
}

/** 사진 한 장의 원본 페이지 주소인지(도메인만 있는 'https://www.pexels.com' 같은 자리 표시 값은 아님) */
export function isPhotoPageLink(link: string | null | undefined): boolean {
  const t = String(link ?? '').trim()
  if (!/^https?:\/\//i.test(t)) return false
  try {
    return new URL(t).pathname.replace(/\/+$/, '').length > 0
  } catch {
    return false
  }
}

/** 넣는 사진의 라이선스 이름(내부 기록). 출처 표기 의무 없는 출처만 여기까지 온다. */
export function photoLicenseOf(source: string, c?: Pick<AutofillCandidate, 'description' | 'poolOriginSource' | 'wikimediaPdLastResort'> | null): string {
  // Wikimedia 마지막 단계: Commons 라이선스 이름 그대로(CC0·Public domain) — 게이트 예외 판정이 이 값을 본다
  if (c?.wikimediaPdLastResort) return String(c.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'unknown'
  const s = String(c?.poolOriginSource || source || '').trim().toLowerCase()
  if (s === 'pexels') return 'Pexels License'
  if (s === 'pixabay') return 'Pixabay Content License'
  if (s === 'cc0') return /public domain mark/i.test(String(c?.description ?? '')) ? 'Public Domain Mark' : 'CC0'
  return s ? `unknown:${s}` : 'unknown'
}
const PER_PAGE = 15

function topReason(counts: Record<string, number>): string | null {
  let best: [string, number] | null = null
  for (const [k, n] of Object.entries(counts)) if (!best || n > best[1]) best = [k, n]
  return best ? best[0] : null
}

export async function acquireVerifiedPhoto(input: AcquireInput, deps: AcquireDeps): Promise<AcquireResult> {
  const at = (deps.now?.() ?? new Date()).toISOString()
  const max = Math.max(1, input.maxCandidates ?? AUTOFILL_MAX_CANDIDATES_PER_SLOT)
  const tried: AcquireTried[] = []
  const fail = (reason: string, detail: string, sight: string | null, query: string | null, skipped = false): AcquireFail => ({
    ok: false,
    skipped,
    tried,
    exception: { productId: input.productId, day: input.day, kind: input.kind, sight, query, reason, detail, origin: input.origin, at },
  })

  let sights: string[] = [...(input.sights ?? [])]
  let cityTerms: string[] = [...(input.cityTerms ?? [])]
  const derived = input.dayFacts ? deriveDaySights(input.dayFacts, input.destinationText) : null
  if (input.kind === 'day' && input.dayFacts) {
    const plan = planDayPhotoSave(
      { ...input.dayFacts, day: input.day },
      { destinationText: input.destinationText, maxDay: input.maxDay ?? (Number(input.day) || 1), ...(input.allRows ? { allRows: input.allRows as never } : {}) },
    )
    if (plan.action === 'empty') return fail(plan.reason, 'travel/airport-only day must stay empty', null, null, true)
    if (plan.action === 'search') {
      if (sights.length === 0) sights = plan.sights
      else {
        const kept = sights.filter((s) => plan.sights.some((a) => sightsOverlap(sightProfile(s), sightProfile(a))))
        sights = kept.length > 0 ? kept : plan.sights
      }
    } else if (sights.length === 0) return fail(`no_sight:${plan.reason}`, 'no visited sight in itinerary text', null, null, true)
  } else if (sights.length === 0 && derived) {
    sights = derived.sights
    if (sights.length === 0) return fail(`no_sight:${derived.reason}`, 'no visited sight in itinerary text', null, null, true)
  }
  if (sights.length === 0) return fail('no_sight:no_sight', 'no sight given', null, null, true)
  if (derived) cityTerms = [...new Set([...cityTerms, ...derived.cityTerms])]
  const slotText = [input.dayFacts?.routeText, input.dayFacts?.title, input.dayFacts?.description, input.destinationText].filter(Boolean).join(' ')

  const exclude = input.exclude ?? new Set<string>()
  const seen = new Set<string>()
  const rejectCounts: Record<string, number> = {}
  const limitNotes = new Set<string>()
  let evaluated = 0
  let anyCandidate = false
  let lastSight: string | null = null
  let lastQuery: string | null = null
  const bump = (k: string) => {
    rejectCounts[k] = (rejectCounts[k] ?? 0) + 1
  }

  const consider = async (
    cands: readonly AutofillCandidate[],
    tier: AcquireTried['tier'],
    query: string,
    profile: ReturnType<typeof sightProfile>,
    sightLabel: string,
  ): Promise<AcquireOk | 'cap' | null> => {
    const passing: Array<{ candidate: AutofillCandidate; matched: string | null }> = []
    for (const c of cands) {
      const keys = photoIdentityKeys({ url: c.url, externalId: c.id, originalLink: c.originalLink })
      const seenKey = `${c.source}:${c.id}`
      if (seen.has(seenKey)) continue
      seen.add(seenKey)
      anyCandidate = true
      if (keys.some((k) => exclude.has(k))) {
        bump('excluded')
        continue
      }
      // 원본 페이지 주소가 없는 사진은 새로 가져오는 것만 쓰지 않는다 — 사장님 2026-12-05 18:18 '출처하고 내용들 다'.
      // 이미 가진 사진(다른 상품 저장본)은 원본 주소가 비어도 쓴다(사장님 2026-12-05 22:47 정정, 장소 일치는 관문이 본다).
      // REGRESSION-FREEZE[pending-heal-sources-1206]: 가진 사진(owned)은 원본 주소 없어도 후보 — manifest
      if (tier !== 'owned' && !candidateOriginalLink(c)) {
        bump('no_original_link')
        tried.push({ tier, query, id: c.id, outcome: 'rejected', reasons: ['no_original_link'] })
        continue
      }
      const verdict = evaluateAutofillCandidate({
        candidate: c,
        sight: profile,
        cityTerms,
        slotText,
        slotKind: input.kind,
        productId: input.productId,
        usage: input.usage,
      })
      if (!verdict.ok) {
        for (const r of verdict.reasons) bump(r)
        tried.push({ tier, query, id: c.id, outcome: 'rejected', reasons: verdict.reasons })
        continue
      }
      if (input.gateTrial) {
        const gateReasons = input.gateTrial({
          url: c.url,
          source: String(c.poolOriginSource || c.source),
          photographer: String(c.photographer ?? ''),
          originalLink: candidateOriginalLink(c),
          ...(c.id ? { externalId: c.id } : {}),
          sight: sightLabel,
          matched: verdict.matched ?? sightLabel,
          title: candidateTitle(c),
          tags: candidateTags(c),
          alt: candidateAlt(c, tier),
          via: tier,
          license: photoLicenseOf(String(c.poolOriginSource || c.source), c),
        })
        if (gateReasons.length > 0) {
          for (const r of gateReasons) bump(`gate_${r}`)
          tried.push({ tier, query, id: c.id, outcome: 'rejected', reasons: gateReasons.map((r) => `gate_${r}`) })
          continue
        }
      }
      passing.push({ candidate: c, matched: verdict.matched })
    }
    const ranked = rankAutofillCandidates(passing)
    const ordered =
      input.kind === 'cover'
        ? orderThumbnailCandidates(ranked, input.productId, (p) =>
            input.usage.coverUseCount(
              photoIdentityKeys({ url: p.candidate.url, externalId: p.candidate.id, originalLink: p.candidate.originalLink }),
              input.productId,
            ),
          )
        : ranked
    for (const p of ordered) {
      if (evaluated >= max) {
        limitNotes.add('candidate_cap')
        return 'cap'
      }
      evaluated++
      if (deps.isMonochrome && (await deps.isMonochrome(p.candidate).catch(() => false))) {
        bump('monochrome')
        tried.push({ tier, query, id: p.candidate.id, outcome: 'rejected', reasons: ['monochrome'] })
        continue
      }
      const res = await deps.commit(p.candidate, { kind: input.kind, day: input.day, label: sightLabel.slice(0, 80) })
      if (!res.ok) {
        bump(`commit_${res.reason}`)
        tried.push({ tier, query, id: p.candidate.id, outcome: 'commit_failed', reasons: [res.reason] })
        continue
      }
      // REGRESSION-FREEZE[autofill-commit-own-dup-1122]: 저장 단계가 같은 원본의 기존 풀 파일을 돌려주면 주소가 바뀐다 — 저장본으로 같은 상품 중복을 다시 거른다 — manifest
      if (photoIdentityKeys({ url: res.url, externalId: res.externalId, originalLink: res.originalLink }).some((k) => exclude.has(k))) {
        bump('excluded')
        tried.push({ tier, query, id: p.candidate.id, outcome: 'stored_rejected', reasons: ['excluded_after_commit'] })
        continue
      }
      // 저장 단계가 원본 주소를 비워 돌려주면 후보의 원본 페이지를 그대로 기록한다(빈 값으로 저장하지 않음)
      const resLink = candidateOriginalLink({ originalLink: res.originalLink, pageUrl: null })
      // 저장본이 다른 원본(다른 id)인데 원본 주소가 없으면 후보 주소를 빌려 쓰지 않는다
      const otherOriginal = !!String(res.externalId || '').trim() && !!String(p.candidate.id || '').trim() && String(res.externalId) !== String(p.candidate.id)
      const keptLink = resLink || (otherOriginal ? '' : candidateOriginalLink(p.candidate))
      if (!keptLink && tier !== 'owned') {
        bump('stored_no_original_link')
        tried.push({ tier, query, id: p.candidate.id, outcome: 'stored_rejected', reasons: ['no_original_link'] })
        continue
      }
      const size = evaluateStoredPhotoSize({ kind: input.kind, bytes: res.bytes, width: res.width })
      if (size.length > 0) {
        for (const r of size) bump(`stored_${r}`)
        tried.push({ tier, query, id: p.candidate.id, outcome: 'stored_rejected', reasons: size })
        continue
      }
      // 커밋이 다른 원본(풀 행 교체)을 돌려주면 출처 메타를 다시 검사한다. 같은 원본이면 커밋 전 통과를 유지한다.
      const prevLink = String(p.candidate.originalLink || '').trim()
      const storedLink = String(res.originalLink || prevLink)
      const prevId = String(p.candidate.id || '').trim()
      const storedId = String(res.externalId || '').trim()
      const swapped = (storedLink && prevLink && storedLink !== prevLink) || (storedId && prevId && storedId !== prevId)
      const meta = swapped
        ? { title: null as string | null, tags: [] as string[], alt: null as string | null }
        : { title: candidateTitle(p.candidate), tags: candidateTags(p.candidate), alt: candidateAlt(p.candidate, tier) }
      if (input.gateTrial) {
        const gateReasons = input.gateTrial({
          url: res.url,
          source: res.source,
          photographer: String(res.photographer || p.candidate.photographer || ''),
          originalLink: keptLink,
          ...(res.externalId ? { externalId: res.externalId } : {}),
          sight: sightLabel,
          matched: p.matched ?? sightLabel,
          ...meta,
          via: tier,
          license: photoLicenseOf(res.source, p.candidate),
        })
        if (gateReasons.length > 0) {
          for (const r of gateReasons) bump(`stored_gate_${r}`)
          tried.push({ tier, query, id: p.candidate.id, outcome: 'stored_rejected', reasons: gateReasons.map((r) => `gate_${r}`) })
          continue
        }
      }
      if (swapped) {
        const storedVerdict = evaluateAutofillCandidate({
          candidate: {
            ...p.candidate,
            url: res.url,
            originalLink: storedLink,
            altText: sourcePageEvidenceText(storedLink),
            title: null,
            tags: [],
          },
          sight: profile,
          cityTerms,
          slotText,
          slotKind: input.kind,
          productId: input.productId,
          usage: input.usage,
        })
        if (!storedVerdict.ok) {
          for (const r of storedVerdict.reasons) bump(`stored_${r}`)
          tried.push({ tier, query, id: p.candidate.id, outcome: 'stored_rejected', reasons: storedVerdict.reasons })
          continue
        }
        tried.push({ tier, query, id: p.candidate.id, outcome: 'adopted', reasons: [] })
        return { ok: true, tried, photo: { ...res, originalLink: keptLink, photographer: String(res.photographer || p.candidate.photographer || ''), sight: sightLabel, matched: storedVerdict.matched ?? p.matched ?? sightLabel, query, via: tier, license: photoLicenseOf(res.source, p.candidate), filledAt: (deps.now?.() ?? new Date()).toISOString(), ...meta } }
      }
      tried.push({ tier, query, id: p.candidate.id, outcome: 'adopted', reasons: [] })
      return { ok: true, tried, photo: { ...res, originalLink: keptLink, photographer: String(res.photographer || p.candidate.photographer || ''), sight: sightLabel, matched: p.matched ?? sightLabel, query, via: tier, license: photoLicenseOf(res.source, p.candidate), filledAt: (deps.now?.() ?? new Date()).toISOString(), ...meta } }
    }
    return null
  }

  for (const sight of sights.slice(0, MAX_SIGHTS_PER_SLOT)) {
    const profile = sightProfile(sight)
    if (profile.kind !== 'sight' && profile.kind !== 'generic') continue
    lastSight = sight
    if (deps.lookupPool) {
      let pool: AutofillCandidate[] = []
      try {
        pool = await deps.lookupPool(sight, cityTerms)
        // REGRESSION-FREEZE[photo-sight-core-1127]: 풀도 고유명 축약 이름으로 한 번 더 찾는다 — manifest
        const core = sightCoreQuery(sight)
        if (core) pool = [...pool, ...(await deps.lookupPool(core, cityTerms))]
      } catch {
        limitNotes.add('pool_error')
      }
      lastQuery = sight
      const pooled = await consider(pool, 'pool', sight, profile, sight)
      if (pooled === 'cap') break
      if (pooled) return pooled
    }
    // REGRESSION-FREEZE[photo-owned-first-1205]: ① 가진 사진(풀 → 다른 상품 일정의 같은 방문지 저장본) 먼저, ② 남는 칸만 새 검색(R03-28) — manifest
    if (deps.lookupOwned) {
      let owned: AutofillCandidate[] = []
      try {
        owned = await deps.lookupOwned(sight, cityTerms)
      } catch {
        limitNotes.add('owned_error')
      }
      lastQuery = sight
      const reused = await consider(owned, 'owned', sight, profile, sight)
      if (reused === 'cap') break
      if (reused) return reused
    }
    // REGRESSION-FREEZE[photo-source-order-1127]: 사장님 2026-11-28 20:13·20:16(R03-25·R03-26)으로 순서 갱신 — 풀 → Pexels → Pixabay → Openverse(cc0·pdm). AI 생성 없음 — manifest
    const queries = sightSearchQueries(sight)
    // imageKeyword 의 '/ 묘사 / 구도' 꼬리('Bow Falls Banff / river cascade / wide angle')는 검색어에서 뗀다 — 꼬리까지 넣으면 Pixabay 장소 낱말 전부 일치 조건에 걸려 0건(12/06 추적).
    // 판정(sightProfile)은 그대로 원래 이름으로 한다. REGRESSION-FREEZE[pending-heal-sources-1206]: 첫 구간 검색어 우선 — manifest
    const queriesWithNative = slashHeadFirst(sight, sightSearchQueriesWithNative(sight))
    const stockRound = async (tier: StockTier): Promise<AcquireOk | 'cap' | null> => {
      const off = deps.stockOffReason?.(tier) ?? null
      if (off) {
        limitNotes.add(off)
        return null
      }
      for (const query of queriesWithNative) {
        if (deps.stockStopped(tier)) {
          limitNotes.add(`${tier}_limit`)
          return null
        }
        lastQuery = query
        await deps.pause()
        let cands: AutofillCandidate[]
        try {
          cands = await deps.search(tier, query, PER_PAGE)
        } catch {
          await deps.pause()
          try {
            cands = await deps.search(tier, query, PER_PAGE)
          } catch {
            limitNotes.add(`${tier}_error`)
            continue
          }
        }
        if (deps.stockStopped(tier)) limitNotes.add(`${tier}_limit`)
        const picked = await consider(cands, tier, query, profile, sight)
        if (picked) return picked
      }
      return null
    }
    const cc0Round = async (): Promise<AcquireOk | 'cap' | null> => {
      if (!deps.searchCc0) return null
      let cc0Hit: AcquireOk | 'cap' | null = null
      for (const query of queriesWithNative) {
        lastQuery = query
        await deps.pause()
        let cands: AutofillCandidate[]
        try {
          cands = await deps.searchCc0(query, PER_PAGE)
        } catch {
          await deps.pause()
          try {
            cands = await deps.searchCc0(query, PER_PAGE)
          } catch {
            limitNotes.add('cc0_error')
            continue
          }
        }
        cc0Hit = await consider(cands, 'cc0', query, profile, sight)
        if (cc0Hit) break
      }
      return cc0Hit
    }
    // REGRESSION-FREEZE[free-src-1128]: 사장님 2026-11-28 20:13 "난 봉투어에 위키피아 사진 넣지 않는다"(R03-25),
    // 20:16 "Unsplash 자동 채움에서 빼"(R03-26). 11/28 08:08·08:10 의 Unsplash·Wikimedia 순서는 봉투어 자동 채움에서 대체.
    // 풀(Unsplash·Wikimedia·CC BY 행 제외) → Pexels → Pixabay → Openverse(cc0·pdm, wikimedia 제외).
    // Pexels 멈춤(잔여 0) 중: 풀 → Pixabay → Openverse. iStock·공공누리 연동 없음. AI 없음(R03-07). Unsplash·Wikimedia 검색 호출 없음 — manifest
    const pexelsOff = deps.stockStopped('pexels')
    if (pexelsOff) limitNotes.add('pexels_limit')
    // 사장님 12/03 19:58: 21일까지 Pixabay 가 유일한 외부 출처. Pexels 일시중지(lib/pexels-pause.ts), Unsplash 삭제, Openverse(cc0) 제외(출처 표기 필요 가능성).
    if (isPexelsPaused()) limitNotes.add('pexels_paused')
    // 사장님 2026-12-05 18:06(R03-28): 남는 칸은 Pixabay·Openverse CC0·PDM(wikimedia 제외)에서 새로 찾는다 — Pexels 일시중지 중에도 cc0 단계를 건너뛰지 않는다(12/03 19:58 'Openverse 제외' 대체)
    const order: Array<'pexels' | 'pixabay' | 'cc0'> = isPexelsPaused()
      ? ['pixabay', 'cc0']
      : pexelsOff
        ? ['pixabay', 'cc0']
        : ['pexels', 'pixabay', 'cc0']
    let capped = false
    for (const step of order) {
      let hit: AcquireOk | 'cap' | null = null
      if (step === 'pexels') {
        const pexels = await stockRound('pexels')
        hit = pexels
      } else if (step === 'pixabay') {
        hit = await stockRound('pixabay')
      } else {
        hit = await cc0Round()
      }
      if (hit === 'cap') {
        capped = true
        break
      }
      if (hit) return hit
    }
    if (capped) break
  }

  // ④ 마지막 단계: 모든 명소에서 ①②③ 을 다 돌고도 못 찾은 일차 칸만 Wikimedia CC0·PD(고해상도). 대표 칸 제외.
  // REGRESSION-FREEZE[pending-heal-wikimedia-last-1206]: 순서 ① 가진 사진 ② Pixabay ③ Openverse ④ Wikimedia(CC0·PD), 구글 스토리지 없음 — manifest
  if (input.kind === 'day' && deps.searchWikimediaPd && evaluated < max) {
    wikiLoop: for (const sight of sights.slice(0, MAX_SIGHTS_PER_SLOT)) {
      const profile = sightProfile(sight)
      if (profile.kind !== 'sight' && profile.kind !== 'generic') continue
      for (const query of slashHeadFirst(sight, sightSearchQueriesWithNative(sight))) {
        if (/[가-힣]/.test(query)) continue
        lastQuery = query
        await deps.pause()
        let cands: AutofillCandidate[]
        try {
          cands = await deps.searchWikimediaPd(query, PER_PAGE)
        } catch {
          limitNotes.add('wikimedia_error')
          continue
        }
        const hi = cands.filter((c) => c.wikimediaPdLastResort === true && c.width >= WIKIMEDIA_LAST_MIN_WIDTH && !isWikimediaNonPhoto(c))
        if (cands.length > hi.length) for (let i = 0; i < cands.length - hi.length; i++) bump('wikimedia_low_res_or_not_photo')
        const hit = await consider(hi, 'wikimedia', query, profile, sight)
        if (hit === 'cap') break wikiLoop
        if (hit) return hit
      }
    }
  }

  // REGRESSION-FREEZE[no-ai-photo-1127] / PHOTO-RULES 5: Gemini·AI 생성 금지. 실사진을 다 돌고도 못 찾으면 빈칸(no_real_photo) — manifest
  if (lastSight && input.kind !== 'cover') limitNotes.add(NO_REAL_PHOTO_NOTE)

  // Pexels 는 일시중지·한도로 부르지도 않았으므로 후보 0건의 사유가 아니다(12/06 추적: 후보 0건이 전부 'pexels_limit' 로 보이던 것).
  // REGRESSION-FREEZE[pending-heal-sources-1206]: 후보 0건 사유는 실제로 부른 출처 기준(no_candidates) — manifest
  const limit = [...limitNotes].find((n) => n !== 'candidate_cap' && n !== '생성 대상' && n !== NO_REAL_PHOTO_NOTE && n !== 'pexels_limit' && n !== 'pexels_paused') ?? null
  const reason = limitNotes.has('생성 대상')
    ? '생성 대상'
    : !anyCandidate
      ? (limit ?? 'no_candidates')
      : limitNotes.has('candidate_cap') && evaluated >= max
        ? 'candidate_cap'
        : (topReason(rejectCounts) ?? 'no_verified_candidate')
  const detail = [
    `rejects=${Object.entries(rejectCounts).map(([k, n]) => `${k}:${n}`).join(',') || '-'}`,
    `evaluated=${evaluated}/${max}`,
    limitNotes.size ? `notes=${[...limitNotes].join(',')}` : '',
  ]
    .filter(Boolean)
    .join(' ')
  return fail(reason, detail, lastSight, lastQuery)
}
