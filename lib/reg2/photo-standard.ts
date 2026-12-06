/**
 * reg2 사진 단일 기준(photo-standard) — 채우기(후보 고르기)와 검사(등록 판정)가 같은 함수 judgePhoto 하나를 쓴다.
 * 설계: /workspace/live/rebuild-1206/DESIGN.md §2·§6 PR-1. 사장님 2026-12-06 15:42 '설계 승인, 전체 점검 끝나고 구현해'(봉실장 전달).
 *
 * 기준은 새로 만들지 않고 지금 등록 판정이 쓰는 세 곳을 칸 하나 단위로 그대로 옮겼다(완화 없음, 겹치면 더 엄격한 쪽):
 *  ① register-auto-register-gate.ts evaluateAutoRegisterGate 의 대표·일차 사진 검사(출처 정책·1200px·용량·측정·도시 일치·대표/일차 같은 주소)
 *  ② register-photo-registration-gate.ts evaluateRegistrationPhotos(Wikimedia 등 금지 출처·AI·흑백·지도/글자·인물/무관·상품 안 중복·그날 명소 일치)
 *  ③ register-gate-v2-heal.ts autoHealRegisterProduct 5단계 장소 검사(day_photo_place_mismatch) — 내부 함수라 PR-1 에서는 상품 단위
 *     judgeProductPhotos 가 같은 함수를 사진풀 없이(고치지 않고 판정만) 불러 붙인다. PR-5 에서 judgePhoto 안으로 옮긴다.
 * 출처 규칙(R03-25·R03-26·R03-28·R03-29, 12/06 12:31~12:32 확정): 출처 표기 필요 사진·Unsplash·AI·새 iStock 금지,
 * Wikimedia·Commons 는 마지막 순서에서 일차 칸·CC0·PD 라이선스 기록분만(그 밖·대표 사진은 photo_banned_source), 가진 사진은 원본 주소가 없어도 장소가 맞으면 쓴다.
 * 중복: 한 상품 안 대표·일차 사진끼리만 막는다(일차 사진은 다른 상품과 같아도 됨, R03-03·R03-12).
 * 기존 코드에는 아직 연결하지 않는다(PR-4 그림자 운영, PR-5 전환). 쓰기·네트워크 없음.
 * REGRESSION-FREEZE[reg2-photo-standard-1206]: 사진 단일 기준 judgePhoto — 기존 게이트 기준 이식, 완화 없음 — manifest
 */
import {
  evaluateImageCandidatePolicy,
  IMAGE_MIN_WIDTH,
  type ImagePolicyFailCode,
} from '@/lib/product-image-source-policy'
import { photoIsBannedSource } from '@/lib/photo-banned-source-1129'
import {
  AUTOFILL_COVER_MAX_BYTES,
  AUTOFILL_DAY_MAX_BYTES,
  AUTOFILL_MIN_WIDTH,
  candidateText,
  evaluateAutofillCandidate,
  photoIdentityKeys,
  photoSubjectIsIrrelevant,
  photoSubjectIsPerson,
  photoSubjectIsTextOrMap,
} from '@/lib/photo-autofill-gate'
import type { AutofillGateInput, AutofillRejectReason } from '@/lib/photo-autofill-gate'
import {
  deriveDaySights,
  foldPhotoText,
  isCityOnlySight,
  scheduleOtherDaysText,
  scheduleRowSupplierText,
  sightMatchInText,
  sightProfile,
  sightsOverlap,
} from '@/lib/photo-autofill-sight'
import { dayPhotoLabelMatchesDayPlan, koreanLabelCopiedFromDayText } from '@/lib/register-after-photo-1205'
import { textHasMonochromeMarker } from '@/lib/photo-monochrome-text-1122'
import { planDayPhotoSave } from '@/lib/photo-day-save-gate-1128'
import { photoCandidateText, photoSubjectBlockReason } from '@/lib/register-photo-subject-filter'
import {
  photoSourceIsAiGenerated,
  SOURCE_META_MISMATCH_DETAIL,
  STORED_SIGHT_MISMATCH_DETAIL,
  storedSourceEvidenceText,
} from '@/lib/register-photo-registration-gate'
import { coverCityMatchesProduct } from '@/lib/register-auto-register-gate'
import { dayPhotoCityVerified } from '@/lib/register-day-photo-policy'
import { scheduleDayPhotoNotRequired } from '@/lib/register-pending-photos-ready'
import { getFinalScheduleDayImageUrl } from '@/lib/final-image-selection'
import { autoHealRegisterProduct } from '@/lib/register-gate-v2-heal'
import { mapDestination } from '@/lib/pexels-keyword'
import { evaluatePhotoSubjectRules } from '@/lib/reg2/photo-subject-rules'
import { mapLegacyReason, REG2_REASON_CODES, REG2_RETRY, type Reg2ReasonCode } from '@/lib/reg2/reasons'

/** 가로 최소 폭(기존 IMAGE_MIN_WIDTH·AUTOFILL_MIN_WIDTH 와 같은 값 — 테스트가 같음을 고정) */
export const REG2_MIN_WIDTH = 1200
/** 대표 사진(목록 카드) 용량 상한, 이 값 이상이면 불합격 */
export const REG2_COVER_MAX_BYTES = 200_000
/** 일차 사진(상세) 용량 상한, 이 값 이상이면 불합격 */
export const REG2_DAY_MAX_BYTES = 400_000

