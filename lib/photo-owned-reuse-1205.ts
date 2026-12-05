/**
 * 가진 사진 재사용(사장님 2026-12-05 18:06 R03-28 '기존 가지고있는 사진들을 이용해서 비어있는 사진도 채워도 되잖아').
 * 다른 상품 일정 칸에 이미 들어가 있는 우리 저장소(NCLOUD) 사진 중, 자동 채움 관문을 통과해 방문지 근거(sight·sightMatch)가
 * 기록된 것만 같은 방문지 빈칸 후보로 돌려준다. 새 외부 호출 없음(저장본 측정만).
 * - 출처 표기 의무 없는 출처만: Pexels·Pixabay·CC0(PDM 포함). Unsplash·Wikimedia·CC BY·AI·공급사 원본은 제외.
 * - 원본 페이지 주소(originalLink)가 비어 있어도 가진 사진은 후보다(사장님 12/05 22:47 '누가 원본페이지가 없는 사진을 쓰지않는다고 정했니'). 대신 방문지 근거(sightMatch 또는 title·tags·원본 slug)는 있어야 한다.
 * - 판정은 호출 측 관문(evaluateAutofillCandidate·흑백·용량)을 그대로 거친다 — 여기서 완화하지 않는다.
 * REGRESSION-FREEZE[photo-owned-first-1205]: 다른 상품 일정의 같은 방문지 저장본 재사용(출처 표기 불필요·방문지 근거 있는 것만, 원본 페이지는 없어도 됨) — manifest
 */
import type { PrismaClient } from '@prisma/client'
import type { AutofillCandidate } from '@/lib/photo-autofill-gate'
import { isBlockedAutoFillOrigin } from '@/lib/photo-autofill-blocked-origin'
import { isPhotoPageLink } from '@/lib/photo-autofill-acquire'
import { sightProfile, sightsOverlap } from '@/lib/photo-autofill-sight'
import { sourcePageEvidenceText } from '@/lib/photo-pool-evidence-1122'
import { isEyeRejectedPhoto } from '@/lib/photo-pool-eye-verified-1205'
import { isSupplierPhotoUrl } from '@/lib/thumbnail-pick'

export type OwnedPhotoEntry = {
  productId: string
  url: string
  /** 'Pexels' | 'Pixabay' | 'CC0' */
  origin: 'Pexels' | 'Pixabay' | 'CC0'
  photographer: string
  originalLink: string
  externalId: string | null
  sight: string
  sightMatch: string
  /**
   * 일정에 sightMatch 대신 검색 결과 자체 설명(title·tags)이 기록된 저장본(Pixabay 경로)의 그 설명 글.
   * 있으면 판정 글에 방문지 이름표(sight)를 넣지 않고 이 설명과 원본 주소 slug 만 쓴다(이름표로 스스로 통과 금지).
   */
  evidenceText?: string
}

const OUR_STORAGE_RE = /^https:\/\/kr\.object\.ncloudstorage\.com\/bongtour\//i

export function isOurStoragePhotoUrl(url: string | null | undefined): boolean {
  return OUR_STORAGE_RE.test(String(url ?? '').trim())
}

