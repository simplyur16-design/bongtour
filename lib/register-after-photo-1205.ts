/**
 * 사진을 채운 뒤 등록까지 이어지게 하는 보조 판정(2026-12-05, 사장님 01:50 '등록으로 넘어간 것은?').
 *
 * 왜: 자동 채움은 그날 한글 일정에서 뽑은 영문 명소(planDayPhotoSave)로 Pixabay 를 검색해 고르는데,
 *     등록 검사 몇 곳은 저장된 영문 명소명을 한글 제목·동선 글자 안에서만 찾아 '도시 확인 안 됨'·'장소 안 맞음'으로 막았다.
 *     같은 일정에서 같은 함수로 뽑은 명소면 그날 장소다. 이 파일은 그 다리 한 가지만 한다(순수 함수, 쓰기·네트워크 없음).
 * 안전: 한글 라벨·다른 일차 명소·다른 나라 사진을 통과시키지 않는다. 출처 메타(원본 페이지 제목) 판정은 각 검사에 그대로 남는다.
 * REGRESSION-FREEZE[register-after-photo-1205]: 그날 일정에서 뽑은 영문 명소·도시와 맞는 사진 라벨만 인정 — manifest
 */
import { planDayPhotoSave, type DaySaveRow } from '@/lib/photo-day-save-gate-1128'
import { foldPhotoText, scheduleOtherDaysText, scheduleRowSupplierText, sightProfile, sightsOverlap } from '@/lib/photo-autofill-sight'

export type DayPlanTerms = { sights: string[]; cityTerms: string[] }

type RowLike = Record<string, unknown>

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

/** 그날 일정 원문(제목·동선·설명·공급사 원문)에서 뽑은 영문 명소·도시. 출국·귀국·이동일처럼 명소가 없으면 sights 는 비어 있다. */
export function dayPlanTerms(row: RowLike, allRows: readonly RowLike[], destinationText: string | null | undefined): DayPlanTerms {
  const day = Math.floor(Number(row.day)) > 0 ? Math.floor(Number(row.day)) : 0
  const maxDay = Math.max(1, ...allRows.map((r, i) => (Math.floor(Number(r.day)) > 0 ? Math.floor(Number(r.day)) : i + 1)))
  const saveRow: DaySaveRow = {
    day,
    title: str(row.title),
    routeText: str(row.routeText),
    description: str(row.description),
    hotelText: str(row.hotelText),
    supplierText: scheduleRowSupplierText(row as never),
    otherDaysText: scheduleOtherDaysText(allRows as never, day),
  }
  try {
    const plan = planDayPhotoSave(saveRow, { destinationText: destinationText ?? '', maxDay, allRows: allRows as never })
    return {
      sights: plan.action === 'search' ? [...plan.sights] : [],
      cityTerms: [...(plan.derived.cityTerms ?? [])],
    }
  } catch {
    return { sights: [], cityTerms: [] }
  }
}

const HANGUL_RE = /[가-힣]/

/**
 * 영문 사진 라벨(저장 명소명·imageKeyword)이 그날 일정에서 뽑은 명소와 같은 곳인지.
 * allowCity=true 면 그날 도시(영문)를 낱말 단위로 포함해도 인정(도시 일치 검사용). 한글 라벨은 여기서 판정하지 않는다(false).
 */
export function englishPhotoLabelOnDayPlan(label: string | null | undefined, plan: DayPlanTerms, opts: { allowCity?: boolean } = {}): boolean {
  const raw = String(label ?? '').trim()
  if (raw.length < 3 || HANGUL_RE.test(raw)) return false
  const folded = foldPhotoText(raw)
  if (!folded) return false
  const prof = sightProfile(raw)
  for (const s of plan.sights) {
    if (foldPhotoText(s) === folded) return true
    const sp = sightProfile(s)
    if (prof.kind === 'sight' && sp.kind === 'sight' && sightsOverlap(sp, prof)) return true
  }
  if (opts.allowCity) {
    const hay = ` ${folded} `
    for (const c of plan.cityTerms) {
      const fc = foldPhotoText(c)
      if (fc.length >= 3 && hay.includes(` ${fc} `)) return true
    }
  }
  return false
}

/** 일차 행의 영문 라벨 후보(저장 명소명 → imageKeyword 순). */
export function dayPhotoEnglishLabels(row: RowLike): string[] {
  const src = row.imageSource && typeof row.imageSource === 'object' ? (row.imageSource as RowLike) : {}
  return [str(src.sight), str(row.imageKeyword)].map((x) => String(x ?? '').trim()).filter((x) => x.length >= 3 && !HANGUL_RE.test(x))
}

/** 일차 사진 라벨 중 하나라도 그날 일정 명소(또는 allowCity 면 도시)와 맞으면 true. */
export function dayPhotoLabelMatchesDayPlan(
  row: RowLike,
  allRows: readonly RowLike[],
  destinationText: string | null | undefined,
  opts: { allowCity?: boolean } = {},
): boolean {
  const labels = dayPhotoEnglishLabels(row)
  if (labels.length === 0) return false
  const plan = dayPlanTerms(row, allRows, destinationText)
  return labels.some((l) => englishPhotoLabelOnDayPlan(l, plan, opts))
}