export type PhotoSlotKind = 'cover' | 'day'

/** 칸 하나의 사진 메타(저장된 값 또는 후보). 측정값(bytes·width)이 없으면 '측정 안 됨'으로 막는다. */
export type PhotoMeta = {
  kind: PhotoSlotKind
  /** 일차 번호(대표는 null) */
  day: number | null
  url: string
  bytes: number | null
  width: number | null
  /** 저장된 출처 이름(일차 imageSource.source, 대표 bgImageSource) — 출처 정책 판정에 쓴다 */
  source?: string | null
  /** 일차 imageSourceType(옛 칸) — 기존처럼 금지 출처·AI 판정에서만 source 가 없을 때 대신 쓴다 */
  sourceType?: string | null
  license?: string | null
  isGenerated?: boolean | null
  prompt?: string | null
  photographer?: string | null
  /** 원본 페이지 주소(가진 사진은 비어 있어도 된다 — R03-29) */
  originalLink?: string | null
  /** 일차 imageSourcePageUrl(옛 칸) — 기존처럼 금지 출처·글자·중복 판정에서만 originalLink 가 없을 때 대신 쓴다 */
  sourcePageUrl?: string | null
  externalId?: string | null
  /** 일차: 저장된 명소 라벨(imageSource.sight) */
  sight?: string | null
  /** 일차: 출처 메타(원본 페이지 제목·alt·tags) */
  title?: string | null
  alt?: string | null
  tags?: string[] | string | null
  /** 대표: 고른 명소·도시 라벨(bgImageRehostSearchLabel → bgImagePlaceName) — 원본 페이지 글자 명소 판정 */
  placeLabel?: string | null
  /** 대표: 도시 일치 판정에 쓰는 세 라벨(기존 coverCityMatchesProduct 와 같음, 하나라도 맞으면 통과) */
  coverCityName?: string | null
  coverPlaceName?: string | null
  coverRehostLabel?: string | null
  /** 대표: 채울 때 남긴 명소 일치 근거 */
  sightMatch?: string | null
  /** 일차: 채울 때 남긴 도시 일치 근거(meta·pool·keyword·admin) */
  cityMatch?: string | null
  /** 그날 명소의 현지어 이름(PR-2 place-dict) — 내용 규칙의 '다른 장소' 판정에서 근거로 인정 */
  sightLocalNames?: readonly string[]
  /** 관리자가 고른 칸(대표 source manual/admin, 일차 imageManualSelected) — 기존과 같이 용량·금지 출처만 본다 */
  locked?: boolean
}

/** 그날(또는 상품) 맥락 — PR-2 에서 day-places 가 만든 장소로 바뀌기 전까지는 저장 일정에서 기존 방식으로 뽑는다. */
export type DayPlaceContext = {
  productId: string
  title: string | null
  destination: string | null
  primaryDestination: string | null
  /** 저장 일정 JSON(대표 도시 일치 검사에 쓰는 원문) */
  schedule: string | null
  /** 저장 일정 행(그날 명소·다른 날 글자 계산에 쓴다) */
  rows: ReadonlyArray<Record<string, unknown>>
  /** 상품 나라 키(countryKey) — 내용 규칙의 장소 별칭표는 나라가 맞을 때만 쓴다 */
  country?: string | null
  /** 같은 상품 안에서 이 칸보다 앞(대표 → 1일차 → …)에 있는 사진 주소·식별 키 — 상품 안 중복 판정 */
  earlierUrls?: readonly string[]
  earlierKeys?: readonly string[]
  /** 목적지 낱말을 이미 가진 호출(기존 evaluateRegistrationPhotos 의 destinationTerms)은 그대로 쓴다. 없으면 reg2DestinationTerms */
  destinationTerms?: readonly string[]
}

export type PhotoFail = {
  code: Reg2ReasonCode
  /** 기존 사유 문자열(관리자·로그 대조용) */
  legacy: string
  detail: string
}

export type PhotoJudgement = { ok: true; fails: [] } | { ok: false; code: Reg2ReasonCode; fails: PhotoFail[] }

const LOCKED_COVER_RE = /manual|admin/i
const STOCK_NOISE_LINK_RE = /\b(pexels|unsplash|photo|photos|free|stock|image|com|www|https?)\b/gi

/** 대표 source 가 관리자 고정인지(기존 isAdminLockedCover·coverLocked 와 같은 식) */
export function coverSourceIsLocked(source: string | null | undefined): boolean {
  return LOCKED_COVER_RE.test(String(source ?? ''))
}

/** 목적지 낱말(한글 + 영문 매핑) — 기존 destinationTermsOf 와 같은 식 */
export function reg2DestinationTerms(p: { destination: string | null; primaryDestination: string | null }): string[] {
  const en = [mapDestination(p.destination ?? null), mapDestination(p.primaryDestination ?? null)].filter(Boolean)
  const terms = [p.destination, p.primaryDestination, ...en].map((x) => String(x ?? '').trim()).filter(Boolean)
  return [...new Set(terms)]
}