/** 일정 칸 imageSource.source → 출처 표기 불필요 원 출처. 모르면 null(쓰지 않음). */
export function ownedOriginOf(source: unknown, originalLink: string): OwnedPhotoEntry['origin'] | null {
  const s = String(source ?? '').trim().toLowerCase()
  let host = ''
  try {
    host = new URL(originalLink).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    host = ''
  }
  // 원본 주소가 비어 있으면(가진 사진) 일정에 적힌 출처 이름만으로 정한다. 주소가 있으면 도메인이 맞아야 한다.
  if (s === 'pexels' && (host === 'pexels.com' || !originalLink)) return 'Pexels'
  if (s === 'pixabay' && (host === 'pixabay.com' || !originalLink)) return 'Pixabay'
  // CC0 는 Openverse(cc0·pdm, wikimedia 제외) 단계에서만 저장된다. Wikimedia 원본은 아래 차단 판정이 다시 거른다.
  if (s === 'cc0' && host && !/wikimedia|wikipedia/.test(host)) return 'CC0'
  return null
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

/** 상품 일정들 → 재사용 가능한 저장본 목록(같은 주소는 한 번만). */
export function buildOwnedPhotoIndex(rows: ReadonlyArray<{ id: string; schedule: string | null }>): OwnedPhotoEntry[] {
  const seen = new Set<string>()
  const out: OwnedPhotoEntry[] = []
  for (const row of rows) {
    let days: unknown
    try {
      days = JSON.parse(String(row.schedule ?? '[]'))
    } catch {
      continue
    }
    if (!Array.isArray(days)) continue
    for (const d of days) {
      if (!d || typeof d !== 'object') continue
      const r = d as Record<string, unknown>
      const url = str(r.imageUrl)
      if (!isOurStoragePhotoUrl(url) || seen.has(url)) continue
      const src = r.imageSource && typeof r.imageSource === 'object' ? (r.imageSource as Record<string, unknown>) : null
      if (!src) continue
      const rawLink = str(src.originalLink) || str(r.imageSourcePageUrl)
      // 주소가 있는데 페이지 주소가 아닌 값(도메인만 있는 자리 표시)은 빈 값으로 본다 — 가진 사진이라 거부하지 않고 근거로만 쓰지 않는다.
      const originalLink = isPhotoPageLink(rawLink) ? rawLink : ''
      const sight = str(src.sight)
      const sightMatch = str(src.sightMatch)
      // REGRESSION-FREEZE[owned-tags-evidence-1205]: sightMatch 가 없어도 검색 결과 자체 설명(title·tags)이 남은 저장본은 그 설명을 근거로 후보가 된다(12/05 22:0x '가진 사진 먼저') — manifest
      const evidenceText = ownedEvidenceTextOf(src) || sourcePageEvidenceText(originalLink)
      if (!sight || (!sightMatch && !evidenceText)) continue
      const origin = ownedOriginOf(src.source, originalLink)
      if (!origin) continue
      if (isEyeRejectedPhoto({ sourceUrl: originalLink, externalId: str(src.externalId) })) continue
      if (isSupplierPhotoUrl(url) || isSupplierPhotoUrl(originalLink)) continue
      if (isBlockedAutoFillOrigin({ source: src.source as string, url, originalLink, poolOriginSource: origin }).blocked) continue
      seen.add(url)
      out.push({
        productId: row.id,
        url,
        origin,
        photographer: str(src.photographer) || str(r.imagePhotographer),
        originalLink,
        externalId: str(src.externalId) || null,
        sight,
        sightMatch,
        ...(!sightMatch && evidenceText ? { evidenceText } : {}),
      })
    }
  }
  return out
}

/** imageSource.title·tags(검색 결과 자체 설명) → 한 줄 글. 없으면 ''. */
export function ownedEvidenceTextOf(src: Record<string, unknown>): string {
  const title = str(src.title)
  const tags = Array.isArray(src.tags) ? src.tags.filter((t): t is string => typeof t === 'string').map((t) => t.trim()).filter(Boolean) : []
  return [title, ...new Set(tags)].filter(Boolean).join(' ').slice(0, 400)
}

/** 같은 방문지(이름 겹침)로 기록된 저장본 → 자동 채움 후보 모양. 크기는 호출 측이 측정한다. */
export function ownedCandidatesForSight(index: readonly OwnedPhotoEntry[], sight: string, limit = 10): AutofillCandidate[] {
  const want = sightProfile(sight)
  if (want.kind !== 'sight' && want.kind !== 'generic') return []
  const out: AutofillCandidate[] = []
  for (const e of index) {
    if (out.length >= limit) break
    if (!sightsOverlap(want, sightProfile(e.sight)) && !(e.sightMatch && sightsOverlap(want, sightProfile(e.sightMatch)))) continue
    out.push({
      id: e.externalId || e.url,
      source: 'PhotoPool',
      poolOriginSource: e.origin,
      url: e.url,
      width: 0,
      height: 0,
      photographer: e.photographer,
      originalLink: e.originalLink,
      altText: e.evidenceText
        ? [e.evidenceText, sourcePageEvidenceText(e.originalLink)].filter(Boolean).join(' ')
        : [e.sightMatch, e.sight, sourcePageEvidenceText(e.originalLink)].filter(Boolean).join(' '),
      title: null,
      storedBytes: null,
    })
  }
  return out
}

const OWNED_INDEX_TTL_MS = 30 * 60 * 1000
const g = globalThis as unknown as { __btOwnedPhotoIndex?: { at: number; index: OwnedPhotoEntry[] } }

/** 운영: 일정에 방문지 근거가 남은 상품만 읽어 30분 보관. 실패하면 빈 목록(새 검색으로). */
export async function loadOwnedPhotoIndexCached(prisma: PrismaClient, now: () => number = Date.now): Promise<OwnedPhotoEntry[]> {
  const hit = g.__btOwnedPhotoIndex
  if (hit && now() - hit.at < OWNED_INDEX_TTL_MS) return hit.index
  const rows = await prisma.product.findMany({
    where: { schedule: { contains: '"sightMatch"' } },
    select: { id: true, schedule: true },
  })
  const index = buildOwnedPhotoIndex(rows)
  g.__btOwnedPhotoIndex = { at: now(), index }
  return index
}

/** live deps 의 lookupOwned: 후보마다 저장본 가로·용량을 측정해 넘긴다(측정 못 하면 관문이 not_measured 로 버린다). */
export function createOwnedPhotoLookup(opts: {
  prisma: PrismaClient
  probe: (url: string) => Promise<{ bytes: number | null; width: number | null }>
  dims?: (url: string) => Promise<{ width: number; height: number } | null>
  excludeProductId?: string
}): (sight: string) => Promise<AutofillCandidate[]> {
  return async (sight: string) => {
    const index = await loadOwnedPhotoIndexCached(opts.prisma)
    const own = opts.excludeProductId ? index.filter((e) => e.productId !== opts.excludeProductId) : index
    const cands = ownedCandidatesForSight(own, sight)
    const out: AutofillCandidate[] = []
    for (const c of cands) {
      const d = opts.dims ? await opts.dims(c.url).catch(() => null) : null
      const m = await opts.probe(c.url).catch(() => ({ bytes: null, width: null }))
      out.push({ ...c, width: d?.width ?? m.width ?? 0, height: d?.height ?? 0, storedBytes: m.bytes })
    }
    return out
  }
}