/** 한글 라벨이 그날 제목·동선 글자 안에 그대로 있는지(공백 무시) — 자동 채움이 일차 제목 앞부분을 라벨로 옮긴 경우 */
export function koreanLabelCopiedFromDayText(label: string | null | undefined, row: RowLike): boolean {
  const l = String(label ?? '').replace(/\s+/g, '')
  if (l.length < 2 || !HANGUL_RE.test(l)) return false
  const dayText = [row.title, row.routeText].map((x) => (typeof x === 'string' ? x : '')).join(' ').replace(/\s+/g, '')
  return dayText.includes(l)
}

const OWN_ROUTE_ISSUE_RE = /^day(\d+)_keyword_not_on_own_route$/

/**
 * 저장 일정 검증 사유 중 'dayN_keyword_not_on_own_route' 이고 그날 imageKeyword(영문)가 그날 일정에서 뽑은 명소와 같은 것만 뺀다.
 * 다른 사유·한글 키워드·명소가 다른 키워드는 그대로 둔다.
 */
export function dropOwnRouteIssuesOnDayPlan(issues: readonly string[], schedule: string | null | undefined, destinationText: string | null | undefined): string[] {
  if (!issues.some((i) => OWN_ROUTE_ISSUE_RE.test(String(i)))) return [...issues]
  let rows: RowLike[] = []
  try {
    const v = JSON.parse(String(schedule ?? '[]')) as unknown
    rows = Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as RowLike[]) : []
  } catch {
    rows = []
  }
  return issues.filter((issue) => {
    const m = OWN_ROUTE_ISSUE_RE.exec(String(issue))
    if (!m) return true
    const day = Number(m[1])
    const row = rows.find((r, i) => (Math.floor(Number(r.day)) > 0 ? Math.floor(Number(r.day)) : i + 1) === day)
    if (!row) return true
    const kw = typeof row.imageKeyword === 'string' ? row.imageKeyword : ''
    if (koreanLabelCopiedFromDayText(kw, row)) return false
    return !englishPhotoLabelOnDayPlan(kw, dayPlanTerms(row, rows, destinationText))
  })
}

/**
 * 같은 회차에서 사진·힐 쓰기를 한 뒤의 등록/사유 기록 쓰기 조건.
 * 예전에는 회차 처음 읽은 schedule·rawMeta 로 조건을 걸어, 같은 회차의 사진 저장(rawMeta 스냅샷 추가) 뒤에는 0건으로 버려졌다
 * (사진을 채운 상품의 등록·사유·검사 시각이 갱신되지 않던 원인). 판정에 쓴 값(=DB 에 방금 저장한 값)으로 건다.
 */
export function evaluatedRowWriteGuard(
  first: { schedule: string | null; rawMeta: string | null; bgImageUrl: string | null },
  evaluated: { schedule?: unknown; rawMeta?: string | null; bgImageUrl?: string | null },
): { schedule: string | null; rawMeta: string | null; bgImageUrl: string | null } {
  const schedule =
    typeof evaluated.schedule === 'string'
      ? evaluated.schedule
      : evaluated.schedule != null
        ? JSON.stringify(evaluated.schedule)
        : first.schedule
  return {
    schedule: schedule ?? null,
    rawMeta: evaluated.rawMeta ?? first.rawMeta ?? null,
    bgImageUrl: evaluated.bgImageUrl ?? first.bgImageUrl ?? null,
  }
}

/**
 * 자동 채움(Pixabay) 칸에 쓰는 사진 필드.
 * - imageDisplayName: 고객에게 보이는 한글 이름(그날 제목 앞부분) 그대로.
 * - imageKeyword·imageSource.sight: 실제로 검색·채택한 영문 명소(그날 일정에서 planDayPhotoSave 로 뽑은 이름). 없으면(옛 한글 검색) 표시 이름.
 * - imageSource.tags·title: 채택 때 확인한 출처 메타를 근거로 남긴다(등록 검사가 같은 근거로 다시 확인). cityMatch:'meta' 는 영문 명소 검색 + 나라·도시 가드를 지난 칸만.
 * 예전에는 키워드·명소명까지 한글 제목 앞부분을 넣어, 등록 검사(영문 키워드·명소 기준)가 방금 채운 칸을 '동선에 없음'·'방문지와 안 맞음'으로 막았다.
 */
export function pixabaySlotImageFields(opts: {
  displayName: string
  sight: string | null | undefined
  candidate: { id: string; originalLink?: string | null; pageUrl?: string | null; tags?: readonly string[] | null; title?: string | null }
}): {
  imageDisplayName: string
  imageKeyword: string
  imageSource: Record<string, unknown>
} {
  const display = String(opts.displayName ?? '').trim()
  const sightRaw = String(opts.sight ?? '').trim()
  const sightEn = sightRaw && !HANGUL_RE.test(sightRaw) ? sightRaw : ''
  const link = opts.candidate.originalLink ?? opts.candidate.pageUrl ?? undefined
  const tags = (opts.candidate.tags ?? [])
    .map((t) => String(t ?? '').trim())
    .filter(Boolean)
    .slice(0, 12)
  const title = String(opts.candidate.title ?? '').trim().slice(0, 120)
  return {
    imageDisplayName: display,
    imageKeyword: sightEn || display,
    imageSource: {
      sight: sightEn || display,
      source: 'Pixabay',
      originalLink: link,
      externalId: opts.candidate.id,
      ...(sightEn ? { cityMatch: 'meta' } : {}),
      ...(tags.length ? { tags } : {}),
      ...(title ? { title } : {}),
    },
  }
}