function linkText(link: string | null | undefined): string {
  return foldPhotoText(photoCandidateText([link]).replace(STOCK_NOISE_LINK_RE, ' '))
}

function evidenceHasEnoughTokens(text: string): boolean {
  return text.split(' ').filter((t) => t.length >= 3 && !/^\d+$/.test(t)).length >= 2
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

const RES_FAILS: ReadonlySet<ImagePolicyFailCode> = new Set<ImagePolicyFailCode>(['T1-RES', 'T1-RES-UNKNOWN'])

function codeOf(legacy: string): Reg2ReasonCode {
  const c = mapLegacyReason(legacy)
  if (!c || c === REG2_RETRY) throw new Error(`reg2: unmapped photo reason ${legacy}`)
  return c
}

function sortFails(fails: PhotoFail[]): PhotoFail[] {
  const seen = new Set<string>()
  const out: PhotoFail[] = []
  for (const f of fails) {
    const k = `${f.legacy}|${f.detail}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push(f)
  }
  return out
}

function verdict(fails: PhotoFail[]): PhotoJudgement {
  const list = sortFails(fails)
  if (list.length === 0) return { ok: true, fails: [] }
  const order = (c: Reg2ReasonCode) => REG2_REASON_CODES.indexOf(c)
  // 대표 사유는 10종 표(REG2_REASON_CODES) 순서로 가장 앞선 것
  const code = [...list].sort((a, b) => order(a.code) - order(b.code))[0]!.code
  return { ok: false, code, fails: list }
}

/** 출처 정책(기존 evaluateImageCandidatePolicy 그대로). 해상도 실패(T1-RES*)는 품질, 나머지는 출처 위반. */
function policyFails(meta: PhotoMeta, legacy: 'cover_policy_failed' | 'day_photo_policy_failed'): PhotoFail[] {
  const generated =
    meta.kind === 'cover'
      ? meta.isGenerated === true
      : meta.isGenerated === true || /gemini|generated/i.test(String(meta.source ?? ''))
  const pol = evaluateImageCandidatePolicy({
    source: meta.source ?? null,
    url: meta.url,
    license: meta.kind === 'cover' ? undefined : (meta.license ?? null),
    isGenerated: generated,
    prompt: meta.prompt ?? null,
    photographer: meta.photographer ?? null,
    authorProfileUrl: meta.originalLink ?? null,
    originalLink: meta.originalLink ?? null,
    width: meta.width,
  })
  if (pol.pass) return []
  return pol.fails.map((f) => ({
    code: RES_FAILS.has(f) ? ('PHOTO_QUALITY' as const) : ('PHOTO_LICENSE' as const),
    legacy,
    detail: `${meta.kind === 'cover' ? 'cover' : `day${meta.day ?? '?'}`}:${f}`,
  }))
}

function judgeCover(meta: PhotoMeta, ctx: DayPlaceContext): PhotoFail[] {
  const fails: PhotoFail[] = []
  const push = (legacy: string, detail: string) => fails.push({ code: codeOf(legacy), legacy, detail })
  const locked = meta.locked ?? coverSourceIsLocked(meta.source)
  const terms = ctx.destinationTerms ? [...ctx.destinationTerms] : reg2DestinationTerms(ctx)

  // ② 금지 출처(Wikimedia·Wikipedia·Commons)는 대표 사진에서는 라이선스와 관계없이 막는다(관리자 칸이어도)
  if (photoIsBannedSource({ url: meta.url, source: meta.source, originalLink: meta.originalLink })) {
    push('photo_banned_source', `banned source: ${String(meta.source ?? meta.originalLink ?? meta.url).slice(0, 60)}`)
  }
  // 측정: ① 은 bytes 없음, ② 는 bytes·width 없음 → 더 엄격한 쪽(둘 중 하나라도 없으면)
  if (meta.bytes == null || meta.width == null) {
    push('cover_not_measured', 'size not measured')
  } else {
    if (meta.bytes >= REG2_COVER_MAX_BYTES) push('cover_over_card_bytes', `${meta.bytes}>=${REG2_COVER_MAX_BYTES}`)
    if (!locked && meta.width < REG2_MIN_WIDTH) push('photo_low_res', `${meta.width}<${REG2_MIN_WIDTH}`)
  }
  if (locked) return fails
  // ① 출처 정책(가로폭을 모르면 T1-RES-UNKNOWN 으로 불합격 — 기존과 같음)
  fails.push(...policyFails(meta, 'cover_policy_failed'))
  // ② AI 생성
  if (photoSourceIsAiGenerated({ source: meta.source, url: meta.url, isGenerated: meta.isGenerated })) {
    push('photo_ai_generated', String(meta.source ?? 'generated').slice(0, 60))
  }
  // ② 인물·무관(원본 페이지 주소 글자)
  const text = linkText(meta.originalLink)
  if (text.length >= 3 && (photoSubjectIsPerson({ title: text, tags: '' }) || photoSubjectIsIrrelevant(text))) {
    push('photo_irrelevant_subject', text.slice(0, 80))
  }
  // ② 원본 페이지 글자에 고른 명소·목적지가 없음
  if (text.length >= 3 && !meta.sightMatch) {
    const sight = sightProfile(String(meta.placeLabel ?? ''))
    const hit =
      sightMatchInText(sight, text, terms) ??
      (terms.map(foldPhotoText).filter(Boolean).some((a) => ` ${text} `.includes(` ${a} `)) ? 'dest' : null)
    if (!hit) push('photo_sight_mismatch', `no place in "${text.slice(0, 60)}"`)
  }
  // reg2 내용 규칙(인물·역사/군사·그림·다른 장소) — 사장님 12/06 16:00
  const coverHit = evaluatePhotoSubjectRules({
    evidence: subjectEvidence(meta),
    // 대표 사진은 기존 기준이 '도시 일치'라 상품 목적지 이름도 장소 근거로 인정(일차 칸은 그날 명소만)
    sights: meta.placeLabel ? [meta.placeLabel, ...terms] : [],
    localNames: meta.sightLocalNames,
    phraseEvidence: subjectPhrases(meta),
    country: ctx.country ?? null,
    cover: { productText: [ctx.title, ctx.destination, ctx.primaryDestination].filter(Boolean).join(' ') },
  })
  if (coverHit) push(coverHit.legacy, coverHit.detail)
  // ① 대표 사진 도시·명소 라벨이 상품 목적지·제목·일정에 있는지
  if (
    !coverCityMatchesProduct({
      destination: ctx.destination,
      primaryDestination: ctx.primaryDestination,
      title: ctx.title,
      schedule: ctx.schedule,
      bgImageCityName: meta.coverCityName ?? null,
      bgImagePlaceName: meta.coverPlaceName ?? null,
      bgImageRehostSearchLabel: meta.coverRehostLabel ?? null,
    } as never)
  ) {
    push('cover_city_unverified', String(meta.coverRehostLabel || meta.coverPlaceName || meta.coverCityName || '').slice(0, 60) || 'no place label')
  }
  return fails
}

const OUR_STORAGE_LINK_RE = /ncloudstorage\.com|objectstorage|\/photo-pool\//i

/** 내용 규칙에 쓰는 출처 메타 글자(우리 저장소 파일 이름은 우리가 붙인 라벨이라 근거가 아니다) */
function subjectEvidence(meta: PhotoMeta, raw: Record<string, unknown> = {}): string {
  const src = raw.imageSource && typeof raw.imageSource === 'object' ? (raw.imageSource as Record<string, unknown>) : {}
  const link = meta.originalLink ?? meta.sourcePageUrl ?? null
  const tags = meta.tags ?? (Array.isArray(src.tags) ? (src.tags as unknown[]).filter((x) => typeof x === 'string').join(' ') : str(src.tags))
  return [meta.title ?? str(src.title), meta.alt ?? str(raw.imageAlt), Array.isArray(tags) ? tags.join(' ') : tags, link && !OUR_STORAGE_LINK_RE.test(link) ? link : '']
    .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
    .join(' ')
}

/** 문장형 근거만(제목·alt·원본 주소) — 태그 나열은 낱말 순서가 뜻이 없어 '이름 + 종류' 판정에서 뺀다 */
function subjectPhrases(meta: PhotoMeta, raw: Record<string, unknown> = {}): string {
  const src = raw.imageSource && typeof raw.imageSource === 'object' ? (raw.imageSource as Record<string, unknown>) : {}
  const link = meta.originalLink ?? meta.sourcePageUrl ?? null
  return [meta.title ?? str(src.title), meta.alt ?? str(raw.imageAlt), link && !OUR_STORAGE_LINK_RE.test(link) ? link : '']
    .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
    .join(' ')
}

/** CC0·퍼블릭 도메인 라이선스 표기(출처 표기 의무 없음) */
const PUBLIC_DOMAIN_LICENSE_RE = /^(cc0(\s*1\.0)?|cc-?zero|public\s*domain|pdm(\s*1\.0)?|pd|pd-[a-z0-9-]+)$/i

/** Wikimedia 4순위: 일차 칸이고 라이선스가 CC0·PD 로 기록된 것만(대표 사진·라이선스 미기록은 계속 금지) */
export function wikimediaPublicDomainDay(meta: Pick<PhotoMeta, 'kind' | 'license'>): boolean {
  return meta.kind === 'day' && PUBLIC_DOMAIN_LICENSE_RE.test(String(meta.license ?? '').trim())
}

function rowDay(raw: Record<string, unknown>, i: number): number {
  return Math.floor(Number(raw.day)) > 0 ? Math.floor(Number(raw.day)) : i + 1
}

function judgeDay(meta: PhotoMeta, ctx: DayPlaceContext): PhotoFail[] {
  const fails: PhotoFail[] = []
  const push = (legacy: string, detail: string) => fails.push({ code: codeOf(legacy), legacy, detail })
  const rows = ctx.rows
  const idx = rows.findIndex((r, i) => rowDay(r, i) === meta.day)
  const raw: Record<string, unknown> = idx >= 0 ? rows[idx]! : {}
  const day = meta.day ?? (idx >= 0 ? idx + 1 : 0)
  const locked = meta.locked === true
  const terms = ctx.destinationTerms ? [...ctx.destinationTerms] : reg2DestinationTerms(ctx)
  const dayDestText = [ctx.destination, ctx.primaryDestination].filter(Boolean).join(' ')
  const link = meta.originalLink ?? meta.sourcePageUrl ?? null
  const anySource = meta.source ?? meta.sourceType ?? null

  // ① 같은 상품 안 같은 주소(관리자 칸이어도)
  if ((ctx.earlierUrls ?? []).includes(meta.url)) push('cover_day_duplicate', 'same url as cover or an earlier day')
  // ② 금지 출처(관리자 칸이어도). 단 Wikimedia 는 마지막 순서에서 CC0·PD 라이선스가 기록된 일차 사진만 허용(12/06 12:32, 봉실장 15:42 확정)
  if (photoIsBannedSource({ url: meta.url, source: anySource, originalLink: link }) && !wikimediaPublicDomainDay(meta)) {
    push('photo_banned_source', `banned source: ${String(meta.source ?? link ?? meta.url).slice(0, 60)}`)
  }
  const measured = meta.bytes != null && meta.width != null
  if (!measured) {
    push('day_photo_not_measured', 'size not measured')
  } else {
    if (meta.bytes! >= REG2_DAY_MAX_BYTES) push('day_photo_over_detail_bytes', `${meta.bytes}>=${REG2_DAY_MAX_BYTES}`)
    if (!locked && meta.width! < REG2_MIN_WIDTH) push('day_photo_low_res', `${meta.width}<${REG2_MIN_WIDTH}`)
  }
  if (locked) return fails
  // ① 출처 정책·도시 일치는 기존처럼 측정된 칸에서만 본다(측정 안 됨이면 이미 막힘)
  if (measured) {
    fails.push(...policyFails(meta, 'day_photo_policy_failed'))
    const rowForCity =
      meta.cityMatch != null
        ? { ...raw, imageSource: { ...(raw.imageSource && typeof raw.imageSource === 'object' ? (raw.imageSource as object) : {}), cityMatch: meta.cityMatch } }
        : raw
    if (
      !dayPhotoCityVerified(rowForCity, { destination: ctx.destination, title: ctx.title }) &&
      !dayPhotoLabelMatchesDayPlan(raw, rows as Record<string, unknown>[], dayDestText, { allowCity: true })
    ) {
      push('day_photo_city_unverified', `day${day}:city`)
    }
  }
  // ② 상품 안 중복(식별 키: 주소·외부 ID·원본 페이지)
  const keys = photoIdentityKeys({ url: meta.url, externalId: String(meta.externalId ?? ''), originalLink: String(link ?? '') })
  const earlierKeys = new Set(ctx.earlierKeys ?? [])
  if (keys.some((k) => earlierKeys.has(k))) push('photo_in_product_duplicate', 'same photo as cover or an earlier day')
  // ② AI·흑백
  if (photoSourceIsAiGenerated({ source: anySource, url: meta.url, isGenerated: meta.isGenerated })) {
    push('photo_ai_generated', String(meta.source ?? 'generated').slice(0, 60))
  }
  if ([meta.url, link, meta.alt].some((t) => textHasMonochromeMarker(typeof t === 'string' ? t : ''))) {
    push('photo_monochrome_text', 'monochrome marker in photo text')
  }
  // ② 인물·무관(원본 페이지 주소 글자)
  const text = linkText(link)
  if (text.length >= 3 && (photoSubjectIsPerson({ title: text, tags: '' }) || photoSubjectIsIrrelevant(text))) {
    push('photo_irrelevant_subject', text.slice(0, 80))
  }
  // ② 그날 명소(원문 1순위 → 출국/귀국/이동일 대표 명소, R03-01·R03-02·R03-05)
  const otherDaysText = scheduleOtherDaysText(rows as never, day)
  const supplierText = scheduleRowSupplierText(raw as never)
  const d = deriveDaySights(
    {
      title: str(raw.title),
      routeText: str(raw.routeText),
      description: str(raw.description),
      imageKeyword: str(raw.imageKeyword),
      imageKeyword2: str(raw.imageKeyword2),
      supplierText,
      otherDaysText,
    },
    terms.join(' '),
  )
  const maxDay = Math.max(1, ...rows.map((r, i) => rowDay(r, i)))
  const plan = planDayPhotoSave(
    {
      day,
      title: str(raw.title),
      routeText: str(raw.routeText),
      description: str(raw.description),
      hotelText: str(raw.hotelText),
      imageKeyword: str(raw.imageKeyword),
      imageKeyword2: str(raw.imageKeyword2),
      supplierText,
      otherDaysText,
    },
    { destinationText: terms.join(' '), maxDay, allRows: rows as never },
  )
  if ((plan as { action: string }).action === 'empty') {
    push('photo_travel_day_empty', String((plan as { reason?: unknown }).reason ?? ''))
    return fails
  }
  const expectedSights = (plan.action === 'search' ? plan.sights : []).filter((s) => !isCityOnlySight(s) && sightProfile(s).kind !== 'city')
  if (text.length >= 3 && photoSubjectIsTextOrMap(text, expectedSights.length ? expectedSights : d.sights)) {
    push('photo_text_map', text.slice(0, 80))
  }
  // reg2 내용 규칙(인물·역사/군사·그림·다른 장소) — 사장님 12/06 16:00. 사유는 10종 안(PHOTO_QUALITY·PHOTO_WRONG_PLACE)
  const subjectHit = evaluatePhotoSubjectRules({
    evidence: subjectEvidence(meta, raw),
    sights: expectedSights.length ? expectedSights : meta.sight ? [meta.sight] : [],
    localNames: meta.sightLocalNames,
    phraseEvidence: subjectPhrases(meta, raw),
    country: ctx.country ?? null,
  })
  if (subjectHit) push(subjectHit.legacy, subjectHit.detail)
  if (expectedSights.length > 0) {
    const anchors = [...plan.derived.cityTerms, ...terms]
    const src: Record<string, unknown> = {
      ...(raw.imageSource && typeof raw.imageSource === 'object' ? (raw.imageSource as Record<string, unknown>) : {}),
      ...(meta.sight != null ? { sight: meta.sight } : {}),
      ...(meta.title != null ? { title: meta.title } : {}),
      ...(meta.tags != null ? { tags: meta.tags } : {}),
      ...(meta.originalLink != null ? { originalLink: meta.originalLink } : {}),
    }
    const rawForEvidence = meta.alt != null ? { ...raw, imageAlt: meta.alt } : raw
    const storedSightRaw = String(src.sight ?? '').trim()
    const storedSight = koreanLabelCopiedFromDayText(storedSightRaw, raw) ? '' : storedSightRaw
    const evidenceText = storedSourceEvidenceText(src, rawForEvidence)
    const slotText = [raw.title, raw.routeText, raw.description].map((x) => (typeof x === 'string' ? x : '')).join(' ')
    const subjectBlock = photoSubjectBlockReason(evidenceText || text, {
      query: expectedSights[0] ?? null,
      destination: terms.join(' '),
      productText: slotText,
    })
    if (subjectBlock === 'interior_not_place' || subjectBlock === 'animal_not_in_itinerary' || subjectBlock === 'unrelated_object') {
      push('photo_irrelevant_subject', `${subjectBlock}: ${(evidenceText || text).slice(0, 60)}`)
    } else {
      const labelFits =
        storedSight !== '' &&
        !isCityOnlySight(storedSight) &&
        expectedSights.some((s) => {
          const p = sightProfile(s)
          return sightsOverlap(p, sightProfile(storedSight)) || foldPhotoText(p.name) === foldPhotoText(storedSight)
        })
      const metaConflicts =
        evidenceHasEnoughTokens(evidenceText) && !expectedSights.some((s) => sightMatchInText(sightProfile(s), evidenceText, anchors) != null)
      if (!labelFits && storedSight !== '') {
        push('photo_sight_mismatch', `${STORED_SIGHT_MISMATCH_DETAIL} "${storedSight.slice(0, 40)}" vs ${expectedSights.slice(0, 2).join(' / ').slice(0, 60)}`)
      } else if (metaConflicts) {
        push('photo_sight_mismatch', `${SOURCE_META_MISMATCH_DETAIL} "${evidenceText.slice(0, 60)}" vs ${expectedSights.slice(0, 2).join(' / ').slice(0, 60)}`)
      } else if (!labelFits) {
        const textHit = evidenceText.length >= 3 && expectedSights.some((s) => sightMatchInText(sightProfile(s), evidenceText, anchors) != null)
        if (!textHit) {
          push(
            'photo_sight_mismatch',
            evidenceText.length >= 3 ? `no sight in "${evidenceText.slice(0, 60)}"` : 'unverified (no title/tags)',
          )
        }
      }
    }
  }
  return fails
}

/**
 * 칸 하나 판정 — 채우기(후보)와 검사(저장된 칸)가 같은 함수를 쓴다.
 * 통과(ok) 또는 사유 10종 중 대표 코드 + 칸의 모든 실패(기존 사유 문자열 포함).
 */
/**
 * 후보 사진(저장 전) 판정 — 기존 자동 채움 후보 관문 evaluateAutofillCandidate 를 그대로 부르고(완화 없음),
 * reg2 내용 규칙(인물·역사/군사·그림·다른 장소)을 더한다. 저장 뒤에는 judgePhoto(측정값·저장 메타)로 같은 기준을 다시 본다.
 * 후보 사유는 '이 후보를 못 씀'이라 10종 중 사진 쪽으로만 묶는다(칸 전체에 쓸 후보가 없으면 PHOTO_NOT_FOUND 는 부르는 쪽이 낸다).
 */
const CANDIDATE_REASON_CODE: Record<AutofillRejectReason, Reg2ReasonCode> = {
  low_res: 'PHOTO_QUALITY',
  portrait_orientation: 'PHOTO_QUALITY',
  no_description: 'PHOTO_WRONG_PLACE',
  missing_attribution: 'PHOTO_LICENSE',
  no_sight_match: 'PHOTO_WRONG_PLACE',
  city_only_match: 'PHOTO_WRONG_PLACE',
  person_subject: 'PHOTO_QUALITY',
  irrelevant_subject: 'PHOTO_QUALITY',
  other_place: 'PHOTO_WRONG_PLACE',
  public_duplicate: 'PHOTO_DUPLICATE',
  supplier_unlicensed: 'PHOTO_LICENSE',
  monochrome_text: 'PHOTO_QUALITY',
  text_or_map: 'PHOTO_QUALITY',
  blocked_auto_source: 'PHOTO_LICENSE',
}

export type CandidateJudgement = PhotoJudgement & { matched: string | null; legacyReasons: AutofillRejectReason[] }

export function judgeCandidate(input: AutofillGateInput, opts: { sightLocalNames?: readonly string[]; country?: string | null } = {}): CandidateJudgement {
  const legacy = evaluateAutofillCandidate(input)
  const fails: PhotoFail[] = legacy.reasons.map((r) => ({ code: CANDIDATE_REASON_CODE[r], legacy: r, detail: `candidate ${input.candidate.id}` }))
  const c = input.candidate
  const evidence = [candidateText(c), (c.tags ?? []).join(' ')].join(' ')
  const hit = evaluatePhotoSubjectRules({ evidence, phraseEvidence: candidateText(c), sights: [input.sight.name], localNames: opts.sightLocalNames, country: opts.country ?? null })
  if (hit) fails.push({ code: codeOf(hit.legacy), legacy: hit.legacy, detail: hit.detail })
  return { ...verdict(fails), matched: legacy.matched, legacyReasons: legacy.reasons }
}

export function judgePhoto(meta: PhotoMeta, ctx: DayPlaceContext): PhotoJudgement {
  if (!String(meta.url ?? '').trim()) {
    return verdict([{ code: 'PHOTO_NOT_FOUND', legacy: 'photo_needed', detail: meta.kind === 'cover' ? 'cover empty' : `day${meta.day ?? '?'} empty` }])
  }
  return verdict(meta.kind === 'cover' ? judgeCover(meta, ctx) : judgeDay(meta, ctx))
}

/** 저장된 일차 행 → PhotoMeta(측정값은 probes 에서) */
export function dayRowPhotoMeta(
  raw: Record<string, unknown>,
  i: number,
  probes: Record<string, { bytes: number | null; width: number | null } | undefined>,
): PhotoMeta {
  const url = String(raw.imageUrl ?? '').trim()
  const src = raw.imageSource && typeof raw.imageSource === 'object' ? (raw.imageSource as Record<string, unknown>) : {}
  const pr = probes[url]
  return {
    kind: 'day',
    day: rowDay(raw, i),
    url,
    bytes: pr?.bytes ?? null,
    width: pr?.width ?? null,
    source: str(src.source),
    sourceType: str(raw.imageSourceType),
    license: str(src.license),
    isGenerated: src.isGenerated === true || raw.imageIsGenerated === true,
    prompt: str(src.prompt),
    photographer: str(src.photographer),
    originalLink: str(src.originalLink),
    sourcePageUrl: str(raw.imageSourcePageUrl),
    externalId: src.externalId != null ? String(src.externalId) : null,
    sight: str(src.sight),
    title: null,
    alt: str(raw.imageAlt),
    tags: null,
    locked: raw.imageManualSelected === true,
  }
}

export type Reg2ProductPhotoInput = {
  id: string
  title: string | null
  destination: string | null
  primaryDestination: string | null
  schedule: string | null
  countryKey?: string | null
  country?: string | null
  bgImageUrl: string | null
  bgImageSource: string | null
  bgImageIsGenerated?: boolean | null
  bgImageAiPrompt?: string | null
  bgImagePhotographer?: string | null
  bgImageSourceUrl?: string | null
  bgImageExternalId?: string | null
  bgImageRehostSearchLabel?: string | null
  bgImagePlaceName?: string | null
  bgImageCityName?: string | null
  /** 기존 heal 이 같이 받는 값(출발 태그·항공·rawMeta 등) — 앞 단계 수정이 5단계 목적지에 영향을 주므로 그대로 넘긴다 */
  legacyHealExtras?: Record<string, unknown>
  /** 목적지 낱말을 이미 가진 호출은 그대로(DayPlaceContext.destinationTerms) */
  destinationTerms?: readonly string[]
  probes: Record<string, { bytes: number | null; width: number | null } | undefined>
}

export type SlotJudgement = { kind: PhotoSlotKind; day: number | null; url: string; judgement: PhotoJudgement }

export type ProductPhotoJudgement = {
  ok: boolean
  /** 상품의 사진 사유(10종, 표 순서, 중복 제거) */
  codes: Reg2ReasonCode[]
  slots: SlotJudgement[]
  /** 사진이 꼭 있어야 하는데 빈 칸(대표 null) */
  missing: Array<{ kind: PhotoSlotKind; day: number | null }>
  /** 상품 단위 기존 장소 검사(heal 5단계)에서 나온 실패 */
  productFails: PhotoFail[]
}

function parseRows(schedule: string | null): Array<Record<string, unknown>> {
  if (!schedule) return []
  try {
    const v = JSON.parse(schedule) as unknown
    return Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Array<Record<string, unknown>>) : []
  } catch {
    return []
  }
}

/**
 * 상품 하나의 모든 사진 칸 판정(대표 → 1일차 → …). 빈 칸이 있어도 채워진 칸은 끝까지 검사한다
 * (기존 자동 등록 판정은 빈 칸이 있으면 대표·일차 검사 전에 끝나 다음 회차에야 다른 사유가 보였다).
 */
export function judgeProductPhotos(p: Reg2ProductPhotoInput): ProductPhotoJudgement {
  const rows = parseRows(p.schedule)
  const ctxBase: DayPlaceContext = {
    productId: p.id,
    title: p.title,
    destination: p.destination,
    primaryDestination: p.primaryDestination,
    schedule: p.schedule,
    rows,
    country: p.countryKey ?? p.country ?? null,
    ...(p.destinationTerms ? { destinationTerms: p.destinationTerms } : {}),
  }
  const slots: SlotJudgement[] = []
  const missing: ProductPhotoJudgement['missing'] = []
  const earlierUrls: string[] = []
  const earlierKeys: string[] = []

  const cover = String(p.bgImageUrl ?? '').trim()
  if (!cover) {
    missing.push({ kind: 'cover', day: null })
  } else {
    const pr = p.probes[cover]
    const meta: PhotoMeta = {
      kind: 'cover',
      day: null,
      url: cover,
      bytes: pr?.bytes ?? null,
      width: pr?.width ?? null,
      source: p.bgImageSource,
      isGenerated: p.bgImageIsGenerated ?? null,
      prompt: p.bgImageAiPrompt ?? null,
      photographer: p.bgImagePhotographer ?? null,
      originalLink: p.bgImageSourceUrl ?? null,
      externalId: p.bgImageExternalId ?? null,
      placeLabel: p.bgImageRehostSearchLabel || p.bgImagePlaceName || null,
      coverCityName: p.bgImageCityName ?? null,
      coverPlaceName: p.bgImagePlaceName ?? null,
      coverRehostLabel: p.bgImageRehostSearchLabel ?? null,
    }
    slots.push({ kind: 'cover', day: null, url: cover, judgement: judgePhoto(meta, ctxBase) })
    earlierUrls.push(cover)
    earlierKeys.push(...photoIdentityKeys({ url: cover, externalId: p.bgImageExternalId ?? null, originalLink: p.bgImageSourceUrl ?? null }))
  }

  const maxDay = rows.reduce((m, r) => Math.max(m, Number(r.day) || 0), 0)
  for (const [i, raw] of rows.entries()) {
    const url = String(raw.imageUrl ?? '').trim()
    const dayRow = { day: Number(raw.day) || 0, title: str(raw.title), routeText: str(raw.routeText), hotelText: str(raw.hotelText) }
    const finalUrl = getFinalScheduleDayImageUrl({
      imageUrl: raw.imageUrl != null ? String(raw.imageUrl) : null,
      imageManualSelected: raw.imageManualSelected === true,
      imageSelectionMode: str(raw.imageSelectionMode),
    })
    if (!finalUrl && !scheduleDayPhotoNotRequired(dayRow, maxDay)) missing.push({ kind: 'day', day: rowDay(raw, i) })
    if (!url) continue
    const meta = dayRowPhotoMeta(raw, i, p.probes)
    slots.push({ kind: 'day', day: meta.day, url, judgement: judgePhoto(meta, { ...ctxBase, earlierUrls: [...earlierUrls], earlierKeys: [...earlierKeys] }) })
    earlierUrls.push(url)
    earlierKeys.push(...photoIdentityKeys({ url, externalId: meta.externalId ?? '', originalLink: meta.originalLink ?? meta.sourcePageUrl ?? '' }))
  }

  // ③ 기존 heal 5단계 장소 검사 — 사진풀 없이 불러 '고치기' 없이 보류만 받는다(빈 칸 보류는 missing 과 같은 뜻이라 뺀다)
  const productFails: PhotoFail[] = []
  if (rows.length > 0) {
    const heal = autoHealRegisterProduct({
      ...(p.legacyHealExtras ?? {}),
      title: p.title,
      destination: p.destination,
      primaryDestination: p.primaryDestination,
      schedule: p.schedule,
      bgImageUrl: p.bgImageUrl,
      bgImagePlaceName: p.bgImagePlaceName ?? null,
      bgImageCityName: p.bgImageCityName ?? null,
      country: p.country ?? p.countryKey ?? null,
      countryKey: p.countryKey ?? null,
      photoPool: [],
    } as never)
    for (const h of heal.holds) {
      if (h.reason !== 'day_photo_place_mismatch') continue
      if (/비어 있고/.test(h.detail)) continue
      productFails.push({ code: codeOf('day_photo_place_mismatch'), legacy: 'day_photo_place_mismatch', detail: h.detail })
    }
  }

  const set = new Set<Reg2ReasonCode>()
  if (missing.length > 0) set.add('PHOTO_NOT_FOUND')
  for (const s of slots) if (!s.judgement.ok) for (const f of s.judgement.fails) set.add(f.code)
  for (const f of productFails) set.add(f.code)
  const codes = REG2_REASON_CODES.filter((c) => set.has(c))
  return { ok: codes.length === 0, codes, slots, missing, productFails }
}

/** 기존 상수와 같은 값인지(테스트·관리자 점검용) */
export const REG2_LEGACY_CONSTANTS = {
  IMAGE_MIN_WIDTH,
  AUTOFILL_MIN_WIDTH,
  AUTOFILL_COVER_MAX_BYTES,
  AUTOFILL_DAY_MAX_BYTES,
} as const
